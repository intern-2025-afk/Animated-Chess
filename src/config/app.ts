export type GameModeId = 'bot' | 'local' | 'online';

export interface GameModeMeta {
  id: GameModeId;
  title: string;
  subtitle: string;
  ctaLabel: string;
}

export const APP_CONFIG = {
  /** Single source of truth for the website name. */
  name: 'Chess',
  assets: {
    /** Replace public/assets/logo.svg or point this path to your custom logo. */
    logo: '/assets/logo.svg',
    /** Replace public/assets/bg-pattern.svg or point this path to your custom background. */
    background: '/assets/bg-pattern.svg',
  },
} as const;

export const GAME_MODES: readonly GameModeMeta[] = [
  {
    id: 'bot',
    title: 'Play Bot',
    subtitle: 'Solo play against twenty bots with hints and undo.',
    ctaLabel: 'Play Bot',
  },
  {
    id: 'local',
    title: 'Two Players',
    subtitle: 'Pass and play on this device with optional clocks.',
    ctaLabel: 'Two Players',
  },
  {
    id: 'online',
    title: 'Play Friend',
    subtitle: 'Share a private room link for an online match.',
    ctaLabel: 'Play Friend',
  },
] as const;

