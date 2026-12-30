import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { APP_CONFIG } from '../../config/app.ts';
import { BACKGROUND_THEMES, BOARD_THEMES } from '../../config/themes.ts';
import { trapDialogTabKey } from '../a11y/dialogFocus.ts';
import { requestStopAllSounds } from '../audio/audioStopBus.ts';
import { playUiSound } from '../audio/soundEngine.ts';
import type { TimeControlId } from '../chess/types.ts';
import type { PwaController } from '../pwa/usePwaController.ts';
import { processLogoFile } from './logoUpload.ts';
import { prefersSystemReducedMotion } from './storage.ts';
import {
  DEFAULT_SETTINGS,
  type AnimationSpeed,
  type AppSettings,
  type DetailLevelSetting,
  type MotionMode,
} from './types.ts';

const AnimationGallerySection = lazy(() =>
  import('./AnimationGallerySection.tsx').then((m) => ({
    default: m.AnimationGallerySection,
  }))
);

interface SettingsPanelProps {
  open: boolean;
  settings: AppSettings;
  onUpdate: (next: AppSettings) => void;
  onClose: () => void;
  pwa?: PwaController;
}

type SettingsTabId = 'game' | 'animations' | 'sound' | 'appearance';

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

const DEFAULT_TC_OPTIONS: readonly { id: TimeControlId; label: string }[] = [
  { id: 'blitz_3_2', label: '3+2' },
  { id: 'rapid_10_0', label: '10+0' },
  { id: 'untimed', label: 'Untimed' },
];

const MOTION_OPTIONS: readonly { id: MotionMode; label: string }[] = [
  { id: 'system', label: 'System' },
  { id: 'full', label: 'Full' },
  { id: 'reduced', label: 'Reduced' },
];

const SPEED_OPTIONS: readonly { id: AnimationSpeed; label: string }[] = [
  { id: 'full', label: 'Normal (1×)' },
  { id: 'quick', label: 'Fast (1.5×)' },
];

const DETAIL_OPTIONS: readonly { id: DetailLevelSetting; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'high', label: 'High' },
  { id: 'medium', label: 'Medium' },
  { id: 'low', label: 'Low' },
];

const TABS: readonly { id: SettingsTabId; label: string }[] = [
  { id: 'game', label: 'Game' },
  { id: 'animations', label: 'Animations' },
  { id: 'sound', label: 'Sound' },
  { id: 'appearance', label: 'Appearance' },
];

function ToggleRow({ id, label, description, checked, onChange }: ToggleRowProps) {
  return (
    <label htmlFor={id} className="setting-row">
      <span className="setting-copy">
        <span className="setting-label">{label}</span>
        <span className="setting-desc">{description}</span>
      </span>
      <span className="switch-wrap">
        <input
          id={id}
          type="checkbox"
          role="switch"
          className="switch-input"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
      </span>
    </label>
  );
}

export function SettingsPanel({ open, settings, onUpdate, onClose, pwa }: SettingsPanelProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<SettingsTabId>('game');
  const [statusMessage, setStatusMessage] = useState('');
  const systemReduced = prefersSystemReducedMotion();

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestStopAllSounds();
        onClose();
        return;
      }
      trapDialogTabKey(dialogRef.current, event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const updateKey = <K extends keyof AppSettings>(key: K, value: AppSettings[K], message: string) => {
    onUpdate({ ...settings, [key]: value });
    setStatusMessage(message);
  };

  const handleTabChange = (tabId: SettingsTabId) => {
    playUiSound();
    if (activeTab === 'animations' && tabId !== 'animations') {
      requestStopAllSounds();
    }
    setActiveTab(tabId);
  };

  const handleLogoFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setStatusMessage('Preparing crest image…');
    const res = await processLogoFile(file);
    if (!res.ok) {
      setStatusMessage(res.error);
      return;
    }
    onUpdate({ ...settings, customLogoDataUrl: res.dataUrl });
    setStatusMessage('Header crest updated.');
  };

  const effectsPercent = Math.round(settings.soundVolume * 100);
  const interfacePercent = Math.round(settings.uiVolume * 100);

  return (
    <div
      className="dialog-backdrop drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          requestStopAllSounds();
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        id="settings-dialog"
        className="settings-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="settings-drawer-top">
          <div className="settings-header">
            <div>
              <h2 id="settings-title" className="settings-title">
                Settings
              </h2>
              <p className="settings-subtitle">Changes apply immediately in this browser.</p>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              className="icon-close-btn"
              onClick={() => {
                requestStopAllSounds();
                onClose();
              }}
              aria-label="Close settings"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="settings-tabs" role="tablist" aria-label="Settings sections">
            {TABS.map((tab, idx) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`tabpanel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  className={`settings-tab-btn ${selected ? 'is-active' : ''}`}
                  onClick={() => handleTabChange(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') {
                      handleTabChange(TABS[(idx + 1) % TABS.length].id);
                    } else if (e.key === 'ArrowLeft') {
                      handleTabChange(TABS[(idx + TABS.length - 1) % TABS.length].id);
                    }
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="settings-scroll-body">
          {activeTab === 'game' && (
            <div
              id="tabpanel-game"
              role="tabpanel"
              aria-labelledby="tab-game"
              className="settings-list"
            >
              <div className="setting-row setting-row-col">
                <div className="setting-copy">
                  <span className="setting-label" id="default-tc-label">
                    Default time control
                  </span>
                  <span className="setting-desc">
                    Preselected clock when starting a new match from Home.
                  </span>
                </div>
                <div className="motion-segmented" role="group" aria-labelledby="default-tc-label">
                  {DEFAULT_TC_OPTIONS.map((opt) => {
                    const isActive = settings.defaultTimeControl === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`tc-btn ${isActive ? 'is-active' : ''}`}
                        aria-pressed={isActive}
                        onClick={() => {
                          playUiSound();
                          updateKey(
                            'defaultTimeControl',
                            opt.id,
                            `Default time control set to ${opt.label}.`
                          );
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="setting-row setting-row-col">
                <div className="setting-copy">
                  <span className="setting-label" id="motion-mode-label">
                    Motion preference
                  </span>
                  <span className="setting-desc">
                    System ({systemReduced ? 'currently Reduced' : 'currently Full'}), Full, or
                    Reduced (gentle fade without camera zoom).
                  </span>
                </div>
                <div className="motion-segmented" role="group" aria-labelledby="motion-mode-label">
                  {MOTION_OPTIONS.map((opt) => {
                    const isActive = settings.motionMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`tc-btn ${isActive ? 'is-active' : ''}`}
                        aria-pressed={isActive}
                        onClick={() => {
                          playUiSound();
                          updateKey('motionMode', opt.id, `Motion set to ${opt.label}.`);
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {pwa && (
                <div className="setting-row setting-row-col">
                  <div className="setting-copy">
                    <span className="setting-label">Offline play</span>
                    <span className="setting-desc">
                      {pwa.offlinePackNote ||
                        'Save bot opponents, sounds, and capture effects so matches work without a connection.'}
                    </span>
                  </div>
                  <div className="pwa-offline-actions">
                    <button
                      type="button"
                      className="btn-primary-green btn-sm"
                      disabled={pwa.offlinePackStatus === 'downloading'}
                      onClick={() => void pwa.downloadOfflineAssets()}
                      data-testid="cache-offline-assets-btn"
                    >
                      {pwa.offlinePackStatus === 'downloading'
                        ? 'Downloading…'
                        : pwa.offlinePackStatus === 'ready'
                          ? 'Ready offline'
                          : 'Download for offline play'}
                    </button>
                    {pwa.canInstall && (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => void pwa.promptInstall()}
                      >
                        Install App
                      </button>
                    )}
                  </div>
                </div>
              )}

              <details className="settings-advanced">
                <summary className="settings-advanced-summary">Advanced</summary>
                <div className="settings-advanced-body">
                  <div className="setting-row setting-row-col">
                    <div className="setting-copy">
                      <span className="setting-label">Reset settings</span>
                      <span className="setting-desc">
                        Restore default choices in this browser.
                      </span>
                    </div>
                    <div>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => {
                          onUpdate({ ...DEFAULT_SETTINGS, disabledAnimations: [] });
                          setStatusMessage('Restored default settings.');
                        }}
                      >
                        Reset to defaults
                      </button>
                    </div>
                  </div>
                </div>
              </details>
            </div>
          )}

          {activeTab === 'animations' && (
            <div
              id="tabpanel-animations"
              role="tabpanel"
              aria-labelledby="tab-animations"
              className="settings-list"
            >
              <ToggleRow
                id="toggle-animations"
                label="Capture animations"
                description="Show piece capture scenes and board zoom transitions."
                checked={settings.animationsEnabled}
                onChange={(value) => {
                  playUiSound();
                  updateKey(
                    'animationsEnabled',
                    value,
                    `Capture animations ${value ? 'enabled' : 'disabled'}.`
                  );
                }}
              />

              <div className="setting-row setting-row-col">
                <div className="setting-copy">
                  <span className="setting-label" id="anim-speed-label">
                    Animation speed
                  </span>
                  <span className="setting-desc">Normal pacing or faster 1.5× captures.</span>
                </div>
                <div
                  className="motion-segmented motion-segmented-2"
                  role="group"
                  aria-labelledby="anim-speed-label"
                >
                  {SPEED_OPTIONS.map((opt) => {
                    const isActive = settings.animationSpeed === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className={`tc-btn ${isActive ? 'is-active' : ''}`}
                        aria-pressed={isActive}
                        onClick={() => {
                          playUiSound();
                          updateKey('animationSpeed', opt.id, `Speed set to ${opt.label}.`);
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <details className="settings-advanced">
                <summary className="settings-advanced-summary">Advanced</summary>
                <div className="settings-advanced-body">
                  <div className="setting-row setting-row-col">
                    <div className="setting-copy">
                      <span className="setting-label" id="detail-level-label">
                        Visual detail
                      </span>
                      <span className="setting-desc">
                        Auto adjusts visual complexity for smooth playback on phones and tablets.
                      </span>
                    </div>
                    <div
                      className="motion-segmented motion-segmented-4"
                      role="group"
                      aria-labelledby="detail-level-label"
                    >
                      {DETAIL_OPTIONS.map((opt) => {
                        const isActive = settings.detailLevel === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`tc-btn ${isActive ? 'is-active' : ''}`}
                            aria-pressed={isActive}
                            onClick={() =>
                              updateKey('detailLevel', opt.id, `Detail level set to ${opt.label}.`)
                            }
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </details>

              <Suspense
                fallback={
                  <div className="loading-panel" role="status" aria-live="polite">
                    Loading animation list…
                  </div>
                }
              >
                <AnimationGallerySection
                  settings={settings}
                  onUpdate={(next, msg) => {
                    onUpdate(next);
                    setStatusMessage(msg);
                  }}
                />
              </Suspense>
            </div>
          )}

          {activeTab === 'sound' && (
            <div
              id="tabpanel-sound"
              role="tabpanel"
              aria-labelledby="tab-sound"
              className="settings-list"
            >
              <ToggleRow
                id="toggle-sound"
                label="Enable sound"
                description="Turn all board, capture, and interface audio on or off."
                checked={settings.soundEnabled}
                onChange={(value) => {
                  updateKey('soundEnabled', value, `Sound ${value ? 'enabled' : 'muted'}.`);
                  if (value) playUiSound();
                }}
              />

              <div className="setting-row setting-row-col">
                <div className="volume-header">
                  <label htmlFor="effects-volume-slider" className="setting-label">
                    Effects volume
                  </label>
                  <span className="volume-readout">{effectsPercent}%</span>
                </div>
                <span className="setting-desc">
                  Piece placement, captures, check cues, and capture scenes.
                </span>
                <input
                  id="effects-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={effectsPercent}
                  disabled={!settings.soundEnabled}
                  aria-label="Effects volume"
                  className="volume-slider"
                  onChange={(e) => {
                    const pct = Number(e.target.value);
                    updateKey('soundVolume', pct / 100, `Effects volume set to ${pct}%.`);
                  }}
                />
              </div>

              <div className="setting-row setting-row-col">
                <div className="volume-header">
                  <label htmlFor="ui-volume-slider" className="setting-label">
                    Interface volume
                  </label>
                  <span className="volume-readout">{interfacePercent}%</span>
                </div>
                <span className="setting-desc">Buttons, tabs, and menu clicks.</span>
                <input
                  id="ui-volume-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={interfacePercent}
                  disabled={!settings.soundEnabled}
                  aria-label="Interface volume"
                  className="volume-slider"
                  onChange={(e) => {
                    const pct = Number(e.target.value);
                    updateKey('uiVolume', pct / 100, `Interface volume set to ${pct}%.`);
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div
              id="tabpanel-appearance"
              role="tabpanel"
              aria-labelledby="tab-appearance"
              className="settings-list"
            >
              <div className="setting-row setting-row-col">
                <div className="setting-copy">
                  <span className="setting-label" id="board-skin-label">
                    Board style
                  </span>
                  <span className="setting-desc">Squares, highlights, and piece finish.</span>
                </div>
                <div className="skin-grid" role="group" aria-labelledby="board-skin-label">
                  {BOARD_THEMES.map((theme) => {
                    const isActive = settings.boardTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        className={`skin-card ${isActive ? 'is-active' : ''}`}
                        aria-pressed={isActive}
                        onClick={() => {
                          playUiSound();
                          updateKey('boardTheme', theme.id, `Board style set to ${theme.name}.`);
                        }}
                        data-testid={`theme-${theme.id}`}
                      >
                        <span className="skin-swatch" aria-hidden="true">
                          <span style={{ backgroundColor: theme.lightSquare }} />
                          <span style={{ backgroundColor: theme.darkSquare }} />
                          <span style={{ backgroundColor: theme.darkSquare }} />
                          <span style={{ backgroundColor: theme.lightSquare }} />
                        </span>
                        <span className="skin-meta">
                          <span className="skin-name">{theme.name}</span>
                          <span className="skin-desc">{theme.description}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="setting-row setting-row-col">
                <div className="setting-copy">
                  <span className="setting-label" id="bg-skin-label">
                    Backdrop
                  </span>
                  <span className="setting-desc">Surface color behind the app.</span>
                </div>
                <div className="bg-grid" role="group" aria-labelledby="bg-skin-label">
                  {BACKGROUND_THEMES.map((bg) => {
                    const isActive = settings.backgroundTheme === bg.id;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        className={`bg-card ${isActive ? 'is-active' : ''}`}
                        aria-pressed={isActive}
                        onClick={() => {
                          playUiSound();
                          updateKey('backgroundTheme', bg.id, `Backdrop set to ${bg.name}.`);
                        }}
                        data-testid={`bg-${bg.id}`}
                      >
                        <span
                          className="bg-swatch"
                          style={{ backgroundColor: bg.swatch }}
                          aria-hidden="true"
                        />
                        <span className="skin-name">{bg.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="setting-row setting-row-col">
                <div className="setting-copy">
                  <span className="setting-label">Custom crest</span>
                  <span className="setting-desc">
                    Replace the site emblem locally (PNG, JPEG, WebP, or SVG under 2 MB).
                  </span>
                </div>
                <div className="logo-upload-row">
                  <img
                    src={settings.customLogoDataUrl ?? APP_CONFIG.assets.logo}
                    alt="Current site crest"
                    width={44}
                    height={44}
                    className="logo-preview-thumb"
                  />
                  <input
                    ref={logoInputRef}
                    id="custom-logo-input"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="sr-only"
                    onChange={(e) => {
                      void handleLogoFileChange(e);
                    }}
                  />
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => logoInputRef.current?.click()}
                  >
                    Choose image…
                  </button>
                  {settings.customLogoDataUrl && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() =>
                        updateKey('customLogoDataUrl', null, 'Restored default emblem.')
                      }
                    >
                      Reset default
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <p className="settings-status" aria-live="polite">
            {statusMessage || 'All changes save automatically.'}
          </p>
        </div>
      </div>
    </div>
  );
}
