import { PLAYER_AVATARS, PLAYER_ELO_RANGE } from '../../config/players.ts';
import type { LocalMatchProfiles, PlayerProfile } from './types.ts';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const LOCAL_PROFILES_KEY = 'chess:local-profiles:v1';
const SINGLE_PROFILE_KEY = 'chess:player-profile:v1';

let memoryLocalProfiles: LocalMatchProfiles | null = null;
let memorySingleProfile: PlayerProfile | null = null;

function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function randomElo(rng: () => number = Math.random): number {
  const span = PLAYER_ELO_RANGE.max - PLAYER_ELO_RANGE.min + 1;
  return PLAYER_ELO_RANGE.min + Math.floor(rng() * span);
}

function isValidProfile(value: unknown): value is PlayerProfile {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PlayerProfile>;
  return (
    typeof candidate.id === 'string' &&
    candidate.id.length > 0 &&
    typeof candidate.name === 'string' &&
    candidate.name.length > 0 &&
    typeof candidate.avatarUrl === 'string' &&
    candidate.avatarUrl.length > 0 &&
    typeof candidate.elo === 'number' &&
    Number.isFinite(candidate.elo) &&
    candidate.elo >= PLAYER_ELO_RANGE.min &&
    candidate.elo <= PLAYER_ELO_RANGE.max
  );
}

export function createRandomProfile(
  options?: {
    excludeNames?: ReadonlySet<string>;
    excludeAvatarUrls?: ReadonlySet<string>;
    rng?: () => number;
  }
): PlayerProfile {
  const rng = options?.rng ?? Math.random;
  const excludeNames = options?.excludeNames;
  const excludeAvatarUrls = options?.excludeAvatarUrls;

  const candidates = PLAYER_AVATARS.filter(
    (entry) =>
      (!excludeNames || !excludeNames.has(entry.name)) &&
      (!excludeAvatarUrls || !excludeAvatarUrls.has(entry.thumbnailPath))
  );

  const pool = candidates.length > 0 ? candidates : PLAYER_AVATARS;
  const picked = pool[Math.floor(rng() * pool.length)];

  return {
    id: picked.id,
    name: picked.name,
    avatarUrl: picked.thumbnailPath,
    elo: randomElo(rng),
  };
}

export function createDistinctLocalProfiles(
  rng: () => number = Math.random
): LocalMatchProfiles {
  const white = createRandomProfile({ rng });
  const black = createRandomProfile({
    excludeNames: new Set([white.name]),
    excludeAvatarUrls: new Set([white.avatarUrl]),
    rng,
  });
  return { white, black };
}

export function getOrCreateLocalMatchProfiles(
  storage: StorageLike | null = defaultSessionStorage(),
  rng: () => number = Math.random
): LocalMatchProfiles {
  if (storage) {
    try {
      const raw = storage.getItem(LOCAL_PROFILES_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalMatchProfiles> | null;
        if (
          parsed &&
          isValidProfile(parsed.white) &&
          isValidProfile(parsed.black) &&
          parsed.white.name !== parsed.black.name &&
          parsed.white.avatarUrl !== parsed.black.avatarUrl
        ) {
          memoryLocalProfiles = { white: parsed.white, black: parsed.black };
          return memoryLocalProfiles;
        }
        storage.removeItem(LOCAL_PROFILES_KEY);
      }
    } catch {
      try {
        storage.removeItem(LOCAL_PROFILES_KEY);
      } catch {
        // Ignore blocked storage
      }
    }
  }

  if (memoryLocalProfiles) {
    return memoryLocalProfiles;
  }

  const created = createDistinctLocalProfiles(rng);
  memoryLocalProfiles = created;

  if (storage) {
    try {
      storage.setItem(LOCAL_PROFILES_KEY, JSON.stringify(created));
    } catch {
      // Blocked or quota exceeded; memory fallback preserves session identity.
    }
  }

  return created;
}

/**
 * Reusable single-player session profile for Bot and Online modes.
 */
export function getOrCreateSessionProfile(
  storage: StorageLike | null = defaultSessionStorage(),
  rng: () => number = Math.random
): PlayerProfile {
  if (storage) {
    try {
      const raw = storage.getItem(SINGLE_PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (isValidProfile(parsed)) {
          memorySingleProfile = parsed;
          return parsed;
        }
        storage.removeItem(SINGLE_PROFILE_KEY);
      }
    } catch {
      try {
        storage.removeItem(SINGLE_PROFILE_KEY);
      } catch {
        // Ignore blocked storage
      }
    }
  }

  if (memorySingleProfile) {
    return memorySingleProfile;
  }

  const created = createRandomProfile({ rng });
  memorySingleProfile = created;

  if (storage) {
    try {
      storage.setItem(SINGLE_PROFILE_KEY, JSON.stringify(created));
    } catch {
      // Ignore blocked storage
    }
  }

  return created;
}

export function resetMemoryProfilesForTest(): void {
  memoryLocalProfiles = null;
  memorySingleProfile = null;
}
