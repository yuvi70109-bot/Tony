import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  BatteryMedium,
  Loader2,
  LockOpen,
  Mic,
  PhoneCall,
} from 'lucide-react';
import type { WakeStatus } from '../hooks/useWakeWord';

interface LockScreenStandbyProps {
  wakeStatus: WakeStatus;
  lastHeard: string;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  activeResponse: string;
  isAnswering: boolean;
  onUnlock: () => void;
  onStartCallNow: () => void;
}

export function LockScreenStandby({
  wakeStatus,
  lastHeard,
  batteryLevel,
  batteryCharging,
  activeResponse,
  isAnswering,
  onUnlock,
  onStartCallNow,
}: LockScreenStandbyProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const hours = now.getHours().toString().padStart(2, '0');
  const minutes = now.getMinutes().toString().padStart(2, '0');
  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Redmi Note 14 Always-On Lock Screen Standby"
      className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between px-6 py-10 select-none"
    >
      {/* Top Status Strip */}
      <div className="flex items-center justify-between text-xs text-slate-400 max-w-md w-full mx-auto">
        <span>Redmi Note 14 · AMOLED Standby</span>
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          {batteryCharging ? (
            <BatteryCharging className="w-4 h-4 text-[#FF6900]" />
          ) : (
            <BatteryMedium className="w-4 h-4 text-slate-400" />
          )}
          {batteryLevel ?? 86}%
        </span>
      </div>

      {/* Center Minimal HyperOS Always-On Clock & Voice Wake Display */}
      <div className="max-w-md w-full mx-auto flex flex-col items-center text-center space-y-6">
        <div className="space-y-1">
          <div className="font-display text-7xl sm:text-8xl font-semibold tracking-tight tabular-nums leading-none text-white">
            {hours}:{minutes}
          </div>
          <div className="text-sm text-slate-400">{dateLabel}</div>
        </div>

        {/* Always-On Wake Word Status */}
        <div className="w-full rounded-3xl bg-white/[0.05] border border-white/10 p-5 space-y-3">
          <div className="flex items-center justify-center gap-2 text-xs font-medium text-[#FF6900]">
            {isAnswering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Tony is responding...</span>
              </>
            ) : wakeStatus === 'listening' ? (
              <>
                <Mic className="w-4 h-4" />
                <span>Listening for &ldquo;Hey Tony&rdquo;</span>
              </>
            ) : (
              <span>Standby Active · Tap below to talk</span>
            )}
          </div>

          {activeResponse ? (
            <p className="text-sm text-slate-100 leading-relaxed max-h-40 overflow-y-auto">
              {activeResponse}
            </p>
          ) : lastHeard ? (
            <p className="text-xs text-slate-400 truncate">
              Heard: &ldquo;{lastHeard}&rdquo;
            </p>
          ) : (
            <p className="text-xs text-slate-400 leading-relaxed">
              Boliye &ldquo;Hey Tony&rdquo; call start karne ke liye, ya &ldquo;Hey
              Tony, aaj ka weather / 5 min timer lagao&rdquo; seedha lock
              screen se.
            </p>
          )}
        </div>
      </div>

      {/* Bottom Ergonomic Thumb Controls */}
      <div className="max-w-md w-full mx-auto flex items-center justify-center gap-3 pb-safe">
        <button
          type="button"
          onClick={onStartCallNow}
          className="min-h-[48px] px-5 py-3 rounded-2xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <PhoneCall className="w-4 h-4" />
          Wake & Call
        </button>

        <button
          type="button"
          onClick={onUnlock}
          className="min-h-[48px] px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <LockOpen className="w-4 h-4" />
          Unlock Screen
        </button>
      </div>
    </div>
  );
}
