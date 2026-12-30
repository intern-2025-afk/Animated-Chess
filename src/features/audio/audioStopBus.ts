const stopListeners = new Set<() => void>();

export function registerAudioStopListener(listener: () => void): () => void {
  stopListeners.add(listener);
  return () => {
    stopListeners.delete(listener);
  };
}

export function requestStopAllSounds(): void {
  for (const listener of stopListeners) {
    listener();
  }
}

