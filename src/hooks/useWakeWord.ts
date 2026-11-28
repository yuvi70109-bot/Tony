import { useCallback, useEffect, useRef, useState } from 'react';

const WAKE_STORAGE_KEY = 'stack_ai_wake_word_v1';

const WAKE_PATTERNS = [
  /\bhey\s+tony\b/i,
  /\bhi\s+tony\b/i,
  /\bok\s+tony\b/i,
  /\bokay\s+tony\b/i,
  /\bhello\s+tony\b/i,
  /\btony\s+stack\b/i,
  /\btony\s+stark\b/i,
  /\btony\b/i,
  /\bhey\s+stack\b/i,
  /\bhi\s+stack\b/i,
  /\bok\s+stack\b/i,
  /\bstack\s+ai\b/i,
  /हे\s*टोनी/i,
  /टोनी/i,
  /हे\s*स्टैक/i,
];

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
    length: number;
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export function playWakeActivationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [659.25, 987.77];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const t = ctx.currentTime + idx * 0.09;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  } catch {
    // Ignore autoplay restriction
  }
}

function extractCommandAfterWakeWord(transcript: string): string | null {
  for (const regex of WAKE_PATTERNS) {
    const match = regex.exec(transcript);
    if (match) {
      const after = transcript
        .slice(match.index + match[0].length)
        .replace(/^[\s,.:;!?-]+/, '')
        .trim();
      return after;
    }
  }
  return null;
}

// Create a tiny silent 1-second WAV data URL to keep Android MediaSession lock-screen active
function createSilentLoopWavUrl(): string {
  const sampleRate = 8000;
  const numSamples = sampleRate;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `data:audio/wav;base64,${btoa(binary)}`;
}

export type WakeStatus =
  | 'off'
  | 'listening'
  | 'paused'
  | 'unsupported'
  | 'denied';

interface UseWakeWordOptions {
  paused: boolean;
  onWakeTriggered: (inlineCommand: string) => void;
  onNotify: (msg: string) => void;
}

export function useWakeWord({
  paused,
  onWakeTriggered,
  onNotify,
}: UseWakeWordOptions) {
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WAKE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [status, setStatus] = useState<WakeStatus>('off');
  const [lastHeard, setLastHeard] = useState('');
  const [keepAliveActive, setKeepAliveActive] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const keepAliveAudioRef = useRef<HTMLAudioElement | null>(null);
  const enabledRef = useRef(enabled);
  const pausedRef = useRef(paused);
  const lastTriggerTimeRef = useRef<number>(0);
  const onWakeRef = useRef(onWakeTriggered);

  useEffect(() => {
    enabledRef.current = enabled;
    try {
      localStorage.setItem(WAKE_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage error
    }
  }, [enabled]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    onWakeRef.current = onWakeTriggered;
  }, [onWakeTriggered]);

  // Manage Screen Wake Lock + Android MediaSession Lock-Screen Keep-Alive
  const activateKeepAlive = useCallback(async () => {
    // 1. Screen Wake Lock so Redmi Note 14 doesn't kill the voice listener
    try {
      if ('wakeLock' in navigator && navigator.wakeLock) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Wake lock unavailable or requires gesture
    }

    // 2. Silent audio loop + MediaSession lock-screen notification card
    try {
      if (!keepAliveAudioRef.current) {
        const audio = new Audio(createSilentLoopWavUrl());
        audio.loop = true;
        audio.volume = 0.001;
        keepAliveAudioRef.current = audio;
      }
      await keepAliveAudioRef.current.play();
      setKeepAliveActive(true);

      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: 'Tony — Listening ("Hey Tony")',
          artist: 'Tony Voice · Redmi Note 14',
          album: 'Always-On Voice Standby',
        });
        navigator.mediaSession.playbackState = 'playing';
        navigator.mediaSession.setActionHandler('play', () => {
          playWakeActivationChime();
          onWakeRef.current('');
        });
        navigator.mediaSession.setActionHandler('nexttrack', () => {
          playWakeActivationChime();
          onWakeRef.current('');
        });
        navigator.mediaSession.setActionHandler('pause', () => {
          setEnabled(false);
        });
      }
    } catch {
      // Autoplay may wait until user toggles again
    }
  }, []);

  const deactivateKeepAlive = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    if (keepAliveAudioRef.current) {
      keepAliveAudioRef.current.pause();
    }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    setKeepAliveActive(false);
  }, []);

  // Re-acquire Wake Lock whenever tab returns to foreground
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && enabledRef.current) {
        activateKeepAlive();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [activateKeepAlive]);

  // Continuous SpeechRecognition Wake-Word Loop
  const stopRecognizer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.onresult = null;
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop error
      }
      recognitionRef.current = null;
    }
  }, []);

  const startRecognizer = useCallback(() => {
    if (!enabledRef.current || pausedRef.current) return;

    const SpeechRecCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      setStatus('unsupported');
      return;
    }

    stopRecognizer();

    try {
      const rec = new SpeechRecCtor();
      recognitionRef.current = rec;
      rec.lang = 'en-IN';
      rec.continuous = true;
      rec.interimResults = true;

      rec.onresult = (event) => {
        if (!enabledRef.current || pausedRef.current) return;
        let combined = '';
        let hasFinal = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const chunk = event.results[i][0]?.transcript || '';
          combined += chunk + ' ';
          if (event.results[i].isFinal) hasFinal = true;
        }
        const trimmed = combined.trim();
        if (!trimmed) return;
        setLastHeard(trimmed);

        const command = extractCommandAfterWakeWord(trimmed);
        if (command !== null) {
          const now = Date.now();
          // If the user is still speaking a follow-up command, wait briefly for final result
          if (!hasFinal && command.length > 0 && command.split(/\s+/).length < 2) {
            return;
          }
          if (now - lastTriggerTimeRef.current < 2400) return;
          lastTriggerTimeRef.current = now;

          playWakeActivationChime();
          if (typeof navigator.vibrate === 'function') {
            navigator.vibrate([55, 50, 75]);
          }
          stopRecognizer();
          onWakeRef.current(command);
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setStatus('denied');
          setEnabled(false);
          onNotify('Microphone permission is needed for "Hey Tony" wake word.');
          return;
        }
        // Transient error (no-speech, network, aborted) -> auto-restart cleanly
        if (enabledRef.current && !pausedRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            startRecognizer();
          }, 800);
        }
      };

      rec.onend = () => {
        if (enabledRef.current && !pausedRef.current) {
          restartTimerRef.current = window.setTimeout(() => {
            startRecognizer();
          }, 350);
        }
      };

      rec.start();
      setStatus('listening');
    } catch {
      if (enabledRef.current && !pausedRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          startRecognizer();
        }, 1000);
      }
    }
  }, [onNotify, stopRecognizer]);

  useEffect(() => {
    if (!enabled) {
      stopRecognizer();
      deactivateKeepAlive();
      setStatus('off');
      setLastHeard('');
      return;
    }

    activateKeepAlive();

    if (paused) {
      stopRecognizer();
      setStatus('paused');
      return;
    }

    startRecognizer();

    return () => {
      stopRecognizer();
    };
  }, [
    enabled,
    paused,
    activateKeepAlive,
    deactivateKeepAlive,
    startRecognizer,
    stopRecognizer,
  ]);

  useEffect(() => {
    return () => {
      stopRecognizer();
      deactivateKeepAlive();
    };
  }, [stopRecognizer, deactivateKeepAlive]);

  const toggleWakeWord = useCallback(
    async (forced?: boolean) => {
      const next = forced !== undefined ? forced : !enabledRef.current;
      if (next) {
        // Ensure mic permission upfront on user gesture
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
          });
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          setStatus('denied');
          onNotify('Allow microphone access to activate "Hey Tony" wake word.');
          return;
        }
        playWakeActivationChime();
        setEnabled(true);
        onNotify('Always-On "Hey Tony" wake word enabled.');
      } else {
        setEnabled(false);
        onNotify('"Hey Tony" wake word turned off.');
      }
    },
    [onNotify]
  );

  return {
    wakeWordEnabled: enabled,
    wakeStatus: status,
    lastHeard,
    keepAliveActive,
    toggleWakeWord,
  };
}
