import type { Square } from 'chess.js';
import type { PieceColor } from '../chess/types.ts';
import { squareToGridCoords } from './camera.ts';
import type { AnimationId, SoundLayerRole } from './types.ts';

export type { SoundLayerRole };

export interface AnimationSoundEvent {
  name: string;
  timeMs: number;
  animationId: AnimationId;
  /** Screen horizontal stereo pan in [-1, +1] (-1 left, 0 center, +1 right). */
  pan: number;
  /** Sound design layers triggered (sharp_hit + low_thump + debris_tail on impacts, cue otherwise). */
  layers: readonly SoundLayerRole[];
  durationMs?: number;
  timestamp: number;
}

const MAX_SOUND_LOG = 100;
const emittedSounds: AnimationSoundEvent[] = [];
const listeners = new Set<(event: AnimationSoundEvent) => void>();

export function computeSquareStereoPan(
  square: Square,
  orientation: PieceColor
): number {
  const { col } = squareToGridCoords(square, orientation);
  const norm = (col + 0.5) / 8; // 0..1 left->right
  return Number(Math.max(-1, Math.min(1, norm * 2 - 1)).toFixed(3));
}

/**
 * Emits named capture sound events at exact spec timestamps with stereo pan and layers.
 */
export function emitAnimationSound(
  name: string,
  timeMs: number,
  animationId: AnimationId,
  opts?: {
    durationMs?: number;
    pan?: number;
    layers?: readonly SoundLayerRole[];
  }
): AnimationSoundEvent {
  const detail: AnimationSoundEvent = {
    name,
    timeMs,
    animationId,
    pan: opts?.pan ?? 0,
    layers: opts?.layers ?? ['cue'],
    ...(opts?.durationMs !== undefined ? { durationMs: opts.durationMs } : {}),
    timestamp: Date.now(),
  };
  emittedSounds.push(detail);
  if (emittedSounds.length > MAX_SOUND_LOG) {
    emittedSounds.shift();
  }

  for (const listener of listeners) {
    listener(detail);
  }

  if (typeof window !== 'undefined') {
    (window as unknown as { __CHESS_ANIM_SOUNDS__?: AnimationSoundEvent[] }).__CHESS_ANIM_SOUNDS__ =
      emittedSounds;
    window.dispatchEvent(new CustomEvent<AnimationSoundEvent>('chess:anim-sound', { detail }));
  }

  return detail;
}

export function subscribeAnimationSounds(
  listener: (event: AnimationSoundEvent) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getEmittedAnimationSounds(): readonly AnimationSoundEvent[] {
  return emittedSounds;
}

export function clearEmittedAnimationSounds(): void {
  emittedSounds.length = 0;
  if (typeof window !== 'undefined') {
    (window as unknown as { __CHESS_ANIM_SOUNDS__?: AnimationSoundEvent[] }).__CHESS_ANIM_SOUNDS__ =
      emittedSounds;
  }
}
