import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let swReadyGlobal = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

export function initOfflinePwaSupport(): void {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyListeners();
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js')
        .then(() => {
          swReadyGlobal = true;
          notifyListeners();
        })
        .catch(() => {
          // Continúa sin error en entornos de desarrollo o test
        });
    });
  }
}

export function isRunningStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  );
}

export async function promptInstallPwaApp(): Promise<
  'accepted' | 'dismissed' | 'unavailable'
> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  notifyListeners();
  await promptEvent.prompt();
  const res = await promptEvent.userChoice;
  notifyListeners();
  return res.outcome;
}

export function usePwaOfflineState() {
  const [canInstall, setCanInstall] = useState<boolean>(
    Boolean(deferredPrompt)
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() =>
    isRunningStandalonePwa()
  );
  const [swReady, setSwReady] = useState<boolean>(swReadyGlobal);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const sync = () => {
      setCanInstall(Boolean(deferredPrompt));
      setIsStandalone(isRunningStandalonePwa());
      setSwReady(swReadyGlobal);
      if (typeof navigator !== 'undefined') {
        setIsOnline(navigator.onLine);
      }
    };
    listeners.add(sync);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      listeners.delete(sync);
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  return {
    canInstall,
    isStandalone,
    swReady,
    isOnline,
    promptInstall: promptInstallPwaApp,
  };
}
