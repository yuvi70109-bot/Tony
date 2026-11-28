import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  Radio,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  DeviceAction,
  PermissionStatusState,
  StockLanguage,
  VoiceMessage,
  VoiceName,
  VoicePersona,
} from '../types/stock';
import {
  blobToBase64,
  generateStockSpeech,
  sendStockChat,
  speakBrowserFallback,
  transcribeVoiceNote,
} from '../services/api';

const STACK_AVATAR_URL =
  '/src/assets/images/stock_ai_avatar_1795861947384.jpg';

const PERSONA_CONFIG: Record<
  VoicePersona,
  { label: string; style: string; intro: string }
> = {
  tony_stack: {
    label: 'Tony',
    style:
      'Confident, charismatic, witty tech-genius inventor voice — smooth, sharp, slightly playful, articulate, calm under pressure',
    intro:
      'Hey boss! Tony voice active hai — Call button dabao aur bilkul high-tech phone call ki tarah seedha baat karo.',
  },
  buddy: {
    label: 'AI Assistant',
    style:
      'Warm, smart, friendly Indian AI assistant Tony speaking clearly like on a real phone call',
    intro:
      'Call button dabao aur seedha phone call ki tarah Tony se baat karo — koi button hold karne ki zaroorat nahi!',
  },
  study: {
    label: 'Study Tutor',
    style:
      'Encouraging, crystal-clear, patient study tutor Tony speaking smoothly on a call',
    intro:
      'Live Study Call mode ready hai! Kisi bhi chapter ya doubt par call par directly poochho.',
  },
  calm: {
    label: 'Friendly Dost',
    style:
      'Warm, casual, affectionate best friend Tony talking naturally on a phone call',
    intro:
      'Oye yaar! Call lagao aur bilkul ek dost ki tarah aaram se gup-shup karo.',
  },
};

const QUICK_VOICE_PROMPTS = [
  'Hey Tony, aaj kya naya mission hai?',
  '5 minute ka study timer laga do boss',
  'Mera camera open karo homework scan karne ke liye',
  'Aaj ki koi interesting world tech news sunao',
];

const VOICE_OPTIONS: Array<{ id: VoiceName; label: string }> = [
  { id: 'Charon', label: 'Tony' },
  { id: 'Fenrir', label: 'Deep Bass' },
  { id: 'Puck', label: 'Puck' },
  { id: 'Kore', label: 'Kore' },
  { id: 'Zephyr', label: 'Zephyr' },
];

type MessengerMode = 'call' | 'notes';
type CallState = 'idle' | 'connecting' | 'listening' | 'speaking' | 'fallback';

interface SpeechRecognitionEventLike {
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

// Convert Float32 PCM (at device sample rate) -> 16kHz 16-bit Little Endian PCM base64
function float32To16kPcmBase64(
  input: Float32Array,
  inputSampleRate: number
): string {
  const targetRate = 16000;
  let samples = input;
  if (inputSampleRate !== targetRate) {
    const ratio = inputSampleRate / targetRate;
    const outLength = Math.max(1, Math.floor(input.length / ratio));
    const resampled = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const srcIdx = i * ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(idx0 + 1, input.length - 1);
      const frac = srcIdx - idx0;
      resampled[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
    }
    samples = resampled;
  }

  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm24kToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const byteLen = binary.length;
  const bytes = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = Math.floor(byteLen / 2);
  const out = new Float32Array(new ArrayBuffer(sampleCount * 4));
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

interface VoiceMessengerProps {
  messages: VoiceMessage[];
  setMessages: React.Dispatch<React.SetStateAction<VoiceMessage[]>>;
  language: StockLanguage;
  getDeviceContext: () => Record<string, unknown>;
  onExecuteActions: (actions: DeviceAction[]) => void;
  onMicPermissionChange: (state: PermissionStatusState) => void;
  onNotify: (msg: string) => void;
  autoStartCallNonce?: number;
  onMicBusyChange?: (busy: boolean) => void;
  wakeWordEnabled?: boolean;
  onToggleWakeWord?: () => void;
  onEnterLockStandby?: () => void;
}

export function VoiceMessenger({
  messages,
  setMessages,
  language,
  getDeviceContext,
  onExecuteActions,
  onMicPermissionChange,
  onNotify,
  autoStartCallNonce = 0,
  onMicBusyChange,
  wakeWordEnabled = false,
  onToggleWakeWord,
  onEnterLockStandby,
}: VoiceMessengerProps) {
  const [mode, setMode] = useState<MessengerMode>('call');
  const [persona, setPersona] = useState<VoicePersona>('tony_stack');
  const [voiceName, setVoiceName] = useState<VoiceName>('Charon');

  // Live Phone Call state
  const [callState, setCallState] = useState<CallState>('idle');
  const [callSeconds, setCallSeconds] = useState(0);
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [liveInputCaption, setLiveInputCaption] = useState('');
  const [liveOutputCaption, setLiveOutputCaption] = useState('');
  const [voiceEnergy, setVoiceEnergy] = useState(0);

  // Voice Notes state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusLabel, setStatusLabel] = useState('Tap mic to send a voice note');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [quickText, setQuickText] = useState('');
  const [audioLevels, setAudioLevels] = useState<number[]>(
    Array.from({ length: 16 }, () => 18)
  );
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Refs for Live Call WebSocket + AudioContexts (no stale closures!)
  const wsRef = useRef<WebSocket | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const scheduledSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextStartTimeRef = useRef<number>(0);
  const callTimerRef = useRef<number | null>(null);
  const micMutedRef = useRef(false);
  const speakerMutedRef = useRef(false);
  const callActiveRef = useRef(false);
  const liveReadyRef = useRef(false);
  const inputTranscriptBufRef = useRef('');
  const outputTranscriptBufRef = useRef('');

  // Refs for Fallback Call & Voice Notes
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const noteStreamRef = useRef<MediaStream | null>(null);
  const noteAudioCtxRef = useRef<AudioContext | null>(null);
  const noteRafRef = useRef<number | null>(null);
  const noteTimerRef = useRef<number | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    micMutedRef.current = micMuted;
  }, [micMuted]);

  useEffect(() => {
    speakerMutedRef.current = speakerMuted;
    if (speakerMuted) {
      flushScheduledAudio();
    }
  }, [speakerMuted]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveInputCaption, liveOutputCaption, isProcessing]);

  useEffect(() => {
    onMicBusyChange?.(callState !== 'idle' || isRecording);
  }, [callState, isRecording, onMicBusyChange]);

  const lastHandledNonceRef = useRef(autoStartCallNonce);
  useEffect(() => {
    if (
      autoStartCallNonce > 0 &&
      autoStartCallNonce !== lastHandledNonceRef.current
    ) {
      lastHandledNonceRef.current = autoStartCallNonce;
      if (!callActiveRef.current) {
        startLiveCall();
      }
    }
  }, [autoStartCallNonce]);

  useEffect(() => {
    return () => {
      onMicBusyChange?.(false);
      endLiveCall();
      stopNoteAudio();
      cleanupNoteRecording();
    };
  }, []);

  const stopNoteAudio = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setPlayingId(null);
  };

  const cleanupNoteRecording = () => {
    if (noteRafRef.current) cancelAnimationFrame(noteRafRef.current);
    if (noteTimerRef.current) clearInterval(noteTimerRef.current);
    noteStreamRef.current?.getTracks().forEach((t) => t.stop());
    noteStreamRef.current = null;
    if (noteAudioCtxRef.current && noteAudioCtxRef.current.state !== 'closed') {
      noteAudioCtxRef.current.close().catch(() => {});
    }
    noteAudioCtxRef.current = null;
    setAudioLevels(Array.from({ length: 16 }, () => 18));
  };

  const flushScheduledAudio = () => {
    scheduledSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // Ignore already stopped sources
      }
    });
    scheduledSourcesRef.current.clear();
    if (outputAudioCtxRef.current) {
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  };

  const schedulePcm24kChunk = (base64Pcm: string) => {
    if (speakerMutedRef.current) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!outputAudioCtxRef.current || outputAudioCtxRef.current.state === 'closed') {
      outputAudioCtxRef.current = new AudioCtx({ sampleRate: 24000 });
      nextStartTimeRef.current = outputAudioCtxRef.current.currentTime;
    }
    const ctx = outputAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const float32 = base64Pcm24kToFloat32(base64Pcm);
    if (float32.length === 0) return;

    // Compute subtle energy meter for visual ring
    let sumSq = 0;
    for (let i = 0; i < float32.length; i += 8) {
      sumSq += float32[i] * float32[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, float32.length / 8));
    setVoiceEnergy(Math.min(1, rms * 4.5));

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startTime = Math.max(now + 0.02, nextStartTimeRef.current);
    source.start(startTime);
    nextStartTimeRef.current = startTime + audioBuffer.duration;

    scheduledSourcesRef.current.add(source);
    setCallState('speaking');

    source.onended = () => {
      scheduledSourcesRef.current.delete(source);
      if (scheduledSourcesRef.current.size === 0 && callActiveRef.current) {
        setVoiceEnergy(0);
        setCallState((cur) => (cur === 'speaking' ? 'listening' : cur));
      }
    };
  };

  const commitTurnTranscripts = () => {
    const userText = inputTranscriptBufRef.current.trim();
    const modelText = outputTranscriptBufRef.current.trim();
    inputTranscriptBufRef.current = '';
    outputTranscriptBufRef.current = '';
    setLiveInputCaption('');
    setLiveOutputCaption('');

    const additions: VoiceMessage[] = [];
    if (userText) {
      additions.push({
        id: `call-u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'user',
        text: userText,
        timestamp: Date.now(),
      });
    }
    if (modelText) {
      additions.push({
        id: `call-m-${Date.now() + 1}-${Math.random().toString(36).slice(2, 5)}`,
        role: 'model',
        text: modelText,
        timestamp: Date.now(),
      });
    }
    if (additions.length > 0) {
      setMessages((prev) => [...prev, ...additions]);
    }
  };

  const cleanupLiveHardware = () => {
    flushScheduledAudio();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    liveStreamRef.current?.getTracks().forEach((t) => t.stop());
    liveStreamRef.current = null;
    if (inputAudioCtxRef.current && inputAudioCtxRef.current.state !== 'closed') {
      inputAudioCtxRef.current.close().catch(() => {});
    }
    inputAudioCtxRef.current = null;
    if (outputAudioCtxRef.current && outputAudioCtxRef.current.state !== 'closed') {
      outputAudioCtxRef.current.close().catch(() => {});
    }
    outputAudioCtxRef.current = null;
  };

  const endLiveCall = () => {
    callActiveRef.current = false;
    liveReadyRef.current = false;
    if (callTimerRef.current) {
      clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // Ignore close error
      }
      wsRef.current = null;
    }
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    stopNoteAudio();
    cleanupLiveHardware();
    commitTurnTranscripts();
    setCallState('idle');
    setCallSeconds(0);
    setVoiceEnergy(0);
    setMicMuted(false);
  };

  // Seamless Fallback Continuous Call (SpeechRecognition -> Chat -> TTS -> Re-listen)
  const startFallbackHandsFreeListening = () => {
    if (!callActiveRef.current) return;
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike })
        .SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      onNotify('Live call needs microphone speech support. Switching to Voice Notes.');
      endLiveCall();
      setMode('notes');
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      recognitionRef.current = rec;
      rec.lang = language === 'hindi' ? 'hi-IN' : 'en-IN';
      rec.continuous = false;
      rec.interimResults = true;

      let finalSpoken = '';
      setCallState('fallback');
      setLiveInputCaption('');

      rec.onresult = (event) => {
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const chunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalSpoken += chunk + ' ';
          } else {
            interim += chunk;
          }
        }
        setLiveInputCaption((finalSpoken + interim).trim());
      };

      rec.onerror = () => {
        if (callActiveRef.current) {
          setTimeout(() => {
            if (callActiveRef.current) startFallbackHandsFreeListening();
          }, 900);
        }
      };

      rec.onend = () => {
        const spoken = finalSpoken.trim();
        setLiveInputCaption('');
        if (spoken && callActiveRef.current && !micMutedRef.current) {
          processBuddyReply(spoken, undefined, undefined, true);
        } else if (callActiveRef.current) {
          setTimeout(() => {
            if (callActiveRef.current && !isProcessing) {
              startFallbackHandsFreeListening();
            }
          }, 550);
        }
      };

      rec.start();
    } catch {
      endLiveCall();
    }
  };

  // Start Real-Time Gemini Live Phone Call (with automatic fallback if unavailable)
  const startLiveCall = async () => {
    if (callActiveRef.current) return;
    stopNoteAudio();
    setMode('call');
    setCallState('connecting');
    setCallSeconds(0);
    setLiveInputCaption('');
    setLiveOutputCaption('');
    callActiveRef.current = true;
    liveReadyRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      onMicPermissionChange('granted');
      liveStreamRef.current = stream;

      // Start call duration timer
      callTimerRef.current = window.setInterval(() => {
        setCallSeconds((s) => s + 1);
      }, 1000);

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProto}//${window.location.host}/api/live`);
      wsRef.current = ws;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const inCtx = new AudioCtx({ sampleRate: 16000 });
      inputAudioCtxRef.current = inCtx;
      const source = inCtx.createMediaStreamSource(stream);
      const processor = inCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      // Route through silent gain so processor runs without audio feedback echo
      const silentGain = inCtx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inCtx.destination);

      processor.onaudioprocess = (ev) => {
        if (
          !callActiveRef.current ||
          !liveReadyRef.current ||
          micMutedRef.current ||
          ws.readyState !== WebSocket.OPEN
        ) {
          return;
        }
        const channel = ev.inputBuffer.getChannelData(0);
        // Estimate mic speech loudness for reactive ring when listening
        if (scheduledSourcesRef.current.size === 0) {
          let sum = 0;
          for (let i = 0; i < channel.length; i += 16) {
            sum += channel[i] * channel[i];
          }
          const rms = Math.sqrt(sum / Math.max(1, channel.length / 16));
          setVoiceEnergy(Math.min(1, rms * 5.5));
        }

        const base64 = float32To16kPcmBase64(channel, inCtx.sampleRate);
        ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
      };

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            voiceName,
            persona:
              persona === 'tony_stack'
                ? 'tony_stack'
                : persona === 'buddy'
                  ? 'assistant'
                  : persona,
            language,
            deviceContext: getDeviceContext(),
          })
        );
      };

      ws.onmessage = (event) => {
        if (!callActiveRef.current) return;
        try {
          const payload = JSON.parse(event.data) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            actions?: DeviceAction[];
          };

          if (payload.type === 'ready') {
            liveReadyRef.current = true;
            setCallState('listening');
          } else if (payload.type === 'audio' && payload.data) {
            schedulePcm24kChunk(payload.data);
          } else if (payload.type === 'interrupted') {
            flushScheduledAudio();
            setCallState('listening');
          } else if (payload.type === 'inputTranscript' && payload.text) {
            inputTranscriptBufRef.current += payload.text;
            setLiveInputCaption(inputTranscriptBufRef.current.trim());
          } else if (payload.type === 'outputTranscript' && payload.text) {
            outputTranscriptBufRef.current += payload.text;
            setLiveOutputCaption(outputTranscriptBufRef.current.trim());
          } else if (payload.type === 'turnComplete') {
            commitTurnTranscripts();
          } else if (payload.type === 'actions' && payload.actions?.length) {
            onExecuteActions(payload.actions);
          } else if (payload.type === 'error') {
            // Switch smoothly to hands-free SpeechRecognition + TTS fallback call!
            cleanupLiveHardware();
            ws.close();
            wsRef.current = null;
            liveReadyRef.current = false;
            if (callActiveRef.current) {
              onNotify('Switched to Smart Hands-Free Call mode');
              startFallbackHandsFreeListening();
            }
          }
        } catch {
          // Ignore malformed packet
        }
      };

      ws.onerror = () => {
        if (callActiveRef.current && !liveReadyRef.current) {
          cleanupLiveHardware();
          wsRef.current = null;
          onNotify('Switched to Smart Hands-Free Call mode');
          startFallbackHandsFreeListening();
        }
      };

      ws.onclose = () => {
        if (callActiveRef.current && !liveReadyRef.current) {
          cleanupLiveHardware();
          wsRef.current = null;
          startFallbackHandsFreeListening();
        }
      };
    } catch {
      onMicPermissionChange('denied');
      endLiveCall();
      onNotify('Microphone permission is needed to call Tony.');
    }
  };

  // Voice Note & Fallback Call Reply Processor
  const playAudioMessage = (
    id: string,
    audioUrl: string,
    fallbackText?: string,
    resumeFallbackCall = false
  ) => {
    if (playingId === id) {
      stopNoteAudio();
      return;
    }
    stopNoteAudio();
    const audio = new Audio(audioUrl);
    activeAudioRef.current = audio;
    setPlayingId(id);
    if (resumeFallbackCall) setCallState('speaking');

    audio.onended = () => {
      setPlayingId(null);
      if (resumeFallbackCall && callActiveRef.current) {
        setCallState('fallback');
        startFallbackHandsFreeListening();
      }
    };
    audio.onerror = () => {
      setPlayingId(null);
      if (fallbackText) speakBrowserFallback(fallbackText, language);
      if (resumeFallbackCall && callActiveRef.current) {
        setTimeout(() => {
          if (callActiveRef.current) startFallbackHandsFreeListening();
        }, 2500);
      }
    };
    audio.play().catch(() => {
      setPlayingId(null);
      if (fallbackText) speakBrowserFallback(fallbackText, language);
      if (resumeFallbackCall && callActiveRef.current) {
        setTimeout(() => {
          if (callActiveRef.current) startFallbackHandsFreeListening();
        }, 2500);
      }
    });
  };

  const processBuddyReply = async (
    userText: string,
    userAudioUrl?: string,
    durationSec?: number,
    fromFallbackCall = false
  ) => {
    const cleanText = userText.trim();
    if (!cleanText) return;

    const userMsg: VoiceMessage = {
      id: `v-user-${Date.now()}`,
      role: 'user',
      text: cleanText,
      timestamp: Date.now(),
      audioUrl: userAudioUrl,
      durationSec,
    };

    const currentHistory = messages.map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setIsProcessing(true);
    setStatusLabel('Tony is replying...');

    try {
      const chatRes = await sendStockChat({
        message: cleanText,
        history: currentHistory,
        persona:
          persona === 'tony_stack'
            ? 'tony_stack'
            : persona === 'study'
              ? 'study'
              : 'buddy',
        language,
        deviceContext: getDeviceContext(),
      });

      if (chatRes.actions.length > 0) {
        onExecuteActions(chatRes.actions);
      }

      const botId = `v-bot-${Date.now()}`;
      const botPlaceholder: VoiceMessage = {
        id: botId,
        role: 'model',
        text: chatRes.reply,
        timestamp: Date.now(),
        actions: chatRes.actions,
        sources: chatRes.sources,
        isGeneratingAudio: true,
      };
      setMessages((prev) => [...prev, botPlaceholder]);
      setStatusLabel('Generating Tony voice...');

      try {
        const audioDataUrl = await generateStockSpeech({
          text: chatRes.reply,
          voiceName,
          style: PERSONA_CONFIG[persona].style,
        });

        setMessages((prev) =>
          prev.map((m) =>
            m.id === botId
              ? { ...m, audioUrl: audioDataUrl, isGeneratingAudio: false }
              : m
          )
        );
        setStatusLabel('Tap mic to send a voice note');
        if (!speakerMutedRef.current) {
          playAudioMessage(botId, audioDataUrl, chatRes.reply, fromFallbackCall);
        } else if (fromFallbackCall && callActiveRef.current) {
          startFallbackHandsFreeListening();
        }
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === botId ? { ...m, isGeneratingAudio: false } : m
          )
        );
        if (!speakerMutedRef.current) {
          speakBrowserFallback(chatRes.reply, language);
        }
        setStatusLabel('Tap mic to send a voice note');
        if (fromFallbackCall && callActiveRef.current) {
          setTimeout(() => {
            if (callActiveRef.current) startFallbackHandsFreeListening();
          }, 2500);
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Tony could not respond.';
      onNotify(msg);
      setStatusLabel('Tap mic to try again');
      if (fromFallbackCall && callActiveRef.current) {
        setTimeout(() => {
          if (callActiveRef.current) startFallbackHandsFreeListening();
        }, 1200);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Voice Note Recorder (for Voice Notes sub-mode)
  const startRecordingVoiceNote = async () => {
    if (isProcessing || isRecording) return;
    stopNoteAudio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      onMicPermissionChange('granted');
      noteStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      noteAudioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const updateLevels = () => {
        analyser.getByteFrequencyData(freqData);
        const bars = Array.from({ length: 16 }, (_, i) => {
          const val = freqData[i] ?? 0;
          return Math.max(14, Math.min(100, Math.round((val / 255) * 100)));
        });
        setAudioLevels(bars);
        noteRafRef.current = requestAnimationFrame(updateLevels);
      };
      updateLevels();

      const preferredMime = MediaRecorder.isTypeSupported(
        'audio/webm;codecs=opus'
      )
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
      mediaRecorderRef.current = recorder;
      recordedChunksRef.current = [];
      const startedAt = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const duration = Math.max(
          1,
          Math.round((Date.now() - startedAt) / 1000)
        );
        const blob = new Blob(recordedChunksRef.current, {
          type: preferredMime,
        });
        const localUrl = URL.createObjectURL(blob);
        cleanupNoteRecording();
        setIsRecording(false);
        setRecordingSec(0);

        if (blob.size < 400) {
          setStatusLabel('Voice note was too short — tap mic and speak');
          return;
        }

        setIsProcessing(true);
        setStatusLabel('Listening to your voice note...');
        try {
          const base64 = await blobToBase64(blob);
          const cleanMime = preferredMime.split(';')[0] || 'audio/webm';
          const transcript = await transcribeVoiceNote(base64, cleanMime);
          if (!transcript.trim()) {
            setStatusLabel('Could not hear clearly — try speaking again');
            setIsProcessing(false);
            return;
          }
          await processBuddyReply(transcript, localUrl, duration);
        } catch (err) {
          setIsProcessing(false);
          onNotify(err instanceof Error ? err.message : 'Transcription error');
          setStatusLabel('Tap mic to try again');
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      setStatusLabel('Recording voice note... Tap Send when done');
      noteTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      onMicPermissionChange('denied');
      onNotify('Microphone permission is needed for voice notes.');
    }
  };

  const stopRecordingVoiceNote = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
  };

  const formatDuration = (sec?: number) => {
    const s = sec ?? 0;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins.toString().padStart(2, '0')}:${rem
      .toString()
      .padStart(2, '0')}`;
  };

  const isCallActive = callState !== 'idle';

  const callStatusText =
    callState === 'connecting'
      ? 'Calling Tony...'
      : micMuted
        ? 'Microphone muted'
        : callState === 'speaking'
          ? 'Tony is speaking...'
          : callState === 'listening' || callState === 'fallback'
            ? 'Connected · Speak naturally'
            : 'Ready for a live phone call';

  const ringScale = isCallActive ? 1 + voiceEnergy * 0.24 : 1;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Header with Live Call / Voice Notes Mode Switch */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#111622]/80 backdrop-blur-md space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white truncate">
              Tony Voice Messenger
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {PERSONA_CONFIG[persona].label} · Voice:{' '}
              {VOICE_OPTIONS.find((v) => v.id === voiceName)?.label || voiceName}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 shrink-0">
            <button
              type="button"
              onClick={() => setMode('call')}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'call'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5 text-[#FF6900]" />
              Live Call
            </button>
            <button
              type="button"
              onClick={() => {
                if (isCallActive) endLiveCall();
                setMode('notes');
              }}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'notes'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              Voice Notes
            </button>
          </div>
        </div>

        {/* Persona & Voice Pickers */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/90">
            {(Object.keys(PERSONA_CONFIG) as VoicePersona[]).map((p) => (
              <button
                key={p}
                type="button"
                disabled={isCallActive}
                onClick={() => setPersona(p)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[30px] disabled:opacity-50 ${
                  persona === p
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {PERSONA_CONFIG[p].label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto">
            {onToggleWakeWord && (
              <button
                type="button"
                onClick={onToggleWakeWord}
                aria-pressed={wakeWordEnabled}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                  wakeWordEnabled
                    ? 'border-[#FF6900] bg-[#FF6900]/10 text-[#FF6900]'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span>Hey Tony {wakeWordEnabled ? 'On' : 'Off'}</span>
              </button>
            )}
            {onEnterLockStandby && (
              <button
                type="button"
                onClick={onEnterLockStandby}
                className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#FF6900]/60 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 min-h-[30px]"
              >
                <Lock className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                <span>Lock Standby</span>
              </button>
            )}
            {VOICE_OPTIONS.map((v) => (
              <button
                key={v.id}
                type="button"
                disabled={isCallActive}
                onClick={() => setVoiceName(v.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 min-h-[30px] disabled:opacity-50 ${
                  voiceName === v.id
                    ? 'border-[#FF6900] text-[#FF6900] bg-[#FF6900]/8'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* MODE 1: LIVE PHONE CALL INTERFACE */}
      {mode === 'call' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-2xl mx-auto w-full flex-1 flex flex-col justify-between gap-6">
            {/* Redmi Note 14 Live Call Stage */}
            <div className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 flex flex-col items-center text-center space-y-6">
              {/* Call Duration & Status */}
              <div className="space-y-1">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Redmi Note 14 · Live AI Voice Call
                </div>
                <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Tony
                </h3>
                <div className="flex items-center justify-center gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                  <span>{callStatusText}</span>
                  {isCallActive && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono font-semibold tabular-nums text-[#FF6900]">
                        {formatDuration(callSeconds)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Acoustic Reactive Avatar Core */}
              <div className="relative flex items-center justify-center w-40 h-40">
                {isCallActive && (
                  <div
                    aria-hidden="true"
                    style={{
                      transform: `scale(${ringScale})`,
                      opacity: Math.max(0.18, voiceEnergy * 0.65),
                    }}
                    className="absolute inset-0 rounded-full bg-[#FF6900]/25 transition-transform duration-100"
                  />
                )}
                <div
                  className={`relative w-28 h-28 rounded-full overflow-hidden border-2 transition-colors ${
                    callState === 'speaking'
                      ? 'border-[#FF6900]'
                      : isCallActive
                        ? 'border-slate-900 dark:border-white'
                        : 'border-slate-200 dark:border-slate-700'
                  } bg-slate-100 dark:bg-slate-800 flex items-center justify-center`}
                >
                  {!avatarFailed ? (
                    <img
                      src={STACK_AVATAR_URL}
                      alt="Tony Voice Call"
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display font-bold text-3xl text-[#FF6900]">
                      T
                    </span>
                  )}
                </div>
              </div>

              {/* Real-Time Live Captions during Call */}
              {(liveInputCaption || liveOutputCaption) ? (
                <div className="w-full max-w-lg rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 p-4 text-left space-y-2">
                  {liveInputCaption && (
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        You:{' '}
                      </span>
                      {liveInputCaption}
                    </p>
                  )}
                  {liveOutputCaption && (
                    <p className="text-sm text-slate-900 dark:text-white leading-relaxed">
                      <span className="font-semibold text-[#FF6900]">
                        Tony:{' '}
                      </span>
                      {liveOutputCaption}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md leading-relaxed">
                  {isCallActive
                    ? 'Aap aaram se bol sakte hain — Tony aapko sun raha hai aur phone call ki tarah turant jawab dega.'
                    : PERSONA_CONFIG[persona].intro}
                </p>
              )}

              {/* Authentic Phone Call Action Controls */}
              {!isCallActive ? (
                <button
                  type="button"
                  onClick={startLiveCall}
                  className="min-h-[54px] px-8 py-3 rounded-2xl bg-[#FF6900] hover:bg-[#e55e00] text-white font-medium text-base inline-flex items-center gap-2.5 transition-transform active:scale-95 whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="w-5 h-5" />
                  Call Tony
                </button>
              ) : (
                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    type="button"
                    onClick={() => setMicMuted((m) => !m)}
                    aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
                      micMuted
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {micMuted ? (
                      <MicOff className="w-5 h-5" />
                    ) : (
                      <Mic className="w-5 h-5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={endLiveCall}
                    aria-label="End call"
                    className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center transition-transform active:scale-95"
                  >
                    <PhoneOff className="w-6 h-6" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSpeakerMuted((s) => !s)}
                    aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                    className={`w-14 h-14 rounded-full flex items-center justify-center border transition-colors ${
                      speakerMuted
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {speakerMuted ? (
                      <VolumeX className="w-5 h-5" />
                    ) : (
                      <Volume2 className="w-5 h-5" />
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Saved Call Transcript History */}
            {messages.length > 0 && (
              <div className="space-y-3">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1">
                  Call Transcript & Voice History
                </div>
                <div className="space-y-3">
                  {messages.slice(-8).map((msg) => {
                    const isUser = msg.role === 'user';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                            isUser
                              ? 'bg-slate-900 dark:bg-[#FF6900] text-white'
                              : 'bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <p>{msg.text}</p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={bottomRef} />
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MODE 2: ASYNC VOICE NOTES MESSENGER */
        <>
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-5">
            <div className="max-w-2xl mx-auto space-y-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 space-y-3">
                <div>
                  <div className="text-xs font-medium text-[#FF6900] mb-1">
                    Tony · Voice Notes Messenger
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    Mic daba kar voice message bhejo ya niche quick prompt tap
                    karo — Tony turant voice mein reply karega.
                  </p>
                </div>
                {messages.length === 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {QUICK_VOICE_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={isProcessing}
                        onClick={() => processBuddyReply(q)}
                        className="text-left px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-700 hover:border-[#FF6900]/60 text-xs text-slate-700 dark:text-slate-200 transition-colors"
                      >
                        &ldquo;{q}&rdquo;
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const isPlaying = playingId === msg.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-2xl p-4 space-y-2.5 ${
                        isUser
                          ? 'bg-slate-900 dark:bg-[#FF6900] text-white'
                          : 'bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {(msg.audioUrl || msg.isGeneratingAudio) && (
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            disabled={msg.isGeneratingAudio || !msg.audioUrl}
                            onClick={() =>
                              msg.audioUrl &&
                              playAudioMessage(msg.id, msg.audioUrl, msg.text)
                            }
                            aria-label={
                              isPlaying ? 'Pause voice note' : 'Play voice note'
                            }
                            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              isUser
                                ? 'bg-white/20 hover:bg-white/30 text-white'
                                : 'bg-[#FF6900] hover:bg-[#e55e00] text-white'
                            }`}
                          >
                            {msg.isGeneratingAudio ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : isPlaying ? (
                              <Pause className="w-4 h-4" />
                            ) : (
                              <Play className="w-4 h-4 ml-0.5" />
                            )}
                          </button>

                          <div className="flex-1 flex items-center gap-1 h-7">
                            {[
                              36, 62, 48, 86, 70, 40, 92, 66, 52, 78, 44, 68, 55,
                              38,
                            ].map((h, idx) => (
                              <span
                                key={idx}
                                style={{ height: `${h}%` }}
                                className={`w-1 rounded-full ${
                                  isUser
                                    ? 'bg-white/75'
                                    : isPlaying
                                      ? 'bg-[#FF6900]'
                                      : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                              />
                            ))}
                          </div>

                          <span className="text-xs font-mono tabular-nums opacity-80 shrink-0">
                            {msg.isGeneratingAudio
                              ? '...'
                              : msg.durationSec
                                ? formatDuration(msg.durationSec)
                                : 'Voice'}
                          </span>
                        </div>
                      )}

                      <p
                        className={`text-sm leading-relaxed ${
                          isUser
                            ? 'text-white/95'
                            : 'text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {msg.text}
                      </p>

                      {msg.actions && msg.actions.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 text-xs text-slate-500 dark:text-slate-400 space-y-1">
                          {msg.actions.map((a, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                              <span>{a.summary}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                          {msg.sources.slice(0, 3).map((src, idx) => (
                            <a
                              key={idx}
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[200px] truncate"
                            >
                              <span className="truncate">{src.title}</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ))}
                        </div>
                      )}

                      <div
                        className={`text-[11px] tabular-nums flex items-center gap-2 ${
                          isUser ? 'text-white/70' : 'text-slate-400'
                        }`}
                      >
                        <span>
                          {new Date(msg.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        {!isUser && !msg.audioUrl && !msg.isGeneratingAudio && (
                          <>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() =>
                                speakBrowserFallback(msg.text, language)
                              }
                              className="inline-flex items-center gap-1 hover:text-slate-700 dark:hover:text-slate-200"
                            >
                              <Volume2 className="w-3 h-3" />
                              Speak
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              <div ref={bottomRef} />
            </div>
          </div>

          {/* Bottom Voice Note Recorder Dock */}
          <div className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#111622]/90 backdrop-blur-md px-4 sm:px-6 py-4">
            <div className="max-w-2xl mx-auto space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                    {statusLabel}
                  </div>
                  <div className="mt-2 flex items-end gap-1 h-7">
                    {audioLevels.map((lvl, idx) => (
                      <div
                        key={idx}
                        style={{ height: `${lvl}%` }}
                        className={`w-1.5 rounded-full transition-all duration-100 ${
                          isRecording
                            ? 'bg-[#FF6900]'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      />
                    ))}
                    {isRecording && (
                      <span className="ml-2 font-mono text-xs tabular-nums text-[#FF6900] font-semibold">
                        {formatDuration(recordingSec)}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={
                    isRecording
                      ? stopRecordingVoiceNote
                      : startRecordingVoiceNote
                  }
                  aria-label={
                    isRecording ? 'Stop and send voice note' : 'Record voice note'
                  }
                  className={`min-w-[56px] min-h-[56px] px-5 rounded-2xl font-medium text-sm inline-flex items-center justify-center gap-2 transition-transform active:scale-95 shrink-0 ${
                    isRecording
                      ? 'bg-red-600 hover:bg-red-700 text-white'
                      : 'bg-[#FF6900] hover:bg-[#e55e00] text-white'
                  } disabled:opacity-50`}
                >
                  {isProcessing ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : isRecording ? (
                    <>
                      <Square className="w-4 h-4 fill-current" />
                      <span>Send</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-5 h-5" />
                      <span>Speak</span>
                    </>
                  )}
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!quickText.trim() || isProcessing) return;
                  const txt = quickText;
                  setQuickText('');
                  processBuddyReply(txt);
                }}
                className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800/80 rounded-xl px-3 py-1"
              >
                <input
                  type="text"
                  value={quickText}
                  onChange={(e) => setQuickText(e.target.value)}
                  placeholder="Or type to get a friendly voice reply from Tony..."
                  className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none py-2"
                />
                <button
                  type="submit"
                  disabled={isProcessing || !quickText.trim()}
                  aria-label="Send message for voice reply"
                  className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#FF6900] hover:bg-white dark:hover:bg-slate-700 disabled:opacity-40 transition-colors"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
