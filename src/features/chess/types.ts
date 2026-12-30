import type { Color, PieceSymbol, Square } from 'chess.js';

export type PieceColor = Color; // 'w' | 'b'
export type PieceType = PieceSymbol; // 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
export type PromotionPiece = 'q' | 'r' | 'b' | 'n';

export type TimeControlId = 'blitz_3_2' | 'rapid_10_0' | 'untimed';

export interface TimeControlConfig {
  id: TimeControlId;
  label: string;
  initialMs: number | null;
  incrementMs: number;
}

export interface MoveMadeEvent {
  from: Square;
  to: Square;
  piece: PieceType;
  color: PieceColor;
  san: string;
  capturedPiece: PieceType | null;
  capturedColor: PieceColor | null;
  /** Real board square of the captured piece (differs from `to` on en passant). */
  capturedSquare: Square | null;
  isEnPassant: boolean;
  isPromotion: boolean;
  promotionPiece: PromotionPiece | null;
  isCheck: boolean;
  isCheckmate: boolean;
  fenAfter: string;
  ply: number;
}

export type GameStatus = 'playing' | 'paused' | 'ended';

export type GameEndReason =
  | 'checkmate'
  | 'stalemate'
  | 'threefold_repetition'
  | 'fifty_move_rule'
  | 'insufficient_material'
  | 'resignation'
  | 'draw_agreement'
  | 'timeout'
  | 'timeout_insufficient_material';

export interface GameResult {
  winner: PieceColor | 'draw';
  reason: GameEndReason;
  title: string;
  detail: string;
}

export interface ClockState {
  wMs: number | null;
  bMs: number | null;
  activeColor: PieceColor | null;
  running: boolean;
}

export interface MoveHistoryEntry {
  ply: number;
  moveNumber: number;
  color: PieceColor;
  san: string;
  from: Square;
  to: Square;
}

export type BoardPiece = {
  square: Square;
  type: PieceType;
  color: PieceColor;
} | null;

export interface GameSnapshot {
  fen: string;
  turn: PieceColor;
  board: BoardPiece[][];
  isCheck: boolean;
  checkedKingSquare: Square | null;
  legalMovesBySquare: Partial<Record<Square, Square[]>>;
  lastMove: { from: Square; to: Square } | null;
  history: MoveHistoryEntry[];
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  status: GameStatus;
  result: GameResult | null;
  drawOfferBy: PieceColor | null;
  timeControl: TimeControlConfig;
  clock: ClockState;
}
