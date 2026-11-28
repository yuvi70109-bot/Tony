import type {
  CameraVisionMode,
  DeviceAction,
  GeminiChatModel,
  GroundingMode,
  GroundingSource,
  StockLanguage,
  StudyQuiz,
  VoiceName,
} from '../types/stock';

export interface ChatResponsePayload {
  reply: string;
  actions: DeviceAction[];
  sources: GroundingSource[];
  modelUsed?: string;
}

export async function sendStockChat(payload: {
  message: string;
  history: Array<{ role: 'user' | 'model'; text: string }>;
  persona?: 'assistant' | 'buddy' | 'study' | 'tony_stack';
  language: StockLanguage;
  model?: GeminiChatModel;
  groundingMode?: GroundingMode;
  location?: { lat: number; lng: number } | null;
  deviceContext?: Record<string, unknown>;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<ChatResponsePayload> {
  const res = await fetch('/api/stock/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Could not reach Tony right now.');
  }
  return {
    reply: data.reply || '',
    actions: Array.isArray(data.actions) ? data.actions : [],
    sources: Array.isArray(data.sources) ? data.sources : [],
    modelUsed: data.modelUsed,
  };
}

export async function generateStudioImage(payload: {
  prompt: string;
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3';
  imageSize?: '1K' | '2K' | '4K';
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ imageDataUrl: string; text: string; model: string }> {
  const res = await fetch('/api/studio/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Image generation failed.');
  }
  return {
    imageDataUrl: data.imageDataUrl,
    text: data.text || '',
    model: data.model || 'gemini-nano-banana-2.1',
  };
}

export async function generateStudioVideo(payload: {
  prompt: string;
  aspectRatio: '16:9' | '9:16';
  duration?: '5s' | '10s' | '15s';
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ videoUrl: string; mimeType: string; model: string }> {
  const res = await fetch('/api/studio/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Video generation failed.');
  }
  const mimeType = data.mimeType || 'video/mp4';
  const videoUrl = data.videoBase64
    ? `data:${mimeType};base64,${data.videoBase64}`
    : data.videoUri || '';
  return {
    videoUrl,
    mimeType,
    model: data.model || 'gemini-omni-1.2-flash',
  };
}

export async function generateStudioMusic(payload: {
  prompt: string;
  mode: 'clip' | 'pro';
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<{ audioUrl: string; mimeType: string; lyrics: string; model: string }> {
  const res = await fetch('/api/studio/music', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Music generation failed.');
  }
  const mimeType = data.mimeType || 'audio/wav';
  const binary = atob(data.audioBase64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return {
    audioUrl: URL.createObjectURL(blob),
    mimeType,
    lyrics: data.lyrics || '',
    model: data.model || 'lyria-3-clip-preview',
  };
}

export async function transcribeVoiceNote(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const res = await fetch('/api/stock/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Voice transcription failed.');
  }
  return data.transcript || '';
}

export async function generateStockSpeech(payload: {
  text: string;
  voiceName?: VoiceName;
  style?: string;
}): Promise<string> {
  const res = await fetch('/api/stock/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Speech generation failed.');
  }
  return `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`;
}

export async function analyzeCameraFrame(payload: {
  imageBase64: string;
  mimeType?: string;
  mode: CameraVisionMode;
  prompt?: string;
  language: StockLanguage;
}): Promise<{ analysis: string; sources: GroundingSource[] }> {
  const res = await fetch('/api/stock/vision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Camera analysis failed.');
  }
  return {
    analysis: data.analysis || '',
    sources: Array.isArray(data.sources) ? data.sources : [],
  };
}

export async function generateStudyQuiz(payload: {
  subject: string;
  topic: string;
  difficulty: string;
  count: number;
  language: StockLanguage;
}): Promise<StudyQuiz> {
  const res = await fetch('/api/stock/study-quiz', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Quiz generation failed.');
  }
  return data as StudyQuiz;
}

export async function generateStudyNotes(payload: {
  subject: string;
  topic: string;
  language: StockLanguage;
}): Promise<{ notes: string; sources: GroundingSource[] }> {
  const res = await fetch('/api/stock/study-notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Notes generation failed.');
  }
  return {
    notes: data.notes || '',
    sources: Array.isArray(data.sources) ? data.sources : [],
  };
}

export function playTimerChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.18);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.18 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.18);
      osc.stop(ctx.currentTime + i * 0.18 + 0.38);
    });
  } catch {
    // Ignore autoplay restrictions
  }
}

export function speakBrowserFallback(text: string, lang: StockLanguage) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*#_`~]/g, '').slice(0, 500);
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = lang === 'hindi' ? 'hi-IN' : 'en-IN';
    utterance.rate = 1.02;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
