import type { Square } from 'chess.js';
import type { PieceColor } from '../chess/types.ts';
import type { AnimationPhaseName, CameraTarget, Point, SequenceTiming } from './types.ts';

const FILES = 'abcdefgh';
const RANKS = '87654321';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function cubicIn(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * x;
}

export function cubicOut(t: number): number {
  const inv = 1 - clamp(t, 0, 1);
  return 1 - inv * inv * inv;
}

export function cubicInOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function expoOut(t: number): number {
  const x = clamp(t, 0, 1);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

/**
 * Returns screen-space board coordinates in [0..7] square indices.
 */
export function squareToGridCoords(
  square: Square,
  orientation: PieceColor
): { col: number; row: number } {
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = RANKS.indexOf(square[1]);
  return {
    col: orientation === 'w' ? fileIdx : 7 - fileIdx,
    row: orientation === 'w' ? rankIdx : 7 - rankIdx,
  };
}

export function squareToNormalized(
  square: Square,
  orientation: PieceColor
): Point {
  const { col, row } = squareToGridCoords(square, orientation);
  return {
    x: (col + 0.5) / 8,
    y: (row + 0.5) / 8,
  };
}

/**
 * Converts a square into animation world units (1 unit = 1 square, origin = V center).
 */
export function squareToUnitCoords(
  square: Square,
  victimSquare: Square,
  orientation: PieceColor
): Point {
  const s = squareToGridCoords(square, orientation);
  const v = squareToGridCoords(victimSquare, orientation);
  return {
    x: s.col - v.col,
    y: s.row - v.row,
  };
}

/**
 * Computes unit vector `d` (A -> V) and `p` (d rotated 90 deg clockwise in +x right, +y down).
 */
export function computeUnitVectors(A: Point, V: Point): { d: Point; p: Point } {
  const dx = V.x - A.x;
  const dy = V.y - A.y;
  const len = Math.hypot(dx, dy);
  const ux = len > 0.001 ? dx / len : 0;
  const uy = len > 0.001 ? dy / len : -1;
  return {
    d: { x: ux, y: uy },
    p: { x: -uy, y: ux },
  };
}

export function getAnimationPhase(
  animElapsedMs: number,
  durationMs: 4500 | 6000 | number = 4500
): AnimationPhaseName {
  if (durationMs >= 6000) {
    if (animElapsedMs < 1200) return 'anticipation';
    if (animElapsedMs < 2800) return 'approach';
    if (animElapsedMs < 3400) return 'impact';
    if (animElapsedMs < 4800) return 'reaction';
    if (animElapsedMs < 6000) return 'settle';
    return 'done';
  }
  if (animElapsedMs < 1000) return 'anticipation';
  if (animElapsedMs < 2200) return 'approach';
  if (animElapsedMs < 2600) return 'impact';
  if (animElapsedMs < 3800) return 'reaction';
  if (animElapsedMs < 4500) return 'settle';
  return 'done';
}

export function getSequenceTiming(options: {
  animationsEnabled: boolean;
  reducedMotion: boolean;
  isCheckmate: boolean;
  fadeOnlyFallback?: boolean;
}): SequenceTiming {
  if (!options.animationsEnabled) {
    return {
      mode: 'instant',
      zoomDelayMs: 0,
      zoomInMs: 0,
      animateMs: 0,
      zoomOutMs: 0,
      totalMs: 0,
      targetZoom: 1,
    };
  }

  if (options.fadeOnlyFallback && !options.reducedMotion) {
    return {
      mode: 'fade-only',
      zoomDelayMs: 0,
      zoomInMs: 0,
      animateMs: 400,
      zoomOutMs: 0,
      totalMs: 400,
      targetZoom: 1,
    };
  }

  if (options.reducedMotion) {
    return {
      mode: 'reduced-motion',
      zoomDelayMs: 0,
      zoomInMs: 0,
      animateMs: 300,
      zoomOutMs: 0,
      totalMs: 300,
      targetZoom: 1,
    };
  }

  if (options.isCheckmate) {
    // Spec override: keep full board (1x) until 2800ms, zoom in on king, ease out to full board during 4800-6000ms.
    const animateMs = 6000;
    const zoomOutMs = 1200;
    return {
      mode: 'full',
      zoomDelayMs: 2800,
      zoomInMs: 350,
      animateMs,
      zoomOutMs,
      totalMs: animateMs,
      targetZoom: 2.0,
    };
  }

  const zoomInMs = 350;
  const animateMs = 4500;
  const zoomOutMs = 300;
  return {
    mode: 'full',
    zoomDelayMs: 0,
    zoomInMs,
    animateMs,
    zoomOutMs,
    totalMs: zoomInMs + animateMs + zoomOutMs,
    targetZoom: 2.0,
  };
}

/**
 * Scales to 2x centred between A and V. If A and V do not both fit with a 0.5-unit margin,
 * uses the largest scale in [1.0, desiredZoom] that fits them, clamped to board edges [0..8].
 */
export function computeBoundedCameraTarget(params: {
  attackerSquare: Square;
  targetSquare: Square;
  orientation: PieceColor;
  desiredZoom?: number;
}): CameraTarget {
  const desiredZoom = params.desiredZoom ?? 2.0;
  const aGrid = squareToGridCoords(params.attackerSquare, params.orientation);
  const vGrid = squareToGridCoords(params.targetSquare, params.orientation);

  const aCenterX = aGrid.col + 0.5;
  const aCenterY = aGrid.row + 0.5;
  const vCenterX = vGrid.col + 0.5;
  const vCenterY = vGrid.row + 0.5;

  // Each piece occupies ±0.5 units; add 0.5-unit margin around both squares => ±1.0 from center.
  const minX = Math.max(0, Math.min(aCenterX, vCenterX) - 1.0);
  const maxX = Math.min(8, Math.max(aCenterX, vCenterX) + 1.0);
  const minY = Math.max(0, Math.min(aCenterY, vCenterY) - 1.0);
  const maxY = Math.min(8, Math.max(aCenterY, vCenterY) + 1.0);

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);

  const maxFitZoom = Math.min(8 / spanX, 8 / spanY);
  const zoom = clamp(Math.min(desiredZoom, maxFitZoom), 1.0, desiredZoom);

  const midXNorm = (aCenterX + vCenterX) / 16;
  const midYNorm = (aCenterY + vCenterY) / 16;

  const halfView = 0.5 / zoom;
  const cxNorm = clamp(midXNorm, halfView, 1 - halfView);
  const cyNorm = clamp(midYNorm, halfView, 1 - halfView);

  const minTx = -(zoom - 1);
  return {
    zoom,
    txNorm: clamp(0.5 - cxNorm * zoom, minTx, 0) || 0,
    tyNorm: clamp(0.5 - cyNorm * zoom, minTx, 0) || 0,
  };
}

export function interpolateCamera(
  target: CameraTarget,
  timing: SequenceTiming,
  elapsedMs: number
): CameraTarget {
  if (timing.mode !== 'full' || timing.totalMs <= 0) {
    return { zoom: 1, txNorm: 0, tyNorm: 0 };
  }

  let k: number;
  if (timing.zoomDelayMs > 0) {
    // Delayed zoom-in (Checkmate Finisher stays 1x until 2800ms, zooms in 2800..3150, eases out 4800..6000).
    const zoomOutStart = timing.animateMs - timing.zoomOutMs;
    if (elapsedMs < timing.zoomDelayMs) {
      k = 0;
    } else if (elapsedMs < timing.zoomDelayMs + timing.zoomInMs) {
      k = cubicInOut((elapsedMs - timing.zoomDelayMs) / timing.zoomInMs);
    } else if (elapsedMs < zoomOutStart) {
      k = 1;
    } else if (elapsedMs < timing.totalMs) {
      k = 1 - cubicInOut((elapsedMs - zoomOutStart) / Math.max(1, timing.zoomOutMs));
    } else {
      k = 0;
    }
  } else if (elapsedMs < timing.zoomInMs) {
    k = cubicInOut(elapsedMs / Math.max(1, timing.zoomInMs));
  } else if (elapsedMs < timing.zoomInMs + timing.animateMs) {
    k = 1;
  } else if (elapsedMs < timing.totalMs) {
    const outElapsed = elapsedMs - timing.zoomInMs - timing.animateMs;
    k = 1 - cubicInOut(outElapsed / Math.max(1, timing.zoomOutMs));
  } else {
    k = 0;
  }

  return {
    zoom: 1 + (target.zoom - 1) * k,
    txNorm: target.txNorm * k || 0,
    tyNorm: target.tyNorm * k || 0,
  };
}
