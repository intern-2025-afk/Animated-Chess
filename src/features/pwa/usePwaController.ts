import { useCallback, useEffect, useRef, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaController {
  canInstall: boolean;
  isInstalled: boolean;
  updateAvailable: boolean;
  offlinePackStatus: 'idle' | 'downloading' | 'ready' | 'error';
  offlinePackNote: string;
  promptInstall: () => Promise<boolean>;
  applyUpdate: () => void;
  dismissUpdate: () => void;
  downloadOfflineAssets: () => Promise<void>;
}

export function usePwaController(): PwaController {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(display-mode: standalone)').matches;
  });
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [offlinePackStatus, setOfflinePackStatus] = useState<
    'idle' | 'downloading' | 'ready' | 'error'
  >('idle');
  const [offlinePackNote, setOfflinePackNote] = useState('');

  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

      const register = () => {
        navigator.serviceWorker
          .register('/sw.js')
          .then((reg) => {
            registrationRef.current = reg;
            if (reg.waiting) {
              waitingWorkerRef.current = reg.waiting;
              setUpdateAvailable(true);
            }
            reg.addEventListener('updatefound', () => {
              const installing = reg.installing;
              if (!installing) return;
              installing.addEventListener('statechange', () => {
                if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                  waitingWorkerRef.current = installing;
                  setUpdateAvailable(true);
                }
              });
            });
          })
          .catch(() => {
            // Keep running cleanly without SW if blocked
          });
      };

      if (document.readyState === 'complete') {
        register();
      } else {
        window.addEventListener('load', register, { once: true });
      }
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, []);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    setDeferredPrompt(null);
    if (choice.outcome === 'accepted') {
      setIsInstalled(true);
      return true;
    }
    return false;
  }, [deferredPrompt]);

  const applyUpdate = useCallback(() => {
    const target = waitingWorkerRef.current ?? registrationRef.current?.waiting;
    if (target) {
      target.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  }, []);

  const dismissUpdate = useCallback(() => {
    setUpdateAvailable(false);
  }, []);

  const downloadOfflineAssets = useCallback(async () => {
    setOfflinePackStatus('downloading');
    setOfflinePackNote('Downloading files for offline play…');

    try {
      const controller =
        navigator.serviceWorker?.controller ?? registrationRef.current?.active ?? null;
      if (controller && typeof MessageChannel !== 'undefined') {
        const res = await new Promise<{ ok: boolean; count?: number; total?: number; error?: string }>(
          (resolve) => {
            const channel = new MessageChannel();
            const timer = window.setTimeout(
              () => resolve({ ok: false, error: 'Offline download timed out.' }),
              15_000
            );
            channel.port1.onmessage = (evt) => {
              window.clearTimeout(timer);
              resolve(evt.data as { ok: boolean; count?: number; total?: number; error?: string });
            };
            controller.postMessage({ type: 'PREFETCH_OFFLINE_ASSETS' }, [channel.port2]);
          }
        );
        if (res.ok) {
          setOfflinePackStatus('ready');
          setOfflinePackNote(`Ready offline (${res.count ?? 0} of ${res.total ?? 0} files saved).`);
          return;
        }
      }

      // Direct fallback population if SW isn't controlling first tab yet
      const urls = [
        '/stockfish/stockfish.wasm.js',
        '/stockfish/stockfish.wasm',
        '/assets/audio/sfx-sprite.mp3',
        '/assets/sheets/medium/fx-sparks.json',
        '/assets/sheets/medium/fx-sparks.webp',
        '/assets/sheets/medium/fx-smoke.json',
        '/assets/sheets/medium/fx-smoke.webp',
        '/assets/sheets/medium/fx-fire.json',
        '/assets/sheets/medium/fx-fire.webp',
      ];
      await Promise.all(urls.map((u) => fetch(u)));
      setOfflinePackStatus('ready');
      setOfflinePackNote(`Ready offline (${urls.length} files saved).`);
    } catch {
      setOfflinePackStatus('error');
      setOfflinePackNote('Unable to download files for offline play right now.');
    }
  }, []);

  return {
    canInstall: deferredPrompt !== null && !isInstalled,
    isInstalled,
    updateAvailable,
    offlinePackStatus,
    offlinePackNote,
    promptInstall,
    applyUpdate,
    dismissUpdate,
    downloadOfflineAssets,
  };
}

