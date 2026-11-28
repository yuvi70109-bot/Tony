import React, { useCallback, useRef, useState } from 'react';
import {
  BookOpen,
  Box,
  Camera,
  MessageCircle,
  Mic,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import type {
  AppSection,
  CameraVisionMode,
  ChatMessage,
  StockLanguage,
  VoiceMessage,
} from './types/stock';
import { usePhoneAccess } from './hooks/usePhoneAccess';
import { useWakeWord } from './hooks/useWakeWord';
import {
  generateStockSpeech,
  sendStockChat,
  speakBrowserFallback,
} from './services/api';
import { ChatWorkspace } from './components/ChatWorkspace';
import { VoiceMessenger } from './components/VoiceMessenger';
import { CreativeStudio } from './components/CreativeStudio';
import { Arena3DStudio } from './components/Arena3DStudio';
import { CameraVision } from './components/CameraVision';
import { StudyHub } from './components/StudyHub';
import { PhoneControlCenter } from './components/PhoneControlCenter';
import { LockScreenStandby } from './components/LockScreenStandby';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';

const NAV_ITEMS: Array<{
  id: AppSection;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Assistant', mobileLabel: 'Chat', icon: MessageCircle },
  { id: 'voice', label: 'Voice', mobileLabel: 'Voice', icon: Mic },
  { id: 'studio', label: 'Studio', mobileLabel: 'Studio', icon: Sparkles },
  { id: 'arena3d', label: '3D & Game', mobileLabel: '3D', icon: Box },
  { id: 'study', label: 'Study', mobileLabel: 'Study', icon: BookOpen },
  { id: 'phone', label: 'Phone', mobileLabel: 'Phone', icon: Smartphone },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<AppSection>('chat');
  const [language, setLanguage] = useState<StockLanguage>('hinglish');
  const [cameraMode, setCameraMode] = useState<CameraVisionMode>('identify');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [voiceMessages, setVoiceMessages] = useState<VoiceMessage[]>([]);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(
    null
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Wake Word & AMOLED Lock Screen Standby state
  const [micBusy, setMicBusy] = useState(false);
  const [autoStartCallNonce, setAutoStartCallNonce] = useState(0);
  const [lockStandbyOpen, setLockStandbyOpen] = useState(false);
  const [lockResponse, setLockResponse] = useState('');
  const [lockAnswering, setLockAnswering] = useState(false);
  const wakeAudioRef = useRef<HTMLAudioElement | null>(null);

  const notify = useCallback((message: string) => {
    setToastMessage(message);
    window.setTimeout(() => {
      setToastMessage((current) => (current === message ? null : current));
    }, 3200);
  }, []);

  const openCameraWithMode = useCallback((mode: CameraVisionMode) => {
    setLockStandbyOpen(false);
    setCameraMode(mode);
    setActiveSection('camera');
  }, []);

  const phone = usePhoneAccess({
    onNavigate: (sec) => {
      setLockStandbyOpen(false);
      setActiveSection(sec);
    },
    onOpenCameraMode: openCameraWithMode,
    onNotify: notify,
  });

  // Handle hands-free "Hey Stack" / "Tony Stack" wake trigger (works on active screen AND AMOLED Lock Standby!)
  const handleWakeTriggered = useCallback(
    async (inlineCommand: string) => {
      const cmd = inlineCommand.trim();

      // If user said only "Hey Stack" / "Tony Stack", wake directly into Live Call!
      if (!cmd) {
        setLockStandbyOpen(false);
        setActiveSection('voice');
        setAutoStartCallNonce((n) => n + 1);
        notify('Tony woke up — Starting Live Call');
        return;
      }

      // If user spoke a command after "Hey Tony, ...", answer it immediately in Tony's voice!
      setLockAnswering(true);
      setMicBusy(true);
      setLockResponse(`Heard: "${cmd}"`);
      notify(`Hey Tony: "${cmd}"`);

      try {
        const res = await sendStockChat({
          message: cmd,
          history: voiceMessages.slice(-6).map((m) => ({
            role: m.role,
            text: m.text,
          })),
          persona: 'tony_stack',
          language,
          deviceContext: phone.getDeviceContextForAI(),
        });

        setLockResponse(res.reply);
        setVoiceMessages((prev) => [
          ...prev,
          {
            id: `wake-u-${Date.now()}`,
            role: 'user',
            text: cmd,
            timestamp: Date.now(),
          },
          {
            id: `wake-m-${Date.now() + 1}`,
            role: 'model',
            text: res.reply,
            timestamp: Date.now(),
            actions: res.actions,
            sources: res.sources,
          },
        ]);

        if (res.actions.length > 0) {
          phone.executeDeviceActions(res.actions);
        }

        try {
          const audioSrc = await generateStockSpeech({
            text: res.reply,
            voiceName: 'Charon',
            style:
              'Confident, charismatic, witty tech-genius inventor Tony Stack voice — smooth, sharp, friendly, and clear',
          });
          wakeAudioRef.current?.pause();
          const audio = new Audio(audioSrc);
          wakeAudioRef.current = audio;
          audio.onended = () => setMicBusy(false);
          audio.onerror = () => setMicBusy(false);
          await audio.play();
        } catch {
          speakBrowserFallback(res.reply, language);
          setTimeout(() => setMicBusy(false), 3500);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Could not complete voice command.';
        setLockResponse(msg);
        setMicBusy(false);
      } finally {
        setLockAnswering(false);
      }
    },
    [language, notify, phone, voiceMessages]
  );

  const wake = useWakeWord({
    paused: micBusy,
    onWakeTriggered: handleWakeTriggered,
    onNotify: notify,
  });

  const handleEnterLockStandby = useCallback(async () => {
    if (!wake.wakeWordEnabled) {
      await wake.toggleWakeWord(true);
    }
    setLockResponse('');
    setLockStandbyOpen(true);
  }, [wake]);

  const handleWakeAndCallFromLock = useCallback(() => {
    wakeAudioRef.current?.pause();
    setLockStandbyOpen(false);
    setActiveSection('voice');
    setAutoStartCallNonce((n) => n + 1);
  }, []);

  // Compute subtle dimming scrim from Redmi brightness slider (100% = 0 opacity, 25% = 0.55 opacity)
  const dimOpacity = Math.max(0, ((100 - phone.settings.brightness) / 75) * 0.55);

  return (
    <div className="h-[100dvh] flex flex-col bg-[#F5F6FA] dark:bg-[#0B0E14] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Real Screen Brightness Dimmer Overlay */}
      {dimOpacity > 0.01 && !lockStandbyOpen && (
        <div
          aria-hidden="true"
          style={{ opacity: dimOpacity }}
          className="pointer-events-none fixed inset-0 z-50 bg-black transition-opacity duration-150"
        />
      )}

      {/* Subtle Flashlight Indicator Strip when Flashlight toggle is ON */}
      {phone.settings.flashlight && (
        <div
          aria-hidden="true"
          className="h-1 w-full bg-gradient-to-r from-amber-300 via-white to-amber-300 shrink-0"
        />
      )}

      {/* Top Navigation Bar — Strict 3-Zone Contract */}
      <header className="h-[54px] shrink-0 z-30 flex items-center justify-between gap-8 px-4 sm:px-6 bg-white/90 dark:bg-[#111622]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveSection('chat')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          Tony
        </button>

        {/* Zone 2: 5 Clean Single-Line Nav Links (Desktop) */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#FF6900]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute left-0 right-0 -bottom-[15px] h-0.5 bg-[#FF6900]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Download App Icon + Open Camera Action */}
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton onNotify={notify} />
          <button
            type="button"
            onClick={() => openCameraWithMode('solve_study')}
            className="min-h-[38px] px-3.5 sm:px-4 py-1.5 rounded-xl bg-slate-900 dark:bg-[#FF6900] hover:opacity-90 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            Open Camera
          </button>
        </div>
      </header>

      {/* Main Responsive Layout: Full-Width Workspace + Desktop Redmi Note 14 Side Rail */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden pb-[62px] md:pb-0">
          {activeSection === 'chat' && (
            <ChatWorkspace
              messages={chatMessages}
              setMessages={setChatMessages}
              language={language}
              setLanguage={setLanguage}
              getDeviceContext={phone.getDeviceContextForAI}
              locationCoords={phone.hardware.locationCoords}
              onRequestLocation={phone.requestLocationAccess}
              externalPrompt={pendingChatPrompt}
              onConsumeExternalPrompt={() => setPendingChatPrompt(null)}
              onExecuteActions={phone.executeDeviceActions}
              onNavigate={setActiveSection}
              onOpenCameraMode={openCameraWithMode}
              onMicPermissionChange={phone.setMicPermissionState}
              onNotify={notify}
            />
          )}

          {activeSection === 'voice' && (
            <VoiceMessenger
              messages={voiceMessages}
              setMessages={setVoiceMessages}
              language={language}
              getDeviceContext={phone.getDeviceContextForAI}
              onExecuteActions={phone.executeDeviceActions}
              onMicPermissionChange={phone.setMicPermissionState}
              onNotify={notify}
              autoStartCallNonce={autoStartCallNonce}
              onMicBusyChange={setMicBusy}
              wakeWordEnabled={wake.wakeWordEnabled}
              onToggleWakeWord={() => wake.toggleWakeWord()}
              onEnterLockStandby={handleEnterLockStandby}
            />
          )}

          {activeSection === 'studio' && (
            <CreativeStudio
              onMicPermissionChange={phone.setMicPermissionState}
              onSendTranscriptToChat={(text) => {
                setPendingChatPrompt(text);
                setActiveSection('chat');
                notify('Transcript loaded into Tony Chat');
              }}
              onNotify={notify}
            />
          )}

          {activeSection === 'arena3d' && <Arena3DStudio />}

          {activeSection === 'camera' && (
            <CameraVision
              initialMode={cameraMode}
              language={language}
              cameraPermission={phone.hardware.cameraPermission}
              onCameraPermissionChange={phone.setCameraPermissionState}
              onSaveNote={phone.addNote}
              onNotify={notify}
            />
          )}

          {activeSection === 'study' && (
            <StudyHub
              language={language}
              notes={phone.notes}
              onSaveNote={phone.addNote}
              onDeleteNote={phone.deleteNote}
              onOpenCameraMode={openCameraWithMode}
              onNotify={notify}
            />
          )}

          {activeSection === 'phone' && (
            <PhoneControlCenter
              settings={phone.settings}
              hardware={phone.hardware}
              timers={phone.timers}
              onToggleSetting={phone.toggleSetting}
              onSetBrightness={phone.setBrightness}
              onTriggerVibration={phone.triggerVibration}
              onAddTimer={phone.addTimer}
              onToggleTimer={phone.toggleTimerRunning}
              onRemoveTimer={phone.removeTimer}
              onRequestLocation={phone.requestLocationAccess}
              onRequestMic={phone.requestMicCheck}
              onOpenCameraMode={openCameraWithMode}
              onNotify={notify}
              wakeWordEnabled={wake.wakeWordEnabled}
              wakeStatus={wake.wakeStatus}
              keepAliveActive={wake.keepAliveActive}
              onToggleWakeWord={() => wake.toggleWakeWord()}
              onEnterLockStandby={handleEnterLockStandby}
            />
          )}
        </main>

        {/* Desktop Right Rail: Live Redmi Note 14 HyperOS Control Panel */}
        {activeSection !== 'phone' && activeSection !== 'arena3d' && (
          <aside className="hidden lg:block w-[320px] xl:w-[348px] shrink-0 border-l border-slate-200/80 dark:border-slate-800/80 bg-white/50 dark:bg-[#0E131E]/70">
            <PhoneControlCenter
              compact
              settings={phone.settings}
              hardware={phone.hardware}
              timers={phone.timers}
              onToggleSetting={phone.toggleSetting}
              onSetBrightness={phone.setBrightness}
              onTriggerVibration={phone.triggerVibration}
              onAddTimer={phone.addTimer}
              onToggleTimer={phone.toggleTimerRunning}
              onRemoveTimer={phone.removeTimer}
              onRequestLocation={phone.requestLocationAccess}
              onRequestMic={phone.requestMicCheck}
              onOpenCameraMode={openCameraWithMode}
              onNotify={notify}
              wakeWordEnabled={wake.wakeWordEnabled}
              wakeStatus={wake.wakeStatus}
              keepAliveActive={wake.keepAliveActive}
              onToggleWakeWord={() => wake.toggleWakeWord()}
              onEnterLockStandby={handleEnterLockStandby}
            />
          </aside>
        )}
      </div>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar (< md) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800/80 pb-safe"
      >
        <div className="grid grid-cols-6 h-[58px]">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active
                    ? 'text-[#FF6900]'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Redmi Note 14 AMOLED Always-On Lock Screen Standby */}
      {lockStandbyOpen && (
        <LockScreenStandby
          wakeStatus={wake.wakeStatus}
          lastHeard={wake.lastHeard}
          batteryLevel={phone.hardware.batteryLevel}
          batteryCharging={phone.hardware.batteryCharging}
          activeResponse={lockResponse}
          isAnswering={lockAnswering}
          onUnlock={() => setLockStandbyOpen(false)}
          onStartCallNow={handleWakeAndCallFromLock}
        />
      )}

      {/* Offline Status Indicator */}
      {!lockStandbyOpen && <OfflineIndicator />}

      {/* Non-blocking Action Feedback Toast */}
      {toastMessage && !lockStandbyOpen && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 z-50 max-w-xs px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium shadow-lg"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
