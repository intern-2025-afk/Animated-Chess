import type { BotLevelId } from '../../config/bots.ts';
import type { ClockState, PieceColor, TimeControlId } from '../chess/types.ts';
import { OFFLINE_RECOVERY_TTL_MS } from '../chess/recovery.ts';
import type { StorageLike } from '../profiles/session.ts';
import type { PlayerProfile } from '../profiles/types.ts';

export const BOT_RECOVERY_STORAGE_KEY = 'chess:bot-recovery:v1';

export type SideChoice = 'w' | 'b' | 'random';

export interface SavedBotGameState {
  version: 1;
  savedAt: number;
  movesSan: string[];
  timeControlId: TimeControlId;
  clock: ClockState;
  clockSnapshots: ClockState[];
  orientation: PieceColor;
  level: BotLevelId;
  botId: string;
  playerColor: PieceColor;
  sideChoice: SideChoice;
  humanProfile: PlayerProfile;
}

function defaultLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isValidClock(clock: unknown): clock is ClockState {
  if (!clock || typeof clock !== 'object') return false;
  const c = clock as Partial<ClockState>;
  const validMs = (v: unknown) =>
    v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
  const validActive = c.activeColor === null || c.activeColor === 'w' || c.activeColor === 'b';
  return validMs(c.wMs) && validMs(c.bMs) && validActive && typeof c.running === 'boolean';
}

function isValidSavedBotState(raw: unknown): raw is SavedBotGameState {
  if (!raw || typeof raw !== 'object') return false;
  const d = raw as Partial<SavedBotGameState>;
  const validProfile = (p: unknown) =>
    Boolean(p) &&
    typeof (p as PlayerProfile).id === 'string' &&
    typeof (p as PlayerProfile).name === 'string' &&
    typeof (p as PlayerProfile).avatarUrl === 'string' &&
    typeof (p as PlayerProfile).elo === 'number';

  return (
    d.version === 1 &&
    typeof d.savedAt === 'number' &&
    Number.isFinite(d.savedAt) &&
    Array.isArray(d.movesSan) &&
    d.movesSan.every((m) => typeof m === 'string' && m.length > 0) &&
    (d.timeControlId === 'blitz_3_2' ||
      d.timeControlId === 'rapid_10_0' ||
      d.timeControlId === 'untimed') &&
    isValidClock(d.clock) &&
    Array.isArray(d.clockSnapshots) &&
    d.clockSnapshots.every(isValidClock) &&
    (d.orientation === 'w' || d.orientation === 'b') &&
    (d.level === 'beginner' ||
      d.level === 'easy' ||
      d.level === 'medium' ||
      d.level === 'hard' ||
      d.level === 'expert') &&
    typeof d.botId === 'string' &&
    d.botId.length > 0 &&
    (d.playerColor === 'w' || d.playerColor === 'b') &&
    (d.sideChoice === 'w' || d.sideChoice === 'b' || d.sideChoice === 'random') &&
    validProfile(d.humanProfile)
  );
}

export function saveBotRecoveryState(
  state: Omit<SavedBotGameState, 'version' | 'savedAt'>,
  options?: { storage?: StorageLike | null; key?: string; nowMs?: number }
): boolean {
  const storage = options?.storage === undefined ? defaultLocalStorage() : options.storage;
  const key = options?.key ?? BOT_RECOVERY_STORAGE_KEY;
  if (!storage) return false;

  const payload: SavedBotGameState = {
    ...state,
    version: 1,
    savedAt: options?.nowMs ?? Date.now(),
  };

  try {
    storage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadBotRecoveryState(options?: {
  storage?: StorageLike | null;
  key?: string;
  nowMs?: number;
  ttlMs?: number;
}): SavedBotGameState | null {
  const storage = options?.storage === undefined ? defaultLocalStorage() : options.storage;
  const key = options?.key ?? BOT_RECOVERY_STORAGE_KEY;
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? OFFLINE_RECOVERY_TTL_MS;
  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidSavedBotState(parsed)) {
      clearBotRecoveryState({ storage, key });
      return null;
    }
    const age = nowMs - parsed.savedAt;
    if (age < -60_000 || age >= ttlMs) {
      clearBotRecoveryState({ storage, key });
      return null;
    }
    return parsed;
  } catch {
    clearBotRecoveryState({ storage, key });
    return null;
  }
}

export function clearBotRecoveryState(options?: {
  storage?: StorageLike | null;
  key?: string;
}): void {
  const storage = options?.storage === undefined ? defaultLocalStorage() : options.storage;
  const key = options?.key ?? BOT_RECOVERY_STORAGE_KEY;
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore blocked storage
  }
}

