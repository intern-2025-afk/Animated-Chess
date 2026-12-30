import { APP_CONFIG, type GameModeId } from '../config/app.ts';
import { GameIcon } from './GameIcons.tsx';

export type NavTarget = GameModeId | 'about' | 'dev-sounds' | 'dev-animations' | null;

interface SidebarNavProps {
  activeRoute: NavTarget;
  onNavigate: (target: NavTarget) => void;
  onOpenSettings: () => void;
  settingsOpen: boolean;
  settingsButtonRef: React.RefObject<HTMLButtonElement | null>;
  customLogoUrl?: string | null;
  canInstall?: boolean;
  onInstallApp?: () => void;
  isInMatch: boolean;
}

export function SidebarNav({
  activeRoute,
  onNavigate,
  onOpenSettings,
  settingsOpen,
  settingsButtonRef,
  customLogoUrl,
  canInstall = false,
  onInstallApp,
  isInMatch,
}: SidebarNavProps) {
  const logoSrc = customLogoUrl ?? APP_CONFIG.assets.logo;

  const primaryItems: readonly { id: GameModeId | null; label: string; icon: 'home' | 'bot' | 'local' | 'online' }[] = [
    { id: null, label: 'Home', icon: 'home' },
    { id: 'bot', label: 'Play Bot', icon: 'bot' },
    { id: 'local', label: 'Two Players', icon: 'local' },
    { id: 'online', label: 'Play Friend', icon: 'online' },
  ];

  return (
    <>
      <aside className="app-sidebar" aria-label="Main navigation">
        <button
          type="button"
          className="sidebar-brand"
          onClick={() => onNavigate(null)}
          aria-label={`${APP_CONFIG.name} Home`}
        >
          <img
            src={logoSrc}
            alt=""
            width={34}
            height={34}
            className="brand-logo"
            fetchPriority="high"
          />
          <span className="brand-name" translate="no">
            {APP_CONFIG.name}
          </span>
        </button>

        <nav className="sidebar-nav-list" aria-label="Modes">
          {primaryItems.map((item) => {
            const isCurrent = activeRoute === item.id;
            return (
              <button
                key={item.label}
                type="button"
                className={`sidebar-nav-btn${isCurrent ? ' is-current' : ''}`}
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <GameIcon name={item.icon} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-utility">
          {canInstall && onInstallApp && (
            <button
              type="button"
              className="sidebar-nav-btn sidebar-install-btn"
              onClick={onInstallApp}
              data-testid="install-app-btn"
            >
              <GameIcon name="play" />
              <span>Install App</span>
            </button>
          )}

          <button
            ref={settingsButtonRef}
            type="button"
            className={`sidebar-nav-btn settings-trigger${settingsOpen ? ' is-current' : ''}`}
            onClick={onOpenSettings}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            aria-controls="settings-dialog"
          >
            <GameIcon name="settings" />
            <span>Settings</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-btn${activeRoute === 'about' ? ' is-current' : ''}`}
            aria-current={activeRoute === 'about' ? 'page' : undefined}
            onClick={() => onNavigate('about')}
          >
            <GameIcon name="about" />
            <span>About</span>
          </button>

          {import.meta.env.DEV && (
            <div className="sidebar-dev-links">
              <button
                type="button"
                className="sidebar-sub-link"
                onClick={() => onNavigate('dev-sounds')}
              >
                Sound Test
              </button>
              <button
                type="button"
                className="sidebar-sub-link"
                onClick={() => onNavigate('dev-animations')}
              >
                Animation Test
              </button>
            </div>
          )}
        </div>
      </aside>

      {!isInMatch && (
        <header className="mobile-top-bar">
          <button
            type="button"
            className="mobile-brand-btn"
            onClick={() => onNavigate(null)}
            aria-label={`${APP_CONFIG.name} Home`}
          >
            <img src={logoSrc} alt="" width={28} height={28} className="brand-logo" />
            <span className="brand-name" translate="no">
              {APP_CONFIG.name}
            </span>
          </button>

          <div className="mobile-top-actions">
            <button
              type="button"
              className="mobile-icon-btn"
              onClick={() => onNavigate('about')}
              aria-label="About and licenses"
            >
              <GameIcon name="about" />
            </button>
            <button
              type="button"
              className="mobile-icon-btn settings-trigger"
              onClick={onOpenSettings}
              aria-label="Settings"
              aria-haspopup="dialog"
              aria-expanded={settingsOpen}
            >
              <GameIcon name="settings" />
            </button>
          </div>
        </header>
      )}

      {!isInMatch && (
        <nav className="mobile-bottom-tabs" aria-label="Bottom tabs">
          {primaryItems.map((item) => {
            const isCurrent = activeRoute === item.id;
            return (
              <button
                key={item.label}
                type="button"
                className={`mobile-tab-btn${isCurrent ? ' is-current' : ''}`}
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <GameIcon name={item.icon} />
                <span>{item.label === 'Two Players' ? 'Local' : item.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`mobile-tab-btn${settingsOpen ? ' is-current' : ''}`}
            onClick={onOpenSettings}
            aria-label="Settings"
          >
            <GameIcon name="settings" />
            <span>Settings</span>
          </button>
        </nav>
      )}
    </>
  );
}

