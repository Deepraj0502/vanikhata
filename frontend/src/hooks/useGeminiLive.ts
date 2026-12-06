import { useState, useRef, useCallback } from "react";
import {
  GEMINI_MODEL,
  VANIKHATA_TOOLS,
  buildSystemPrompt,
  type OutputLanguage,
} from "../config/geminiConfig";

export interface ToolCallLog {
  id: string;
  name: string;
  args: Record<string, any>;
  result?: any;
  timestamp: string;
}

export type NoiseGateLevel = "crowd" | "normal" | "quiet";

const GATE_THRESHOLDS: Record<NoiseGateLevel, number> = {
  crowd: 0.019,
  normal: 0.012,
  quiet: 0.007,
};

// Matches "Hey Vani" + common Indian English / Hindi / Marathi ASR phonetic variants
const WAKE_REGEX =
  /(hey\s*[vwb]a+n+i+|he\s*[vwb]a+n+i+|\b[vwb]a+n+i+\b|वाणी|वानी|हे\s*वाणी|हे\s*वानी)/i;
const STANDBY_REGEX =
  /\b(bye\s*vani|thank\s*you\s*vani|thanks\s*vani|stop\s*listening|go\s*to\s*standby|standby|bas\s*vani|dhanyawad\s*vani|धन्यवाद\s*वाणी|बाय\s*वाणी|थांब\s*वाणी)\b/i;

function arrayBufferToBase64(buffer: ArrayBufferLike): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length / 2;
  const float32 = new Float32Array(len);
  const view = new DataView(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    view.setUint8(i, binary.charCodeAt(i));
  }
  for (let i = 0; i < len; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

const WORKLET_CODE = `
class NearFieldPcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.outBuffer = [];
    // 300ms pre-roll ring buffer at 16kHz (4800 samples) so "Hey" is never clipped when waking from Standby
    this.preRoll = new Int16Array(4800);
    this.preRollIdx = 0;
    this.wasActive = false;

    this.baseThreshold = 0.019;
    this.wakeBoostActive = false;
    this.holdFrames = 0;
    this.HOLD_LIMIT = 95;
    this.frameCounter = 0;

    this.port.onmessage = (e) => {
      if (!e.data) return;
      if (typeof e.data.gateThreshold === 'number') {
        this.baseThreshold = e.data.gateThreshold;
      }
      if (typeof e.data.wakeBoostActive === 'boolean') {
        this.wakeBoostActive = e.data.wakeBoostActive;
        this.holdFrames = this.wakeBoostActive ? this.HOLD_LIMIT : 0;
      }
    };
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;

    let sumSq = 0;
    for (let i = 0; i < input.length; i++) {
      sumSq += input[i] * input[i];
    }
    const rms = Math.sqrt(sumSq / input.length);

    const effectiveThreshold = this.wakeBoostActive
      ? this.baseThreshold * 0.45
      : this.baseThreshold;

    if (rms >= effectiveThreshold) {
      this.holdFrames = this.HOLD_LIMIT;
    } else if (this.holdFrames > 0) {
      this.holdFrames--;
    }

    const isNearFieldActive = this.holdFrames > 0;
    this.frameCounter++;
    if (this.frameCounter % 8 === 0) {
      this.port.postMessage({ type: 'level', rms, gateOpen: isNearFieldActive });
    }

    const ratio = sampleRate / 16000;
    const outLen = Math.floor(input.length / ratio);

    // Flush the 300ms pre-roll buffer on rising edge so the start of "Hey Vani" is preserved
    if (isNearFieldActive && !this.wasActive) {
      for (let k = 0; k < this.preRoll.length; k++) {
        const idx = (this.preRollIdx + k) % this.preRoll.length;
        this.outBuffer.push(this.preRoll[idx]);
      }
    }
    this.wasActive = isNearFieldActive;

    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.floor((i + 1) * ratio));
      let acc = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        acc += input[j];
        count++;
      }
      const rawAvg = count > 0 ? acc / count : 0;
      const clamped = Math.max(-1, Math.min(1, rawAvg));
      const pcm16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      // Always store in pre-roll ring buffer
      this.preRoll[this.preRollIdx] = pcm16;
      this.preRollIdx = (this.preRollIdx + 1) % this.preRoll.length;

      if (isNearFieldActive) {
        this.outBuffer.push(pcm16);
      } else if (this.wakeBoostActive) {
        this.outBuffer.push(pcm16 * 0.08);
      } else {
        this.outBuffer.push(0);
      }
    }

    while (this.outBuffer.length >= 640) {
      const chunk = new Int16Array(this.outBuffer.splice(0, 640));
      this.port.postMessage({ type: 'audio', buffer: chunk.buffer }, [chunk.buffer]);
    }

    return true;
  }
}
registerProcessor('near-field-pcm-processor', NearFieldPcmProcessor);
`;

export function useGeminiLive(
  onDataMutated: () => void,
  outputLanguage: OutputLanguage,
  ownerPhone: string,
) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isNearFieldOpen, setIsNearFieldOpen] = useState(false);
  const [isWakeActive, setIsWakeActive] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [noiseGate, setNoiseGateState] = useState<NoiseGateLevel>("crowd");
  const [liveTranscript, setLiveTranscript] = useState<string>("");
  const [assistantTranscript, setAssistantTranscript] = useState<string>("");
  const [statusText, setStatusText] = useState("Mic Off — Tap Start Voice");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toolLogs, setToolLogs] = useState<ToolCallLog[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const fallbackProcRef = useRef<ScriptProcessorNode | null>(null);
  const fallbackGainRef = useRef<GainNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const pendingTextRef = useRef<string | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const sessionReadyRef = useRef<boolean>(false);
  const gateLevelRef = useRef<NoiseGateLevel>("crowd");

  const wakeActiveRef = useRef<boolean>(false);
  const standbyRequestedRef = useRef<boolean>(false);
  const turnAckSpokenRef = useRef<boolean>(false);
  const wakeBufferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepAliveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const backendUrl =
    import.meta.env.VITE_BACKEND_URL || "http://localhost:8080/api";
  const apiKey = import.meta.env.VITE_GEMINI_API_KEY || "";

  const cancelLocalTts = useCallback(() => {
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore TTS cancellation errors
    }
  }, []);

  const enterStandbyMode = useCallback(() => {
    if (wakeBufferTimerRef.current) {
      clearTimeout(wakeBufferTimerRef.current);
      wakeBufferTimerRef.current = null;
    }
    wakeActiveRef.current = false;
    turnAckSpokenRef.current = false;
    setIsWakeActive(false);
    workletNodeRef.current?.port.postMessage({ wakeBoostActive: false });
    if (sessionReadyRef.current && activeSourcesRef.current.length === 0) {
      setStatusText('Standby — Say "Hey Vani" to activate');
    }
  }, []);

  const activateWakeBuffer = useCallback(
    (durationMs: number = 8000) => {
      if (standbyRequestedRef.current) return;
      if (wakeBufferTimerRef.current) {
        clearTimeout(wakeBufferTimerRef.current);
      }
      wakeActiveRef.current = true;
      setIsWakeActive(true);
      workletNodeRef.current?.port.postMessage({ wakeBoostActive: true });

      wakeBufferTimerRef.current = setTimeout(() => {
        enterStandbyMode();
      }, durationMs);
    },
    [enterStandbyMode],
  );

  const setNoiseGate = useCallback((level: NoiseGateLevel) => {
    gateLevelRef.current = level;
    setNoiseGateState(level);
    workletNodeRef.current?.port.postMessage({
      gateThreshold: GATE_THRESHOLDS[level],
    });
  }, []);

  const stopPlayback = useCallback(() => {
    cancelLocalTts();
    const sources = activeSourcesRef.current;
    activeSourcesRef.current = [];
    for (const src of sources) {
      try {
        src.onended = null;
        src.disconnect();
        src.stop(0);
      } catch {
        // Ignore already stopped sources
      }
    }
    nextPlayTimeRef.current = 0;
    setIsSpeaking(false);
  }, [cancelLocalTts]);

  const cleanupAudio = useCallback(() => {
    stopPlayback();
    if (wakeBufferTimerRef.current) {
      clearTimeout(wakeBufferTimerRef.current);
      wakeBufferTimerRef.current = null;
    }
    if (keepAliveTimerRef.current) {
      clearInterval(keepAliveTimerRef.current);
      keepAliveTimerRef.current = null;
    }
    wakeActiveRef.current = false;
    standbyRequestedRef.current = false;
    turnAckSpokenRef.current = false;
    setIsWakeActive(false);
    sessionReadyRef.current = false;
    setIsNearFieldOpen(false);
    setMicLevel(0);
    workletNodeRef.current?.disconnect();
    workletNodeRef.current = null;
    fallbackProcRef.current?.disconnect();
    fallbackProcRef.current = null;
    fallbackGainRef.current?.disconnect();
    fallbackGainRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    if (inputCtxRef.current && inputCtxRef.current.state !== "closed") {
      inputCtxRef.current.close().catch(() => {});
    }
    inputCtxRef.current = null;
    if (outputCtxRef.current && outputCtxRef.current.state !== "closed") {
      outputCtxRef.current.close().catch(() => {});
    }
    outputCtxRef.current = null;
  }, [stopPlayback]);

  const disconnect = useCallback(() => {
    pendingTextRef.current = null;
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    cleanupAudio();
    setIsConnecting(false);
    setIsConnected(false);
    setLiveTranscript("");
    setAssistantTranscript("");
    setStatusText("Mic Off — Tap Start Voice");
  }, [cleanupAudio]);

  const playPcmChunk = useCallback(
    async (base64Pcm: string) => {
      // Ignore stray unsolicited audio if in standby and user never woke Vani
      if (!wakeActiveRef.current && !standbyRequestedRef.current) {
        return;
      }
      try {
        cancelLocalTts();
        const AudioCtx =
          window.AudioContext || (window as any).webkitAudioContext;
        if (!outputCtxRef.current || outputCtxRef.current.state === "closed") {
          outputCtxRef.current = new AudioCtx({ sampleRate: 24000 });
        }
        const ctx = outputCtxRef.current;
        if (ctx.state === "suspended") {
          await ctx.resume().catch(() => {});
        }

        const samples = base64ToFloat32(base64Pcm);
        const audioBuffer = ctx.createBuffer(1, samples.length, 24000);
        audioBuffer.getChannelData(0).set(samples);

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);

        const now = ctx.currentTime;
        const startAt = Math.max(now, nextPlayTimeRef.current);
        source.start(startAt);
        nextPlayTimeRef.current = startAt + audioBuffer.duration;

        activeSourcesRef.current.push(source);
        setIsSpeaking(true);
        setStatusText("🔊 Vani Speaking...");

        source.onended = () => {
          activeSourcesRef.current = activeSourcesRef.current.filter(
            (s) => s !== source,
          );
          if (
            activeSourcesRef.current.length === 0 &&
            ctx.currentTime >= nextPlayTimeRef.current - 0.05
          ) {
            setIsSpeaking(false);
            turnAckSpokenRef.current = false;

            if (standbyRequestedRef.current) {
              standbyRequestedRef.current = false;
              enterStandbyMode();
              return;
            }

            // Open a 10-second follow-up window after Vani replies, then auto-return to Standby
            activateWakeBuffer(10000);
            if (sessionReadyRef.current) {
              setStatusText(
                '🎙️ Listening for follow-up (say "Bye Vani" for Standby)...',
              );
            }
          }
        };
      } catch (err) {
        console.error("Audio playback error:", err);
        setIsSpeaking(false);
      }
    },
    [activateWakeBuffer, cancelLocalTts, enterStandbyMode],
  );

  const setupMicStream = useCallback(async (ws: WebSocket) => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    mediaStreamRef.current = stream;

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const audioCtx = new AudioCtx();
    if (audioCtx.state === "suspended") {
      await audioCtx.resume().catch(() => {});
    }
    inputCtxRef.current = audioCtx;

    keepAliveTimerRef.current = setInterval(() => {
      if (inputCtxRef.current?.state === "suspended") {
        inputCtxRef.current.resume().catch(() => {});
      }
      if (outputCtxRef.current?.state === "suspended") {
        outputCtxRef.current.resume().catch(() => {});
      }
    }, 2000);

    const source = audioCtx.createMediaStreamSource(stream);

    const highPass = audioCtx.createBiquadFilter();
    highPass.type = "highpass";
    highPass.frequency.value = 180;

    const lowPass = audioCtx.createBiquadFilter();
    lowPass.type = "lowpass";
    lowPass.frequency.value = 4000;

    source.connect(highPass);
    highPass.connect(lowPass);

    const sendPcmBuffer = (buf: ArrayBuffer) => {
      if (!sessionReadyRef.current || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              mimeType: "audio/pcm;rate=16000",
              data: arrayBufferToBase64(buf),
            },
          },
        }),
      );
    };

    try {
      if (!audioCtx.audioWorklet) throw new Error("AudioWorklet unavailable");
      const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
      const moduleUrl = URL.createObjectURL(blob);
      try {
        await audioCtx.audioWorklet.addModule(moduleUrl);
      } finally {
        URL.revokeObjectURL(moduleUrl);
      }

      const workletNode = new AudioWorkletNode(
        audioCtx,
        "near-field-pcm-processor",
      );
      workletNodeRef.current = workletNode;
      workletNode.port.postMessage({
        gateThreshold: GATE_THRESHOLDS[gateLevelRef.current],
        wakeBoostActive: wakeActiveRef.current,
      });
      workletNode.port.onmessage = (e: MessageEvent<any>) => {
        if (e.data?.type === "level") {
          setMicLevel(Math.min(100, Math.round(e.data.rms * 650)));
          setIsNearFieldOpen(Boolean(e.data.gateOpen));
        } else if (e.data?.type === "audio") {
          sendPcmBuffer(e.data.buffer);
        }
      };
      lowPass.connect(workletNode);
    } catch {
      const processor = audioCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      fallbackProcRef.current = processor;
      fallbackGainRef.current = silentGain;

      let outBuffer: number[] = [];
      let holdFrames = 0;

      processor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
        const rms = Math.sqrt(sumSq / input.length);

        const base = GATE_THRESHOLDS[gateLevelRef.current];
        const thresh = wakeActiveRef.current ? base * 0.45 : base;
        if (rms >= thresh) holdFrames = 14;
        else if (holdFrames > 0) holdFrames--;

        const active = holdFrames > 0;
        setMicLevel(Math.min(100, Math.round(rms * 650)));
        setIsNearFieldOpen(active);

        const gain = active ? 1.0 : wakeActiveRef.current ? 0.08 : 0.0;
        const ratio = audioCtx.sampleRate / 16000;
        const outLen = Math.floor(input.length / ratio);

        for (let i = 0; i < outLen; i++) {
          if (gain === 0.0) {
            outBuffer.push(0);
            continue;
          }
          const start = Math.floor(i * ratio);
          const end = Math.min(input.length, Math.floor((i + 1) * ratio));
          let acc = 0;
          let count = 0;
          for (let j = start; j < end; j++) {
            acc += input[j];
            count++;
          }
          const avg = (count > 0 ? acc / count : 0) * gain;
          const clamped = Math.max(-1, Math.min(1, avg));
          outBuffer.push(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
        }

        while (outBuffer.length >= 640) {
          const chunk = new Int16Array(outBuffer.splice(0, 640));
          sendPcmBuffer(chunk.buffer);
        }
      };

      lowPass.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);
    }
  }, []);

  const announceToolDelay = useCallback(
    (toolName: string, operation: string | undefined, lang: OutputLanguage) => {
      // Speak at most ONCE per user turn so chained tool calls never repeat the filler
      if (turnAckSpokenRef.current) return;
      turnAckSpokenRef.current = true;

      if (activeSourcesRef.current.length > 0) return;
      if (typeof window === "undefined" || !("speechSynthesis" in window))
        return;

      const key =
        toolName === "executeValidatedPlan" && operation
          ? operation.toUpperCase()
          : toolName;

      const messages: Record<OutputLanguage, Record<string, string>> = {
        marathi: {
          inspectSystemRegistry: "एक सेकंद, सिस्टम स्ट्रक्चर तपासत आहे...",
          queryBusinessDatabase: "एक सेकंद, माहिती तपासत आहे...",
          RECORD_ORDER: "ऑर्डर नोंदवत आहे...",
          UPDATE_LEDGER: "खाते अपडेट करत आहे...",
          RESTOCK_BILL: "बिल स्कॅन करून स्टॉक अपडेट करत आहे...",
          UPSERT_STOCK: "स्टॉक अपडेट करत आहे...",
          SEND_UPI_REMINDER: "व्हाट्सअॅपवर पेमेंट लिंक पाठवत आहे...",
          MORNING_BRIEFING: "सकाळचा रिपोर्ट तयार करत आहे...",
          LOG_CUSTOM_RECORD: "नोंद सेव्ह करत आहे...",
        },
        hindi: {
          inspectSystemRegistry: "एक सेकंड, सिस्टम चेक कर रही हूँ...",
          queryBusinessDatabase: "एक सेकंड, डेटाबेस में देख रही हूँ...",
          RECORD_ORDER: "ऑर्डर लिख रही हूँ...",
          UPDATE_LEDGER: "खाता अपडेट कर रही हूँ...",
          RESTOCK_BILL: "स्टॉक अपडेट कर रही हूँ...",
          UPSERT_STOCK: "स्टॉक अपडेट कर रही हूँ...",
          SEND_UPI_REMINDER: "व्हाट्सएप पर लिंक भेज रही हूँ...",
          MORNING_BRIEFING: "सुबह की रिपोर्ट निकाल रही हूँ...",
          LOG_CUSTOM_RECORD: "रिकॉर्ड सेव कर रही हूँ...",
        },
        english: {
          inspectSystemRegistry: "One second, checking system registry...",
          queryBusinessDatabase: "One second, checking the database...",
          RECORD_ORDER: "Recording your order...",
          UPDATE_LEDGER: "Updating the ledger...",
          RESTOCK_BILL: "Updating stock from bill...",
          UPSERT_STOCK: "Updating inventory...",
          SEND_UPI_REMINDER: "Sending payment reminder...",
          MORNING_BRIEFING: "Preparing morning briefing...",
          LOG_CUSTOM_RECORD: "Saving custom log...",
        },
      };

      const phrase =
        messages[lang]?.[key] ||
        (lang === "marathi"
          ? "एक सेकंद, तपासत आहे..."
          : lang === "hindi"
            ? "एक सेकंड, देख रही हूँ..."
            : "One moment, checking...");

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(phrase);
        utterance.lang =
          lang === "marathi" ? "mr-IN" : lang === "hindi" ? "hi-IN" : "en-IN";
        utterance.rate = 1.08;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore if browser blocks background TTS
      }
    },
    [],
  );

  const handleToolCalls = useCallback(
    async (ws: WebSocket, functionCalls: any[]) => {
      const functionResponses = [];
      let didMutateData = false;

      // Block accidental tool calls if Vani was never woken up from Standby
      if (!wakeActiveRef.current) {
        for (const call of functionCalls) {
          functionResponses.push({
            id: call.id,
            name: call.name,
            response: {
              result: {
                status: "ignored",
                reason:
                  'System is in Standby. Wait for user to say "Hey Vani".',
              },
            },
          });
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
        }
        return;
      }

      for (const call of functionCalls) {
        const logId = call.id || `${call.name}-${Date.now()}`;
        const rawArgs = call.args || {};
        const timestamp = new Date().toLocaleTimeString("en-IN", {
          hour12: true,
        });

        setStatusText(
          `⚙️ Running ${call.name}${rawArgs.operation ? ` (${rawArgs.operation})` : ""}...`,
        );
        announceToolDelay(call.name, rawArgs.operation, outputLanguage);
        setToolLogs((prev) => [
          { id: logId, name: call.name, args: rawArgs, timestamp },
          ...prev,
        ]);

        try {
          let result: any;

          if (call.name === "inspectSystemRegistry") {
            const regRes = await fetch(`${backendUrl}/agent/registry`);
            if (!regRes.ok) {
              throw new Error(`Registry fetch failed (${regRes.status})`);
            }
            result = await regRes.json();
          } else if (call.name === "queryBusinessDatabase") {
            const dashRes = await fetch(`${backendUrl}/dashboard`);
            if (!dashRes.ok) {
              throw new Error(`Dashboard fetch failed (${dashRes.status})`);
            }
            const fullDb = await dashRes.json();
            const section = String(rawArgs.section || "ALL").toUpperCase();

            if (section === "INVENTORY") {
              result = { inventory: fullDb.inventory ?? [] };
            } else if (section === "ORDERS") {
              result = { orders: fullDb.orders ?? [], kpis: fullDb.kpis ?? {} };
            } else if (section === "KHATA") {
              result = {
                customers: fullDb.customers ?? [],
                transactions: fullDb.transactions ?? [],
              };
            } else if (section === "DAILY_SUMMARIES") {
              result = { dailySummaries: fullDb.dailySummaries ?? [] };
            } else if (section === "REMINDERS") {
              result = { reminders: fullDb.reminders ?? [] };
            } else if (section === "UNIVERSAL_RECORDS") {
              result = { universalRecords: fullDb.universalRecords ?? [] };
            } else {
              result = fullDb;
            }
          } else if (call.name === "executeValidatedPlan") {
            const plan = {
              operation: rawArgs.operation,
              reasoning: rawArgs.reasoning || "",
              payload: {
                ...(rawArgs.payload || {}),
                targetOwnerPhone: ownerPhone,
              },
            };

            const res = await fetch(`${backendUrl}/agent/execute-plan`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(plan),
            });
            result = await res.json();
            if (result?.status === "success" || result?.status === "sent") {
              didMutateData = true;
            }
          } else {
            const res = await fetch(`${backendUrl}/agent/tool-call`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: call.name,
                args: { ...rawArgs, targetOwnerPhone: ownerPhone },
              }),
            });
            result = await res.json();
            didMutateData = true;
          }

          setToolLogs((prev) =>
            prev.map((item) =>
              item.id === logId ? { ...item, result } : item,
            ),
          );

          functionResponses.push({
            id: call.id,
            name: call.name,
            response: { result },
          });
        } catch (err: any) {
          const errResult = {
            status: "error",
            retryable: false,
            message: err?.message || "Backend call failed",
          };
          setToolLogs((prev) =>
            prev.map((item) =>
              item.id === logId ? { ...item, result: errResult } : item,
            ),
          );
          functionResponses.push({
            id: call.id,
            name: call.name,
            response: { result: errResult },
          });
        }
      }

      if (didMutateData) {
        onDataMutated();
      }

      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
      }
    },
    [backendUrl, ownerPhone, onDataMutated, announceToolDelay, outputLanguage],
  );

  const connect = useCallback(async () => {
    if (
      wsRef.current &&
      (wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    setErrorMsg(null);

    if (!apiKey) {
      setErrorMsg("VITE_GEMINI_API_KEY is missing in environment variables.");
      return;
    }

    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!outputCtxRef.current || outputCtxRef.current.state === "closed") {
      outputCtxRef.current = new AudioCtx({ sampleRate: 24000 });
    }
    if (outputCtxRef.current.state === "suspended") {
      await outputCtxRef.current.resume().catch(() => {});
    }

    setIsConnecting(true);
    setStatusText("Connecting to Gemini 3.8 Live...");
    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${apiKey}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    let micFailed = false;
    const micPromise = setupMicStream(ws).catch((micErr: any) => {
      micFailed = true;
      setErrorMsg("Microphone error: " + (micErr?.message || String(micErr)));
    });

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          setup: {
            model: GEMINI_MODEL,
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: "Aoede" },
                },
              },
            },
            realtimeInputConfig: {
              automaticActivityDetection: {
                disabled: false,
                startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
                endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
                prefixPaddingMs: 350,
                silenceDurationMs: 1600,
              },
              activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: buildSystemPrompt(outputLanguage) }],
            },
            tools: VANIKHATA_TOOLS,
          },
        }),
      );
      setStatusText("Connected — Initializing voice...");
    };

    ws.onmessage = async (event) => {
      try {
        const raw =
          event.data instanceof Blob ? await event.data.text() : event.data;
        const msg = JSON.parse(raw);

        if (msg.setupComplete !== undefined) {
          await micPromise;
          if (micFailed) {
            disconnect();
            return;
          }
          sessionReadyRef.current = true;
          setIsConnecting(false);
          setIsConnected(true);
          // Start strictly in Standby so background chatter never triggers Vani until "Hey Vani" is spoken
          enterStandbyMode();

          if (pendingTextRef.current) {
            const queued = pendingTextRef.current;
            pendingTextRef.current = null;
            activateWakeBuffer(10000);
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [{ role: "user", parts: [{ text: queued }] }],
                  turnComplete: true,
                },
              }),
            );
          }
          return;
        }

        const sc = msg.serverContent;
        if (sc) {
          if (sc.interrupted) {
            stopPlayback();
            turnAckSpokenRef.current = false;
            if (wakeActiveRef.current) {
              activateWakeBuffer(8000);
              setStatusText("🎙️ Hearing you...");
            }
          }

          if (sc.inputTranscription?.text) {
            const spoken = sc.inputTranscription.text;
            setLiveTranscript(spoken);

            // 1. Check if user explicitly asked Vani to go back to Standby ("Thank you Vani", "Bye Vani", "Standby", etc.)
            if (STANDBY_REGEX.test(spoken)) {
              standbyRequestedRef.current = true;
              enterStandbyMode();
              setStatusText('Standby — Say "Hey Vani" to activate');
              return;
            }

            // 2. Wake Vani ONLY when "Hey Vani" / "Vani" is spoken (or refresh buffer if already active)
            if (WAKE_REGEX.test(spoken)) {
              standbyRequestedRef.current = false;
              turnAckSpokenRef.current = false;
              activateWakeBuffer(8000);
              setStatusText(
                '🎙️ "Hey Vani" Active — Listening (say "Bye Vani" for Standby)...',
              );
            } else if (wakeActiveRef.current) {
              turnAckSpokenRef.current = false;
              activateWakeBuffer(8000);
            }
          }

          if (sc.outputTranscription?.text) {
            setAssistantTranscript(
              (prev) => prev + sc.outputTranscription.text,
            );
          }

          if (sc.turnComplete && activeSourcesRef.current.length === 0) {
            setIsSpeaking(false);
            turnAckSpokenRef.current = false;
            if (standbyRequestedRef.current) {
              standbyRequestedRef.current = false;
              enterStandbyMode();
            } else if (wakeActiveRef.current) {
              setStatusText('🎙️ "Hey Vani" Active — Speak your command...');
            } else {
              setStatusText('Standby — Say "Hey Vani" to activate');
            }
          }

          const parts = sc.modelTurn?.parts;
          if (Array.isArray(parts)) {
            for (const part of parts) {
              if (part.inlineData?.data) {
                await playPcmChunk(part.inlineData.data);
              }
            }
          }
        }

        if (msg.toolCall?.functionCalls?.length) {
          setAssistantTranscript("");
          await handleToolCalls(ws, msg.toolCall.functionCalls);
        }
      } catch (err) {
        console.error("WS message parse error:", err);
      }
    };

    ws.onerror = () => {
      setIsConnecting(false);
      setErrorMsg(
        "WebSocket connection error. Verify API key & Gemini 3.8 Live access.",
      );
    };

    ws.onclose = (ev) => {
      cleanupAudio();
      setIsConnecting(false);
      setIsConnected(false);
      setStatusText("Mic Off — Tap Start Voice");
      if (ev.code !== 1000) {
        setErrorMsg(
          `Voice session closed (Code ${ev.code}${ev.reason ? `: ${ev.reason}` : ""})`,
        );
      }
    };
  }, [
    apiKey,
    outputLanguage,
    setupMicStream,
    disconnect,
    playPcmChunk,
    stopPlayback,
    handleToolCalls,
    cleanupAudio,
    activateWakeBuffer,
    enterStandbyMode,
  ]);

  const sendTextCommand = useCallback(
    (text: string) => {
      setAssistantTranscript("");
      standbyRequestedRef.current = false;
      turnAckSpokenRef.current = false;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        stopPlayback();
        activateWakeBuffer(10000);
        setStatusText("⚡ Processing command...");
        wsRef.current.send(
          JSON.stringify({
            clientContent: {
              turns: [{ role: "user", parts: [{ text }] }],
              turnComplete: true,
            },
          }),
        );
        return;
      }
      pendingTextRef.current = text;
      connect();
    },
    [connect, stopPlayback, activateWakeBuffer],
  );

  const sendImageFrame = useCallback(
    async (base64Jpeg: string, prompt: string) => {
      setAssistantTranscript('');
      standbyRequestedRef.current = false;
      turnAckSpokenRef.current = false;

      // Auto-connect if voice session is currently off
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        pendingTextRef.current = null;
        await connect();
        // Wait up to 3s for sessionReadyRef
        for (let i = 0; i < 30 && !sessionReadyRef.current; i++) {
          await new Promise((r) => setTimeout(r, 100));
        }
      }

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setErrorMsg('Could not connect to Gemini Live for bill scan.');
        return;
      }

      stopPlayback();
      activateWakeBuffer(20000);
      setStatusText('📸 Scanning supplier bill...');

      // 1. Send image frame via realtimeInput.video (Gemini 3.8 Live standard)
      wsRef.current.send(
        JSON.stringify({
          realtimeInput: {
            video: {
              mimeType: 'image/jpeg',
              data: base64Jpeg,
            },
          },
        }),
      );

      // 2. Send instruction turn to extract items and execute RESTOCK_BILL
      wsRef.current.send(
        JSON.stringify({
          clientContent: {
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text:
                      prompt ||
                      'Read all grocery items, quantities, units, and purchase prices from this supplier bill image, then call executeValidatedPlan with operation="RESTOCK_BILL" and payload={supplierName, items:[{itemName, quantity, unit, purchasePricePerUnit}]}.',
                  },
                ],
              },
            ],
            turnComplete: true,
          },
        }),
      );
    },
    [connect, stopPlayback, activateWakeBuffer],
  );

  return {
    isConnected,
    isConnecting,
    isSpeaking,
    isNearFieldOpen,
    isWakeActive,
    micLevel,
    noiseGate,
    setNoiseGate,
    liveTranscript,
    assistantTranscript,
    statusText,
    errorMsg,
    toolLogs,
    connect,
    disconnect,
    sendTextCommand,
    sendImageFrame,
  };
}
