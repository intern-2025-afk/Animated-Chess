import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGameEngine } from '../src/features/chess/engine.ts';
import {
  LOCAL_RECOVERY_STORAGE_KEY,
  OFFLINE_RECOVERY_TTL_MS,
  clearRecoveryState,
  loadRecoveryState,
  saveRecoveryState,
} from '../src/features/chess/recovery.ts';
import {
  createDistinctLocalProfiles,
  getOrCreateLocalMatchProfiles,
  getOrCreateSessionProfile,
  resetMemoryProfilesForTest,
  type StorageLike,
} from '../src/features/profiles/session.ts';
import { PLAYER_AVATARS, PLAYER_ELO_RANGE } from '../src/config/players.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createBlockedStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error('SecurityError: storage blocked');
    },
    setItem: () => {
      throw new Error('QuotaExceededError: storage blocked');
    },
    removeItem: () => {
      throw new Error('SecurityError: storage blocked');
    },
  };
}

test('avatar config has 10 WebP thumbnails', () => {
  assert.equal(PLAYER_AVATARS.length, 10);
  for (const entry of PLAYER_AVATARS) {
    assert.ok(entry.thumbnailPath.endsWith('.webp'));
  }
});

test('local player profiles are always distinct with Elo in [600, 1800] and fixed for session', () => {
  for (let i = 0; i < 50; i += 1) {
    const pair = createDistinctLocalProfiles();
    assert.notEqual(pair.white.name, pair.black.name);
    assert.notEqual(pair.white.avatarUrl, pair.black.avatarUrl);
    assert.ok(pair.white.elo >= PLAYER_ELO_RANGE.min && pair.white.elo <= PLAYER_ELO_RANGE.max);
    assert.ok(pair.black.elo >= PLAYER_ELO_RANGE.min && pair.black.elo <= PLAYER_ELO_RANGE.max);
  }

  resetMemoryProfilesForTest();
  const storage = createMemoryStorage();
  const first = getOrCreateLocalMatchProfiles(storage);
  const second = getOrCreateLocalMatchProfiles(storage);
  assert.deepEqual(first, second);

  // Corrupt sessionStorage entry recovers cleanly
  storage.setItem('chess:local-profiles:v1', '{bad-json');
  const recovered = getOrCreateLocalMatchProfiles(storage);
  assert.notEqual(recovered.white.name, recovered.black.name);

  // Blocked storage falls back to in-memory session consistency
  resetMemoryProfilesForTest();
  const blocked = createBlockedStorage();
  const p1 = getOrCreateSessionProfile(blocked);
  const p2 = getOrCreateSessionProfile(blocked);
  assert.deepEqual(p1, p2);
});

test('offline recovery expires after 5 minutes using fake clock and deletes expired data', () => {
  const storage = createMemoryStorage();
  const players = createDistinctLocalProfiles();
  const t0 = 1_700_000_000_000;

  const saved = saveRecoveryState(
    {
      movesSan: ['e4', 'e5'],
      timeControlId: 'blitz_3_2',
      clock: { wMs: 181_000, bMs: 179_000, activeColor: 'w', running: true },
      orientation: 'b',
      players,
      drawOfferBy: null,
    },
    { storage, nowMs: t0 }
  );
  assert.equal(saved, true);

  // Still valid 1 ms before 5 minutes
  const valid = loadRecoveryState({ storage, nowMs: t0 + OFFLINE_RECOVERY_TTL_MS - 1 });
  assert.ok(valid);
  assert.equal(valid.orientation, 'b');

  // Expired at exactly 5 minutes: returns null AND deletes stored payload
  const expired = loadRecoveryState({ storage, nowMs: t0 + OFFLINE_RECOVERY_TTL_MS });
  assert.equal(expired, null);
  assert.equal(storage.getItem(LOCAL_RECOVERY_STORAGE_KEY), null);
});

test('restoring saved game preserves full move history for repetition and resumes paused', () => {
  const storage = createMemoryStorage();
  const players = createDistinctLocalProfiles();
  const engine = new ChessGameEngine('blitz_3_2');

  // Play two repetition cycles (not yet threefold)
  const seq: Array<['g1' | 'g8' | 'f3' | 'f6', 'f3' | 'f6' | 'g1' | 'g8']> = [
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
    ['f6', 'g8'],
    ['g1', 'f3'],
    ['g8', 'f6'],
    ['f3', 'g1'],
  ];
  for (const [from, to] of seq) {
    assert.equal(engine.makeMove(from, to).ok, true);
  }

  saveRecoveryState(
    {
      movesSan: engine.getMovesSan(),
      timeControlId: 'blitz_3_2',
      clock: engine.getClock(),
      orientation: 'w',
      players,
      drawOfferBy: 'w',
    },
    { storage, nowMs: 1_000 }
  );

  const loaded = loadRecoveryState({ storage, nowMs: 60_000 });
  assert.ok(loaded);

  const restoredEngine = new ChessGameEngine('rapid_10_0');
  const ok = restoredEngine.restore(loaded);
  assert.equal(ok, true);
  assert.equal(restoredEngine.getStatus(), 'paused');
  assert.equal(restoredEngine.getClock().running, false);
  assert.equal(restoredEngine.getSnapshot().drawOfferBy, 'w');

  // Resume and play the final repeating move -> must trigger threefold repetition!
  restoredEngine.resume();
  const finalMove = restoredEngine.makeMove('f6', 'g8');
  assert.equal(finalMove.ok, true);
  assert.equal(restoredEngine.getResult()?.reason, 'threefold_repetition');

  clearRecoveryState({ storage });
  assert.equal(storage.getItem(LOCAL_RECOVERY_STORAGE_KEY), null);
});

test('corrupt recovery data and blocked storage do not crash', () => {
  const storage = createMemoryStorage();
  storage.setItem(LOCAL_RECOVERY_STORAGE_KEY, '{corrupt');
  assert.equal(loadRecoveryState({ storage, nowMs: 1_000 }), null);
  assert.equal(storage.getItem(LOCAL_RECOVERY_STORAGE_KEY), null);

  // Valid JSON shape with illegal move SAN -> restore returns false safely
  const players = createDistinctLocalProfiles();
  saveRecoveryState(
    {
      movesSan: ['e4', 'InvalidMove99'],
      timeControlId: 'untimed',
      clock: { wMs: null, bMs: null, activeColor: null, running: false },
      orientation: 'w',
      players,
      drawOfferBy: null,
    },
    { storage, nowMs: 1_000 }
  );
  const loaded = loadRecoveryState({ storage, nowMs: 2_000 });
  assert.ok(loaded);
  const engine = new ChessGameEngine('untimed');
  assert.equal(engine.restore(loaded), false);

  // Blocked storage never throws
  const blocked = createBlockedStorage();
  assert.equal(
    saveRecoveryState(
      {
        movesSan: ['e4'],
        timeControlId: 'untimed',
        clock: { wMs: null, bMs: null, activeColor: null, running: false },
        orientation: 'w',
        players,
        drawOfferBy: null,
      },
      { storage: blocked, nowMs: 1_000 }
    ),
    false
  );
  assert.equal(loadRecoveryState({ storage: blocked, nowMs: 1_000 }), null);
  assert.doesNotThrow(() => clearRecoveryState({ storage: blocked }));
});

