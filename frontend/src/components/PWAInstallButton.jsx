import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

const iconProps = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
};

function InstallGuideModal({ isIOS, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Install CampusConnect App"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 p-5 shadow-2xl space-y-4 anim-pop-in"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="CampusConnect icon"
              className="w-11 h-11 rounded-xl shrink-0 shadow-sm"
            />
            <div>
              <h3 className="font-display font-bold text-base text-slate-900 dark:text-white leading-tight">
                Install CampusConnect
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                App experience · Instant launch
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-800 grid place-items-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer shrink-0"
          >
            <svg {...iconProps} className="w-4 h-4"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-xs font-bold grid place-items-center shrink-0 mt-0.5">1</span>
              <span>Tap the <b>Share</b> button in Safari&apos;s bottom bar.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-xs font-bold grid place-items-center shrink-0 mt-0.5">2</span>
              <span>Scroll down and select <b>Add to Home Screen</b>.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-xs font-bold grid place-items-center shrink-0 mt-0.5">3</span>
              <span>Tap <b>Add</b> to install CampusConnect as a standalone app.</span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-xs font-bold grid place-items-center shrink-0 mt-0.5">1</span>
              <span>Open CampusConnect directly in <b>Chrome</b>, <b>Edge</b>, or <b>Safari</b>.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white text-xs font-bold grid place-items-center shrink-0 mt-0.5">2</span>
              <span>Click the <b>Install</b> icon in the address bar, or open the browser menu (<b>⋮</b>) and choose <b>Install app</b> / <b>Add to Home screen</b>.</span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="btn-primary w-full text-sm !py-2.5 cursor-pointer"
        >
          Got it
        </button>
      </div>
    </div>,
    document.body
  );
}

export function PWAInstallButton({ variant = 'header', onAction }) {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Never show install prompts once already running as an installed standalone PWA
  if (isInstalled) return null;

  const handleInstall = async () => {
    if (isInstallable) {
      await promptInstall();
      onAction?.();
      return;
    }
    setShowGuide(true);
  };

  if (variant === 'header') {
    // Only show in top bar when browser supports native install or iOS Safari guide
    if (!isInstallable && !isIOS) return null;

    return (
      <>
        <button
          type="button"
          onClick={handleInstall}
          aria-label="Install CampusConnect App"
          title="Install CampusConnect App"
          className="hidden sm:inline-flex items-center justify-center gap-1.5 h-10 sm:h-11 px-3 sm:px-3.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-[13px] font-semibold shadow-sm active:scale-95 transition-all shrink-0 cursor-pointer"
        >
          <svg {...iconProps} className="w-4 h-4 shrink-0">
            <path d="M12 3v12" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 20h14" />
          </svg>
          <span>Install App</span>
        </button>
        {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
      </>
    );
  }

  // Drawer card variant — always accessible inside the Menu Drawer when not yet installed
  return (
    <>
      <div className="rounded-2xl border border-brand-500/25 bg-gradient-to-br from-slate-900 to-slate-950 text-white p-3.5 shadow-sm">
        <div className="flex items-center gap-3">
          <img
            src="/pwa-192x192.png"
            alt="CampusConnect"
            className="w-10 h-10 rounded-xl shrink-0 ring-1 ring-white/15"
          />
          <div className="min-w-0 flex-1">
            <p className="font-display font-bold text-sm leading-tight truncate">Install CampusConnect</p>
            <p className="text-[11px] text-slate-300 leading-snug mt-0.5">
              Fast app launch &amp; offline shell on mobile and desktop
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleInstall}
          className="mt-3 w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-semibold active:scale-[0.98] transition-all cursor-pointer"
        >
          <svg {...iconProps} className="w-4 h-4 shrink-0">
            <path d="M12 3v12" />
            <path d="m7 10 5 5 5-5" />
            <path d="M5 20h14" />
          </svg>
          <span>{isInstallable ? 'Download & Install App' : 'How to Install App'}</span>
        </button>
      </div>
      {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl border border-amber-400/40 bg-slate-950/95 text-amber-200 px-3.5 py-2 text-xs font-medium shadow-xl anim-pop-in"
    >
      <svg {...iconProps} className="w-4 h-4 text-amber-400 shrink-0">
        <path d="M2 2l20 20" />
        <path d="M8.5 16.5a5 5 0 0 1 7 0" />
        <path d="M5 12.859a10 10 0 0 1 5.17-2.69" />
        <path d="M10.71 5.05A16 16 0 0 1 22.56 9" />
        <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
        <path d="M12 20h.01" />
      </svg>
      <span>Offline mode — cached pages available</span>
    </div>
  );
}
