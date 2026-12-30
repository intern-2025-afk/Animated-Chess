import type { MotionMode } from '../settings/types.ts';
import type { AnimationId } from './types.ts';

export type CapturePathDecision =
  | 'full'
  | 'reduced-motion'
  | 'fade-only'
  | 'disabled'
  | 'pixi-failed'
  | 'pixi-not-ready'
  | 'skipped';

export interface CaptureDiagnosticEntry {
  timestamp: number;
  animationId: AnimationId;
  path: CapturePathDecision;
  motionMode: MotionMode;
  prefersReducedMotion: boolean;
  animationsEnabled: boolean;
  pixiReady: boolean;
  error?: string;
}

const history: CaptureDiagnosticEntry[] = [];

export function recordCaptureDiagnostic(
  entry: Omit<CaptureDiagnosticEntry, 'timestamp'>
): CaptureDiagnosticEntry {
  const fullEntry: CaptureDiagnosticEntry = {
    ...entry,
    timestamp: Date.now(),
  };
  history.push(fullEntry);
  if (history.length > 50) history.shift();

  if (typeof window !== 'undefined') {
    (window as unknown as { __CHESS_CAPTURE_DIAG__?: CaptureDiagnosticEntry[] }).__CHESS_CAPTURE_DIAG__ =
      history;
  }

  return fullEntry;
}

export function getCaptureDiagnostics(): readonly CaptureDiagnosticEntry[] {
  return history;
}
