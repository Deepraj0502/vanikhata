import React from 'react';
import { Mic, MicOff, Volume2, ShieldCheck, Radio, Sparkles, X } from 'lucide-react';
import type { NoiseGateLevel } from '../hooks/useGeminiLive';

interface HardwareSimulatorProps {
  isOpen: boolean;
  onClose: () => void;
  isConnected: boolean;
  isConnecting: boolean;
  isSpeaking: boolean;
  isNearFieldOpen: boolean;
  micLevel: number;
  noiseGate: NoiseGateLevel;
  onNoiseGateChange: (level: NoiseGateLevel) => void;
  liveTranscript: string;
  assistantTranscript: string;
  statusText: string;
  onToggleVoice: () => void;
  onTriggerDemoPhrase: (phrase: string) => void;
}

export const HardwareSimulatorModal: React.FC<HardwareSimulatorProps> = ({
  isOpen,
  onClose,
  isConnected,
  isConnecting,
  isSpeaking,
  isNearFieldOpen,
  micLevel,
  noiseGate,
  onNoiseGateChange,
  liveTranscript,
  assistantTranscript,
  statusText,
  onToggleVoice,
  onTriggerDemoPhrase,
}) => {
  if (!isOpen) return null;

  const wakeDetected = /vani/i.test(liveTranscript);

  const ringColor = !isConnected
    ? 'border-slate-700 shadow-none'
    : isSpeaking
    ? 'border-emerald-400 shadow-[0_0_45px_rgba(52,211,153,0.55)]'
    : wakeDetected || isNearFieldOpen
    ? 'border-cyan-400 shadow-[0_0_45px_rgba(34,211,238,0.55)]'
    : 'border-indigo-500/50 shadow-[0_0_25px_rgba(99,102,241,0.25)]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <div className="relative w-full max-w-lg rounded-3xl border border-slate-800 bg-[#080d1a] p-6 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-4">
          <div className="flex items-center gap-2.5">
            <Radio className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-semibold tracking-tight text-white">
                VaniBox Edge Hardware Simulation
              </h2>
              <p className="text-xs text-slate-400">
                Counter-top smart speaker mode • Syncs live to mobile & web ERP
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Smart Speaker Puck Visual */}
        <div className="my-7 flex flex-col items-center">
          <div
            className={`relative flex h-44 w-44 items-center justify-center rounded-full border-4 bg-gradient-to-b from-slate-900 to-[#05070f] transition-all duration-300 ${ringColor}`}
          >
            {/* Dynamic Acoustic Level Ring */}
            <div
              className="absolute inset-2 rounded-full border border-cyan-400/30 transition-transform duration-100"
              style={{ transform: `scale(${1 + Math.min(0.14, micLevel / 700)})` }}
            />

            <button
              onClick={onToggleVoice}
              disabled={isConnecting}
              className="z-10 flex flex-col items-center gap-1.5 text-center focus:outline-none"
            >
              {isSpeaking ? (
                <Volume2 className="h-10 w-10 animate-pulse text-emerald-400" />
              ) : isConnected ? (
                <Mic className={`h-10 w-10 ${isNearFieldOpen ? 'text-cyan-300' : 'text-indigo-400'}`} />
              ) : (
                <MicOff className="h-10 w-10 text-slate-500" />
              )}
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                {isConnecting ? 'Booting...' : isConnected ? 'VaniBox Active' : 'Tap to Power On'}
              </span>
            </button>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                isNearFieldOpen
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'bg-slate-800/80 text-slate-400 border border-slate-700/60'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {isNearFieldOpen ? 'Near-Field Gate: OPEN' : 'Crowd Noise Blocked'}
            </span>
            {wakeDetected && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-medium text-emerald-300 border border-emerald-500/30">
                <Sparkles className="h-3.5 w-3.5" />
                "Hey Vani" Detected
              </span>
            )}
          </div>

          <p className="mt-2.5 text-center text-xs text-slate-400">{statusText}</p>
        </div>

        {/* Live Acoustic Gate & Transcript Box */}
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-[#05070f] p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Acoustic Environment Preset</span>
            <div className="flex gap-1.5">
              {(['crowd', 'normal', 'quiet'] as NoiseGateLevel[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => onNoiseGateChange(mode)}
                  className={`rounded-lg px-2.5 py-1 capitalize font-medium transition ${
                    noiseGate === mode
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-slate-800/80 pt-3 text-xs">
            <div className="text-slate-500">Shopkeeper Speech (Live):</div>
            <div className="min-h-[20px] font-medium text-cyan-200">
              {liveTranscript || 'Waiting for "Hey Vani..."'}
            </div>
            {assistantTranscript && (
              <>
                <div className="pt-1 text-slate-500">Vani Response:</div>
                <div className="text-emerald-300">{assistantTranscript}</div>
              </>
            )}
          </div>
        </div>

        {/* One-Tap Judge Simulation Triggers */}
        <div className="mt-4">
          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Quick Judge Demo Prompts
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              'Hey Vani, Sunita ka 1.5 kg Toor Dal udhaar likh do',
              'Hey Vani, aaj ka total profit aur pending udhaar batao',
              'Hey Vani, kaun sa stock kam hai?',
            ].map((sample) => (
              <button
                key={sample}
                onClick={() => onTriggerDemoPhrase(sample)}
                className="rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-1.5 text-left text-xs text-slate-300 hover:border-cyan-500/40 hover:text-white transition"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};