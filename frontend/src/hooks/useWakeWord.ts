import { useEffect, useRef, useState } from 'react';

// Covers common Indian-English ASR transcriptions of "Hey Vani" / "Vani":
// "vani", "vaani", "wani", "warni", "varni", "veni", "bani", "bunny", "funny", "honey", "hey van"
const WAKE_RE = /\b(?:[vwbfh][aeou]+r?n[iy]+|bunny|funny|honey|hey\s+van)\b/;
const WAKE_INDIC = /वाणी|वानी/;
const FATAL_ERRORS = ['not-allowed', 'service-not-allowed', 'audio-capture'];
const RETRY_AFTER_TRIGGER_MS = 5000;

export function useWakeWord(
  enabled: boolean,
  isLiveActive: boolean,
  onWakeTriggered: () => void
) {
  const [wakeStatus, setWakeStatus] = useState<'idle' | 'listening' | 'unsupported' | 'blocked'>('idle');
  const [retryTick, setRetryTick] = useState(0);
  const recognitionRef = useRef<any>(null);
  const triggerLockRef = useRef<boolean>(false);

  const callbackRef = useRef(onWakeTriggered);
  callbackRef.current = onWakeTriggered;
  const liveRef = useRef(isLiveActive);
  liveRef.current = isLiveActive;

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setWakeStatus('unsupported');
      return;
    }

    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const stopCurrent = () => {
      const rec = recognitionRef.current;
      if (rec) {
        try {
          rec.onstart = null;
          rec.onend = null;
          rec.onerror = null;
          rec.onresult = null;
          rec.stop();
          // Calling abort() on iOS WebKit causes a sticky audio-session lock
          if (!isIOS) {
            rec.abort();
          }
        } catch {
          // Already stopped
        }
        recognitionRef.current = null;
      }
    };

    if (!enabled || isLiveActive) {
      stopCurrent();
      setWakeStatus('idle');
      return;
    }

    let cancelled = false;
    let fails = 0;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let handoffTimer: ReturnType<typeof setTimeout> | null = null;
    triggerLockRef.current = false;

    const scheduleStart = (delay: number) => {
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (!cancelled && !triggerLockRef.current) startListener();
      }, delay);
    };

    const startListener = () => {
      if (cancelled) return;
      const recognition = new SpeechRecognition();
      // Mobile browsers drop sessions early when continuous = true
      recognition.continuous = !isMobile;
      recognition.interimResults = true;
      recognition.maxAlternatives = 5;
      recognition.lang = 'en-IN';
      recognitionRef.current = recognition;

      recognition.onstart = () => {
        if (!cancelled) setWakeStatus('listening');
      };

      recognition.onresult = (event: any) => {
        fails = 0;
        if (triggerLockRef.current) return;

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          for (let alt = 0; alt < result.length; alt++) {
            const transcript = String(result[alt]?.transcript || '').toLowerCase().trim();
            if (WAKE_RE.test(transcript) || WAKE_INDIC.test(transcript)) {
              triggerLockRef.current = true;
              stopCurrent();
              setWakeStatus('idle');

              // Allow OS audio HAL to release exclusive SpeechRecognition mic lock before getUserMedia
              const handoffDelay = isIOS ? 650 : isMobile ? 450 : 120;
              handoffTimer = setTimeout(() => {
                handoffTimer = null;
                if (!cancelled) callbackRef.current();
              }, handoffDelay);

              retryTimer = setTimeout(() => {
                retryTimer = null;
                if (!cancelled && !liveRef.current) setRetryTick((t) => t + 1);
              }, RETRY_AFTER_TRIGGER_MS);
              return;
            }
          }
        }
      };

      recognition.onerror = (e: any) => {
        if (cancelled) return;
        const code = e?.error;
        if (FATAL_ERRORS.includes(code)) {
          cancelled = true;
          stopCurrent();
          setWakeStatus('blocked');
          return;
        }
        // Do not flash 'idle' on routine 'no-speech' timeouts
        if (code !== 'no-speech' && code !== 'aborted') {
          fails++;
          setWakeStatus('idle');
        }
      };

      recognition.onend = () => {
        if (cancelled || triggerLockRef.current) return;
        const baseDelay = isIOS ? 350 : 120;
        const delay = fails > 0 ? Math.min(350 * 2 ** fails, 8000) : baseDelay;
        scheduleStart(delay);
      };

      try {
        recognition.start();
      } catch {
        scheduleStart(isIOS ? 400 : 200);
      }
    };

    // Wait for Live Voice teardown before reclaiming mic on mobile
    scheduleStart(isMobile ? 600 : 200);

    return () => {
      cancelled = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (handoffTimer) clearTimeout(handoffTimer);
      stopCurrent();
      setWakeStatus('idle');
    };
  }, [enabled, isLiveActive, retryTick]);

  return { wakeStatus };
}