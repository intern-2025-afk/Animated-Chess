import { Chess, type Move, type Square } from 'chess.js';
import {
  TIME_CONTROLS,
  createClock,
  pauseClock,
  resumeClock,
  stopClock,
  switchClockTurn,
  tickClock,
} from './clock.ts';
import type {
  ClockState,
  GameResult,
  GameSnapshot,
  GameStatus,
  MoveHistoryEntry,
  MoveMadeEvent,
  PieceColor,
  PieceType,
  PromotionPiece,
  TimeControlConfig,
  TimeControlId,
} from './types.ts';

const PIECE_ORDER: Record<PieceType, number> = {
  q: 1,
  r: 2,
  b: 3,
  n: 4,
  p: 5,
  k: 6,
};

export const PIECE_VALUES: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function colorName(color: PieceColor): string {
  return color === 'w' ? 'White' : 'Black';
}

function getCapturedSquare(move: Move): Square | null {
  if (!move.captured) return null;
  if (move.isEnPassant()) {
    // En passant removes the pawn standing on the destination file and origin rank.
    return `${move.to[0]}${move.from[1]}` as Square;
  }
  return move.to;
}

function countSideMaterial(chess: Chess, side: PieceColor) {
  let pawns = 0;
  let rooks = 0;
  let queens = 0;
  let knights = 0;
  let lightBishops = 0;
  let darkBishops = 0;

  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const piece = board[r][f];
      if (!piece || piece.color !== side) continue;
      switch (piece.type) {
        case 'p':
          pawns += 1;
          break;
        case 'r':
          rooks += 1;
          break;
        case 'q':
          queens += 1;
          break;
        case 'n':
          knights += 1;
          break;
        case 'b': {
          const isLight = (r + f) % 2 === 0;
          if (isLight) lightBishops += 1;
          else darkBishops += 1;
          break;
        }
        default:
          break;
      }
    }
  }

  return {
    pawns,
    rooks,
    queens,
    knights,
    lightBishops,
    darkBishops,
    bishops: lightBishops + darkBishops,
  };
}

/**
 * FIDE-aligned check: returns true if `side` has enough material to possibly checkmate
 * the opponent (used when the opponent runs out of time).
 */
export function canSideMate(chess: Chess, side: PieceColor): boolean {
  const own = countSideMaterial(chess, side);
  if (own.pawns > 0 || own.rooks > 0 || own.queens > 0) return true;
  if (own.knights >= 2) return true;
  if (own.bishops >= 1 && own.knights >= 1) return true;
  if (own.lightBishops >= 1 && own.darkBishops >= 1) return true;

  // Bare king cannot checkmate under any legal sequence.
  if (own.bishops === 0 && own.knights === 0) return false;

  // Single minor piece (K+N or K+B/same-color bishops) can only mate if the flagging
  // side has blocking material other than solely same-color bishops.
  const oppColor: PieceColor = side === 'w' ? 'b' : 'w';
  const opp = countSideMaterial(chess, oppColor);
  if (opp.pawns > 0 || opp.rooks > 0 || opp.queens > 0 || opp.knights > 0) {
    return true;
  }
  if (own.knights === 1 && opp.bishops > 0) return true;
  if (own.bishops > 0) {
    if (own.lightBishops > 0 && opp.darkBishops > 0) return true;
    if (own.darkBishops > 0 && opp.lightBishops > 0) return true;
  }

  return false;
}

export class ChessGameEngine {
  private chess: Chess;
  private timeControl: TimeControlConfig;
  private clock: ClockState;
  private status: GameStatus;
  private result: GameResult | null;
  private drawOfferBy: PieceColor | null;

  constructor(timeControlId: TimeControlId = 'blitz_3_2', initialFen?: string) {
    this.chess = initialFen ? new Chess(initialFen) : new Chess();
    this.timeControl = TIME_CONTROLS[timeControlId];
    this.clock = createClock(this.timeControl);
    this.status = 'playing';
    this.result = null;
    this.drawOfferBy = null;
    this.syncBoardOutcome();
  }

  reset(timeControlId: TimeControlId = this.timeControl.id, initialFen?: string): void {
    this.chess = initialFen ? new Chess(initialFen) : new Chess();
    this.timeControl = TIME_CONTROLS[timeControlId];
    this.clock = createClock(this.timeControl);
    this.status = 'playing';
    this.result = null;
    this.drawOfferBy = null;
    this.syncBoardOutcome();
  }

  getTimeControl(): TimeControlConfig {
    return this.timeControl;
  }

  getTurn(): PieceColor {
    return this.chess.turn();
  }

  getStatus(): GameStatus {
    return this.status;
  }

  getResult(): GameResult | null {
    return this.result;
  }

  getClock(): ClockState {
    return this.clock;
  }

  getPgn(): string {
    return this.chess.pgn();
  }

  getFen(): string {
    return this.chess.fen();
  }

  getMovesSan(): string[] {
    return this.chess.history();
  }

  getLegalMovesUci(): string[] {
    if (this.status !== 'playing') return [];
    return this.chess.moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion ?? ''}`);
  }

  makeUciMove(
    uci: string
  ): { ok: true; event: MoveMadeEvent; result: GameResult | null } | { ok: false; error: string } {
    if (uci.length < 4 || uci.length > 5) {
      return { ok: false, error: `Invalid UCI move: ${uci}` };
    }
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const promotion = uci.length === 5 ? (uci[4] as PromotionPiece) : undefined;
    return this.makeMove(from, to, promotion);
  }

  undoMoves(count: number, restoredClock?: ClockState): number {
    if (count <= 0) return 0;
    let undone = 0;
    for (let i = 0; i < count; i += 1) {
      const popped = this.chess.undo();
      if (!popped) break;
      undone += 1;
    }
    if (undone > 0) {
      this.status = 'playing';
      this.result = null;
      this.drawOfferBy = null;
      if (restoredClock) {
        const hasMoves = this.chess.history().length > 0;
        this.clock =
          restoredClock.wMs === null
            ? restoredClock
            : {
                ...restoredClock,
                activeColor: this.chess.turn(),
                running: hasMoves,
              };
      }
    }
    return undone;
  }

  restore(saved: {
    movesSan: readonly string[];
    timeControlId: TimeControlId;
    clock: ClockState;
    drawOfferBy: PieceColor | null;
  }): boolean {
    const nextChess = new Chess();
    try {
      for (const san of saved.movesSan) {
        nextChess.move(san);
      }
    } catch {
      return false;
    }

    this.chess = nextChess;
    this.timeControl = TIME_CONTROLS[saved.timeControlId];
    this.clock = pauseClock(saved.clock);
    this.drawOfferBy = saved.drawOfferBy;
    this.result = null;
    this.status = 'paused';
    if (this.syncBoardOutcome()) {
      this.clock = stopClock(this.clock);
    }
    return true;
  }

  getLegalDestinations(square: Square): Square[] {
    if (this.status !== 'playing') return [];
    const moves = this.chess.moves({ square, verbose: true });
    const unique = new Set<Square>();
    for (const move of moves) {
      unique.add(move.to);
    }
    return [...unique];
  }

  isPromotionMove(from: Square, to: Square): boolean {
    if (this.status !== 'playing') return false;
    const moves = this.chess.moves({ square: from, verbose: true });
    return moves.some((move) => move.to === to && move.isPromotion());
  }

  makeMove(
    from: Square,
    to: Square,
    promotion?: PromotionPiece
  ): { ok: true; event: MoveMadeEvent; result: GameResult | null } | { ok: false; error: string } {
    if (this.status !== 'playing') {
      return { ok: false, error: 'Game is not currently active.' };
    }

    const needsPromotion = this.isPromotionMove(from, to);
    const chosenPromotion = needsPromotion ? (promotion ?? 'q') : undefined;

    let move: Move;
    try {
      move = this.chess.move({
        from,
        to,
        promotion: chosenPromotion,
      });
    } catch {
      return { ok: false, error: `Illegal move from ${from} to ${to}.` };
    }

    // Any move implicitly clears a pending draw offer.
    this.drawOfferBy = null;

    this.clock = switchClockTurn(this.clock, move.color, this.timeControl.incrementMs);
    if (this.syncBoardOutcome()) {
      this.clock = stopClock(this.clock);
    }

    const event: MoveMadeEvent = {
      from: move.from,
      to: move.to,
      piece: move.piece,
      color: move.color,
      san: move.san,
      capturedPiece: move.captured ?? null,
      capturedColor: move.captured ? (move.color === 'w' ? 'b' : 'w') : null,
      capturedSquare: getCapturedSquare(move),
      isEnPassant: move.isEnPassant(),
      isPromotion: move.isPromotion(),
      promotionPiece: (move.promotion as PromotionPiece | undefined) ?? null,
      isCheck: this.chess.isCheck(),
      isCheckmate: this.chess.isCheckmate(),
      fenAfter: move.after,
      ply: this.chess.history().length,
    };

    return { ok: true, event, result: this.result };
  }

  tick(elapsedMs: number): GameResult | null {
    if (this.status !== 'playing') return null;
    const { clock, timedOut } = tickClock(this.clock, elapsedMs);
    this.clock = clock;
    if (!timedOut) return null;
    return this.applyTimeout(timedOut);
  }

  applyTimeout(flaggedColor: PieceColor): GameResult {
    const winnerColor: PieceColor = flaggedColor === 'w' ? 'b' : 'w';
    const opponentCanMate = canSideMate(this.chess, winnerColor);

    this.status = 'ended';
    this.clock = stopClock(this.clock);
    this.drawOfferBy = null;

    if (!opponentCanMate) {
      this.result = {
        winner: 'draw',
        reason: 'timeout_insufficient_material',
        title: 'Draw',
        detail: `${colorName(flaggedColor)} ran out of time, but ${colorName(winnerColor)} has insufficient mating material.`,
      };
      return this.result;
    }

    this.result = {
      winner: winnerColor,
      reason: 'timeout',
      title: `${colorName(winnerColor)} Wins`,
      detail: `${colorName(flaggedColor)} ran out of time.`,
    };
    return this.result;
  }

  pause(): void {
    if (this.status !== 'playing') return;
    this.status = 'paused';
    this.clock = pauseClock(this.clock);
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.status = 'playing';
    const hasPlayedFirstMove = this.chess.history().length > 0;
    this.clock = hasPlayedFirstMove
      ? resumeClock(this.clock, this.chess.turn())
      : { ...this.clock, running: false };
  }

  resign(color: PieceColor): GameResult {
    const winnerColor: PieceColor = color === 'w' ? 'b' : 'w';
    this.status = 'ended';
    this.clock = stopClock(this.clock);
    this.drawOfferBy = null;
    this.result = {
      winner: winnerColor,
      reason: 'resignation',
      title: `${colorName(winnerColor)} Wins`,
      detail: `${colorName(color)} resigned.`,
    };
    return this.result;
  }

  offerDraw(color: PieceColor): void {
    if (this.status !== 'playing') return;
    this.drawOfferBy = color;
  }

  declineDraw(): void {
    this.drawOfferBy = null;
  }

  acceptDraw(acceptingColor: PieceColor): GameResult | null {
    if (this.status !== 'playing' || !this.drawOfferBy || this.drawOfferBy === acceptingColor) {
      return null;
    }
    this.status = 'ended';
    this.clock = stopClock(this.clock);
    this.drawOfferBy = null;
    this.result = {
      winner: 'draw',
      reason: 'draw_agreement',
      title: 'Draw',
      detail: 'Players agreed to a draw.',
    };
    return this.result;
  }

  getSnapshot(): GameSnapshot {
    const verboseHistory = this.chess.history({ verbose: true });
    const history: MoveHistoryEntry[] = verboseHistory.map((move, index) => ({
      ply: index + 1,
      moveNumber: Math.floor(index / 2) + 1,
      color: move.color,
      san: move.san,
      from: move.from,
      to: move.to,
    }));

    const capturedByWhite: PieceType[] = [];
    const capturedByBlack: PieceType[] = [];
    for (const move of verboseHistory) {
      if (!move.captured) continue;
      if (move.color === 'w') capturedByWhite.push(move.captured);
      else capturedByBlack.push(move.captured);
    }
    capturedByWhite.sort((a, b) => PIECE_ORDER[a] - PIECE_ORDER[b]);
    capturedByBlack.sort((a, b) => PIECE_ORDER[a] - PIECE_ORDER[b]);

    const lastVerbose = verboseHistory.at(-1);
    const isCheck = this.chess.isCheck();
    const checkedKingSquare = isCheck
      ? (this.chess.findPiece({ type: 'k', color: this.chess.turn() })[0] ?? null)
      : null;

    const legalMovesBySquare: Partial<Record<Square, Square[]>> = {};
    if (this.status === 'playing') {
      for (const move of this.chess.moves({ verbose: true })) {
        const list = legalMovesBySquare[move.from];
        if (list) {
          if (!list.includes(move.to)) list.push(move.to);
        } else {
          legalMovesBySquare[move.from] = [move.to];
        }
      }
    }

    return {
      fen: this.chess.fen(),
      turn: this.chess.turn(),
      board: this.chess.board(),
      isCheck,
      checkedKingSquare,
      legalMovesBySquare,
      lastMove: lastVerbose ? { from: lastVerbose.from, to: lastVerbose.to } : null,
      history,
      capturedByWhite,
      capturedByBlack,
      status: this.status,
      result: this.result,
      drawOfferBy: this.drawOfferBy,
      timeControl: this.timeControl,
      clock: this.clock,
    };
  }

  private syncBoardOutcome(): boolean {
    if (this.chess.isCheckmate()) {
      const winner: PieceColor = this.chess.turn() === 'w' ? 'b' : 'w';
      this.status = 'ended';
      this.result = {
        winner,
        reason: 'checkmate',
        title: `${colorName(winner)} Wins`,
        detail: `Checkmate by ${colorName(winner)}.`,
      };
      return true;
    }

    if (this.chess.isStalemate()) {
      this.status = 'ended';
      this.result = {
        winner: 'draw',
        reason: 'stalemate',
        title: 'Draw',
        detail: 'Stalemate — no legal moves available.',
      };
      return true;
    }

    if (this.chess.isInsufficientMaterial()) {
      this.status = 'ended';
      this.result = {
        winner: 'draw',
        reason: 'insufficient_material',
        title: 'Draw',
        detail: 'Draw by insufficient mating material.',
      };
      return true;
    }

    if (this.chess.isThreefoldRepetition()) {
      this.status = 'ended';
      this.result = {
        winner: 'draw',
        reason: 'threefold_repetition',
        title: 'Draw',
        detail: 'Draw by threefold repetition.',
      };
      return true;
    }

    if (this.chess.isDrawByFiftyMoves()) {
      this.status = 'ended';
      this.result = {
        winner: 'draw',
        reason: 'fifty_move_rule',
        title: 'Draw',
        detail: 'Draw by fifty-move rule.',
      };
      return true;
    }

    return false;
  }
}
