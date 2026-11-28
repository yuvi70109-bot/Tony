import React, { useState } from 'react';
import { Check, Copy, Download, Share, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onNotify?: (message: string) => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  onNotify,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  // Hide automatically when already running as an installed standalone app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        onNotify?.('Tony installed on your device!');
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      onNotify?.('App link copied — open in Chrome to install');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onNotify?.('Copy failed — use browser address bar');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={isInstallable ? 'Install Tony App' : 'Download Tony App'}
        aria-label={
          isInstallable ? 'Install Tony App' : 'Download Tony App'
        }
        className="min-h-[38px] px-2.5 sm:px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#171D2B] hover:border-[#FF6900]/60 hover:text-[#FF6900] text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 text-[#FF6900]" />
        <span className="hidden sm:inline">Download</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141925] border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Tony App Icon"
                  className="w-12 h-12 rounded-2xl object-cover border border-slate-200/60 dark:border-slate-700/70 shrink-0"
                />
                <div>
                  <h3
                    id="pwa-install-title"
                    className="font-display text-base font-bold text-slate-900 dark:text-white leading-tight"
                  >
                    Download Tony
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Redmi Note 14 • Home Screen App
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close download guide"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                <p className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#FF6900]/15 text-[#FF6900] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Safari toolbar mein{' '}
                    <strong className="text-slate-900 dark:text-white inline-flex items-center gap-1">
                      <Share className="w-3.5 h-3.5" /> Share
                    </strong>{' '}
                    button tap karein.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#FF6900]/15 text-[#FF6900] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Neeche scroll karke{' '}
                    <strong className="text-slate-900 dark:text-white">
                      Add to Home Screen
                    </strong>{' '}
                    par tap karein.
                  </span>
                </p>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                <p className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#FF6900]/15 text-[#FF6900] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    {isAndroid ? 'Redmi Note 14 Chrome' : 'Browser'} ke upar
                    right corner mein{' '}
                    <strong className="text-slate-900 dark:text-white">
                      ⋮ Menu
                    </strong>{' '}
                    (ya address bar ka Install icon) tap karein.
                  </span>
                </p>
                <p className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#FF6900]/15 text-[#FF6900] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    <strong className="text-slate-900 dark:text-white">
                      Install app
                    </strong>{' '}
                    ya{' '}
                    <strong className="text-slate-900 dark:text-white">
                      Add to Home screen
                    </strong>{' '}
                    select karein — Tony phone mein app icon ke saath install
                    ho jayega.
                  </span>
                </p>
              </div>
            )}

            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    Link Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy App Link
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55f00] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-medium text-white shadow-lg"
    >
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
      Offline Mode — Cached app data active
    </div>
  );
};
