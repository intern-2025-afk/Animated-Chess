import type { BackgroundThemeId, BoardThemeId } from '../../config/themes.ts';
import type { AnimationId } from '../animations/types.ts';
import type { TimeControlId } from '../chess/types.ts';

export type MotionMode = 'system' | 'full' | 'reduced';
export type DetailLevelSetting = 'auto' | 'high' | 'medium' | 'low';
export type AnimationSpeed = 'full' | 'quick';

export const ALL_ANIMATION_IDS: readonly AnimationId[] = [
  'spear-thrust',
  'dagger-backstab',
  'shield-bash',
  'pawn-uprising',
  'cavalry-charge',
  'horse-stomp',
  'tornado-sweep',
  'spin-slash',
  'holy-beam',
  'lightning-strike',
  'soul-extraction',
  'celestial-ascension',
  'tower-crush',
  'cannon-blast',
  'catapult-strike',
  'earthquake-swallow',
  'magic-burst',
  'freeze-and-shatter',
  'black-hole-vortex',
  'meteor-strike',
  'royal-execution',
  'sword-slash',
  'hammer-smash',
  'trapdoor-drop',
  'checkmate-finisher',
] as const;

export interface AppSettings {
  defaultTimeControl: TimeControlId;
  soundEnabled: boolean;
  soundVolume: number;
  uiVolume: number;
  animationsEnabled: boolean;
  animationSpeed: AnimationSpeed;
  motionMode: MotionMode;
  detailLevel: DetailLevelSetting;
  disabledAnimations: AnimationId[];
  boardTheme: BoardThemeId;
  backgroundTheme: BackgroundThemeId;
  customLogoDataUrl: string | null;
}

export const DEFAULT_SETTINGS: AppSettings = {
  defaultTimeControl: 'blitz_3_2',
  soundEnabled: true,
  soundVolume: 0.75,
  uiVolume: 0.7,
  animationsEnabled: true,
  animationSpeed: 'full',
  motionMode: 'system',
  detailLevel: 'auto',
  disabledAnimations: [],
  boardTheme: 'classic',
  backgroundTheme: 'midnight-gold',
  customLogoDataUrl: null,
};
