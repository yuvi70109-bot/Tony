import React, { useCallback, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  BookMarked,
  Camera,
  Download,
  ExternalLink,
  Flashlight,
  ImagePlus,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Volume2,
  X,
} from 'lucide-react';
import type {
  CameraVisionMode,
  GroundingSource,
  PermissionStatusState,
  StockLanguage,
} from '../types/stock';
import {
  analyzeCameraFrame,
  blobToBase64,
  generateStockSpeech,
  speakBrowserFallback,
} from '../services/api';

const VISION_MODES: Array<{ id: CameraVisionMode; label: string; hint: string }> = [
  {
    id: 'solve_study',
    label: 'Solve Study',
    hint: 'Point at any math problem, diagram, or textbook question',
  },
  {
    id: 'identify',
    label: 'Identify',
    hint: 'Identify objects, gadgets, plants, monuments, or labels',
  },
  {
    id: 'translate',
    label: 'Translate',
    hint: 'Scan printed or handwritten text to translate cleanly',
  },
  {
    id: 'ask',
    label: 'Custom Ask',
    hint: 'Add your own question about whatever is in view',
  },
];

interface CameraVisionProps {
  initialMode: CameraVisionMode;
  language: StockLanguage;
  cameraPermission: PermissionStatusState;
  onCameraPermissionChange: (state: PermissionStatusState) => void;
  onSaveNote: (title: string, content: string, subject: string) => void;
  onNotify: (msg: string) => void;
}

export function CameraVision({
  initialMode,
  language,
  cameraPermission,
  onCameraPermissionChange,
  onSaveNote,
  onNotify,
}: CameraVisionProps) {
  const [mode, setMode] = useState<CameraVisionMode>(initialMode);
  const [permissionApproved, setPermissionApproved] = useState(
    cameraPermission === 'granted'
  );
  const [streamActive, setStreamActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [capturedImage, setCapturedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
  } | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisText, setAnalysisText] = useState('');
  const [analysisSources, setAnalysisSources] = useState<GroundingSource[]>([]);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStreamActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const startCameraStream = useCallback(
    async (targetFacing: 'environment' | 'user') => {
      stopCameraStream();
      setCameraError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          'Camera API is not supported in this browser. You can upload a photo below.'
        );
        onCameraPermissionChange('unsupported');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        streamRef.current = stream;
        onCameraPermissionChange('granted');
        setPermissionApproved(true);
        setStreamActive(true);

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        // Check real hardware torch support (Redmi Note 14 Android Chrome)
        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === 'function') {
          const caps = track.getCapabilities() as { torch?: boolean };
          setTorchSupported(Boolean(caps.torch));
        }
      } catch (err) {
        const message =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission was denied. Please allow camera access in your browser settings, or upload a photo below.'
            : 'Could not start camera hardware on this device. You can still upload a photo for Stock Vision.';
        setCameraError(message);
        onCameraPermissionChange('denied');
      }
    },
    [onCameraPermissionChange, stopCameraStream]
  );

  // Stop stream when unmounting
  useEffect(() => {
    return () => {
      stopCameraStream();
      audioRef.current?.pause();
    };
  }, [stopCameraStream]);

  // Attach video element when streamActive toggles
  useEffect(() => {
    if (streamActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [streamActive]);

  const handleAllowCamera = () => {
    startCameraStream(facingMode);
  };

  const handleSwitchCamera = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (streamActive) {
      startCameraStream(next);
    }
  };

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    const next = !torchOn;
    if (track && torchSupported) {
      try {
        await track.applyConstraints({
          advanced: [{ torch: next } as MediaTrackConstraintSet],
        });
        setTorchOn(next);
        onNotify(next ? 'Camera flash ON' : 'Camera flash OFF');
        return;
      } catch {
        // Fallback notice
      }
    }
    setTorchOn(next);
    onNotify(
      next
        ? 'Screen fill light enabled (hardware torch unavailable here)'
        : 'Fill light turned off'
    );
  };

  const runVisionAnalysis = async (
    base64: string,
    mimeType: string,
    selectedMode: CameraVisionMode
  ) => {
    setIsAnalyzing(true);
    setAnalysisText('');
    setAnalysisSources([]);
    try {
      const res = await analyzeCameraFrame({
        imageBase64: base64,
        mimeType,
        mode: selectedMode,
        prompt: customPrompt,
        language,
      });
      setAnalysisText(res.analysis);
      setAnalysisSources(res.sources);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Stock Vision analysis failed.';
      setAnalysisText(`Error: ${msg}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCaptureSnapshot = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const w = video.videoWidth || 1280;
    const h = video.videoHeight || 720;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64 = dataUrl.split(',')[1] || '';

    setCapturedImage({ dataUrl, base64, mimeType: 'image/jpeg' });
    stopCameraStream();
    runVisionAnalysis(base64, 'image/jpeg', mode);
  };

  const handleGalleryUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const base64 = await blobToBase64(file);
      const dataUrl = URL.createObjectURL(file);
      const mimeType = file.type || 'image/jpeg';
      stopCameraStream();
      setCapturedImage({ dataUrl, base64, mimeType });
      runVisionAnalysis(base64, mimeType, mode);
    } catch {
      onNotify('Failed to load selected photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadSnapshot = () => {
    if (!capturedImage) return;
    const link = document.createElement('a');
    link.href = capturedImage.dataUrl;
    link.download = `stock-ai-redmi-note14-${Date.now()}.jpg`;
    link.click();
    onNotify('Snapshot downloaded.');
  };

  const handleSpeakResult = async () => {
    if (!analysisText) return;
    if (isSpeaking) {
      audioRef.current?.pause();
      window.speechSynthesis?.cancel();
      setIsSpeaking(false);
      return;
    }
    setIsSpeaking(true);
    try {
      const src = await generateStockSpeech({
        text: analysisText,
        voiceName: 'Kore',
        style: 'Clear, helpful tutor explaining what is in the camera photo',
      });
      const audio = new Audio(src);
      audioRef.current = audio;
      audio.onended = () => setIsSpeaking(false);
      audio.onerror = () => setIsSpeaking(false);
      await audio.play();
    } catch {
      speakBrowserFallback(analysisText, language);
      setTimeout(() => setIsSpeaking(false), 4000);
    }
  };

  const currentModeInfo =
    VISION_MODES.find((m) => m.id === mode) || VISION_MODES[0];

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
      <canvas ref={canvasRef} className="hidden" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleGalleryUpload}
        className="hidden"
      />

      <div className="max-w-3xl mx-auto w-full space-y-5">
        {/* Header & Vision Mode Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white">
              Tony Camera Vision
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Redmi Note 14 Lens · {currentModeInfo.hint}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 overflow-x-auto">
            {VISION_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[34px] ${
                  mode === m.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Custom Question Input for Ask Mode */}
        {mode === 'ask' && (
          <input
            type="text"
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            placeholder="What would you like Tony to check in the camera photo?"
            className="w-full px-4 py-3 rounded-xl bg-white dark:bg-[#131926] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
          />
        )}

        {/* Camera Stage: Explicit Permission Gate OR Live Viewfinder OR Captured Preview */}
        {!capturedImage && !streamActive ? (
          <div className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-[#FF6900]/10 text-[#FF6900] flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>

            <div className="space-y-2 max-w-xl">
              <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
                {permissionApproved
                  ? 'Camera Ready to Open'
                  : 'Camera Access Permission Required'}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Tony aapke Redmi Note 14 ka camera sirf aapki permission ke
                saath open karega — homework solve karne, objects identify karne,
                aur text translate karne ke liye. Camera feed tabhi chalta hai
                jab aap allow karte hain.
              </p>
            </div>

            {cameraError && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs sm:text-sm text-red-700 dark:text-red-300">
                {cameraError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleAllowCamera}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                {permissionApproved ? 'Open Live Camera' : 'Allow Camera Access'}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[46px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <ImagePlus className="w-4 h-4" />
                Choose from Gallery
              </button>
            </div>
          </div>
        ) : streamActive ? (
          <div className="relative rounded-3xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[4/3] sm:aspect-video">
            <video
              ref={videoRef}
              playsInline
              autoPlay
              muted
              className={`w-full h-full object-cover ${
                torchOn && !torchSupported ? 'brightness-125' : ''
              }`}
            />

            {/* Top Viewfinder Scrim & Controls */}
            <div className="absolute top-0 inset-x-0 p-4 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent">
              <span className="text-xs font-medium text-white/90">
                {facingMode === 'environment' ? 'Rear Camera' : 'Front Camera'} ·{' '}
                {currentModeInfo.label}
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleTorch}
                  aria-label="Toggle flashlight"
                  className={`min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center transition-colors ${
                    torchOn
                      ? 'bg-[#FF6900] text-white'
                      : 'bg-black/50 text-white hover:bg-black/70'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  aria-label="Switch front and rear camera"
                  className="min-w-[40px] min-h-[40px] rounded-full bg-black/50 text-white hover:bg-black/70 flex items-center justify-center transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={stopCameraStream}
                  aria-label="Close camera"
                  className="min-w-[40px] min-h-[40px] rounded-full bg-black/50 text-white hover:bg-black/70 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Bottom Shutter Bar */}
            <div className="absolute bottom-0 inset-x-0 p-5 flex items-center justify-center gap-6 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Pick from gallery"
                className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <ImagePlus className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={handleCaptureSnapshot}
                aria-label="Capture photo and analyze"
                className="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center active:scale-95 transition-transform"
              >
                <span className="w-12 h-12 rounded-full bg-[#FF6900]" />
              </button>

              <button
                type="button"
                onClick={handleSwitchCamera}
                aria-label="Flip camera"
                className="min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center backdrop-blur-sm"
              >
                <RefreshCw className="w-5 h-5" />
              </button>
            </div>
          </div>
        ) : (
          capturedImage && (
            <div className="space-y-4">
              <div className="relative rounded-3xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
                <img
                  src={capturedImage.dataUrl}
                  alt="Captured by Redmi Note 14 Camera"
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[380px] object-contain mx-auto"
                />
                <div className="absolute bottom-3 right-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSnapshot}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-black/70 hover:bg-black/85 text-white text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-sm"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Save Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCapturedImage(null);
                      setAnalysisText('');
                      setAnalysisSources([]);
                      startCameraStream(facingMode);
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Retake
                  </button>
                </div>
              </div>

              {/* Analysis Output Card */}
              <div className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      Tony Vision Result
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Mode · {currentModeInfo.label}
                    </p>
                  </div>

                  {!isAnalyzing && analysisText && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSpeakResult}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <Volume2 className="w-3.5 h-3.5 text-[#FF6900]" />
                        {isSpeaking ? 'Stop Audio' : 'Read Aloud'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveNote(
                            `Camera Scan: ${currentModeInfo.label}`,
                            analysisText,
                            mode === 'solve_study' ? 'Study Scan' : 'Camera'
                          )
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        <BookMarked className="w-3.5 h-3.5" />
                        Save to Notes
                      </button>
                    </div>
                  )}
                </div>

                {isAnalyzing ? (
                  <div className="flex items-center gap-3 py-6 text-sm text-slate-500 dark:text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin text-[#FF6900]" />
                    <span>Analyzing your Redmi Note 14 photo...</span>
                  </div>
                ) : (
                  <div className="stock-prose text-slate-800 dark:text-slate-200">
                    <Markdown>{analysisText}</Markdown>
                  </div>
                )}

                {analysisSources.length > 0 && (
                  <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {analysisSources.map((src, idx) => (
                      <a
                        key={idx}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[230px] truncate"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}
