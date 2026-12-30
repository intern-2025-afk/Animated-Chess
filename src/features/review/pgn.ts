import { Chess } from 'chess.js';
import type { PieceColor, TimeControlConfig } from '../chess/types.ts';

export interface BuildPgnParams {
  movesSan: readonly string[];
  timeControl: TimeControlConfig;
  whiteName: string;
  blackName: string;
  whiteElo: number;
  blackElo: number;
  result: {
    winner: PieceColor | 'draw';
    reason: string;
    detail: string;
  };
  eventName: string;
  date?: Date;
}

function formatPgnDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function formatPgnTimeControl(tc: TimeControlConfig): string {
  if (tc.initialMs === null) return '-';
  const baseSec = Math.round(tc.initialMs / 1000);
  const incSec = Math.round(tc.incrementMs / 1000);
  return incSec > 0 ? `${baseSec}+${incSec}` : `${baseSec}`;
}

function mapPgnResult(winner: PieceColor | 'draw'): '1-0' | '0-1' | '1/2-1/2' {
  if (winner === 'w') return '1-0';
  if (winner === 'b') return '0-1';
  return '1/2-1/2';
}

function mapPgnTermination(reason: string): string {
  if (reason === 'timeout' || reason === 'timeout_insufficient_material') {
    return 'time forfeit';
  }
  if (reason === 'abandoned' || reason === 'disconnect_forfeit') {
    return 'abandoned';
  }
  return 'normal';
}

/**
 * Generates standard PGN with complete headers and final FEN entirely in memory.
 */
export function buildMatchPgn(params: BuildPgnParams): { pgn: string; finalFen: string } {
  const chess = new Chess();
  for (const san of params.movesSan) {
    chess.move(san);
  }

  const resultTag = mapPgnResult(params.result.winner);
  chess.setHeader('Event', params.eventName);
  chess.setHeader('Site', 'Chess Web App');
  chess.setHeader('Date', formatPgnDate(params.date ?? new Date()));
  chess.setHeader('Round', '-');
  chess.setHeader('White', params.whiteName);
  chess.setHeader('Black', params.blackName);
  chess.setHeader('Result', resultTag);
  chess.setHeader('WhiteElo', String(Math.round(params.whiteElo)));
  chess.setHeader('BlackElo', String(Math.round(params.blackElo)));
  chess.setHeader('TimeControl', formatPgnTimeControl(params.timeControl));
  chess.setHeader('Termination', mapPgnTermination(params.result.reason));

  return {
    pgn: chess.pgn(),
    finalFen: chess.fen(),
  };
}

