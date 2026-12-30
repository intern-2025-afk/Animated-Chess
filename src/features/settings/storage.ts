import {
  getBoardTheme,
  isValidBackgroundTheme,
  isValidBoardTheme,
  type BackgroundThemeId,
  type BoardThemeId,
} from '../../config/themes.ts';
import type { AnimationId } from '../animations/types.ts';
import {
  ALL_ANIMATION_IDS,
  DEFAULT_SETTINGS,
  type AnimationSpeed,
  type AppSettings,
  type DetailLevelSetting,
  type MotionMode,
} from './types.ts';

const SETTINGS_STORAGE_KEY = 'chess:settings:v2';
const LEGACY_SETTINGS_KEY = 'chess:settings:v1';
const VALID_ANIM_SET = new Set<string>(ALL_ANIMATION_IDS);
const MAX_LOGO_DATA_URL_LEN = 120_000;

export function prefersSystemReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function resolveEffectiveReducedMotion(motionMode: MotionMode): boolean {
  if (motionMode === 'full') return false;
  if (motionMode === 'reduced') return true;
  return prefersSystemReducedMotion();
}

function isValidTimeControl(value: unknown): value is AppSettings['defaultTimeControl'] {
  return value === 'blitz_3_2' || value === 'rapid_10_0' || value === 'untimed';
}

function isValidMotionMode(value: unknown): value is MotionMode {
  return value === 'system' || value === 'full' || value === 'reduced';
}

function isValidDetailLevel(value: unknown): value is DetailLevelSetting {
  return value === 'auto' || value === 'high' || value === 'medium' || value === 'low';
}

function isValidAnimationSpeed(value: unknown): value is AnimationSpeed {
  return value === 'full' || value === 'quick';
}

function normalizeVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, Number(value.toFixed(2))));
}

function normalizeDisabledAnimations(value: unknown): AnimationId[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<AnimationId>();
  for (const item of value) {
    if (typeof item === 'string' && VALID_ANIM_SET.has(item)) {
      unique.add(item as AnimationId);
    }
  }
  return Array.from(unique);
}

function normalizeCustomLogo(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (
    value.length > MAX_LOGO_DATA_URL_LEN ||
    !value.startsWith('data:image/')
  ) {
    return null;
  }
  return value;
}

export function loadSettings(): AppSettings {
  const fallback: AppSettings = { ...DEFAULT_SETTINGS, disabledAnimations: [] };

  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings> | null;
      if (!parsed || typeof parsed !== 'object') return fallback;
      return {
        defaultTimeControl: isValidTimeControl(parsed.defaultTimeControl)
          ? parsed.defaultTimeControl
          : fallback.defaultTimeControl,
        soundEnabled:
          typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : fallback.soundEnabled,
        soundVolume: normalizeVolume(parsed.soundVolume, fallback.soundVolume),
        uiVolume: normalizeVolume(parsed.uiVolume, fallback.uiVolume),
        animationsEnabled:
          typeof parsed.animationsEnabled === 'boolean'
            ? parsed.animationsEnabled
            : fallback.animationsEnabled,
        animationSpeed: isValidAnimationSpeed(parsed.animationSpeed)
          ? parsed.animationSpeed
          : fallback.animationSpeed,
        motionMode: isValidMotionMode(parsed.motionMode) ? parsed.motionMode : fallback.motionMode,
        detailLevel: isValidDetailLevel(parsed.detailLevel)
          ? parsed.detailLevel
          : fallback.detailLevel,
        disabledAnimations: normalizeDisabledAnimations(parsed.disabledAnimations),
        boardTheme: isValidBoardTheme(parsed.boardTheme) ? parsed.boardTheme : fallback.boardTheme,
        backgroundTheme: isValidBackgroundTheme(parsed.backgroundTheme)
          ? parsed.backgroundTheme
          : fallback.backgroundTheme,
        customLogoDataUrl: normalizeCustomLogo(parsed.customLogoDataUrl),
      };
    }

    const legacyRaw = window.localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<{
        soundEnabled: boolean;
        animationsEnabled: boolean;
      }> | null;
      if (legacy && typeof legacy === 'object') {
        const migrated: AppSettings = {
          ...fallback,
          soundEnabled:
            typeof legacy.soundEnabled === 'boolean' ? legacy.soundEnabled : fallback.soundEnabled,
          animationsEnabled:
            typeof legacy.animationsEnabled === 'boolean'
              ? legacy.animationsEnabled
              : fallback.animationsEnabled,
        };
        saveSettings(migrated);
        return migrated;
      }
    }

    return fallback;
  } catch {
    return fallback;
  }
}

export function saveSettings(settings: AppSettings): boolean {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function applyMotionPreference(motionMode: MotionMode): void {
  if (typeof document === 'undefined') return;
  const effectiveReduced = resolveEffectiveReducedMotion(motionMode);
  document.documentElement.dataset.reducedMotion = effectiveReduced ? 'true' : 'false';
  document.documentElement.dataset.motionMode = motionMode;
}

export function applyVisualThemes(
  boardTheme: BoardThemeId,
  backgroundTheme: BackgroundThemeId
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const board = getBoardTheme(boardTheme);
  root.dataset.boardTheme = board.id;
  root.dataset.bgTheme = backgroundTheme;
}
