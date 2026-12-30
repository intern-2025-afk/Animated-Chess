import type { Square } from 'chess.js';
import type { BoardPiece, MoveMadeEvent, PieceColor, PieceType } from '../chess/types.ts';
import { createSeededRng, hashSeed } from './prng.ts';
import type { AnimationId, AnimationMeta, PresentationRequest } from './types.ts';

export const CAPTURE_ANIMATIONS: readonly AnimationMeta[] = [
  // Pawn (4)
  {
    id: 'spear-thrust',
    name: 'Spear Thrust',
    piece: 'p',
    primaryColor: 0xf0c95c,
    accentColor: 0xf8fafc,
    description: 'Pawn leans back, draws spear, pierces victim with spark cone and crumble.',
  },
  {
    id: 'dagger-backstab',
    name: 'Dagger Backstab',
    piece: 'p',
    primaryColor: 0x38bdf8,
    accentColor: 0xf43f5e,
    description: 'Pawn vanishes in smoke, flanks behind victim, and delivers a swift backstab.',
  },
  {
    id: 'shield-bash',
    name: 'Shield Bash',
    piece: 'p',
    primaryColor: 0xf59e0b,
    accentColor: 0xfde68a,
    description: 'Pawn raises round shield, charges with afterimages, and launches victim flying.',
  },
  {
    id: 'pawn-uprising',
    name: 'Pawn Uprising',
    piece: 'p',
    primaryColor: 0x22c55e,
    accentColor: 0xfacc15,
    description: 'Five ghost pawns encircle and dogpile the victim before merging into one.',
  },

  // Knight (4)
  {
    id: 'cavalry-charge',
    name: 'Cavalry Charge',
    piece: 'n',
    primaryColor: 0xfb923c,
    accentColor: 0xfef08a,
    description: 'Knight rears, gallops through victim with gold lance, and shatters it.',
  },
  {
    id: 'horse-stomp',
    name: 'Horse Stomp',
    piece: 'n',
    primaryColor: 0xa3e635,
    accentColor: 0xf8fafc,
    description: 'Knight leaps high above victim and slams down twice, flattening and cracking the square.',
  },
  {
    id: 'tornado-sweep',
    name: 'Tornado Sweep',
    piece: 'n',
    primaryColor: 0x2dd4bf,
    accentColor: 0xe0f2fe,
    description: 'Knight whips up an 8-ring funnel that pulls victim into an upward spiral.',
  },
  {
    id: 'spin-slash',
    name: 'Spin Slash',
    piece: 'n',
    primaryColor: 0xe2e8f0,
    accentColor: 0x38bdf8,
    description: 'Spinning knight unleashes three rapid circular slash arcs that split victim into 3 slices.',
  },

  // Bishop (4)
  {
    id: 'holy-beam',
    name: 'Holy Beam',
    piece: 'b',
    primaryColor: 0xfef08a,
    accentColor: 0xffffff,
    description: 'Board dims under a golden halo before a radiant pillar dissolves victim into motes.',
  },
  {
    id: 'lightning-strike',
    name: 'Lightning Strike',
    piece: 'b',
    primaryColor: 0x38bdf8,
    accentColor: 0xfef9c3,
    description: 'Storm cloud summons a jagged seeded bolt that chars victim into falling ash.',
  },
  {
    id: 'soul-extraction',
    name: 'Soul Extraction',
    piece: 'b',
    primaryColor: 0xc084fc,
    accentColor: 0x5eead4,
    description: 'Wavy arcane tether pulls a translucent soul copy out of the victim into the staff.',
  },
  {
    id: 'celestial-ascension',
    name: 'Celestial Ascension',
    piece: 'b',
    primaryColor: 0xfbbf24,
    accentColor: 0x93c5fd,
    description: 'Light wings unfold behind victim as it turns gold and ascends among falling feathers.',
  },

  // Rook (4)
  {
    id: 'tower-crush',
    name: 'Tower Crush',
    piece: 'r',
    primaryColor: 0x94a3b8,
    accentColor: 0xf59e0b,
    description: 'Rook transforms into a massive stone tower that lifts and crushes victim flat.',
  },
  {
    id: 'cannon-blast',
    name: 'Cannon Blast',
    piece: 'r',
    primaryColor: 0xf97316,
    accentColor: 0xfef08a,
    description: 'Cannon rolls forward, burns fuse, fires iron ball with recoil, and blasts victim apart.',
  },
  {
    id: 'catapult-strike',
    name: 'Catapult Strike',
    piece: 'r',
    primaryColor: 0xd97706,
    accentColor: 0xfde047,
    description: 'Six-part wooden catapult cranks and hurls a boulder over a high arc into victim.',
  },
  {
    id: 'earthquake-swallow',
    name: 'Earthquake Swallow',
    piece: 'r',
    primaryColor: 0xb45309,
    accentColor: 0xfbbf24,
    description: 'Rook slams the board to open a dark tectonic pit that swallows victim whole.',
  },

  // Queen (4)
  {
    id: 'magic-burst',
    name: 'Magic Burst',
    piece: 'q',
    primaryColor: 0xe879f9,
    accentColor: 0xfde047,
    description: 'Charged violet orb glides along an S-curve, swells victim, and detonates into 80 stars.',
  },
  {
    id: 'freeze-and-shatter',
    name: 'Freeze and Shatter',
    piece: 'q',
    primaryColor: 0x67e8f9,
    accentColor: 0xe0f2fe,
    description: 'Frost ice trail encases victim in an ice block that cracks twice and shatters.',
  },
  {
    id: 'black-hole-vortex',
    name: 'Black Hole Vortex',
    piece: 'q',
    primaryColor: 0x8b5cf6,
    accentColor: 0x38bdf8,
    description: 'Singularity with purple accretion ring stretches and spirals victim into oblivion.',
  },
  {
    id: 'meteor-strike',
    name: 'Meteor Strike',
    piece: 'q',
    primaryColor: 0xf97316,
    accentColor: 0xfef08a,
    description: 'Target lock rings pulse before a flaming meteor crashes from upper left into a crater.',
  },

  // King (4)
  {
    id: 'royal-execution',
    name: 'Royal Execution',
    piece: 'k',
    primaryColor: 0xfacc15,
    accentColor: 0xc084fc,
    description: 'Red carpet unrolls as sovereign blade drops and splits victim into two halves.',
  },
  {
    id: 'sword-slash',
    name: 'Sword Slash',
    piece: 'k',
    primaryColor: 0xfbbf24,
    accentColor: 0xf87171,
    description: 'Golden broadsword cleaves diagonally, leaving a glowing cut before top half slides off.',
  },
  {
    id: 'hammer-smash',
    name: 'Hammer Smash',
    piece: 'k',
    primaryColor: 0xf59e0b,
    accentColor: 0xf8fafc,
    description: 'King heaves a war hammer and flattens victim into a wobbling disc over cracked stone.',
  },
  {
    id: 'trapdoor-drop',
    name: 'Trapdoor Drop',
    piece: 'k',
    primaryColor: 0x64748b,
    accentColor: 0xf0c95c,
    description: 'Double sceptre tap swings trapdoors open beneath victim before slamming shut.',
  },

  // Special (1)
  {
    id: 'checkmate-finisher',
    name: 'Checkmate Finisher',
    piece: 'special',
    primaryColor: 0xf0c95c,
    accentColor: 0xf43f5e,
    description: 'Winning pieces beam energy onto the losing king, cracking crown and raining confetti.',
  },
] as const;

const BY_ID: Record<AnimationId, AnimationMeta> = Object.fromEntries(
  CAPTURE_ANIMATIONS.map((anim) => [anim.id, anim])
) as Record<AnimationId, AnimationMeta>;

const BY_PIECE: Record<PieceType, readonly AnimationMeta[]> = {
  p: CAPTURE_ANIMATIONS.filter((a) => a.piece === 'p'),
  n: CAPTURE_ANIMATIONS.filter((a) => a.piece === 'n'),
  b: CAPTURE_ANIMATIONS.filter((a) => a.piece === 'b'),
  r: CAPTURE_ANIMATIONS.filter((a) => a.piece === 'r'),
  q: CAPTURE_ANIMATIONS.filter((a) => a.piece === 'q'),
  k: CAPTURE_ANIMATIONS.filter((a) => a.piece === 'k'),
};

export function getAnimationById(id: AnimationId): AnimationMeta {
  return BY_ID[id];
}

export function getAnimationsForPiece(piece: PieceType): readonly AnimationMeta[] {
  return BY_PIECE[piece];
}

export function findOpponentKingSquare(
  board: ({ square: Square; type: PieceType; color: 'w' | 'b' } | null)[][],
  attackerColor: 'w' | 'b'
): Square | null {
  const victimColor = attackerColor === 'w' ? 'b' : 'w';
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const piece = board[r][f];
      if (piece && piece.type === 'k' && piece.color === victimColor) {
        return piece.square;
      }
    }
  }
  return null;
}

export function collectWinningPieces(
  board: BoardPiece[][],
  winnerColor: PieceColor
): { square: Square; type: PieceType; color: PieceColor }[] {
  const result: { square: Square; type: PieceType; color: PieceColor }[] = [];
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const piece = board[r][f];
      if (piece && piece.color === winnerColor) {
        result.push({ square: piece.square, type: piece.type, color: piece.color });
      }
    }
  }
  return result;
}

export class CapturePresentationPlanner {
  private lastByPiece = new Map<PieceType, AnimationId>();
  private consecutiveCaptures = 0;
  private seqCounter = 0;
  private gameId: string;

  constructor(gameId = 'local-game') {
    this.gameId = gameId;
  }

  setGameId(gameId: string): void {
    this.gameId = gameId;
  }

  reset(newGameId?: string): void {
    this.lastByPiece.clear();
    this.consecutiveCaptures = 0;
    if (newGameId) this.gameId = newGameId;
  }

  /**
   * Builds a PresentationRequest for a capture or checkmate move,
   * using seeded randomness from `gameId + ply`, avoiding immediate repeats per piece,
   * and honoring optional gallery disablement toggles (`fadeOnlyFallback` when all 4 are off).
   */
  planForMove(
    event: MoveMadeEvent,
    opponentKingSquare: Square | null,
    opts?: {
      rngOverride?: () => number;
      disabledIds?: ReadonlySet<AnimationId>;
      winningSquares?: readonly { square: Square; type: PieceType; color: PieceColor }[];
    } | (() => number)
  ): PresentationRequest | null {
    const resolvedOpts = typeof opts === 'function' ? { rngOverride: opts } : (opts ?? {});
    const isCapture = event.capturedPiece !== null && event.capturedSquare !== null;
    if (!isCapture && !event.isCheckmate) {
      this.consecutiveCaptures = 0;
      return null;
    }

    if (isCapture) {
      this.consecutiveCaptures += 1;
    } else {
      this.consecutiveCaptures = 0;
    }

    const seed = hashSeed(this.gameId, event.ply);
    const rng = resolvedOpts.rngOverride ?? createSeededRng(seed);
    const disabledIds = resolvedOpts.disabledIds;

    let animation: AnimationMeta;
    let fadeOnlyFallback = false;

    if (event.isCheckmate) {
      animation = BY_ID['checkmate-finisher'];
      if (disabledIds?.has('checkmate-finisher')) {
        fadeOnlyFallback = true;
      }
    } else {
      const piecePool = BY_PIECE[event.piece];
      const enabledPool = disabledIds
        ? piecePool.filter((a) => !disabledIds.has(a.id))
        : piecePool;

      if (enabledPool.length === 0) {
        animation = piecePool[0];
        fadeOnlyFallback = true;
      } else {
        const prevId = this.lastByPiece.get(event.piece);
        const filtered = prevId ? enabledPool.filter((a) => a.id !== prevId) : enabledPool;
        const choices = filtered.length > 0 ? filtered : enabledPool;
        animation = choices[Math.floor(rng() * choices.length)];
        this.lastByPiece.set(event.piece, animation.id);
      }
    }

    let intensity = 1.0;
    if (event.piece === 'q' || event.capturedPiece === 'q') {
      intensity = Math.max(intensity, 1.38);
    }
    if (this.consecutiveCaptures >= 2) {
      intensity = Math.min(1.85, intensity + (this.consecutiveCaptures - 1) * 0.22);
    }
    if (event.isCheckmate) {
      intensity = Math.max(intensity, 1.65);
    }

    const targetSquare: Square = event.isCheckmate
      ? opponentKingSquare ?? event.to
      : event.capturedSquare ?? opponentKingSquare ?? event.to;

    const victim =
      isCapture && event.capturedPiece && event.capturedColor && event.capturedSquare
        ? {
            type: event.capturedPiece,
            color: event.capturedColor,
            square: event.capturedSquare,
          }
        : null;

    this.seqCounter += 1;
    return {
      id: `seq-${this.seqCounter}`,
      animation,
      attackerSquare: event.from,
      targetSquare,
      landingSquare: event.to,
      event,
      victim,
      winningSquares: resolvedOpts.winningSquares,
      seed,
      intensity,
      consecutiveCaptures: this.consecutiveCaptures,
      isCheckmate: event.isCheckmate,
      fadeOnlyFallback,
    };
  }
}
