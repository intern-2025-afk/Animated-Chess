import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ONLINE_ABANDONED_ROOM_EXPIRY_MS,
  ONLINE_CAPTURE_HOLD_MS,
  ONLINE_ENDED_CLEANUP_MS,
  ONLINE_RECONNECT_WINDOW_MS,
  isValidRoomCode,
  normalizeRoomCode,
} from '../src/features/online/protocol.ts';
import { parseRoomInput } from '../src/features/online/onlineSession.ts';
import {
  applyDrawOffer,
  applyDrawResponse,
  applyPlayerMove,
  applyRematchRequest,
  applyResign,
  authenticateSeatToken,
  computeNextAlarmAt,
  createRoomState,
  generateRoomCode,
  joinOrReconnectRoom,
  processRoomAlarm,
  setSeatConnection,
  toPublicRoomState,
} from '../worker/roomLogic.ts';

test('Room codes are hard-to-guess 10-char base32 and parse invite links cleanly', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 40; i += 1) {
    const code = generateRoomCode(10);
    assert.ok(isValidRoomCode(code));
    assert.equal(code.length, 10);
    seen.add(code);
  }
  assert.equal(seen.size, 40);

  assert.equal(parseRoomInput('https://example.com/?mode=online&room=k7m9p2x4r8'), 'K7M9P2X4R8');
  assert.equal(parseRoomInput('  k7m9-p2x4-r8 '), 'K7M9P2X4R8');
  assert.equal(normalizeRoomCode('abc-2345'), 'ABC2345');
  assert.equal(isValidRoomCode('ABC'), false);
});

test('Server enforces 2-player cap, unique distinct profiles, private tokens, and rejects 3rd player', () => {
  const t0 = 1_000_000;
  const { state, hostToken } = createRoomState({
    roomCode: 'K7M9P2X4R8',
    timeControlId: 'blitz_3_2',
    colorChoice: 'w',
    profile: {
      id: 'lone-bishop',
      name: 'LoneBishop',
      avatarUrl: '/assets/avatars/thumbs/LoneBishop.webp',
      elo: 1450,
    },
    now: t0,
  });

  assert.equal(state.phase, 'waiting');
  assert.equal(state.host.color, 'w');
  assert.equal(authenticateSeatToken(state, hostToken), 'host');
  assert.equal(authenticateSeatToken(state, 'wrong-token'), null);

  // Second player joins even with identical profile -> server enforces distinct profile/avatar
  const guestJoin = joinOrReconnectRoom(state, {
    profile: {
      id: 'lone-bishop',
      name: 'LoneBishop',
      avatarUrl: '/assets/avatars/thumbs/LoneBishop.webp',
      elo: 9999, // clamped by server to 1800
    },
    now: t0 + 1000,
  });
  assert.equal(guestJoin.ok, true);
  if (!guestJoin.ok) return;
  assert.equal(guestJoin.seat, 'guest');
  assert.equal(guestJoin.color, 'b');
  assert.notEqual(guestJoin.token, hostToken);
  assert.notEqual(state.guest?.profile.name, state.host.profile.name);
  assert.equal(state.guest?.profile.elo, 1800);
  assert.equal(state.phase, 'playing');

  // Third player rejected cleanly
  const thirdJoin = joinOrReconnectRoom(state, {
    profile: { id: 'dark-tempo', name: 'DarkTempo', avatarUrl: '', elo: 1200 },
    now: t0 + 2000,
  });
  assert.equal(thirdJoin.ok, false);
  if (!thirdJoin.ok) {
    assert.equal(thirdJoin.status, 409);
    assert.equal(thirdJoin.error, 'room_full');
  }

  // Host reconnects using private token
  const hostRejoin = joinOrReconnectRoom(state, {
    profile: {},
    token: hostToken,
    now: t0 + 3000,
  });
  assert.equal(hostRejoin.ok, true);
  if (hostRejoin.ok) {
    assert.equal(hostRejoin.isReconnect, true);
    assert.equal(hostRejoin.seat, 'host');
  }
});

test('Server validates illegal/duplicate moves, holds clock 5150ms on capture, and early reply neither costs nor gains time', () => {
  const t0 = 1_000_000;
  const { state } = createRoomState({
    roomCode: 'M2N4P6Q8R9',
    timeControlId: 'blitz_3_2',
    colorChoice: 'w',
    profile: { id: 'a', name: 'DarkTempo', avatarUrl: '', elo: 1200 },
    now: t0,
  });
  joinOrReconnectRoom(state, {
    profile: { id: 'b', name: 'SilentKnight', avatarUrl: '', elo: 1300 },
    now: t0 + 100,
  });
  setSeatConnection(state, 'host', true, t0 + 100);
  setSeatConnection(state, 'guest', true, t0 + 100);

  // Out-of-turn blocked
  const outOfTurn = applyPlayerMove(state, 'guest', { from: 'e7', to: 'e5' }, t0 + 200);
  assert.equal(outOfTurn.ok, false);

  // Illegal move blocked
  const illegal = applyPlayerMove(state, 'host', { from: 'e2', to: 'e5' }, t0 + 200);
  assert.equal(illegal.ok, false);
  if (!illegal.ok) assert.equal(illegal.code, 'illegal_move');

  // 1. e4 (starts clocks)
  assert.equal(applyPlayerMove(state, 'host', { from: 'e2', to: 'e4', expectedPly: 0 }, t0 + 1000).ok, true);
  // Duplicate ply rejected cleanly
  const dup = applyPlayerMove(state, 'host', { from: 'e2', to: 'e4', expectedPly: 0 }, t0 + 1100);
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, 'duplicate_or_stale_move');

  // 1... d5 after 500ms
  assert.equal(applyPlayerMove(state, 'guest', { from: 'd7', to: 'd5', expectedPly: 1 }, t0 + 1500).ok, true);
  const blackMsBeforeCapture = state.clock.bMs!;
  // Note guest started with 180_000 - 500 + 2000 = 181_500ms
  assert.equal(blackMsBeforeCapture, 181_500);

  // 2. exd5 (capture!) at t0 + 2500 -> server locks clock for 5150ms and attaches deterministic seed
  const capRes = applyPlayerMove(state, 'host', { from: 'e4', to: 'd5', expectedPly: 2 }, t0 + 2500);
  assert.equal(capRes.ok, true);
  assert.equal(state.captureHoldUntil, t0 + 2500 + ONLINE_CAPTURE_HOLD_MS);
  assert.ok(state.lastPresentation);
  assert.equal(state.lastPresentation?.ply, 3);
  const capturedSeed = state.lastPresentation!.seed;
  assert.ok(Number.isInteger(capturedSeed));

  // Public state for both players carries identical seed
  const pub = toPublicRoomState(state, t0 + 2600);
  assert.equal(pub.lastPresentation?.seed, capturedSeed);

  // Black skipped locally and replied early at t0 + 3500 (1000ms into 5150ms hold):
  // Must cost 0ms clock time (no elapsed deducted) and gain only exact move increment (+2000ms).
  const earlyReply = applyPlayerMove(
    state,
    'guest',
    { from: 'g8', to: 'f6', expectedPly: 3 },
    t0 + 3500
  );
  assert.equal(earlyReply.ok, true);
  assert.equal(state.clock.bMs, blackMsBeforeCapture + 2000);
  assert.equal(state.captureHoldUntil, 0);

  // Now White waits 2000ms -> exact 2000ms deducted from White + 2000ms increment
  const whiteBefore = state.clock.wMs!;
  assert.equal(applyPlayerMove(state, 'host', { from: 'd2', to: 'd4', expectedPly: 4 }, t0 + 5500).ok, true);
  assert.equal(state.clock.wMs, whiteBefore);
});

test('Disconnect rules: 60s single-disconnect forfeit, instant abandoned draw when both disconnect, and 5-min lobby expiry', () => {
  const t0 = 2_000_000;

  // A. Unstarted lobby expires after 5 minutes
  const { state: lobby } = createRoomState({
    roomCode: 'P2Q3R4S5T6',
    timeControlId: 'rapid_10_0',
    colorChoice: 'random',
    profile: { id: 'a', name: 'ShadowRook', avatarUrl: '', elo: 1100 },
    now: t0,
  });
  assert.equal(computeNextAlarmAt(lobby), t0 + ONLINE_ABANDONED_ROOM_EXPIRY_MS);
  const expiredRes = processRoomAlarm(lobby, t0 + ONLINE_ABANDONED_ROOM_EXPIRY_MS);
  assert.equal(expiredRes.deleteRoom, true);

  // B. Single disconnect -> 60s timer -> opponent wins forfeit
  const { state: match1 } = createRoomState({
    roomCode: 'B2C3D4E5F6',
    timeControlId: 'untimed',
    colorChoice: 'w',
    profile: { id: 'a', name: 'DarkTempo', avatarUrl: '', elo: 1200 },
    now: t0,
  });
  joinOrReconnectRoom(match1, {
    profile: { id: 'b', name: 'VelvetQueen', avatarUrl: '', elo: 1350 },
    now: t0 + 100,
  });
  setSeatConnection(match1, 'host', true, t0 + 100);
  setSeatConnection(match1, 'guest', true, t0 + 100);
  applyPlayerMove(match1, 'host', { from: 'e2', to: 'e4' }, t0 + 500);

  const singleDisc = setSeatConnection(match1, 'guest', false, t0 + 1000);
  assert.equal(singleDisc.endedNow, false);
  assert.equal(match1.phase, 'playing');
  assert.equal(match1.guest?.reconnectDeadlineAt, t0 + 1000 + ONLINE_RECONNECT_WINDOW_MS);

  const forfeitRes = processRoomAlarm(match1, t0 + 1000 + ONLINE_RECONNECT_WINDOW_MS);
  assert.equal(forfeitRes.deleteRoom, false);
  assert.equal(match1.phase, 'ended');
  assert.equal(match1.result?.reason, 'disconnect_forfeit');
  assert.equal(match1.result?.winner, 'w');

  // C. Both players disconnect -> ends immediately as abandoned draw and deletes after 60s grace
  const { state: match2 } = createRoomState({
    roomCode: 'X2Y3Z4W5V6',
    timeControlId: 'untimed',
    colorChoice: 'w',
    profile: { id: 'a', name: 'DarkTempo', avatarUrl: '', elo: 1200 },
    now: t0,
  });
  joinOrReconnectRoom(match2, {
    profile: { id: 'b', name: 'VelvetQueen', avatarUrl: '', elo: 1350 },
    now: t0 + 100,
  });
  setSeatConnection(match2, 'host', true, t0 + 100);
  setSeatConnection(match2, 'guest', true, t0 + 100);
  setSeatConnection(match2, 'host', false, t0 + 1000);
  assert.equal(match2.phase, 'playing');
  const secondDisc = setSeatConnection(match2, 'guest', false, t0 + 2000);
  assert.equal(secondDisc.endedNow, true);
  assert.equal(match2.phase, 'ended');
  assert.equal(match2.result?.reason, 'abandoned');
  assert.equal(match2.result?.winner, 'draw');
  assert.equal(match2.expiresAt, t0 + 2000 + ONLINE_ENDED_CLEANUP_MS);

  const delRes = processRoomAlarm(match2, t0 + 2000 + ONLINE_ENDED_CLEANUP_MS);
  assert.equal(delRes.deleteRoom, true);
});

test('Timeout alarm, checkmate, draw offer, resign, and rematch swap colours cleanly', () => {
  const t0 = 3_000_000;
  const { state } = createRoomState({
    roomCode: 'C3D4E5F6G7',
    timeControlId: 'blitz_3_2',
    colorChoice: 'w',
    profile: { id: 'a', name: 'IronEndgame', avatarUrl: '', elo: 1500 },
    now: t0,
  });
  joinOrReconnectRoom(state, {
    profile: { id: 'b', name: 'NightGambit', avatarUrl: '', elo: 1550 },
    now: t0 + 50,
  });
  setSeatConnection(state, 'host', true, t0 + 50);
  setSeatConnection(state, 'guest', true, t0 + 50);

  // Fool's mate checkmate
  applyPlayerMove(state, 'host', { from: 'f2', to: 'f3' }, t0 + 100);
  applyPlayerMove(state, 'guest', { from: 'e7', to: 'e5' }, t0 + 200);
  applyPlayerMove(state, 'host', { from: 'g2', to: 'g4' }, t0 + 300);
  const mateRes = applyPlayerMove(state, 'guest', { from: 'd8', to: 'h4' }, t0 + 400);
  assert.equal(mateRes.ok, true);
  assert.equal(state.phase, 'ended');
  assert.equal(state.result?.reason, 'checkmate');
  assert.equal(state.result?.winner, 'b');
  assert.equal(state.lastPresentation?.animationId, 'checkmate-finisher');

  // Rematch requires both votes and swaps colors
  const vote1 = applyRematchRequest(state, 'host', t0 + 500);
  assert.equal(vote1.ok, true);
  if (vote1.ok) assert.equal(vote1.started, false);
  const vote2 = applyRematchRequest(state, 'guest', t0 + 600);
  assert.equal(vote2.ok, true);
  if (vote2.ok) assert.equal(vote2.started, true);
  assert.equal(state.phase, 'playing');
  assert.equal(state.host.color, 'b');
  assert.equal(state.guest?.color, 'w');
  assert.equal(state.movesSan.length, 0);

  // Draw agreement & timeout tests
  assert.equal(applyDrawOffer(state, 'guest').ok, true);
  const acc = applyDrawResponse(state, 'host', true, t0 + 700);
  assert.equal(acc.ok, true);
  assert.equal(state.result?.reason, 'draw_agreement');

  // Rematch again then timeout Black
  applyRematchRequest(state, 'host', t0 + 800);
  applyRematchRequest(state, 'guest', t0 + 900);
  // White plays 1. e4 at t0 + 1000 -> Black clock starts running (180_000ms)
  applyPlayerMove(state, 'host', { from: 'e2', to: 'e4' }, t0 + 1000);
  const alarmAt = computeNextAlarmAt(state);
  assert.equal(alarmAt, t0 + 1000 + 180_000);
  const toRes = processRoomAlarm(state, alarmAt!);
  assert.equal(toRes.changed, true);
  assert.equal(state.phase, 'ended');
  assert.equal(state.result?.reason, 'timeout');
  assert.equal(state.result?.winner, 'w');

  // Rematch then Resign
  applyRematchRequest(state, 'host', alarmAt! + 100);
  applyRematchRequest(state, 'guest', alarmAt! + 200);
  assert.equal(applyResign(state, 'host', alarmAt! + 300).ok, true);
  assert.equal(state.result?.reason, 'resignation');
});

