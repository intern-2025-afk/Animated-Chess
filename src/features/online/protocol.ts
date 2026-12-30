import type { Square } from 'chess.js';
import type { AnimationId } from '../animations/types.ts';
import type {
  ClockState,
  GameEndReason,
  GameResult,
  MoveHistoryEntry,
  MoveMadeEvent,
  PieceColor,
  PromotionPiece,
  TimeControlId,
} from '../chess/types.ts';
import type { PlayerProfile } from '../profiles/types.ts';

export const ONLINE_CAPTURE_HOLD_MS = 5150;
export const ONLINE_RECONNECT_WINDOW_MS = 60_000;
export const ONLINE_ABANDONED_ROOM_EXPIRY_MS = 5 * 60_000;
export const ONLINE_ENDED_CLEANUP_MS = 60_000;
export const ONLINE_POST_GAME_IDLE_MS = 5 * 60_000;
export const ONLINE_MAX_WS_MESSAGE_BYTES = 2048;
export const ONLINE_RATE_LIMIT_MAX_MESSAGES = 18;
export const ONLINE_RATE_LIMIT_WINDOW_MS = 3000;

export const ROOM_CODE_REGEX = /^[A-Z2-9]{8,12}$/;
const SQUARE_REGEX = /^[a-h][1-8]$/;

export type RoomSeat = 'host' | 'guest';
export type ColorPreference = 'w' | 'b' | 'random';
export type OnlineRoomPhase = 'waiting' | 'playing' | 'ended';
export type OnlineEndReason = GameEndReason | 'disconnect_forfeit' | 'abandoned';

export interface OnlineGameResult extends Omit<GameResult, 'reason'> {
  reason: OnlineEndReason;
}

export interface OnlineSeatInfo {
  seat: RoomSeat;
  color: PieceColor;
  profile: PlayerProfile;
  connected: boolean;
  disconnectedAt: number | null;
  reconnectDeadlineAt: number | null;
  rematchRequested: boolean;
}

export interface OnlinePresentationSync {
  ply: number;
  animationId: AnimationId;
  seed: number;
  event: MoveMadeEvent;
  opponentKingSquare: Square | null;
  winningSquares?: { square: Square; type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'; color: PieceColor }[];
}

export interface PublicRoomState {
  roomCode: string;
  phase: OnlineRoomPhase;
  timeControlId: TimeControlId;
  hostColorChoice: ColorPreference;
  fen: string;
  turn: PieceColor;
  movesSan: string[];
  history: MoveHistoryEntry[];
  lastMove: { from: Square; to: Square } | null;
  clock: ClockState;
  turnStartedAt: number | null;
  captureHoldUntil: number;
  drawOfferBy: PieceColor | null;
  result: OnlineGameResult | null;
  players: {
    host: OnlineSeatInfo;
    guest: OnlineSeatInfo | null;
  };
  lastPresentation: OnlinePresentationSync | null;
  createdAt: number;
  expiresAt: number | null;
  serverNow: number;
}

export interface CreateRoomRequestBody {
  timeControlId: TimeControlId;
  colorChoice: ColorPreference;
  profile: PlayerProfile;
}

export interface JoinRoomRequestBody {
  profile: PlayerProfile;
  token?: string;
}

export interface RoomJoinSuccessResponse {
  roomCode: string;
  seat: RoomSeat;
  color: PieceColor;
  token: string;
  state: PublicRoomState;
}

export interface RoomErrorResponse {
  error: string;
  message: string;
}

export type ClientWsMessage =
  | { type: 'auth'; token: string }
  | { type: 'move'; from: Square; to: Square; promotion?: PromotionPiece; expectedPly?: number }
  | { type: 'draw_offer' }
  | { type: 'draw_respond'; accept: boolean }
  | { type: 'resign' }
  | { type: 'rematch_request' }
  | { type: 'ping' };

export type ServerWsMessage =
  | { type: 'snapshot'; seat: RoomSeat; state: PublicRoomState; isReconnect: boolean }
  | { type: 'state'; state: PublicRoomState; reason: 'move' | 'presence' | 'draw' | 'ended' | 'rematch' }
  | { type: 'pong'; serverNow: number }
  | { type: 'error'; code: string; message: string };

export function normalizeRoomCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidRoomCode(input: string): boolean {
  return ROOM_CODE_REGEX.test(normalizeRoomCode(input));
}

export function isValidSquare(value: unknown): value is Square {
  return typeof value === 'string' && SQUARE_REGEX.test(value);
}

export function isValidPromotion(value: unknown): value is PromotionPiece {
  return value === 'q' || value === 'r' || value === 'b' || value === 'n';
}

export function isValidTimeControlId(value: unknown): value is TimeControlId {
  return value === 'blitz_3_2' || value === 'rapid_10_0' || value === 'untimed';
}

export function isValidColorChoice(value: unknown): value is ColorPreference {
  return value === 'w' || value === 'b' || value === 'random';
}

export function computeEffectiveTurnElapsedMs(params: {
  turnStartedAt: number | null;
  captureHoldUntil: number;
  now: number;
}): number {
  if (params.turnStartedAt === null) return 0;
  const effectiveStart = Math.max(params.turnStartedAt, params.captureHoldUntil);
  return Math.max(0, params.now - effectiveStart);
}

