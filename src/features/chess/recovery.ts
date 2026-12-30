import type { LocalMatchProfiles } from '../profiles/types.ts';
import type { StorageLike } from '../profiles/session.ts';
import type { ClockState, PieceColor, TimeControlId } from './types.ts';

export const OFFLINE_RECOVERY_TTL_MS = 5 * 60 * 1000;
export const LOCAL_RECOVERY_STORAGE_KEY = 'chess:local-recovery:v1';

export interface SavedGameState {
  version: 1;
  savedAt: number;
  movesSan: string[];
  timeControlId: TimeControlId;
  clock: ClockState;
  orientation: PieceColor;
  players: LocalMatchProfiles;
  drawOfferBy: PieceColor | null;
}

function defaultLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isValidTimeControlId(id: unknown): id is TimeControlId {
  return id === 'blitz_3_2' || id === 'rapid_10_0' || id === 'untimed';
}

function isValidColor(color: unknown): color is PieceColor {
  return color === 'w' || color === 'b';
}

function isValidClock(clock: unknown): clock is ClockState {
  if (!clock || typeof clock !== 'object') return false;
  const c = clock as Partial<ClockState>;
  const validMs = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
  const validActive = c.activeColor === null || isValidColor(c.activeColor);
  return validMs(c.wMs) && validMs(c.bMs) && validActive && typeof c.running === 'boolean';
}

function isValidPlayers(players: unknown): players is LocalMatchProfiles {
  if (!players || typeof players !== 'object') return false;
  const p = players as Partial<LocalMatchProfiles>;
  const validSide = (s: unknown) => {
    if (!s || typeof s !== 'object') return false;
    const prof = s as Record<string, unknown>;
    return (
      typeof prof.id === 'string' &&
      typeof prof.name === 'string' &&
      typeof prof.avatarUrl === 'string' &&
      typeof prof.elo === 'number' &&
      Number.isFinite(prof.elo)
    );
  };
  return validSide(p.white) && validSide(p.black);
}

function isValidSavedGameState(raw: unknown): raw is SavedGameState {
  if (!raw || typeof raw !== 'object') return false;
  const data = raw as Partial<SavedGameState>;
  return (
    data.version === 1 &&
    typeof data.savedAt === 'number' &&
    Number.isFinite(data.savedAt) &&
    Array.isArray(data.movesSan) &&
    data.movesSan.every((m) => typeof m === 'string' && m.length > 0) &&
    isValidTimeControlId(data.timeControlId) &&
    isValidClock(data.clock) &&
    isValidColor(data.orientation) &&
    isValidPlayers(data.players) &&
    (data.drawOfferBy === null || isValidColor(data.drawOfferBy))
  );
}

export function saveRecoveryState(
  state: Omit<SavedGameState, 'version' | 'savedAt'>,
  options?: {
    storage?: StorageLike | null;
    key?: string;
    nowMs?: number;
  }
): boolean {
  const storage = options?.storage === undefined ? defaultLocalStorage() : options.storage;
  const key = options?.key ?? LOCAL_RECOVERY_STORAGE_KEY;
  if (!storage) return false;

  const payload: SavedGameState = {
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

export function loadRecoveryState(options?: {
  storage?: StorageLike | null;
  key?: string;
  nowMs?: number;
  ttlMs?: number;
}): SavedGameState | null {
  const storage = options?.storage === undefined ? defaultLocalStorage() : options.storage;
  const key = options?.key ?? LOCAL_RECOVERY_STORAGE_KEY;
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? OFFLINE_RECOVERY_TTL_MS;

  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!isValidSavedGameState(parsed)) {
      clearRecoveryState({ storage, key });
      return null;
    }

    const ageMs = nowMs - parsed.savedAt;
    if (ageMs < -60_000 || ageMs >= ttlMs) {
      clearRecoveryState({ storage, key });
      return null;
    }

    return parsed;
  } catch {
    clearRecoveryState({ storage, key });
    return null;
  }
}

export function clearRecoveryState(options?: {
  storage?: StorageLike | null;
  key?: string;
}): void {
  const storage = options?.storage === undefined ? defaultLocalStorage() : options.storage;
  const key = options?.key ?? LOCAL_RECOVERY_STORAGE_KEY;
  if (!storage) return;

  try {
    storage.removeItem(key);
  } catch {
    // Ignore blocked storage
  }
}

