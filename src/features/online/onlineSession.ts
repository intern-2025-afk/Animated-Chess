const TOKEN_KEY_PREFIX = 'chess:online-token:';

export function loadRoomToken(roomCode: string): string | null {
  try {
    return window.sessionStorage.getItem(`${TOKEN_KEY_PREFIX}${roomCode}`);
  } catch {
    return null;
  }
}

export function saveRoomToken(roomCode: string, token: string): void {
  try {
    window.sessionStorage.setItem(`${TOKEN_KEY_PREFIX}${roomCode}`, token);
  } catch {
    // Ignore blocked sessionStorage; in-memory state keeps current tab working
  }
}

export function clearRoomToken(roomCode: string): void {
  try {
    window.sessionStorage.removeItem(`${TOKEN_KEY_PREFIX}${roomCode}`);
  } catch {
    // Ignore blocked storage
  }
}

/**
 * Extracts an 8-12 char alphanumeric room code from raw code or pasted invite link.
 */
export function parseRoomInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('://') || trimmed.includes('room=')) {
      const fakeUrl = trimmed.startsWith('http')
        ? new URL(trimmed)
        : new URL(trimmed, 'http://localhost');
      const roomParam = fakeUrl.searchParams.get('room');
      if (roomParam) {
        return roomParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      }
    }
  } catch {
    // Fall back to direct string normalization
  }
  return trimmed.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

