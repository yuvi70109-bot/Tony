import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveTimer,
  AppSection,
  CameraVisionMode,
  DeviceAction,
  DeviceHardwareInfo,
  PermissionStatusState,
  PhoneSettingsState,
  StudyNote,
} from '../types/stock';
import { playTimerChime } from '../services/api';

const NOTES_STORAGE_KEY = 'stock_ai_notes_v1';
const SETTINGS_STORAGE_KEY = 'stock_ai_phone_settings_v1';

const DEFAULT_SETTINGS: PhoneSettingsState = {
  wifi: true,
  bluetooth: false,
  flashlight: false,
  dnd: false,
  darkMode: false,
  wakeLock: false,
  focusMode: false,
  brightness: 100,
};

const INITIAL_NOTES: StudyNote[] = [
  {
    id: 'welcome-note-1',
    title: 'Welcome to Tony Notes',
    subject: 'General',
    content:
      'Ask Tony by voice or chat to save revision points, formulas, or quick reminders straight to your Redmi Note 14 notebook.',
    createdAt: Date.now() - 3600_000,
  },
];

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorExtended extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
  connection?: {
    effectiveType?: string;
    addEventListener?: (event: string, cb: () => void) => void;
    removeEventListener?: (event: string, cb: () => void) => void;
  };
}

export interface UsePhoneAccessOptions {
  onNavigate: (section: AppSection) => void;
  onOpenCameraMode: (mode: CameraVisionMode) => void;
  onNotify: (message: string) => void;
}

export function usePhoneAccess({
  onNavigate,
  onOpenCameraMode,
  onNotify,
}: UsePhoneAccessOptions) {
  const [settings, setSettings] = useState<PhoneSettingsState>(() => {
    try {
      const saved = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
      }
    } catch {
      // Ignore storage issues
    }
    return DEFAULT_SETTINGS;
  });

  const [notes, setNotes] = useState<StudyNote[]>(() => {
    try {
      const saved = localStorage.getItem(NOTES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage issues
    }
    return INITIAL_NOTES;
  });

  const [timers, setTimers] = useState<ActiveTimer[]>([]);

  const [hardware, setHardware] = useState<DeviceHardwareInfo>({
    batteryLevel: null,
    batteryCharging: null,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    networkType: '4G / Wi-Fi',
    cameraPermission: 'prompt',
    micPermission: 'prompt',
    locationPermission: 'prompt',
    locationCoords: null,
    wakeLockSupported:
      typeof navigator !== 'undefined' && 'wakeLock' in navigator,
    vibrationSupported:
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  });

  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(
    null
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
  }, [settings]);

  // Persist notes
  useEffect(() => {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
    } catch {
      // Ignore storage error
    }
  }, [notes]);

  // Real Battery, Network, and Permissions monitoring
  useEffect(() => {
    const nav = navigator as NavigatorExtended;

    const updateOnline = () => {
      setHardware((prev) => ({
        ...prev,
        online: navigator.onLine,
        networkType:
          nav.connection?.effectiveType?.toUpperCase() ||
          (navigator.onLine ? 'Connected' : 'Offline'),
      }));
    };

    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);

    let batteryObj: BatteryManagerLike | null = null;
    const syncBattery = () => {
      if (!batteryObj) return;
      setHardware((prev) => ({
        ...prev,
        batteryLevel: Math.round(batteryObj!.level * 100),
        batteryCharging: batteryObj!.charging,
      }));
    };

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((b) => {
          batteryObj = b;
          syncBattery();
          b.addEventListener('levelchange', syncBattery);
          b.addEventListener('chargingchange', syncBattery);
        })
        .catch(() => {
          // Battery API unavailable
        });
    }

    const queryPerm = async (
      name: 'camera' | 'microphone' | 'geolocation'
    ): Promise<PermissionStatusState> => {
      try {
        if (!navigator.permissions?.query) return 'prompt';
        const status = await navigator.permissions.query({
          name: name as PermissionName,
        });
        return status.state as PermissionStatusState;
      } catch {
        return 'prompt';
      }
    };

    Promise.all([
      queryPerm('camera'),
      queryPerm('microphone'),
      queryPerm('geolocation'),
    ]).then(([cam, mic, loc]) => {
      setHardware((prev) => ({
        ...prev,
        cameraPermission: cam,
        micPermission: mic,
        locationPermission: loc,
      }));
    });

    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncBattery);
        batteryObj.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, []);

  // Screen Wake Lock real hardware management
  useEffect(() => {
    const nav = navigator as NavigatorExtended;
    if (settings.wakeLock && nav.wakeLock) {
      nav.wakeLock
        .request('screen')
        .then((sentinel) => {
          wakeLockSentinelRef.current = sentinel;
        })
        .catch(() => {
          // Wake lock denied or unsupported
        });
    } else if (!settings.wakeLock && wakeLockSentinelRef.current) {
      wakeLockSentinelRef.current.release().catch(() => {});
      wakeLockSentinelRef.current = null;
    }
  }, [settings.wakeLock]);

  // Countdown timers tick every second
  useEffect(() => {
    const hasRunning = timers.some((t) => t.running && !t.completed);
    if (!hasRunning) return;

    const id = window.setInterval(() => {
      setTimers((prev) =>
        prev.map((timer) => {
          if (!timer.running || timer.completed) return timer;
          const next = timer.remainingSeconds - 1;
          if (next <= 0) {
            playTimerChime();
            if (typeof navigator.vibrate === 'function') {
              navigator.vibrate([200, 120, 200, 120, 300]);
            }
            onNotify(`Timer finished: ${timer.label}`);
            return {
              ...timer,
              remainingSeconds: 0,
              running: false,
              completed: true,
            };
          }
          return { ...timer, remainingSeconds: next };
        })
      );
    }, 1000);

    return () => window.clearInterval(id);
  }, [timers, onNotify]);

  const triggerVibration = useCallback((pattern: 'short' | 'double' | 'alert' = 'short') => {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return false;
    }
    const map = {
      short: [45],
      double: [60, 70, 60],
      alert: [180, 90, 180, 90, 240],
    };
    return navigator.vibrate(map[pattern]);
  }, []);

  const toggleSetting = useCallback(
    (key: keyof Omit<PhoneSettingsState, 'brightness'>, forcedValue?: boolean) => {
      triggerVibration('short');
      setSettings((prev) => {
        const nextVal = forcedValue !== undefined ? forcedValue : !prev[key];
        return { ...prev, [key]: nextVal };
      });
    },
    [triggerVibration]
  );

  const setBrightness = useCallback((level: number) => {
    const clamped = Math.min(100, Math.max(25, Math.round(level)));
    setSettings((prev) => ({ ...prev, brightness: clamped }));
  }, []);

  const addTimer = useCallback(
    (label: string, minutes: number) => {
      const secs = Math.max(5, Math.round(minutes * 60));
      const newTimer: ActiveTimer = {
        id: `timer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: label.trim() || 'Study Timer',
        totalSeconds: secs,
        remainingSeconds: secs,
        running: true,
        completed: false,
      };
      triggerVibration('short');
      setTimers((prev) => [newTimer, ...prev]);
      onNotify(`Timer set: ${newTimer.label} (${minutes} min)`);
    },
    [triggerVibration, onNotify]
  );

  const toggleTimerRunning = useCallback((id: string) => {
    setTimers((prev) =>
      prev.map((t) =>
        t.id === id && !t.completed ? { ...t, running: !t.running } : t
      )
    );
  }, []);

  const removeTimer = useCallback((id: string) => {
    setTimers((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addNote = useCallback(
    (title: string, content: string, subject = 'General') => {
      const note: StudyNote = {
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: title.trim() || 'Quick Note',
        content: content.trim(),
        subject: subject.trim() || 'General',
        createdAt: Date.now(),
      };
      setNotes((prev) => [note, ...prev]);
      onNotify(`Saved note: ${note.title}`);
      return note;
    },
    [onNotify]
  );

  const deleteNote = useCallback((id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const setCameraPermissionState = useCallback((state: PermissionStatusState) => {
    setHardware((prev) => ({ ...prev, cameraPermission: state }));
  }, []);

  const setMicPermissionState = useCallback((state: PermissionStatusState) => {
    setHardware((prev) => ({ ...prev, micPermission: state }));
  }, []);

  const requestLocationAccess = useCallback(() => {
    if (!navigator.geolocation) {
      setHardware((prev) => ({ ...prev, locationPermission: 'unsupported' }));
      onNotify('Geolocation is not supported in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setHardware((prev) => ({
          ...prev,
          locationPermission: 'granted',
          locationCoords: {
            lat: Number(pos.coords.latitude.toFixed(4)),
            lng: Number(pos.coords.longitude.toFixed(4)),
          },
        }));
        triggerVibration('short');
        onNotify('Location permission granted.');
      },
      () => {
        setHardware((prev) => ({ ...prev, locationPermission: 'denied' }));
        onNotify('Location permission was denied.');
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }, [onNotify, triggerVibration]);

  const requestMicCheck = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicPermissionState('granted');
      triggerVibration('short');
      onNotify('Microphone access granted.');
      return true;
    } catch {
      setMicPermissionState('denied');
      onNotify('Microphone access denied.');
      return false;
    }
  }, [onNotify, setMicPermissionState, triggerVibration]);

  // Execute Phone Actions returned by Gemini Function Calling
  const executeDeviceActions = useCallback(
    (actions: DeviceAction[]) => {
      for (const action of actions) {
        const args = action.args || {};
        switch (action.type) {
          case 'open_camera': {
            const rawMode = String(args.mode || 'identify');
            const validMode: CameraVisionMode =
              rawMode === 'solve_study' ||
              rawMode === 'identify' ||
              rawMode === 'translate' ||
              rawMode === 'ask'
                ? rawMode
                : 'identify';
            onOpenCameraMode(validMode);
            onNotify('Opening Tony Camera...');
            break;
          }
          case 'toggle_phone_setting': {
            const setting = String(args.setting || '').toLowerCase();
            const enabled = Boolean(args.enabled);
            const mapping: Record<
              string,
              keyof Omit<PhoneSettingsState, 'brightness'>
            > = {
              wifi: 'wifi',
              bluetooth: 'bluetooth',
              flashlight: 'flashlight',
              dnd: 'dnd',
              dark_mode: 'darkMode',
              wake_lock: 'wakeLock',
              focus_mode: 'focusMode',
            };
            const targetKey = mapping[setting];
            if (targetKey) {
              toggleSetting(targetKey, enabled);
              onNotify(action.summary);
            }
            break;
          }
          case 'adjust_brightness': {
            const lvl = Number(args.level ?? 85);
            setBrightness(lvl);
            onNotify(`Brightness set to ${Math.min(100, Math.max(25, Math.round(lvl)))}%`);
            break;
          }
          case 'set_timer': {
            const label = String(args.label || 'Stock Timer');
            const minutes = Number(args.minutes || 5);
            addTimer(label, minutes);
            break;
          }
          case 'save_note': {
            addNote(
              String(args.title || 'Quick Note'),
              String(args.content || ''),
              String(args.subject || 'General')
            );
            break;
          }
          case 'open_section': {
            const sec = String(args.section || 'chat').toLowerCase();
            if (
              sec === 'chat' ||
              sec === 'voice' ||
              sec === 'camera' ||
              sec === 'study' ||
              sec === 'phone'
            ) {
              onNavigate(sec);
              onNotify(`Opened ${sec}`);
            }
            break;
          }
          case 'vibrate_phone': {
            const p = String(args.pattern || 'short');
            triggerVibration(
              p === 'double' || p === 'alert' ? p : 'short'
            );
            onNotify('Haptic vibration triggered');
            break;
          }
          default:
            break;
        }
      }
    },
    [
      addNote,
      addTimer,
      onNavigate,
      onNotify,
      onOpenCameraMode,
      setBrightness,
      toggleSetting,
      triggerVibration,
    ]
  );

  const getDeviceContextForAI = useCallback(() => {
    return {
      deviceModel: 'Redmi Note 14 (HyperOS)',
      batteryPercent: hardware.batteryLevel ?? 84,
      charging: hardware.batteryCharging ?? false,
      online: hardware.online,
      wifi: settings.wifi,
      bluetooth: settings.bluetooth,
      flashlight: settings.flashlight,
      dnd: settings.dnd,
      darkMode: settings.darkMode,
      focusMode: settings.focusMode,
      brightnessPercent: settings.brightness,
      cameraPermission: hardware.cameraPermission,
      micPermission: hardware.micPermission,
      locationCoords: hardware.locationCoords,
      activeTimersCount: timers.filter((t) => !t.completed).length,
      savedNotesCount: notes.length,
    };
  }, [hardware, notes.length, settings, timers]);

  return {
    settings,
    hardware,
    timers,
    notes,
    toggleSetting,
    setBrightness,
    triggerVibration,
    addTimer,
    toggleTimerRunning,
    removeTimer,
    addNote,
    deleteNote,
    setCameraPermissionState,
    setMicPermissionState,
    requestLocationAccess,
    requestMicCheck,
    executeDeviceActions,
    getDeviceContextForAI,
  };
}
