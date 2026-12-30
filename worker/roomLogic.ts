import { PLAYER_AVATARS, PLAYER_ELO_RANGE } from '../src/config/players.ts';
import {
  collectWinningPieces,
  findOpponentKingSquare,
  getAnimationById,
  getAnimationsForPiece,
} from '../src/features/animations/catalog.ts';
import { createSeededRng, hashSeed } from '../src/features/animations/prng.ts';
import type { AnimationId } from '../src/features/animations/types.ts';
import { TIME_CONTROLS, createClock } from '../src/features/chess/clock.ts';
import { ChessGameEngine } from '../src/features/chess/engine.ts';
import type {
  ClockState,
  PieceColor,
  PieceType,
  PromotionPiece,
  TimeControlId,
} from '../src/features/chess/types.ts';
import {
  ONLINE_ABANDONED_ROOM_EXPIRY_MS,
  ONLINE_CAPTURE_HOLD_MS,
  ONLINE_ENDED_CLEANUP_MS,
  ONLINE_POST_GAME_IDLE_MS,
  ONLINE_RECONNECT_WINDOW_MS,
  computeEffectiveTurnElapsedMs,
  isValidColorChoice,
  isValidPromotion,
  isValidSquare,
  isValidTimeControlId,
  type ColorPreference,
  type OnlineGameResult,
  type OnlinePresentationSync,
  type OnlineRoomPhase,
  type OnlineSeatInfo,
  type PublicRoomState,
  type RoomSeat,
} from '../src/features/online/protocol.ts';
import type { PlayerProfile } from '../src/features/profiles/types.ts';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PersistedSeat {
  seat: RoomSeat;
  color: PieceColor;
  token: string;
  profile: PlayerProfile;
  connected: boolean;
  disconnectedAt: number | null;
  reconnectDeadlineAt: number | null;
  rematchRequested: boolean;
}

export interface PersistedRoomState {
  roomCode: string;
  phase: OnlineRoomPhase;
  timeControlId: TimeControlId;
  hostColorChoice: ColorPreference;
  movesSan: string[];
  fen: string;
  turn: PieceColor;
  clock: ClockState;
  turnStartedAt: number | null;
  captureHoldUntil: number;
  drawOfferBy: PieceColor | null;
  result: OnlineGameResult | null;
  host: PersistedSeat;
  guest: PersistedSeat | null;
  lastAnimByPiece: Partial<Record<PieceType, AnimationId>>;
  consecutiveCaptures: number;
  lastPresentation: OnlinePresentationSync | null;
  createdAt: number;
  expiresAt: number | null;
}

export function generateRoomCode(length = 10): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

export function generatePrivateToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function randomBit(): boolean {
  const buf = new Uint8Array(1);
  crypto.getRandomValues(buf);
  return (buf[0] & 1) === 1;
}

function pickAvatarIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

export function sanitizeProfile(
  input: unknown,
  exclude?: { name?: string; avatarUrl?: string }
): PlayerProfile {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<PlayerProfile>;
  const matchedByUrl = PLAYER_AVATARS.find((a) => a.thumbnailPath === raw.avatarUrl);
  const matchedByName = PLAYER_AVATARS.find((a) => a.name === raw.name);
  let avatar = matchedByUrl ?? matchedByName ?? PLAYER_AVATARS[pickAvatarIndex(PLAYER_AVATARS.length)];

  if (
    exclude &&
    (avatar.name === exclude.name || avatar.thumbnailPath === exclude.avatarUrl)
  ) {
    const others = PLAYER_AVATARS.filter(
      (a) => a.name !== exclude.name && a.thumbnailPath !== exclude.avatarUrl
    );
    if (others.length > 0) {
      avatar = others[pickAvatarIndex(others.length)];
    }
  }

  const rawElo = typeof raw.elo === 'number' && Number.isFinite(raw.elo) ? Math.round(raw.elo) : 1200;
  const elo = Math.min(PLAYER_ELO_RANGE.max, Math.max(PLAYER_ELO_RANGE.min, rawElo));

  return {
    id: avatar.id,
    name: avatar.name,
    avatarUrl: avatar.thumbnailPath,
    elo,
  };
}

function buildEngineFromRoom(state: PersistedRoomState): ChessGameEngine {
  const engine = new ChessGameEngine(state.timeControlId);
  engine.restore({
    movesSan: state.movesSan,
    timeControlId: state.timeControlId,
    clock: state.clock,
    drawOfferBy: state.drawOfferBy,
  });
  if (state.phase === 'playing') {
    engine.resume();
  }
  return engine;
}

export function toPublicRoomState(state: PersistedRoomState, now: number): PublicRoomState {
  const engine = buildEngineFromRoom(state);
  const snap = engine.getSnapshot();

  const seatToPublic = (s: PersistedSeat): OnlineSeatInfo => ({
    seat: s.seat,
    color: s.color,
    profile: s.profile,
    connected: s.connected,
    disconnectedAt: s.disconnectedAt,
    reconnectDeadlineAt: s.reconnectDeadlineAt,
    rematchRequested: s.rematchRequested,
  });

  return {
    roomCode: state.roomCode,
    phase: state.phase,
    timeControlId: state.timeControlId,
    hostColorChoice: state.hostColorChoice,
    fen: state.fen,
    turn: state.turn,
    movesSan: [...state.movesSan],
    history: snap.history,
    lastMove: snap.lastMove,
    clock: { ...state.clock },
    turnStartedAt: state.turnStartedAt,
    captureHoldUntil: state.captureHoldUntil,
    drawOfferBy: state.drawOfferBy,
    result: state.result,
    players: {
      host: seatToPublic(state.host),
      guest: state.guest ? seatToPublic(state.guest) : null,
    },
    lastPresentation: state.lastPresentation,
    createdAt: state.createdAt,
    expiresAt: state.expiresAt,
    serverNow: now,
  };
}

export function createRoomState(params: {
  roomCode: string;
  timeControlId: TimeControlId;
  colorChoice: ColorPreference;
  profile: unknown;
  now: number;
}): { state: PersistedRoomState; hostToken: string } {
  const tcId = isValidTimeControlId(params.timeControlId) ? params.timeControlId : 'blitz_3_2';
  const choice = isValidColorChoice(params.colorChoice) ? params.colorChoice : 'random';
  const hostColor: PieceColor = choice === 'random' ? (randomBit() ? 'w' : 'b') : choice;
  const hostToken = generatePrivateToken();
  const hostProfile = sanitizeProfile(params.profile);
  const initialClock = createClock(TIME_CONTROLS[tcId]);

  const state: PersistedRoomState = {
    roomCode: params.roomCode,
    phase: 'waiting',
    timeControlId: tcId,
    hostColorChoice: choice,
    movesSan: [],
    fen: new ChessGameEngine(tcId).getFen(),
    turn: 'w',
    clock: initialClock,
    turnStartedAt: null,
    captureHoldUntil: 0,
    drawOfferBy: null,
    result: null,
    host: {
      seat: 'host',
      color: hostColor,
      token: hostToken,
      profile: hostProfile,
      connected: false,
      disconnectedAt: null,
      reconnectDeadlineAt: null,
      rematchRequested: false,
    },
    guest: null,
    lastAnimByPiece: {},
    consecutiveCaptures: 0,
    lastPresentation: null,
    createdAt: params.now,
    expiresAt: params.now + ONLINE_ABANDONED_ROOM_EXPIRY_MS,
  };

  return { state, hostToken };
}

export function authenticateSeatToken(
  state: PersistedRoomState,
  token: unknown
): RoomSeat | null {
  if (typeof token !== 'string' || token.length === 0) return null;
  if (timingSafeEqualStrings(token, state.host.token)) return 'host';
  if (state.guest && timingSafeEqualStrings(token, state.guest.token)) return 'guest';
  return null;
}

export function joinOrReconnectRoom(
  state: PersistedRoomState,
  params: { profile: unknown; token?: unknown; now: number }
):
  | { ok: true; seat: RoomSeat; color: PieceColor; token: string; isReconnect: boolean }
  | { ok: false; status: number; error: string; message: string } {
  const existingSeat = authenticateSeatToken(state, params.token);
  if (existingSeat === 'host') {
    return {
      ok: true,
      seat: 'host',
      color: state.host.color,
      token: state.host.token,
      isReconnect: true,
    };
  }
  if (existingSeat === 'guest' && state.guest) {
    return {
      ok: true,
      seat: 'guest',
      color: state.guest.color,
      token: state.guest.token,
      isReconnect: true,
    };
  }

  if (state.guest !== null) {
    return {
      ok: false,
      status: 409,
      error: 'room_full',
      message: 'This room is full (2/2 players).',
    };
  }

  if (state.phase === 'ended') {
    return {
      ok: false,
      status: 410,
      error: 'room_ended',
      message: 'This match has already ended.',
    };
  }

  const guestColor: PieceColor = state.host.color === 'w' ? 'b' : 'w';
  const guestToken = generatePrivateToken();
  const guestProfile = sanitizeProfile(params.profile, state.host.profile);

  state.guest = {
    seat: 'guest',
    color: guestColor,
    token: guestToken,
    profile: guestProfile,
    connected: false,
    disconnectedAt: null,
    reconnectDeadlineAt: null,
    rematchRequested: false,
  };
  state.phase = 'playing';
  state.expiresAt = params.now + ONLINE_ABANDONED_ROOM_EXPIRY_MS;

  return {
    ok: true,
    seat: 'guest',
    color: guestColor,
    token: guestToken,
    isReconnect: false,
  };
}

function advanceActiveClockToNow(
  state: PersistedRoomState,
  now: number
): boolean {
  if (state.phase !== 'playing' || !state.clock.running) return false;
  const elapsed = computeEffectiveTurnElapsedMs({
    turnStartedAt: state.turnStartedAt,
    captureHoldUntil: state.captureHoldUntil,
    now,
  });
  if (elapsed <= 0) return false;

  const engine = buildEngineFromRoom(state);
  const timeoutRes = engine.tick(elapsed);
  state.clock = engine.getClock();

  if (timeoutRes) {
    state.phase = 'ended';
    state.result = timeoutRes;
    state.turnStartedAt = null;
    state.captureHoldUntil = 0;
    state.drawOfferBy = null;
    state.expiresAt = now + ONLINE_POST_GAME_IDLE_MS;
    return true;
  }
  return false;
}

export function applyPlayerMove(
  state: PersistedRoomState,
  seat: RoomSeat,
  payload: { from: unknown; to: unknown; promotion?: unknown; expectedPly?: unknown },
  now: number
):
  | { ok: true; kind: 'move' | 'ended' }
  | { ok: false; code: string; message: string } {
  if (state.phase !== 'playing' || !state.guest) {
    return { ok: false, code: 'not_playing', message: 'Match is not currently in progress.' };
  }
  if (!isValidSquare(payload.from) || !isValidSquare(payload.to)) {
    return { ok: false, code: 'invalid_square', message: 'Invalid move coordinates.' };
  }
  if (payload.promotion !== undefined && !isValidPromotion(payload.promotion)) {
    return { ok: false, code: 'invalid_promotion', message: 'Invalid promotion piece.' };
  }

  if (
    typeof payload.expectedPly === 'number' &&
    payload.expectedPly !== state.movesSan.length
  ) {
    return {
      ok: false,
      code: 'duplicate_or_stale_move',
      message: 'Move rejected because board state already updated.',
    };
  }

  const playerSeat = seat === 'host' ? state.host : state.guest;
  if (playerSeat.color !== state.turn) {
    return { ok: false, code: 'not_your_turn', message: 'Wait for your turn.' };
  }

  const timedOut = advanceActiveClockToNow(state, now);
  if (timedOut) {
    return { ok: true, kind: 'ended' };
  }

  const engine = buildEngineFromRoom(state);
  const outcome = engine.makeMove(
    payload.from,
    payload.to,
    payload.promotion as PromotionPiece | undefined
  );
  if (!outcome.ok) {
    return { ok: false, code: 'illegal_move', message: outcome.error };
  }

  const snap = engine.getSnapshot();
  state.movesSan = engine.getMovesSan();
  state.fen = snap.fen;
  state.turn = snap.turn;
  state.clock = snap.clock;
  state.drawOfferBy = snap.drawOfferBy;

  const isCapture =
    outcome.event.capturedPiece !== null && outcome.event.capturedSquare !== null;

  if (isCapture || outcome.event.isCheckmate) {
    if (isCapture) {
      state.consecutiveCaptures += 1;
    } else {
      state.consecutiveCaptures = 0;
    }

    const seed = hashSeed(state.roomCode, outcome.event.ply);
    const rng = createSeededRng(seed);
    let animationId: AnimationId;
    if (outcome.event.isCheckmate) {
      animationId = 'checkmate-finisher';
    } else {
      const pool = getAnimationsForPiece(outcome.event.piece);
      const prev = state.lastAnimByPiece[outcome.event.piece];
      const filtered = prev ? pool.filter((a) => a.id !== prev) : pool;
      const choices = filtered.length > 0 ? filtered : pool;
      animationId = choices[Math.floor(rng() * choices.length)].id;
      state.lastAnimByPiece[outcome.event.piece] = animationId;
    }

    const opponentKingSquare = findOpponentKingSquare(snap.board, outcome.event.color);
    const winningSquares = outcome.event.isCheckmate
      ? collectWinningPieces(snap.board, outcome.event.color)
      : undefined;

    state.lastPresentation = {
      ply: outcome.event.ply,
      animationId: getAnimationById(animationId).id,
      seed,
      event: outcome.event,
      opponentKingSquare,
      winningSquares,
    };

    if (outcome.result) {
      state.captureHoldUntil = 0;
    } else {
      state.captureHoldUntil = now + ONLINE_CAPTURE_HOLD_MS;
    }
  } else {
    state.consecutiveCaptures = 0;
    state.lastPresentation = null;
    // Early non-capture reply cancels any prior capture hold; effective elapsed already charged 0ms.
    state.captureHoldUntil = 0;
  }

  if (outcome.result) {
    state.phase = 'ended';
    state.result = outcome.result;
    state.turnStartedAt = null;
    state.expiresAt = now + ONLINE_POST_GAME_IDLE_MS;
    return { ok: true, kind: 'ended' };
  }

  state.turnStartedAt = now;
  state.expiresAt = null;
  return { ok: true, kind: 'move' };
}

export function applyDrawOffer(
  state: PersistedRoomState,
  seat: RoomSeat
): { ok: true } | { ok: false; code: string; message: string } {
  if (state.phase !== 'playing') {
    return { ok: false, code: 'not_playing', message: 'Cannot offer draw after match end.' };
  }
  const seatInfo = seat === 'host' ? state.host : state.guest;
  if (!seatInfo) return { ok: false, code: 'no_seat', message: 'Missing player seat.' };
  if (state.drawOfferBy === seatInfo.color) {
    return { ok: false, code: 'already_offered', message: 'Draw offer is already pending.' };
  }
  state.drawOfferBy = seatInfo.color;
  return { ok: true };
}

export function applyDrawResponse(
  state: PersistedRoomState,
  seat: RoomSeat,
  accept: boolean,
  now: number
): { ok: true; ended: boolean } | { ok: false; code: string; message: string } {
  if (state.phase !== 'playing' || !state.drawOfferBy) {
    return { ok: false, code: 'no_draw_offer', message: 'No draw offer to respond to.' };
  }
  const seatInfo = seat === 'host' ? state.host : state.guest;
  if (!seatInfo || state.drawOfferBy === seatInfo.color) {
    return { ok: false, code: 'invalid_responder', message: 'Cannot respond to your own draw offer.' };
  }

  if (!accept) {
    state.drawOfferBy = null;
    return { ok: true, ended: false };
  }

  if (advanceActiveClockToNow(state, now)) {
    return { ok: true, ended: true };
  }

  const engine = buildEngineFromRoom(state);
  const result = engine.acceptDraw(seatInfo.color);
  if (!result) {
    return { ok: false, code: 'draw_failed', message: 'Could not accept draw.' };
  }

  state.phase = 'ended';
  state.result = result;
  state.clock = engine.getClock();
  state.drawOfferBy = null;
  state.turnStartedAt = null;
  state.captureHoldUntil = 0;
  state.expiresAt = now + ONLINE_POST_GAME_IDLE_MS;
  return { ok: true, ended: true };
}

export function applyResign(
  state: PersistedRoomState,
  seat: RoomSeat,
  now: number
): { ok: true } | { ok: false; code: string; message: string } {
  if (state.phase !== 'playing') {
    return { ok: false, code: 'not_playing', message: 'Game is not active.' };
  }
  const seatInfo = seat === 'host' ? state.host : state.guest;
  if (!seatInfo) return { ok: false, code: 'no_seat', message: 'Missing player seat.' };

  const engine = buildEngineFromRoom(state);
  const result = engine.resign(seatInfo.color);
  state.phase = 'ended';
  state.result = result;
  state.clock = engine.getClock();
  state.drawOfferBy = null;
  state.turnStartedAt = null;
  state.captureHoldUntil = 0;
  state.expiresAt = now + ONLINE_POST_GAME_IDLE_MS;
  return { ok: true };
}

export function applyRematchRequest(
  state: PersistedRoomState,
  seat: RoomSeat,
  now: number
): { ok: true; started: boolean } | { ok: false; code: string; message: string } {
  if (state.phase !== 'ended' || !state.guest) {
    return { ok: false, code: 'cannot_rematch', message: 'Rematch is available after game end.' };
  }
  if (!state.host.connected || !state.guest.connected) {
    return {
      ok: false,
      code: 'opponent_disconnected',
      message: 'Both players must be connected for a rematch.',
    };
  }

  if (seat === 'host') state.host.rematchRequested = true;
  else state.guest.rematchRequested = true;

  if (!state.host.rematchRequested || !state.guest.rematchRequested) {
    return { ok: true, started: false };
  }

  // Both agreed: swap White/Black and start fresh
  const nextHostColor: PieceColor = state.host.color === 'w' ? 'b' : 'w';
  state.host.color = nextHostColor;
  state.guest.color = nextHostColor === 'w' ? 'b' : 'w';
  state.host.rematchRequested = false;
  state.guest.rematchRequested = false;

  const freshEngine = new ChessGameEngine(state.timeControlId);
  state.phase = 'playing';
  state.movesSan = [];
  state.fen = freshEngine.getFen();
  state.turn = 'w';
  state.clock = freshEngine.getClock();
  state.turnStartedAt = null;
  state.captureHoldUntil = 0;
  state.drawOfferBy = null;
  state.result = null;
  state.lastPresentation = null;
  state.consecutiveCaptures = 0;
  state.expiresAt = now + ONLINE_ABANDONED_ROOM_EXPIRY_MS;
  return { ok: true, started: true };
}

export function setSeatConnection(
  state: PersistedRoomState,
  seat: RoomSeat,
  connected: boolean,
  now: number
): { stateChanged: boolean; endedNow: boolean } {
  const target = seat === 'host' ? state.host : state.guest;
  if (!target) return { stateChanged: false, endedNow: false };

  const other = seat === 'host' ? state.guest : state.host;

  if (connected) {
    const changed = !target.connected || target.reconnectDeadlineAt !== null;
    target.connected = true;
    target.disconnectedAt = null;
    target.reconnectDeadlineAt = null;

    if (state.phase === 'ended') {
      state.expiresAt = now + ONLINE_POST_GAME_IDLE_MS;
    } else if (state.phase === 'playing' && other?.connected) {
      state.expiresAt = state.movesSan.length === 0 ? now + ONLINE_ABANDONED_ROOM_EXPIRY_MS : null;
    }
    return { stateChanged: changed, endedNow: false };
  }

  // Disconnected
  target.connected = false;
  target.disconnectedAt = now;
  target.rematchRequested = false;

  if (state.phase === 'waiting') {
    state.expiresAt = Math.min(
      state.expiresAt ?? Infinity,
      now + ONLINE_ABANDONED_ROOM_EXPIRY_MS
    );
    return { stateChanged: true, endedNow: false };
  }

  if (state.phase === 'playing') {
    const otherConnected = Boolean(other?.connected);
    if (!otherConnected) {
      // Both players disconnected simultaneously -> end immediately as abandoned draw, delete after 60s grace.
      advanceActiveClockToNow(state, now);
      if (state.phase === 'playing') {
        state.phase = 'ended';
        state.clock = { ...state.clock, running: false };
        state.turnStartedAt = null;
        state.captureHoldUntil = 0;
        state.drawOfferBy = null;
        state.result = {
          winner: 'draw',
          reason: 'abandoned',
          title: 'Game Abandoned — Draw',
          detail: 'Both players disconnected.',
        };
      }
      state.expiresAt = now + ONLINE_ENDED_CLEANUP_MS;
      return { stateChanged: true, endedNow: true };
    }

    // One player disconnected: 60-second online reconnect window.
    target.reconnectDeadlineAt = now + ONLINE_RECONNECT_WINDOW_MS;
    return { stateChanged: true, endedNow: false };
  }

  // Ended game: if both players disconnected, schedule deletion after 60s.
  if (!other?.connected) {
    state.expiresAt = now + ONLINE_ENDED_CLEANUP_MS;
  }
  return { stateChanged: true, endedNow: false };
}

export function computeNextAlarmAt(state: PersistedRoomState): number | null {
  const candidates: number[] = [];

  if (state.phase === 'waiting' && state.expiresAt !== null) {
    candidates.push(state.expiresAt);
  }

  if (state.phase === 'playing') {
    if (state.host.reconnectDeadlineAt !== null && !state.host.connected) {
      candidates.push(state.host.reconnectDeadlineAt);
    }
    if (state.guest && state.guest.reconnectDeadlineAt !== null && !state.guest.connected) {
      candidates.push(state.guest.reconnectDeadlineAt);
    }
    if (
      state.clock.running &&
      state.clock.activeColor &&
      state.turnStartedAt !== null
    ) {
      const remaining =
        state.clock.activeColor === 'w' ? state.clock.wMs : state.clock.bMs;
      if (remaining !== null) {
        const effectiveStart = Math.max(state.turnStartedAt, state.captureHoldUntil);
        candidates.push(effectiveStart + Math.max(0, remaining));
      }
    }
    if (state.movesSan.length === 0 && state.expiresAt !== null) {
      candidates.push(state.expiresAt);
    }
  }

  if (state.phase === 'ended' && state.expiresAt !== null) {
    candidates.push(state.expiresAt);
  }

  if (candidates.length === 0) return null;
  return Math.min(...candidates);
}

export function processRoomAlarm(
  state: PersistedRoomState,
  now: number
): { deleteRoom: boolean; changed: boolean } {
  let changed = false;

  if (state.phase === 'playing') {
    if (advanceActiveClockToNow(state, now)) {
      changed = true;
    }
  }

  if (state.phase === 'playing') {
    if (!state.host.connected && state.host.reconnectDeadlineAt !== null && now >= state.host.reconnectDeadlineAt) {
      const winnerColor = state.guest?.color ?? (state.host.color === 'w' ? 'b' : 'w');
      state.phase = 'ended';
      state.clock = { ...state.clock, running: false };
      state.turnStartedAt = null;
      state.captureHoldUntil = 0;
      state.drawOfferBy = null;
      state.result = {
        winner: winnerColor,
        reason: 'disconnect_forfeit',
        title: `${winnerColor === 'w' ? 'White' : 'Black'} Wins`,
        detail: `${state.host.profile.name} failed to reconnect within 60 seconds.`,
      };
      state.expiresAt = state.guest?.connected ? now + ONLINE_POST_GAME_IDLE_MS : now + ONLINE_ENDED_CLEANUP_MS;
      changed = true;
    } else if (
      state.guest &&
      !state.guest.connected &&
      state.guest.reconnectDeadlineAt !== null &&
      now >= state.guest.reconnectDeadlineAt
    ) {
      const winnerColor = state.host.color;
      state.phase = 'ended';
      state.clock = { ...state.clock, running: false };
      state.turnStartedAt = null;
      state.captureHoldUntil = 0;
      state.drawOfferBy = null;
      state.result = {
        winner: winnerColor,
        reason: 'disconnect_forfeit',
        title: `${winnerColor === 'w' ? 'White' : 'Black'} Wins`,
        detail: `${state.guest.profile.name} failed to reconnect within 60 seconds.`,
      };
      state.expiresAt = state.host.connected ? now + ONLINE_POST_GAME_IDLE_MS : now + ONLINE_ENDED_CLEANUP_MS;
      changed = true;
    } else if (
      state.movesSan.length === 0 &&
      state.expiresAt !== null &&
      now >= state.expiresAt
    ) {
      return { deleteRoom: true, changed: true };
    }
  }

  if (
    (state.phase === 'waiting' || state.phase === 'ended') &&
    state.expiresAt !== null &&
    now >= state.expiresAt
  ) {
    return { deleteRoom: true, changed: true };
  }

  return { deleteRoom: false, changed };
}
