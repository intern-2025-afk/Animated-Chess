import type { BotLevelId } from '../../config/bots.ts';

export interface BotSearchSettings {
  skillLevel: number;
  multiPv: number;
  depth: number;
  movetimeMs: number;
  /** Weights for selecting among ranked MultiPV candidates [rank1, rank2, ...] */
  candidateWeights: readonly number[];
}

export const BOT_SEARCH_CONFIG: Record<BotLevelId, BotSearchSettings> = {
  // Stockfish 10's UCI_Elo floor is 1350, so Beginner/Easy/Medium use limited depth,
  // low Skill Level, and weighted MultiPV selection so play stays legal and plausible.
  beginner: {
    skillLevel: 0,
    multiPv: 4,
    depth: 2,
    movetimeMs: 120,
    candidateWeights: [0.3, 0.3, 0.25, 0.15],
  },
  easy: {
    skillLevel: 2,
    multiPv: 3,
    depth: 4,
    movetimeMs: 220,
    candidateWeights: [0.52, 0.32, 0.16],
  },
  medium: {
    skillLevel: 6,
    multiPv: 2,
    depth: 6,
    movetimeMs: 380,
    candidateWeights: [0.76, 0.24],
  },
  hard: {
    skillLevel: 13,
    multiPv: 1,
    depth: 10,
    movetimeMs: 650,
    candidateWeights: [1],
  },
  expert: {
    skillLevel: 18,
    multiPv: 1,
    depth: 14,
    movetimeMs: 950,
    candidateWeights: [1],
  },
};

export interface MultiPvCandidate {
  rank: number;
  moveUci: string;
}

/**
 * Picks a legal UCI move from MultiPV candidates using controlled weights.
 * Falls back to `bestMoveUci` or `legalMovesUci[0]` so only legal moves are ever returned.
 */
export function selectBotMoveFromCandidates(
  candidates: readonly MultiPvCandidate[],
  bestMoveUci: string | null,
  legalMovesUci: readonly string[],
  weights: readonly number[],
  rng: () => number = Math.random
): string | null {
  const legalSet = new Set(legalMovesUci);
  if (legalSet.size === 0) return null;

  const validCandidates = candidates
    .filter((c) => legalSet.has(c.moveUci))
    .sort((a, b) => a.rank - b.rank);

  if (validCandidates.length > 1 && weights.length > 1) {
    const usable = validCandidates.slice(0, weights.length);
    const activeWeights = usable.map((_, idx) => weights[idx] ?? 0);
    const sum = activeWeights.reduce((acc, w) => acc + w, 0);

    if (sum > 0) {
      let roll = rng() * sum;
      for (let i = 0; i < usable.length; i += 1) {
        roll -= activeWeights[i];
        if (roll <= 0) {
          return usable[i].moveUci;
        }
      }
      return usable[usable.length - 1].moveUci;
    }
  }

  if (bestMoveUci && legalSet.has(bestMoveUci)) {
    return bestMoveUci;
  }
  if (validCandidates.length > 0) {
    return validCandidates[0].moveUci;
  }
  return legalMovesUci[0];
}

