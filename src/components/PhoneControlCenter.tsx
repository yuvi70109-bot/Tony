import React, { useState } from 'react';
import {
  BatteryCharging,
  BatteryMedium,
  BellOff,
  Bluetooth,
  BookOpenCheck,
  Camera,
  Clock,
  Flashlight,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  Mic,
  Moon,
  Pause,
  Phone,
  Play,
  Radio,
  Share2,
  Smartphone,
  Sun,
  Trash2,
  Vibrate,
  Wifi,
} from 'lucide-react';
import type { WakeStatus } from '../hooks/useWakeWord';
import type {
  ActiveTimer,
  CameraVisionMode,
  DeviceHardwareInfo,
  PhoneSettingsState,
} from '../types/stock';

interface PhoneControlCenterProps {
  settings: PhoneSettingsState;
  hardware: DeviceHardwareInfo;
  timers: ActiveTimer[];
  onToggleSetting: (key: keyof Omit<PhoneSettingsState, 'brightness'>) => void;
  onSetBrightness: (level: number) => void;
  onTriggerVibration: (pattern?: 'short' | 'double' | 'alert') => void;
  onAddTimer: (label: string, minutes: number) => void;
  onToggleTimer: (id: string) => void;
  onRemoveTimer: (id: string) => void;
  onRequestLocation: () => void;
  onRequestMic: () => void;
  onOpenCameraMode: (mode: CameraVisionMode) => void;
  onNotify: (msg: string) => void;
  wakeWordEnabled: boolean;
  wakeStatus: WakeStatus;
  keepAliveActive: boolean;
  onToggleWakeWord: () => void;
  onEnterLockStandby: () => void;
  compact?: boolean;
}

export function PhoneControlCenter({
  settings,
  hardware,
  timers,
  onToggleSetting,
  onSetBrightness,
  onTriggerVibration,
  onAddTimer,
  onToggleTimer,
  onRemoveTimer,
  onRequestLocation,
  onRequestMic,
  onOpenCameraMode,
  onNotify,
  wakeWordEnabled,
  wakeStatus,
  keepAliveActive,
  onToggleWakeWord,
  onEnterLockStandby,
  compact = false,
}: PhoneControlCenterProps) {
  const [timerLabel, setTimerLabel] = useState('Study Focus');
  const [timerMinutes, setTimerMinutes] = useState('15');
  const [dialNumber, setDialNumber] = useState('');

  const formatCountdown = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const quickTiles: Array<{
    key: keyof Omit<PhoneSettingsState, 'brightness'>;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'wifi', label: 'Wi-Fi', icon: Wifi },
    { key: 'bluetooth', label: 'Bluetooth', icon: Bluetooth },
    { key: 'flashlight', label: 'Flashlight', icon: Flashlight },
    { key: 'dnd', label: 'Silent / DND', icon: BellOff },
    { key: 'darkMode', label: 'Dark Theme', icon: Moon },
    { key: 'wakeLock', label: 'Keep Awake', icon: Smartphone },
    { key: 'focusMode', label: 'Study Focus', icon: BookOpenCheck },
  ];

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Tony — Redmi Note 14 AI Assistant',
          text: 'Using Tony on Redmi Note 14 for voice chat, camera vision, and study help.',
          url: window.location.href,
        });
      } catch {
        // User dismissed share sheet
      }
    } else {
      await navigator.clipboard?.writeText(window.location.href).catch(() => {});
      onNotify('App link copied to clipboard.');
    }
  };

  const permLabel = (state: string) => {
    if (state === 'granted') return 'Allowed';
    if (state === 'denied') return 'Blocked';
    if (state === 'unsupported') return 'Unavailable';
    return 'Ask on Use';
  };

  return (
    <div
      className={
        compact
          ? 'h-full overflow-y-auto p-4 space-y-5'
          : 'h-full overflow-y-auto px-4 sm:px-6 py-5'
      }
    >
      <div className={compact ? 'space-y-5' : 'max-w-3xl mx-auto space-y-6'}>
        {/* Device Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              className={`font-display font-bold text-slate-900 dark:text-white ${
                compact ? 'text-base' : 'text-xl'
              }`}
            >
              Redmi Note 14 Access
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              HyperOS Controls ·{' '}
              {hardware.batteryLevel !== null
                ? `Battery ${hardware.batteryLevel}%${hardware.batteryCharging ? ' (Charging)' : ''}`
                : 'Battery ready'}{' '}
              · {hardware.online ? hardware.networkType : 'Offline'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 font-mono text-xs tabular-nums shrink-0">
            {hardware.batteryCharging ? (
              <BatteryCharging className="w-4 h-4 text-[#FF6900]" />
            ) : (
              <BatteryMedium className="w-4 h-4 text-slate-500" />
            )}
            <span>{hardware.batteryLevel ?? 86}%</span>
          </div>
        </div>

        {/* Always-On Voice Wake ("Hey Tony") & AMOLED Lock Standby */}
        <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Radio className="w-4 h-4 text-[#FF6900] shrink-0" />
                <span>Hands-Free &ldquo;Hey Tony&rdquo; Wake</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {wakeStatus === 'listening'
                  ? `Listening · ${keepAliveActive ? 'Lock-screen keep-alive active' : 'Wake Lock active'}`
                  : wakeStatus === 'paused'
                    ? 'Paused while call mic is active'
                    : wakeStatus === 'unsupported'
                      ? 'Browser speech recognition unavailable'
                      : 'Say "Hey Tony" to wake hands-free'}
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleWakeWord}
              aria-pressed={wakeWordEnabled}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                wakeWordEnabled
                  ? 'bg-[#FF6900] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {wakeWordEnabled ? 'Active' : 'Enable'}
            </button>
          </div>

          <button
            type="button"
            onClick={onEnterLockStandby}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-medium inline-flex items-center justify-center gap-2 transition-opacity"
          >
            <Lock className="w-3.5 h-3.5" />
            AMOLED Lock Screen Standby
          </button>

          {!compact && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Redmi Note 14 AMOLED Lock Standby keeps your screen black to save
              battery while keeping Screen Wake Lock, Media Session controls,
              and &ldquo;Hey Tony&rdquo; listening active without letting
              Android sleep the browser mic.
            </p>
          )}
        </div>

        {/* HyperOS Quick Control Tiles */}
        <div className="space-y-3">
          <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Quick Controls
          </h3>
          <div
            className={`grid gap-2.5 ${
              compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
            }`}
          >
            {quickTiles.map((tile) => {
              const Icon = tile.icon;
              const active = settings[tile.key];
              return (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => onToggleSetting(tile.key)}
                  aria-pressed={active}
                  className={`min-h-[58px] p-3 rounded-2xl border text-left flex flex-col justify-between transition-colors ${
                    active
                      ? 'bg-[#FF6900] border-[#FF6900] text-white'
                      : 'bg-white dark:bg-[#131926] border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-[11px] font-medium opacity-90">
                      {active ? 'On' : 'Off'}
                    </span>
                  </div>
                  <span className="text-xs font-medium mt-2 truncate">
                    {tile.label}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => {
                onTriggerVibration('double');
                onNotify(
                  hardware.vibrationSupported
                    ? 'Redmi haptic vibration triggered'
                    : 'Haptic feedback sent (vibration hardware is mobile-only)'
                );
              }}
              className="min-h-[58px] p-3 rounded-2xl border bg-white dark:bg-[#131926] border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-[#FF6900]/60 text-left flex flex-col justify-between transition-colors"
            >
              <div className="flex items-center justify-between w-full">
                <Vibrate className="w-4 h-4 text-[#FF6900] shrink-0" />
                <span className="text-[11px] text-slate-400">Pulse</span>
              </div>
              <span className="text-xs font-medium mt-2 truncate">
                Haptic Buzz
              </span>
            </button>
          </div>
        </div>

        {/* Display Brightness Slider */}
        <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
              <Sun className="w-4 h-4 text-[#FF6900]" />
              Screen Brightness
            </span>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {settings.brightness}%
            </span>
          </div>
          <input
            type="range"
            min={25}
            max={100}
            value={settings.brightness}
            onChange={(e) => onSetBrightness(Number(e.target.value))}
            aria-label="Screen brightness"
            className="w-full accent-[#FF6900] cursor-pointer"
          />
        </div>

        {/* Hardware Permissions Panel */}
        <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <Camera className="w-4 h-4 text-[#FF6900] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-white">
                  Camera Access
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {permLabel(hardware.cameraPermission)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenCameraMode('identify')}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              Open Camera
            </button>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <Mic className="w-4 h-4 text-[#FF6900] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-white">
                  Microphone Access
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {permLabel(hardware.micPermission)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onRequestMic}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              Verify Mic
            </button>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <MapPin className="w-4 h-4 text-[#FF6900] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-900 dark:text-white">
                  GPS Location
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                  {hardware.locationCoords
                    ? `${hardware.locationCoords.lat}, ${hardware.locationCoords.lng}`
                    : permLabel(hardware.locationPermission)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onRequestLocation}
              className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap shrink-0"
            >
              Allow GPS
            </button>
          </div>
        </div>

        {/* Timers & Study Alarms */}
        <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#FF6900]" />
              Timers & Study Alarms
            </span>
            <div className="flex items-center gap-1">
              {[5, 15, 25].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onAddTimer(`${m}m Focus`, m)}
                  className="px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-[#FF6900] hover:text-white text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300 transition-colors"
                >
                  +{m}m
                </button>
              ))}
            </div>
          </div>

          {!compact && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const mins = Number(timerMinutes);
                if (!mins || mins <= 0) return;
                onAddTimer(timerLabel, mins);
              }}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2"
            >
              <input
                type="text"
                value={timerLabel}
                onChange={(e) => setTimerLabel(e.target.value)}
                placeholder="Timer label"
                className="flex-1 min-w-[140px] min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
              />
              <input
                type="number"
                min={1}
                max={180}
                value={timerMinutes}
                onChange={(e) => setTimerMinutes(e.target.value)}
                aria-label="Timer minutes"
                className="w-20 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
              />
              <button
                type="submit"
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium whitespace-nowrap shrink-0"
              >
                Start
              </button>
            </form>
          )}

          {timers.length === 0 ? (
            <p className="text-xs text-slate-400">
              No active timers. Tap +5m or ask Tony by voice.
            </p>
          ) : (
            <div className="space-y-2">
              {timers.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-900 dark:text-white truncate">
                      {t.label}
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums text-[#FF6900]">
                      {t.completed ? 'Done' : formatCountdown(t.remainingSeconds)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!t.completed && (
                      <button
                        type="button"
                        onClick={() => onToggleTimer(t.id)}
                        aria-label={t.running ? 'Pause timer' : 'Resume timer'}
                        className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800"
                      >
                        {t.running ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveTimer(t.id)}
                      aria-label="Delete timer"
                      className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Direct Phone Actions (Dialer, SMS, Mail, Native Share) */}
        {!compact && (
          <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Redmi Note 14 Direct Intents
            </h3>

            <div className="flex items-center gap-2">
              <input
                type="tel"
                value={dialNumber}
                onChange={(e) => setDialNumber(e.target.value)}
                placeholder="Enter phone number for dialer or SMS"
                className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
              />
              <a
                href={dialNumber.trim() ? `tel:${dialNumber.trim()}` : 'tel:'}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Phone className="w-3.5 h-3.5" />
                Call
              </a>
              <a
                href={dialNumber.trim() ? `sms:${dialNumber.trim()}` : 'sms:'}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                SMS
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href="mailto:"
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5 text-[#FF6900]" />
                Compose Email
              </a>
              <button
                type="button"
                onClick={handleNativeShare}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5 text-[#FF6900]" />
                Share Tony
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
