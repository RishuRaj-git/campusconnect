import { useState, useEffect, useCallback } from 'react';

// Capture beforeinstallprompt at module load so an early browser event is never missed
// before React finishes mounting or when components remount (e.g., Menu Drawer).
let cachedPrompt = null;
const promptListeners = new Set();

function notifyPromptListeners() {
  promptListeners.forEach((fn) => fn(cachedPrompt));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    cachedPrompt = e;
    notifyPromptListeners();
  });

  window.addEventListener('appinstalled', () => {
    cachedPrompt = null;
    notifyPromptListeners();
  });
}

function detectStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    window.navigator.standalone === true ||
    document.referrer.includes('android-app://')
  );
}

function detectIOS() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(() => cachedPrompt);
  const [isInstalled, setIsInstalled] = useState(() => detectStandalone());
  const [isIOS] = useState(() => detectIOS());

  useEffect(() => {
    const syncPrompt = (p) => setDeferredPrompt(p);
    promptListeners.add(syncPrompt);
    // Sync in case the event fired between render and effect
    if (cachedPrompt !== deferredPrompt) setDeferredPrompt(cachedPrompt);

    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const mql = window.matchMedia('(display-mode: standalone)');
    const onDisplayModeChange = (e) => {
      if (e.matches) setIsInstalled(true);
    };

    window.addEventListener('appinstalled', onInstalled);
    mql.addEventListener?.('change', onDisplayModeChange);

    return () => {
      promptListeners.delete(syncPrompt);
      window.removeEventListener('appinstalled', onInstalled);
      mql.removeEventListener?.('change', onDisplayModeChange);
    };
  }, [deferredPrompt]);

  const promptInstall = useCallback(async () => {
    const activePrompt = deferredPrompt || cachedPrompt;
    if (!activePrompt) return 'unavailable';
    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;
      if (outcome === 'accepted') {
        cachedPrompt = null;
        setDeferredPrompt(null);
        setIsInstalled(true);
        notifyPromptListeners();
      }
      return outcome;
    } catch {
      return 'unavailable';
    }
  }, [deferredPrompt]);

  return {
    isInstallable: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
    isIOS,
    promptInstall
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return isOnline;
}
