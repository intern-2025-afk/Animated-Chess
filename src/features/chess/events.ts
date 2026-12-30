import type { MoveMadeEvent } from './types.ts';

type MoveMadeListener = (event: MoveMadeEvent) => void;

const listeners = new Set<MoveMadeListener>();

export function emitMoveMade(event: MoveMadeEvent): void {
  for (const listener of listeners) {
    listener(event);
  }
}

export function subscribeMoveMade(listener: MoveMadeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

