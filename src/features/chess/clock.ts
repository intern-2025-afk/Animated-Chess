import type { ClockState, PieceColor, TimeControlConfig, TimeControlId } from './types.ts';

export const TIME_CONTROLS: Record<TimeControlId, TimeControlConfig> = {
  blitz_3_2: {
    id: 'blitz_3_2',
    label: 'Blitz 3+2',
    initialMs: 3 * 60 * 1000,
    incrementMs: 2 * 1000,
  },
  rapid_10_0: {
    id: 'rapid_10_0',
    label: 'Rapid 10+0',
    initialMs: 10 * 60 * 1000,
    incrementMs: 0,
  },
  untimed: {
    id: 'untimed',
    label: 'Untimed',
    initialMs: null,
    incrementMs: 0,
  },
};

export function createClock(timeControl: TimeControlConfig): ClockState {
  if (timeControl.initialMs === null) {
    return {
      wMs: null,
      bMs: null,
      activeColor: null,
      running: false,
    };
  }
  return {
    wMs: timeControl.initialMs,
    bMs: timeControl.initialMs,
    activeColor: 'w',
    running: false,
  };
}

export function tickClock(
  clock: ClockState,
  elapsedMs: number
): { clock: ClockState; timedOut: PieceColor | null } {
  if (!clock.running || !clock.activeColor || elapsedMs <= 0) {
    return { clock, timedOut: null };
  }
  if (clock.wMs === null || clock.bMs === null) {
    return { clock, timedOut: null };
  }

  if (clock.activeColor === 'w') {
    const nextW = Math.max(0, clock.wMs - elapsedMs);
    return {
      clock: {
        ...clock,
        wMs: nextW,
        running: nextW > 0,
      },
      timedOut: nextW === 0 ? 'w' : null,
    };
  }

  const nextB = Math.max(0, clock.bMs - elapsedMs);
  return {
    clock: {
      ...clock,
      bMs: nextB,
      running: nextB > 0,
    },
    timedOut: nextB === 0 ? 'b' : null,
  };
}

export function switchClockTurn(
  clock: ClockState,
  movedColor: PieceColor,
  incrementMs: number
): ClockState {
  if (clock.wMs === null || clock.bMs === null) {
    return clock;
  }

  const nextColor: PieceColor = movedColor === 'w' ? 'b' : 'w';
  return {
    wMs: movedColor === 'w' ? clock.wMs + incrementMs : clock.wMs,
    bMs: movedColor === 'b' ? clock.bMs + incrementMs : clock.bMs,
    activeColor: nextColor,
    running: true,
  };
}

export function pauseClock(clock: ClockState): ClockState {
  return { ...clock, running: false };
}

export function resumeClock(clock: ClockState, activeColor: PieceColor): ClockState {
  if (clock.wMs === null || clock.bMs === null) {
    return clock;
  }
  return {
    ...clock,
    activeColor,
    running: true,
  };
}

export function stopClock(clock: ClockState): ClockState {
  return { ...clock, running: false };
}

export function formatClockMs(ms: number | null): string {
  if (ms === null) return 'Untimed';
  const clamped = Math.max(0, ms);
  const totalTenths = Math.ceil(clamped / 100);
  if (clamped > 0 && clamped < 10_000) {
    const secs = Math.floor(totalTenths / 10);
    const tenths = totalTenths % 10;
    return `0:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  const totalSeconds = Math.ceil(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

