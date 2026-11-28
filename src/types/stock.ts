export type AppSection =
  | 'chat'
  | 'voice'
  | 'studio'
  | 'arena3d'
  | 'camera'
  | 'study'
  | 'phone';

export type StockLanguage = 'hinglish' | 'hindi' | 'english';

export type GeminiChatModel =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export type GroundingMode = 'search' | 'maps';

export type CameraVisionMode = 'solve_study' | 'identify' | 'translate' | 'ask';

export type VoicePersona = 'tony_stack' | 'buddy' | 'study' | 'calm';

export type VoiceName = 'Charon' | 'Puck' | 'Kore' | 'Zephyr' | 'Fenrir';

export interface GroundingSource {
  title: string;
  uri: string;
  kind?: 'web' | 'maps';
  snippet?: string;
}

export interface DeviceAction {
  type: string;
  args: Record<string, unknown>;
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  imagePreviewUrl?: string;
  audioUrl?: string;
  durationSec?: number;
  isGeneratingAudio?: boolean;
  actions?: DeviceAction[];
  sources?: GroundingSource[];
  isError?: boolean;
}

export interface VoiceMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  audioUrl?: string;
  durationSec?: number;
  actions?: DeviceAction[];
  sources?: GroundingSource[];
  isGeneratingAudio?: boolean;
}

export interface StudyNote {
  id: string;
  title: string;
  content: string;
  subject: string;
  createdAt: number;
}

export interface StudyQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface StudyQuiz {
  quizTitle: string;
  questions: StudyQuizQuestion[];
}

export interface ActiveTimer {
  id: string;
  label: string;
  totalSeconds: number;
  remainingSeconds: number;
  running: boolean;
  completed: boolean;
}

export type PermissionStatusState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';

export interface PhoneSettingsState {
  wifi: boolean;
  bluetooth: boolean;
  flashlight: boolean;
  dnd: boolean;
  darkMode: boolean;
  wakeLock: boolean;
  focusMode: boolean;
  brightness: number; // 25 to 100
}

export interface DeviceHardwareInfo {
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  online: boolean;
  networkType: string;
  cameraPermission: PermissionStatusState;
  micPermission: PermissionStatusState;
  locationPermission: PermissionStatusState;
  locationCoords: { lat: number; lng: number } | null;
  wakeLockSupported: boolean;
  vibrationSupported: boolean;
}
