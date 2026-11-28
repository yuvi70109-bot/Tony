import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  Camera,
  Check,
  Copy,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  Pause,
  Play,
  Send,
  Share2,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AppSection,
  CameraVisionMode,
  ChatMessage,
  DeviceAction,
  GeminiChatModel,
  GroundingMode,
  PermissionStatusState,
  StockLanguage,
} from '../types/stock';
import {
  blobToBase64,
  generateStockSpeech,
  sendStockChat,
  speakBrowserFallback,
  transcribeVoiceNote,
} from '../services/api';

const STAK_AVATAR_URL =
  '/src/assets/images/stock_ai_avatar_1795861947384.jpg';
const HERO_WORKSPACE_URL =
  '/src/assets/images/redmi_note14_hero_1795861949588.jpg';

const MODEL_OPTIONS: Array<{ id: GeminiChatModel; label: string }> = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
];

const QUICK_PROMPTS: Array<{
  label: string;
  prompt: string;
  grounding?: GroundingMode;
}> = [
  {
    label: 'World Knowledge (Search)',
    prompt:
      'Aaj duniya ki top 3 science aur technology news kya hain? Simple Hinglish mein batao.',
    grounding: 'search',
  },
  {
    label: 'Nearby Places (Google Maps)',
    prompt:
      'Mere aas-paas ke best coffee cafes aur study spots Google Maps se suggest karo.',
    grounding: 'maps',
  },
  {
    label: 'Study Concept',
    prompt:
      'Newton ke teeno laws of motion simple daily life examples ke sath samjhao.',
    grounding: 'search',
  },
  {
    label: 'Phone Control',
    prompt: '25 minute ka Focus Study Timer set karo aur brightness 75% kar do.',
    grounding: 'search',
  },
];

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  language: StockLanguage;
  setLanguage: (lang: StockLanguage) => void;
  getDeviceContext: () => Record<string, unknown>;
  locationCoords?: { lat: number; lng: number } | null;
  onRequestLocation?: () => void;
  externalPrompt?: string | null;
  onConsumeExternalPrompt?: () => void;
  onExecuteActions: (actions: DeviceAction[]) => void;
  onNavigate: (section: AppSection) => void;
  onOpenCameraMode: (mode: CameraVisionMode) => void;
  onMicPermissionChange: (state: PermissionStatusState) => void;
  onNotify: (msg: string) => void;
}

export function ChatWorkspace({
  messages,
  setMessages,
  language,
  setLanguage,
  getDeviceContext,
  locationCoords,
  onRequestLocation,
  externalPrompt,
  onConsumeExternalPrompt,
  onExecuteActions,
  onNavigate,
  onOpenCameraMode,
  onMicPermissionChange,
  onNotify,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [selectedModel, setSelectedModel] =
    useState<GeminiChatModel>('gemini-4-hydrogen');
  const [groundingMode, setGroundingMode] = useState<GroundingMode>('search');
  const [isSending, setIsSending] = useState(false);
  const [autoVoiceReply, setAutoVoiceReply] = useState(true);
  const [pendingImage, setPendingImage] = useState<{
    previewUrl: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [heroFailed, setHeroFailed] = useState(false);

  // Direct Voice Message Recording state inside Chat
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(
    Array.from({ length: 14 }, () => 18)
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const recTimerRef = useRef<number | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, isTranscribing]);

  useEffect(() => {
    if (externalPrompt && externalPrompt.trim()) {
      setInput(externalPrompt);
      onConsumeExternalPrompt?.();
    }
  }, [externalPrompt, onConsumeExternalPrompt]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      cleanupRecording();
    };
  }, []);

  const stopAudioPlayback = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    window.speechSynthesis?.cancel();
    setSpeakingId(null);
  };

  const cleanupRecording = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recTimerRef.current) clearInterval(recTimerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    setAudioLevels(Array.from({ length: 14 }, () => 18));
  };

  const playVoiceUrl = (id: string, url: string, fallbackText?: string) => {
    if (speakingId === id) {
      stopAudioPlayback();
      return;
    }
    stopAudioPlayback();
    const audio = new Audio(url);
    audioRef.current = audio;
    setSpeakingId(id);
    audio.onended = () => setSpeakingId(null);
    audio.onerror = () => {
      setSpeakingId(null);
      if (fallbackText) speakBrowserFallback(fallbackText, language);
    };
    audio.play().catch(() => {
      setSpeakingId(null);
      if (fallbackText) speakBrowserFallback(fallbackText, language);
    });
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const base64 = await blobToBase64(file);
      const previewUrl = URL.createObjectURL(file);
      setPendingImage({
        previewUrl,
        base64,
        mimeType: file.type || 'image/jpeg',
      });
    } catch {
      onNotify('Could not read the selected image.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSend = async (
    overrideText?: string,
    voiceMeta?: { audioUrl: string; durationSec: number },
    overrideGrounding?: GroundingMode
  ) => {
    const textToSend = (overrideText ?? input).trim();
    if ((!textToSend && !pendingImage) || isSending) return;

    const effectiveGrounding = overrideGrounding ?? groundingMode;
    if (overrideGrounding) {
      setGroundingMode(overrideGrounding);
    }

    const attached = pendingImage;
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: textToSend || 'Please analyze this photo.',
      timestamp: Date.now(),
      imagePreviewUrl: attached?.previewUrl,
      audioUrl: voiceMeta?.audioUrl,
      durationSec: voiceMeta?.durationSec,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!overrideText) setInput('');
    setPendingImage(null);
    setIsSending(true);

    const shouldSpeakReply = Boolean(voiceMeta) || autoVoiceReply;

    try {
      const response = await sendStockChat({
        message: userMsg.text,
        history: messages.map((m) => ({ role: m.role, text: m.text })),
        persona: voiceMeta ? 'tony_stack' : 'assistant',
        language,
        model: selectedModel,
        groundingMode: effectiveGrounding,
        location: locationCoords ?? undefined,
        deviceContext: getDeviceContext(),
        imageBase64: attached?.base64,
        imageMimeType: attached?.mimeType,
      });

      const botId = `model-${Date.now()}`;
      const botMsg: ChatMessage = {
        id: botId,
        role: 'model',
        text: response.reply,
        timestamp: Date.now(),
        actions: response.actions,
        sources: response.sources,
        isGeneratingAudio: shouldSpeakReply,
      };
      setMessages((prev) => [...prev, botMsg]);

      if (response.actions.length > 0) {
        onExecuteActions(response.actions);
      }

      if (shouldSpeakReply && response.reply) {
        try {
          const audioSrc = await generateStockSpeech({
            text: response.reply,
            voiceName: 'Charon',
            style:
              'Confident, charismatic, witty tech-genius inventor Tony Stack voice — smooth, sharp, friendly, and clear',
          });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId
                ? { ...m, audioUrl: audioSrc, isGeneratingAudio: false }
                : m
            )
          );
          playVoiceUrl(botId, audioSrc, response.reply);
        } catch {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botId ? { ...m, isGeneratingAudio: false } : m
            )
          );
          speakBrowserFallback(response.reply, language);
        }
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Tony could not respond.';
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: errMsg,
          timestamp: Date.now(),
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  // Record a voice message directly inside the main Chat
  const startVoiceMessage = async () => {
    if (isRecording || isSending || isTranscribing) return;
    stopAudioPlayback();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      onMicPermissionChange('granted');
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const updateLevels = () => {
        analyser.getByteFrequencyData(freqData);
        const bars = Array.from({ length: 14 }, (_, i) => {
          const v = freqData[i] ?? 0;
          return Math.max(16, Math.min(100, Math.round((v / 255) * 100)));
        });
        setAudioLevels(bars);
        rafRef.current = requestAnimationFrame(updateLevels);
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
        cleanupRecording();
        setIsRecording(false);
        setRecordingSec(0);

        if (blob.size < 400) {
          onNotify('Voice message was too short. Hold or speak a little longer.');
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await blobToBase64(blob);
          const cleanMime = preferredMime.split(';')[0] || 'audio/webm';
          const transcript = await transcribeVoiceNote(base64, cleanMime);
          setIsTranscribing(false);
          if (!transcript.trim()) {
            onNotify('Could not hear clearly — please try speaking again.');
            return;
          }
          await handleSend(transcript, {
            audioUrl: localUrl,
            durationSec: duration,
          });
        } catch (err) {
          setIsTranscribing(false);
          onNotify(
            err instanceof Error ? err.message : 'Could not transcribe voice message.'
          );
        }
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSec(0);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      onMicPermissionChange('denied');
      onNotify('Microphone permission is required to send voice messages.');
    }
  };

  const stopVoiceMessage = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceMessage = () => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.onstop = () => {
        cleanupRecording();
        setIsRecording(false);
        setRecordingSec(0);
      };
      if (mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } else {
      cleanupRecording();
      setIsRecording(false);
      setRecordingSec(0);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      onNotify('Copy unavailable on this device.');
    }
  };

  const handleShare = async (text: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Tony — Redmi Note 14 AI Assistant',
          text,
        });
      } catch {
        // User cancelled native share
      }
    } else {
      await handleCopy('share', text);
      onNotify('Copied to clipboard for sharing.');
    }
  };

  const handleSpeak = async (msg: ChatMessage) => {
    if (msg.audioUrl) {
      playVoiceUrl(msg.id, msg.audioUrl, msg.text);
      return;
    }

    if (speakingId === msg.id) {
      stopAudioPlayback();
      return;
    }

    stopAudioPlayback();
    setSpeakingId(msg.id);

    try {
      const audioSrc = await generateStockSpeech({
        text: msg.text,
        voiceName: 'Charon',
        style:
          'Confident, charismatic, witty tech-genius inventor Tony Stack voice — smooth, sharp, friendly, and clear',
      });
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, audioUrl: audioSrc } : m))
      );
      playVoiceUrl(msg.id, audioSrc, msg.text);
    } catch {
      speakBrowserFallback(msg.text, language);
      setTimeout(() => setSpeakingId(null), 4000);
    }
  };

  const formatTime = (ts: number) =>
    new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const formatDuration = (sec?: number) => {
    const s = sec ?? 0;
    const mins = Math.floor(s / 60);
    const rem = s % 60;
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Workspace Toolbar: Auto Voice Reply + Language Switcher + Clear */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/70 dark:bg-[#111622]/70 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
            {!avatarFailed ? (
              <img
                src={STAK_AVATAR_URL}
                alt="Tony Core"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-display font-bold text-sm text-[#FF6900]">
                T
              </span>
            )}
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-semibold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">
              Tony Assistant
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Redmi Note 14 · Voice Reply · World Knowledge
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Gemini Model Selector */}
          <select
            aria-label="Gemini model"
            value={selectedModel}
            onChange={(e) =>
              setSelectedModel(e.target.value as GeminiChatModel)
            }
            className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800/90 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 focus:outline-none focus:border-[#FF6900]"
          >
            {MODEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Grounding Mode Switcher: Google Search vs Google Maps */}
          <div
            className="flex items-center p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
            role="group"
            aria-label="Grounding source"
          >
            <button
              type="button"
              onClick={() => setGroundingMode('search')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                groundingMode === 'search'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-[#FF6900]" />
              <span>Search</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setGroundingMode('maps');
                if (!locationCoords && onRequestLocation) {
                  onRequestLocation();
                }
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                groundingMode === 'maps'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-emerald-500" />
              <span>Maps</span>
            </button>
          </div>

          {/* Auto Voice Reply Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !autoVoiceReply;
              setAutoVoiceReply(next);
              if (!next) stopAudioPlayback();
              onNotify(
                next
                  ? 'Tony Auto Voice Reply ON'
                  : 'Tony Auto Voice Reply OFF (tap Listen anytime)'
              );
            }}
            aria-pressed={autoVoiceReply}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 ${
              autoVoiceReply
                ? 'bg-[#FF6900]/10 border-[#FF6900]/50 text-[#FF6900]'
                : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-600 dark:text-slate-400'
            }`}
          >
            {autoVoiceReply ? (
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Voice {autoVoiceReply ? 'On' : 'Off'}</span>
          </button>

          <div
            className="flex items-center p-1 bg-slate-100 dark:bg-slate-800/90 rounded-lg"
            role="group"
            aria-label="Response language"
          >
            {(['hinglish', 'hindi', 'english'] as StockLanguage[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[30px] ${
                  language === lang
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {lang === 'hinglish'
                  ? 'Hinglish'
                  : lang === 'hindi'
                    ? 'Hindi'
                    : 'English'}
              </button>
            ))}
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                stopAudioPlayback();
                setMessages([]);
              }}
              title="Clear conversation"
              aria-label="Clear conversation"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Feed */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="max-w-3xl mx-auto space-y-8 py-2">
            {/* Editorial Hardware Hero */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-stretch">
              <div className="md:col-span-7 flex flex-col justify-center space-y-4">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Redmi Note 14 · HyperOS AI Companion
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance leading-tight">
                  Namaste! Main hoon Tony, aapka personal AI dost.
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Mic daba kar seedha voice message bhejo aur Tony aawaz mein
                  reply dega — saath hi puri duniya ki jankari, study doubts,
                  camera vision, aur Redmi Note 14 phone controls sab ek jagah.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={startVoiceMessage}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6900] hover:bg-[#e85e00] text-white text-sm font-medium transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Mic className="w-4 h-4" />
                    Send Voice Message
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('voice')}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <Volume2 className="w-4 h-4 text-[#FF6900]" />
                    Open Tony Voice Call
                  </button>
                </div>
              </div>

              <div className="md:col-span-5 rounded-2xl overflow-hidden border border-slate-200/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 min-h-[200px]">
                {!heroFailed ? (
                  <img
                    src={HERO_WORKSPACE_URL}
                    alt="Redmi Note 14 study and productivity desk"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-800 dark:to-slate-900">
                    <span className="font-display font-bold text-xl text-slate-800 dark:text-slate-100">
                      Tony
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Redmi Note 14 Companion
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Quick Action Prompts */}
            <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
              <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Try asking Tony
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() =>
                      handleSend(item.prompt, undefined, item.grounding)
                    }
                    className="text-left p-4 rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 hover:border-[#FF6900]/50 dark:hover:border-[#FF6900]/50 transition-colors group"
                  >
                    <div className="text-xs font-medium text-[#FF6900] mb-1">
                      {item.label}
                    </div>
                    <div className="text-sm text-slate-800 dark:text-slate-200 leading-snug">
                      {item.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const isPlaying = speakingId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 mt-1 flex items-center justify-center">
                      {!avatarFailed ? (
                        <img
                          src={STAK_AVATAR_URL}
                          alt="Tony"
                          referrerPolicy="no-referrer"
                          onError={() => setAvatarFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="font-display font-bold text-xs text-[#FF6900]">
                          T
                        </span>
                      )}
                    </div>
                  )}

                  <div
                    className={`max-w-[88%] sm:max-w-[82%] space-y-2 ${
                      isUser ? 'items-end flex flex-col' : 'items-start'
                    }`}
                  >
                    <div
                      className={`rounded-2xl px-4 py-3 ${
                        isUser
                          ? 'bg-slate-900 dark:bg-[#FF6900] text-white'
                          : msg.isError
                            ? 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
                            : 'bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {msg.imagePreviewUrl && (
                        <img
                          src={msg.imagePreviewUrl}
                          alt="Attached by user"
                          referrerPolicy="no-referrer"
                          className="max-h-56 rounded-xl mb-2.5 object-cover"
                        />
                      )}

                      {/* Inline Voice Note / Voice Reply Audio Bar */}
                      {(msg.audioUrl || msg.isGeneratingAudio) && (
                        <div className="flex items-center gap-3 mb-2.5 pb-2.5 border-b border-current/10">
                          <button
                            type="button"
                            disabled={msg.isGeneratingAudio || !msg.audioUrl}
                            onClick={() =>
                              msg.audioUrl &&
                              playVoiceUrl(msg.id, msg.audioUrl, msg.text)
                            }
                            aria-label={
                              isPlaying ? 'Pause voice reply' : 'Play voice reply'
                            }
                            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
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

                          <div className="flex-1 flex items-center gap-1 h-6 min-w-[110px]">
                            {[34, 66, 48, 86, 62, 40, 92, 60, 48, 76, 44, 68].map(
                              (h, idx) => (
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
                              )
                            )}
                          </div>

                          <span className="text-[11px] font-mono tabular-nums opacity-80 shrink-0">
                            {msg.isGeneratingAudio
                              ? 'Speaking...'
                              : msg.durationSec
                                ? formatDuration(msg.durationSec)
                                : isUser
                                  ? 'Voice'
                                  : 'Tony Voice'}
                          </span>
                        </div>
                      )}

                      {isUser ? (
                        <p className="text-[15px] leading-relaxed whitespace-pre-wrap">
                          {msg.text}
                        </p>
                      ) : (
                        <div className="stock-prose">
                          <Markdown>{msg.text}</Markdown>
                        </div>
                      )}

                      {/* Phone Actions Executed Inline */}
                      {msg.actions && msg.actions.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                          {msg.actions.map((act, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                              <span>Redmi Note 14 action · {act.summary}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Grounded Google Search & Google Maps Sources */}
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            {msg.sources.some((s) => s.kind === 'maps')
                              ? 'Google Maps Places & Sources'
                              : 'Google Search Grounding Sources'}
                          </div>
                          <div className="flex flex-col gap-1.5 text-xs">
                            {msg.sources.map((src, idx) => (
                              <div key={idx} className="space-y-0.5">
                                <a
                                  href={src.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={`inline-flex items-center gap-1.5 hover:underline max-w-full ${
                                    src.kind === 'maps'
                                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                      : 'text-blue-600 dark:text-blue-400'
                                  }`}
                                >
                                  {src.kind === 'maps' ? (
                                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                                  ) : (
                                    <Globe className="w-3 h-3 shrink-0" />
                                  )}
                                  <span className="truncate">{src.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                                {src.snippet && (
                                  <p className="pl-5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                    “{src.snippet}”
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Unboxed Metadata + Message Controls */}
                    <div className="flex items-center gap-3 px-1 text-xs text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">
                        {formatTime(msg.timestamp)}
                      </span>
                      {!isUser && !msg.isError && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => handleSpeak(msg)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                          >
                            {isPlaying ? (
                              <>
                                <VolumeX className="w-3.5 h-3.5 text-[#FF6900]" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-3.5 h-3.5" />
                                <span>Listen</span>
                              </>
                            )}
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.text)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#FF6900]" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => handleShare(msg.text)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Share</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {(isSending || isTranscribing) && (
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-[#FF6900]" />
                </div>
                <div className="text-sm text-slate-500 dark:text-slate-400">
                  {isTranscribing
                    ? 'Listening to your voice message...'
                    : 'Tony is thinking...'}
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Composer Bar with Built-In Voice Message Recorder */}
      <div className="border-t border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#111622]/90 backdrop-blur-md px-3 sm:px-6 py-3">
        <div className="max-w-3xl mx-auto">
          {pendingImage && (
            <div className="mb-2.5 flex items-center gap-3">
              <div className="relative inline-block">
                <img
                  src={pendingImage.previewUrl}
                  alt="Upload preview"
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
                />
                <button
                  type="button"
                  onClick={() => setPendingImage(null)}
                  aria-label="Remove attached image"
                  className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Photo ready for Tony analysis
              </span>
            </div>
          )}

          {isRecording ? (
            /* Live Voice Message Recorder Bar inside Main Chat */
            <div className="flex items-center justify-between gap-3 bg-[#FF6900]/10 dark:bg-[#FF6900]/15 border border-[#FF6900]/40 rounded-2xl px-3 py-2">
              <button
                type="button"
                onClick={cancelVoiceMessage}
                aria-label="Cancel voice recording"
                className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex-1 min-w-0 flex items-center gap-3">
                <span className="font-mono text-xs font-semibold tabular-nums text-[#FF6900] shrink-0">
                  {formatDuration(recordingSec)}
                </span>
                <div className="flex-1 flex items-end gap-1 h-7 overflow-hidden">
                  {audioLevels.map((lvl, idx) => (
                    <span
                      key={idx}
                      style={{ height: `${lvl}%` }}
                      className="w-1.5 rounded-full bg-[#FF6900] transition-all duration-100"
                    />
                  ))}
                </div>
                <span className="hidden sm:inline text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  Recording for Tony...
                </span>
              </div>

              <button
                type="button"
                onClick={stopVoiceMessage}
                aria-label="Stop and send voice message"
                className="min-h-[44px] px-4 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Send Voice</span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-center gap-1.5 sm:gap-2 bg-slate-100/90 dark:bg-slate-800/80 rounded-2xl px-2 py-1.5 border border-transparent focus-within:border-[#FF6900]/50 transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImagePick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach image"
                title="Attach image"
                className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 transition-colors shrink-0"
              >
                <ImagePlus className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => onOpenCameraMode('identify')}
                aria-label="Open camera"
                title="Open Redmi Note 14 Camera"
                className="min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 transition-colors shrink-0"
              >
                <Camera className="w-5 h-5" />
              </button>

              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask Tony or tap mic to send a voice message..."
                className="flex-1 min-w-0 bg-transparent text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none px-1 py-2.5"
              />

              {/* Direct Mic Voice Message Button */}
              <button
                type="button"
                disabled={isSending || isTranscribing}
                onClick={startVoiceMessage}
                aria-label="Record and send voice message"
                title="Record voice message (Tony replies by voice)"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-white dark:bg-slate-700 text-[#FF6900] hover:bg-[#FF6900] hover:text-white disabled:opacity-40 transition-colors shrink-0 shadow-xs"
              >
                <Mic className="w-5 h-5" />
              </button>

              <button
                type="submit"
                disabled={
                  isSending || isTranscribing || (!input.trim() && !pendingImage)
                }
                aria-label="Send message"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#FF6900] hover:bg-[#e55e00] disabled:opacity-40 text-white transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
