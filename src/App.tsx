import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { SidebarNav, type NavTarget } from './components/SidebarNav.tsx';
import { APP_CONFIG, GAME_MODES } from './config/app.ts';
import { configureAudioSettings, installAudioLifecycle, playUiSound } from './features/audio/soundEngine.ts';
import type { TimeControlId } from './features/chess/types.ts';
import { usePwaController } from './features/pwa/usePwaController.ts';
import { SettingsPanel } from './features/settings/SettingsPanel.tsx';
import {
  applyMotionPreference,
  applyVisualThemes,
  loadSettings,
  saveSettings,
} from './features/settings/storage.ts';
import type { AppSettings } from './features/settings/types.ts';
import { HomePage } from './pages/HomePage.tsx';

const LocalGamePage = lazy(() => import('./features/local-game/LocalGamePage.tsx'));
const BotGamePage = lazy(() => import('./features/bot/BotGamePage.tsx'));
const OnlineGamePage = lazy(() => import('./features/online/OnlineGamePage.tsx'));
const AboutPage = lazy(() => import('./pages/AboutPage.tsx').then((m) => ({ default: m.AboutPage })));
const AnimationPreviewPage = import.meta.env.DEV
  ? lazy(() => import('./features/animations/AnimationPreviewPage.tsx'))
  : null;
const SoundTestPage = import.meta.env.DEV
  ? lazy(() => import('./features/audio/SoundTestPage.tsx').then((m) => ({ default: m.SoundTestPage })))
  : null;

function readInitialRoomFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('room');
}

function readTimeControlFromUrl(): TimeControlId | null {
  if (typeof window === 'undefined') return null;
  const tc = new URLSearchParams(window.location.search).get('tc');
  if (tc === 'blitz_3_2' || tc === 'rapid_10_0' || tc === 'untimed') return tc;
  return null;
}

function readModeFromUrl(): NavTarget {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (import.meta.env.DEV && params.get('preview') === 'animations') {
    return 'dev-animations';
  }
  if (import.meta.env.DEV && params.get('preview') === 'sounds') {
    return 'dev-sounds';
  }
  if (params.get('page') === 'about') {
    return 'about';
  }
  if (params.get('room')) {
    return 'online';
  }
  const param = params.get('mode');
  if (param === 'bot' || param === 'local' || param === 'online') {
    return param;
  }
  return null;
}

export function App() {
  const [activeMode, setActiveMode] = useState<NavTarget>(() => readModeFromUrl());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [launchTimeControl, setLaunchTimeControl] = useState<TimeControlId | null>(() =>
    readTimeControlFromUrl()
  );
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const pwa = usePwaController();

  useEffect(() => {
    document.title = APP_CONFIG.name;
  }, []);

  useEffect(() => {
    return installAudioLifecycle();
  }, []);

  useEffect(() => {
    configureAudioSettings(settings.soundEnabled, settings.soundVolume, settings.uiVolume);
  }, [settings.soundEnabled, settings.soundVolume, settings.uiVolume]);

  useEffect(() => {
    applyVisualThemes(settings.boardTheme, settings.backgroundTheme);
  }, [settings.boardTheme, settings.backgroundTheme]);

  useEffect(() => {
    applyMotionPreference(settings.motionMode);
    if (
      settings.motionMode !== 'system' ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => applyMotionPreference('system');
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [settings.motionMode]);

  useEffect(() => {
    const onPopState = () => {
      setActiveMode(readModeFromUrl());
      setLaunchTimeControl(readTimeControlFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateToMode = useCallback(
    (modeId: NavTarget, tcOverride?: TimeControlId) => {
      playUiSound();
      const chosenTc = tcOverride ?? settings.defaultTimeControl;
      setLaunchTimeControl(chosenTc);
      setActiveMode(modeId);
      const url = new URL(window.location.href);
      url.searchParams.delete('preview');
      url.searchParams.delete('page');
      url.searchParams.delete('tc');
      if (modeId !== 'online') {
        url.searchParams.delete('room');
      }
      if (modeId === 'dev-animations') {
        url.searchParams.delete('mode');
        url.searchParams.set('preview', 'animations');
      } else if (modeId === 'dev-sounds') {
        url.searchParams.delete('mode');
        url.searchParams.set('preview', 'sounds');
      } else if (modeId === 'about') {
        url.searchParams.delete('mode');
        url.searchParams.set('page', 'about');
      } else if (modeId) {
        url.searchParams.set('mode', modeId);
        if (tcOverride) url.searchParams.set('tc', tcOverride);
      } else {
        url.searchParams.delete('mode');
      }
      window.history.pushState(null, '', url);
    },
    [settings.defaultTimeControl]
  );

  const handleUpdateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setSettingsOpen(false);
    settingsBtnRef.current?.focus();
  }, []);

  const selectedModeMeta =
    activeMode &&
    activeMode !== 'dev-animations' &&
    activeMode !== 'dev-sounds' &&
    activeMode !== 'about'
      ? GAME_MODES.find((mode) => mode.id === activeMode) ?? null
      : null;

  const isInMatchScreen = activeMode === 'local' || activeMode === 'bot' || activeMode === 'online';
  const effectiveTc = launchTimeControl ?? settings.defaultTimeControl;

  return (
    <div
      className={`app-shell bg-theme-${settings.backgroundTheme}${isInMatchScreen ? ' is-match-view' : ''}`}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <div className="app-frame">
        <SidebarNav
          activeRoute={activeMode}
          onNavigate={(target) => navigateToMode(target)}
          onOpenSettings={() => {
            playUiSound();
            setSettingsOpen(true);
          }}
          settingsOpen={settingsOpen}
          settingsButtonRef={settingsBtnRef}
          customLogoUrl={settings.customLogoDataUrl}
          canInstall={pwa.canInstall}
          onInstallApp={() => void pwa.promptInstall()}
          isInMatch={isInMatchScreen}
        />

        <div className="app-workspace">
          {pwa.updateAvailable && (
            <div
              className="pwa-update-banner"
              role="region"
              aria-live="polite"
              data-testid="pwa-update-banner"
            >
              <span>
                {isInMatchScreen
                  ? 'An update is ready. Reloading now may reset your active match.'
                  : 'A new version is ready to load.'}
              </span>
              <div className="pwa-update-actions">
                <button
                  type="button"
                  className="btn-primary-green btn-sm"
                  onClick={() => pwa.applyUpdate()}
                  data-testid="pwa-apply-update-btn"
                >
                  Update and reload
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => pwa.dismissUpdate()}
                  data-testid="pwa-later-update-btn"
                >
                  Later
                </button>
              </div>
            </div>
          )}

          <main
            id="main-content"
            className={`main-content${isInMatchScreen ? ' is-match-main' : ''}`}
          >
            {activeMode === 'dev-animations' && AnimationPreviewPage ? (
              <Suspense
                fallback={
                  <div className="loading-panel" role="status" aria-live="polite">
                    Loading animation viewer…
                  </div>
                }
              >
                <AnimationPreviewPage
                  settings={settings}
                  onUpdateSettings={handleUpdateSettings}
                  onBack={() => navigateToMode(null)}
                />
              </Suspense>
            ) : activeMode === 'dev-sounds' && SoundTestPage ? (
              <Suspense
                fallback={
                  <div className="loading-panel" role="status" aria-live="polite">
                    Loading sound test…
                  </div>
                }
              >
                <SoundTestPage settings={settings} onBack={() => navigateToMode(null)} />
              </Suspense>
            ) : activeMode === 'about' ? (
              <Suspense
                fallback={
                  <div className="loading-panel" role="status" aria-live="polite">
                    Loading…
                  </div>
                }
              >
                <AboutPage onBack={() => navigateToMode(null)} />
              </Suspense>
            ) : selectedModeMeta ? (
              <Suspense
                fallback={
                  <div className="loading-panel" role="status" aria-live="polite">
                    Loading match…
                  </div>
                }
              >
                {selectedModeMeta.id === 'local' ? (
                  <LocalGamePage
                    settings={settings}
                    initialTimeControl={effectiveTc}
                    onBack={() => navigateToMode(null)}
                  />
                ) : selectedModeMeta.id === 'bot' ? (
                  <BotGamePage
                    settings={settings}
                    initialTimeControl={effectiveTc}
                    onBack={() => navigateToMode(null)}
                  />
                ) : (
                  <OnlineGamePage
                    settings={settings}
                    initialTimeControl={effectiveTc}
                    initialRoomCode={readInitialRoomFromUrl()}
                    onBack={() => navigateToMode(null)}
                  />
                )}
              </Suspense>
            ) : (
              <HomePage
                boardTheme={settings.boardTheme}
                defaultTimeControl={settings.defaultTimeControl}
                onStartMode={(id, tc) => navigateToMode(id, tc)}
              />
            )}
          </main>
        </div>
      </div>

      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        onUpdate={handleUpdateSettings}
        onClose={handleCloseSettings}
        pwa={pwa}
      />
    </div>
  );
}

export default App;
