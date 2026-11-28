import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Mic,
  Music,
  Send,
  Sparkles,
  Square,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { PermissionStatusState } from '../types/stock';
import {
  blobToBase64,
  generateStudioImage,
  generateStudioMusic,
  generateStudioVideo,
  transcribeVoiceNote,
} from '../services/api';

type StudioTab = 'video' | 'image' | 'music' | 'transcribe';

interface CreativeStudioProps {
  onMicPermissionChange: (state: PermissionStatusState) => void;
  onSendTranscriptToChat: (text: string) => void;
  onNotify: (msg: string) => void;
}

export function CreativeStudio({
  onMicPermissionChange,
  onSendTranscriptToChat,
  onNotify,
}: CreativeStudioProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('video');

  // --- VIDEO STATE (gemini-omni-1.2-flash — Text-to-Video & Animate Image) ---
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoAspect, setVideoAspect] = useState<'16:9' | '9:16'>('16:9');
  const [videoDuration, setVideoDuration] = useState<'5s' | '10s' | '15s'>('5s');
  const [videoSourceImage, setVideoSourceImage] = useState<{
    previewUrl: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [generatedVideo, setGeneratedVideo] = useState<{
    url: string;
    aspect: '16:9' | '9:16';
    prompt: string;
  } | null>(null);
  const videoFileRef = useRef<HTMLInputElement>(null);

  // --- IMAGE STATE (gemini-nano-banana-2.1 — Create & Edit) ---
  const [imagePrompt, setImagePrompt] = useState('');
  const [imageAspect, setImageAspect] = useState<'1:1' | '16:9' | '9:16' | '4:3'>('1:1');
  const [imageSize, setImageSize] = useState<'1K' | '2K' | '4K'>('1K');
  const [editSourceImage, setEditSourceImage] = useState<{
    previewUrl: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [generatedImages, setGeneratedImages] = useState<
    Array<{ id: string; dataUrl: string; prompt: string; caption: string }>
  >([]);
  const imageFileRef = useRef<HTMLInputElement>(null);

  // --- MUSIC STATE (lyria-3-clip-preview / lyria-3-pro-preview) ---
  const [musicPrompt, setMusicPrompt] = useState('');
  const [musicMode, setMusicMode] = useState<'clip' | 'pro'>('clip');
  const [musicSourceImage, setMusicSourceImage] = useState<{
    previewUrl: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [generatedTrack, setGeneratedTrack] = useState<{
    audioUrl: string;
    lyrics: string;
    model: string;
    prompt: string;
  } | null>(null);
  const musicFileRef = useRef<HTMLInputElement>(null);

  // --- TRANSCRIBE STATE (gemini-3.5-transcribe) ---
  const [isRecording, setIsRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [audioLevels, setAudioLevels] = useState<number[]>(
    Array.from({ length: 18 }, () => 18)
  );
  const [transcribeLoading, setTranscribeLoading] = useState(false);
  const [transcribeError, setTranscribeError] = useState<string | null>(null);
  const [transcriptText, setTranscriptText] = useState('');
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [copiedTranscript, setCopiedTranscript] = useState(false);

  const audioUploadRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const cleanupMic = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
    }
    audioCtxRef.current = null;
    setAudioLevels(Array.from({ length: 18 }, () => 18));
  };

  useEffect(() => {
    return () => cleanupMic();
  }, []);

  const pickImageFile = async (
    file: File | undefined,
    setter: (
      val: { previewUrl: string; base64: string; mimeType: string } | null
    ) => void
  ) => {
    if (!file) return;
    try {
      const base64 = await blobToBase64(file);
      setter({
        previewUrl: URL.createObjectURL(file),
        base64,
        mimeType: file.type || 'image/png',
      });
    } catch {
      onNotify('Could not read the selected image.');
    }
  };

  // Generate Video (Text-to-Video or Animate Image)
  const handleGenerateVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!videoPrompt.trim() && !videoSourceImage) || videoLoading) return;
    setVideoLoading(true);
    setVideoError(null);
    try {
      const res = await generateStudioVideo({
        prompt: videoPrompt.trim(),
        aspectRatio: videoAspect,
        duration: videoDuration,
        imageBase64: videoSourceImage?.base64,
        imageMimeType: videoSourceImage?.mimeType,
      });
      setGeneratedVideo({
        url: res.videoUrl,
        aspect: videoAspect,
        prompt: videoPrompt.trim() || 'Animated image clip',
      });
      onNotify('Video generated with gemini-omni-1.2-flash!');
    } catch (err) {
      setVideoError(
        err instanceof Error ? err.message : 'Video generation failed.'
      );
    } finally {
      setVideoLoading(false);
    }
  };

  // Create or Edit Image
  const handleGenerateImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imagePrompt.trim() || imageLoading) return;
    setImageLoading(true);
    setImageError(null);
    try {
      const res = await generateStudioImage({
        prompt: imagePrompt.trim(),
        aspectRatio: imageAspect,
        imageSize,
        imageBase64: editSourceImage?.base64,
        imageMimeType: editSourceImage?.mimeType,
      });
      setGeneratedImages((prev) => [
        {
          id: `img-${Date.now()}`,
          dataUrl: res.imageDataUrl,
          prompt: imagePrompt.trim(),
          caption: res.text,
        },
        ...prev,
      ]);
      onNotify('Image ready with gemini-nano-banana-2.1!');
    } catch (err) {
      setImageError(
        err instanceof Error ? err.message : 'Image generation failed.'
      );
    } finally {
      setImageLoading(false);
    }
  };

  // Send a generated image directly into Video Tab for Image-to-Video animation
  const sendImageToAnimate = (dataUrl: string, prompt: string) => {
    const commaIdx = dataUrl.indexOf(',');
    const meta = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = meta.match(/data:(.*?);base64/);
    setVideoSourceImage({
      previewUrl: dataUrl,
      base64,
      mimeType: mimeMatch?.[1] || 'image/png',
    });
    setVideoPrompt(`Cinematic smooth motion: ${prompt}`);
    setActiveTab('video');
    onNotify('Image loaded in Animate to Video!');
  };

  // Generate Music (Lyria Clip / Pro)
  const handleGenerateMusic = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!musicPrompt.trim() && !musicSourceImage) || musicLoading) return;
    setMusicLoading(true);
    setMusicError(null);
    try {
      const res = await generateStudioMusic({
        prompt: musicPrompt.trim(),
        mode: musicMode,
        imageBase64: musicSourceImage?.base64,
        imageMimeType: musicSourceImage?.mimeType,
      });
      setGeneratedTrack({
        audioUrl: res.audioUrl,
        lyrics: res.lyrics,
        model: res.model,
        prompt: musicPrompt.trim() || 'Image-inspired track',
      });
      onNotify(`Track generated with ${res.model}!`);
    } catch (err) {
      setMusicError(
        err instanceof Error ? err.message : 'Music generation failed.'
      );
    } finally {
      setMusicLoading(false);
    }
  };

  // Start Microphone Recording for gemini-3.5-transcribe
  const startTranscriptionRecording = async () => {
    if (isRecording || transcribeLoading) return;
    setTranscribeError(null);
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
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const updateBars = () => {
        analyser.getByteFrequencyData(freqData);
        setAudioLevels(
          Array.from({ length: 18 }, (_, i) =>
            Math.max(16, Math.min(100, Math.round(((freqData[i] ?? 0) / 255) * 100)))
          )
        );
        rafRef.current = requestAnimationFrame(updateBars);
      };
      updateBars();

      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const rec = new MediaRecorder(stream, { mimeType: mime });
      mediaRecorderRef.current = rec;
      chunksRef.current = [];

      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      rec.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: mime });
        cleanupMic();
        setIsRecording(false);
        setRecSec(0);
        if (blob.size < 300) {
          onNotify('Recording too short — speak for at least 1 second.');
          return;
        }
        setRecordedAudioUrl(URL.createObjectURL(blob));
        setTranscribeLoading(true);
        try {
          const base64 = await blobToBase64(blob);
          const cleanMime = mime.split(';')[0] || 'audio/webm';
          const text = await transcribeVoiceNote(base64, cleanMime);
          setTranscriptText(text);
          onNotify('Audio transcribed with gemini-3.5-transcribe!');
        } catch (err) {
          setTranscribeError(
            err instanceof Error ? err.message : 'Audio transcription failed.'
          );
        } finally {
          setTranscribeLoading(false);
        }
      };

      rec.start();
      setIsRecording(true);
      setRecSec(0);
      timerRef.current = window.setInterval(() => {
        setRecSec((s) => s + 1);
      }, 1000);
    } catch {
      onMicPermissionChange('denied');
      setTranscribeError('Microphone permission is required to record audio.');
    }
  };

  const stopTranscriptionRecording = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== 'inactive'
    ) {
      mediaRecorderRef.current.stop();
    }
  };

  const handleAudioFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setTranscribeError(null);
    setTranscribeLoading(true);
    setRecordedAudioUrl(URL.createObjectURL(file));
    try {
      const base64 = await blobToBase64(file);
      const text = await transcribeVoiceNote(base64, file.type || 'audio/mp3');
      setTranscriptText(text);
      onNotify('Audio file transcribed with gemini-3.5-transcribe!');
    } catch (err) {
      setTranscribeError(
        err instanceof Error ? err.message : 'Audio transcription failed.'
      );
    } finally {
      setTranscribeLoading(false);
    }
  };

  const handleCopyTranscript = async () => {
    if (!transcriptText.trim()) return;
    try {
      await navigator.clipboard.writeText(transcriptText);
      setCopiedTranscript(true);
      setTimeout(() => setCopiedTranscript(false), 1800);
    } catch {
      onNotify('Clipboard copy unavailable.');
    }
  };

  const TABS: Array<{
    id: StudioTab;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'video',
      label: 'Video & Animate',
      subtitle: 'gemini-omni-1.2-flash',
      icon: Film,
    },
    {
      id: 'image',
      label: 'Image Studio',
      subtitle: 'gemini-nano-banana-2.1',
      icon: ImageIcon,
    },
    {
      id: 'music',
      label: 'Music Studio',
      subtitle: 'Lyria 3 Clip & Pro',
      icon: Music,
    },
    {
      id: 'transcribe',
      label: 'Transcribe',
      subtitle: 'gemini-3.5-transcribe',
      icon: AudioLines,
    },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Studio Sub-Navigation Header */}
      <div className="px-4 sm:px-6 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-[#111622]/85 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#FF6900]" />
              Tony Creative Studio
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate Video, Animate Photos, Create & Edit Images, Compose Music, and Transcribe Audio
            </p>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#FF6900] border-[#FF6900] text-white'
                      : 'bg-slate-100 dark:bg-slate-800/90 border-transparent text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Studio Scrollable Workspace */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* ================= VIDEO & ANIMATE IMAGE TAB ================= */}
          {activeTab === 'video' && (
            <div className="space-y-5">
              <form
                onSubmit={handleGenerateVideo}
                className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      Text-to-Video & Animate Photo
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Powered by gemini-omni-1.2-flash via Interactions API (16:9 Landscape or 9:16 Portrait)
                    </p>
                  </div>
                </div>

                {/* Optional Photo Upload for Image-to-Video Animation */}
                <div>
                  <input
                    ref={videoFileRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      pickImageFile(e.target.files?.[0], setVideoSourceImage);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  {videoSourceImage ? (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                      <img
                        src={videoSourceImage.previewUrl}
                        alt="Starting frame"
                        className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Image-to-Video Mode Active
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Describe how this photo should animate and move.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setVideoSourceImage(null)}
                        aria-label="Remove reference photo"
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => videoFileRef.current?.click()}
                      className="w-full py-3 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#FF6900] text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4 text-[#FF6900]" />
                      Upload Photo to Animate into Video (Optional — leave empty for Text-to-Video)
                    </button>
                  )}
                </div>

                <textarea
                  rows={3}
                  value={videoPrompt}
                  onChange={(e) => setVideoPrompt(e.target.value)}
                  placeholder={
                    videoSourceImage
                      ? 'Describe the motion... e.g. Camera slowly orbits while neon raindrops shimmer and clouds drift overhead'
                      : 'Describe your video... e.g. Cinematic aerial drone shot over glowing futuristic Mumbai skyline at golden sunset'
                  }
                  className="w-full rounded-xl bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700/80 px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#FF6900]"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {(['16:9', '9:16'] as const).map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setVideoAspect(ratio)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                            videoAspect === ratio
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {ratio === '16:9' ? '16:9 Landscape' : '9:16 Portrait'}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {(['5s', '10s', '15s'] as const).map((dur) => (
                        <button
                          key={dur}
                          type="button"
                          onClick={() => setVideoDuration(dur)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                            videoDuration === dur
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {dur}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={videoLoading || (!videoPrompt.trim() && !videoSourceImage)}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55f00] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {videoLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Generating Video...
                      </>
                    ) : (
                      <>
                        <Film className="w-4 h-4" />
                        {videoSourceImage ? 'Animate Photo' : 'Generate Video'}
                      </>
                    )}
                  </button>
                </div>

                {videoError && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    {videoError}
                  </div>
                )}
              </form>

              {generatedVideo && (
                <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {generatedVideo.prompt} ({generatedVideo.aspect})
                    </span>
                    <a
                      href={generatedVideo.url}
                      download="stack-ai-video.mp4"
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-[#FF6900] text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download MP4
                    </a>
                  </div>
                  <div className="flex justify-center bg-black rounded-xl overflow-hidden">
                    <video
                      src={generatedVideo.url}
                      controls
                      autoPlay
                      loop
                      playsInline
                      className={
                        generatedVideo.aspect === '9:16'
                          ? 'max-h-[480px] aspect-[9/16]'
                          : 'w-full aspect-video'
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= IMAGE CREATE & EDIT TAB ================= */}
          {activeTab === 'image' && (
            <div className="space-y-5">
              <form
                onSubmit={handleGenerateImage}
                className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
              >
                <div>
                  <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    Create & Edit Images
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Powered by gemini-nano-banana-2.1 — create from scratch or upload a photo to edit with text
                  </p>
                </div>

                <div>
                  <input
                    ref={imageFileRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      pickImageFile(e.target.files?.[0], setEditSourceImage);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  {editSourceImage ? (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                      <img
                        src={editSourceImage.previewUrl}
                        alt="Source to edit"
                        className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          Image Edit Mode Active
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Type what you want to add, remove, or transform in this image.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditSourceImage(null)}
                        aria-label="Remove image to edit"
                        className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => imageFileRef.current?.click()}
                      className="w-full py-3 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#FF6900] text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-[#FF6900]" />
                      Upload Image to Edit (Optional — leave empty to create new image)
                    </button>
                  )}
                </div>

                <textarea
                  rows={3}
                  value={imagePrompt}
                  onChange={(e) => setImagePrompt(e.target.value)}
                  placeholder={
                    editSourceImage
                      ? 'Describe your edit... e.g. Add dramatic cyberpunk sunset lighting and futuristic sunglasses'
                      : 'Describe the image to create... e.g. Hyper-detailed futuristic Redmi smartphone floating above holographic orange rings, studio product shot'
                  }
                  className="w-full rounded-xl bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700/80 px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#FF6900]"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {(['1:1', '16:9', '9:16', '4:3'] as const).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setImageAspect(r)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                            imageAspect === r
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      {(['1K', '2K', '4K'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setImageSize(sz)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                            imageSize === sz
                              ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={imageLoading || !imagePrompt.trim()}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55f00] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {imageLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Rendering...
                      </>
                    ) : (
                      <>
                        <Wand2 className="w-4 h-4" />
                        {editSourceImage ? 'Edit Image' : 'Create Image'}
                      </>
                    )}
                  </button>
                </div>

                {imageError && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    {imageError}
                  </div>
                )}
              </form>

              {generatedImages.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {generatedImages.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-2xl overflow-hidden bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 flex flex-col"
                    >
                      <img
                        src={item.dataUrl}
                        alt={item.prompt}
                        className="w-full aspect-square object-cover bg-slate-900"
                      />
                      <div className="p-3.5 space-y-2.5">
                        <p className="text-xs text-slate-700 dark:text-slate-200 line-clamp-2">
                          {item.prompt}
                        </p>
                        <div className="flex items-center gap-2">
                          <a
                            href={item.dataUrl}
                            download={`stack-ai-${item.id}.png`}
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-slate-200 dark:hover:bg-slate-700"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Save
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              sendImageToAnimate(item.dataUrl, item.prompt)
                            }
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#FF6900]/15 text-[#FF6900] text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[#FF6900]/25 cursor-pointer"
                          >
                            <Film className="w-3.5 h-3.5" />
                            Animate
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ================= MUSIC STUDIO TAB (LYRIA) ================= */}
          {activeTab === 'music' && (
            <div className="space-y-5">
              <form
                onSubmit={handleGenerateMusic}
                className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
              >
                <div>
                  <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    AI Music Composer
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Compose 30s clips (lyria-3-clip-preview) or full-length tracks (lyria-3-pro-preview) from text or image
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {[
                    'Upbeat Bollywood synth-pop beat with warm acoustic guitar and energetic bassline',
                    'Lo-fi Hindi study beats with soft rain, Rhodes piano, and relaxing chill drums',
                    'Epic Tony Stark superhero orchestral rock theme with electric guitars and brass',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMusicPrompt(preset)}
                      className="text-left px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800/90 hover:border-[#FF6900]/50 border border-transparent text-xs text-slate-700 dark:text-slate-300 truncate max-w-full cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <div>
                  <input
                    ref={musicFileRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      pickImageFile(e.target.files?.[0], setMusicSourceImage);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  {musicSourceImage ? (
                    <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700">
                      <img
                        src={musicSourceImage.previewUrl}
                        alt="Music inspiration"
                        className="w-12 h-12 rounded-lg object-cover"
                      />
                      <span className="flex-1 text-xs text-slate-700 dark:text-slate-200">
                        Inspiration photo attached
                      </span>
                      <button
                        type="button"
                        onClick={() => setMusicSourceImage(null)}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => musicFileRef.current?.click()}
                      className="w-full py-2.5 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-[#FF6900] text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4 text-[#FF6900]" />
                      Add Inspiration Image (Optional)
                    </button>
                  )}
                </div>

                <textarea
                  rows={3}
                  value={musicPrompt}
                  onChange={(e) => setMusicPrompt(e.target.value)}
                  placeholder="Describe mood, genre, instruments, tempo, or lyrics..."
                  className="w-full rounded-xl bg-slate-100/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-700/80 px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#FF6900]"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setMusicMode('clip')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                        musicMode === 'clip'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Lyria Clip (30s)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMusicMode('pro')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
                        musicMode === 'pro'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Lyria Pro (Full Track)
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={musicLoading || (!musicPrompt.trim() && !musicSourceImage)}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55f00] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {musicLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Composing...
                      </>
                    ) : (
                      <>
                        <Music className="w-4 h-4" />
                        Generate Music
                      </>
                    )}
                  </button>
                </div>

                {musicError && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    {musicError}
                  </div>
                )}
              </form>

              {generatedTrack && (
                <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                        {generatedTrack.prompt}
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Generated with {generatedTrack.model}
                      </p>
                    </div>
                    <a
                      href={generatedTrack.audioUrl}
                      download="stack-ai-music.wav"
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-[#FF6900] text-white text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download WAV
                    </a>
                  </div>
                  <audio
                    src={generatedTrack.audioUrl}
                    controls
                    className="w-full"
                  />
                  {generatedTrack.lyrics && (
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                        Lyrics & Notes
                      </p>
                      <pre className="text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-sans leading-relaxed">
                        {generatedTrack.lyrics}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ================= AUDIO TRANSCRIPTION TAB (gemini-3.5-transcribe) ================= */}
          {activeTab === 'transcribe' && (
            <div className="space-y-5">
              <div className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
                <div>
                  <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    Microphone Audio Transcriber
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Powered by gemini-3.5-transcribe — speak into your Redmi Note 14 mic or upload an audio recording for accurate transcription
                  </p>
                </div>

                {/* Live Mic Recorder Box */}
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col items-center gap-4">
                  <div className="flex items-end justify-center gap-1.5 h-12 w-full max-w-xs">
                    {audioLevels.map((lvl, idx) => (
                      <span
                        key={idx}
                        style={{ height: `${isRecording ? lvl : 18}%` }}
                        className={`w-1.5 rounded-full transition-all duration-100 ${
                          isRecording
                            ? 'bg-[#FF6900]'
                            : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {!isRecording ? (
                      <button
                        type="button"
                        disabled={transcribeLoading}
                        onClick={startTranscriptionRecording}
                        className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-[#FF6900] hover:bg-[#e55f00] disabled:opacity-45 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Mic className="w-4 h-4" />
                        Start Microphone Recording
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopTranscriptionRecording}
                        className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Square className="w-4 h-4 fill-current" />
                        Stop & Transcribe ({Math.floor(recSec / 60)}:
                        {(recSec % 60).toString().padStart(2, '0')})
                      </button>
                    )}

                    <input
                      ref={audioUploadRef}
                      type="file"
                      accept="audio/*"
                      onChange={handleAudioFileUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isRecording || transcribeLoading}
                      onClick={() => audioUploadRef.current?.click()}
                      className="min-h-[46px] px-4 py-2.5 rounded-2xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-[#FF6900] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Upload Audio File
                    </button>
                  </div>

                  {transcribeLoading && (
                    <div className="flex items-center gap-2 text-xs text-[#FF6900] font-medium">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Transcribing audio with gemini-3.5-transcribe...
                    </div>
                  )}
                </div>

                {transcribeError && (
                  <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                    {transcribeError}
                  </div>
                )}

                {recordedAudioUrl && (
                  <audio src={recordedAudioUrl} controls className="w-full" />
                )}

                {transcriptText && (
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                        Transcript (gemini-3.5-transcribe)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyTranscript}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedTranscript ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendTranscriptToChat(transcriptText)}
                          className="px-2.5 py-1 rounded-lg bg-[#FF6900] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          Ask Tony
                        </button>
                      </div>
                    </div>
                    <p className="text-sm text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                      {transcriptText}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
