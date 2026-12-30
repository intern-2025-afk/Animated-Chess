import type { Square } from 'chess.js';
import type { Graphics } from 'pixi.js';
import type { MoveMadeEvent, PieceColor, PieceType } from '../chess/types.ts';
import type { UnitParticlePool } from './particlePool.ts';
import type { SpriteSheetId } from './spriteSheets.ts';

export type SoundLayerRole = 'cue' | 'sharp_hit' | 'low_thump' | 'debris_tail';

export type AnimationId =
  // Pawn
  | 'spear-thrust'
  | 'dagger-backstab'
  | 'shield-bash'
  | 'pawn-uprising'
  // Knight
  | 'cavalry-charge'
  | 'horse-stomp'
  | 'tornado-sweep'
  | 'spin-slash'
  // Bishop
  | 'holy-beam'
  | 'lightning-strike'
  | 'soul-extraction'
  | 'celestial-ascension'
  // Rook
  | 'tower-crush'
  | 'cannon-blast'
  | 'catapult-strike'
  | 'earthquake-swallow'
  // Queen
  | 'magic-burst'
  | 'freeze-and-shatter'
  | 'black-hole-vortex'
  | 'meteor-strike'
  // King
  | 'royal-execution'
  | 'sword-slash'
  | 'hammer-smash'
  | 'trapdoor-drop'
  // Special
  | 'checkmate-finisher';

export interface AnimationMeta {
  readonly id: AnimationId;
  readonly name: string;
  readonly piece: PieceType | 'special';
  readonly primaryColor: number;
  readonly accentColor: number;
  readonly description: string;
}

export interface Point {
  x: number;
  y: number;
}

export type AnimationQuality = 'high' | 'medium' | 'low';

export interface DetailProfile {
  readonly level: AnimationQuality;
  readonly maxParticles: number;
  readonly shardCount: number;
  readonly shardMode: 'textured-highlight' | 'textured' | 'flat';
  readonly sheetSizePx: 512 | 256 | 0;
  readonly sheetFps: 30 | 24 | 0;
  readonly dynamicGlow: boolean;
  readonly dynamicLight: boolean;
  readonly distortion: boolean;
  readonly afterimageCount: number;
  readonly debrisPhysics: 'bounce' | 'spin' | 'fade-fall';
}

export interface ClipRectUnits {
  /** Normalized to sprite square [-0.5 .. 0.5] in x and y */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PieceSprite {
  color: PieceColor;
  type: PieceType;
  /** Position in board square units relative to V=(0,0). */
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  alpha: number;
  tint: number;
  visible: boolean;
  /** Optional unit-space mask/clip rect on the sprite itself (for slicing/sinking). */
  clipRect?: ClipRectUnits | null;
}

export interface WinningPieceCoord {
  square: Square;
  type: PieceType;
  color: PieceColor;
  /** Unit position relative to V=(0,0). */
  x: number;
  y: number;
}

export interface SheetEffectRequest {
  sheet: SpriteSheetId;
  x: number;
  y: number;
  scale: number;
  progress: number;
  alpha: number;
  tint?: number;
  rotation?: number;
}

export interface GlowLightRequest {
  x: number;
  y: number;
  radius: number;
  color: number;
  alpha: number;
  /** Light ray/cone mode rendered only in High detail (Medium renders soft glow halo only). */
  isLight?: boolean;
}

export interface DistortionWaveRequest {
  x: number;
  y: number;
  radius: number;
  progress: number;
  alpha: number;
}

export interface CaptureContext {
  attacker: PieceSprite;
  victim: PieceSprite | null;
  /** Additional animated piece sprites (afterimages, ghost pawns, soul copy, split halves/slices). */
  extraSprites: PieceSprite[];
  /** Sprite sheet overlays rendered in High (512px 30fps) & Medium (256px 24fps); omitted on Low. */
  sheetEffects: SheetEffectRequest[];
  /** Dynamic glow & light descriptors gated by Section 12 LOD. */
  glowLights: GlowLightRequest[];
  /** Shockwave/heat distortion waves gated to High detail only. */
  distortions: DistortionWaveRequest[];
  /** Optional world-unit clip rect for the victim sprite (e.g. pit swallow). */
  victimWorldClip: { x: number; y: number; w: number; h: number } | null;
  A: Point;
  V: Point;
  D: Point;
  /** Unit direction vector from A to V. */
  d: Point;
  /** d rotated 90 degrees clockwise in screen coords (+x right, +y down). */
  p: Point;
  seed: number;
  quality: AnimationQuality;
  detail: DetailProfile;
  rng: () => number;
  sq: number;
  boardPx: number;
  groundLayer: Graphics | null;
  effectsLayer: Graphics | null;
  particles: UnitParticlePool;
  /** Dim/tint the whole board behind effects [0..0.85]. */
  setBoardDim: (alpha: number, color?: number) => void;
  /** Show/hide a top-layer banner (e.g., "Checkmate"). */
  setBanner: (text: string | null, alpha?: number) => void;
  /** Winning pieces (populated for checkmate-finisher beams). */
  winningPieces: readonly WinningPieceCoord[];
  emitSound: (
    name: string,
    timeMs: number,
    opts?: { durationMs?: number; layers?: readonly SoundLayerRole[]; panOffsetX?: number }
  ) => void;
  addShake: (amplitudeUnits: number, durationMs?: number) => void;
  triggerFlash: (peakAlpha?: number, color?: number, durationMs?: number) => void;
  triggerHitStop: (durationMs: number) => void;
}

export type AnimationPhaseName =
  | 'anticipation'
  | 'approach'
  | 'impact'
  | 'reaction'
  | 'settle'
  | 'done';

export interface AnimationFrameState {
  firedKeys: Set<string>;
  numbers: Record<string, number>;
  points: Record<string, Point>;
}

export interface CaptureAnimation {
  id: AnimationId;
  durationMs: 4500 | 6000;
  createState?(): AnimationFrameState;
  step?(ctx: CaptureContext, tMs: number, state: AnimationFrameState): void;
  play(ctx: CaptureContext, signal: AbortSignal): Promise<void>;
  finish(ctx: CaptureContext): void;
}

export interface SequenceTiming {
  mode: 'full' | 'reduced-motion' | 'fade-only' | 'instant';
  zoomDelayMs: number;
  zoomInMs: number;
  animateMs: number;
  zoomOutMs: number;
  totalMs: number;
  targetZoom: number;
}

export interface CameraTarget {
  zoom: number;
  /** Normalized translation fractions in [-(zoom - 1), 0] for transform-origin: 0 0. */
  txNorm: number;
  tyNorm: number;
}

export interface PresentationRequest {
  id: string;
  animation: AnimationMeta;
  /** Attacker start square A (move `from`). */
  attackerSquare: Square;
  /** Victim square V (`capturedSquare`, or king square / `to`). */
  targetSquare: Square;
  /** Attacker destination square D (move `to`, differs from V on en passant). */
  landingSquare: Square;
  event: MoveMadeEvent;
  victim: { type: PieceType; color: PieceColor; square: Square } | null;
  winningSquares?: readonly { square: Square; type: PieceType; color: PieceColor }[];
  seed: number;
  intensity: number;
  consecutiveCaptures: number;
  isCheckmate: boolean;
  /** True when all 4 gallery options for this piece were disabled (plays 400ms fade per Section 10). */
  fadeOnlyFallback?: boolean;
}
