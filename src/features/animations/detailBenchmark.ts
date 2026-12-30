import type { AnimationQuality, DetailProfile } from './types.ts';

export const DETAIL_PROFILES: Record<AnimationQuality, DetailProfile> = {
  high: {
    level: 'high',
    maxParticles: 300,
    shardCount: 48,
    shardMode: 'textured-highlight',
    sheetSizePx: 512,
    sheetFps: 30,
    dynamicGlow: true,
    dynamicLight: true,
    distortion: true,
    afterimageCount: 6,
    debrisPhysics: 'bounce',
  },
  medium: {
    level: 'medium',
    maxParticles: 150,
    shardCount: 24,
    shardMode: 'textured',
    sheetSizePx: 256,
    sheetFps: 24,
    dynamicGlow: true,
    dynamicLight: false,
    distortion: false,
    afterimageCount: 3,
    debrisPhysics: 'spin',
  },
  low: {
    level: 'low',
    maxParticles: 60,
    shardCount: 8,
    shardMode: 'flat',
    sheetSizePx: 0,
    sheetFps: 0,
    dynamicGlow: false,
    dynamicLight: false,
    distortion: false,
    afterimageCount: 0,
    debrisPhysics: 'fade-fall',
  },
};

export function stepQualityDown(level: AnimationQuality): AnimationQuality {
  if (level === 'high') return 'medium';
  if (level === 'medium') return 'low';
  return 'low';
}

export interface AutoDetailDeviceEnv {
  coarsePointer?: boolean;
  hoverNone?: boolean;
  maxTouchPoints?: number;
  userAgent?: string;
}

const MOBILE_OR_TABLET_UA =
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Tablet|PlayBook|Silk/i;

/**
 * Detects phones and touch tablets so Auto detail starts at Medium at most.
 * Desktop mice and touchscreen laptops with primary fine hover pointer remain High-eligible.
 */
export function isPhoneOrTouchTablet(env?: AutoDetailDeviceEnv): boolean {
  let coarsePointer = env?.coarsePointer;
  let hoverNone = env?.hoverNone;
  let maxTouchPoints = env?.maxTouchPoints;
  let userAgent = env?.userAgent;

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (coarsePointer === undefined) {
      coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    }
    if (hoverNone === undefined) {
      hoverNone = window.matchMedia('(hover: none)').matches;
    }
  }
  if (typeof navigator !== 'undefined') {
    if (maxTouchPoints === undefined) {
      maxTouchPoints = navigator.maxTouchPoints ?? 0;
    }
    if (userAgent === undefined) {
      userAgent = navigator.userAgent ?? '';
    }
  }

  if (coarsePointer) return true;
  if (hoverNone && (maxTouchPoints ?? 0) > 0) return true;
  if (userAgent) {
    if (MOBILE_OR_TABLET_UA.test(userAgent)) return true;
    // iPadOS Safari desktop-mode UA reports Macintosh with multi-touch points
    if (/Macintosh/i.test(userAgent) && (maxTouchPoints ?? 0) > 1) return true;
  }
  return false;
}

export function getMaxAutoDetailLevel(env?: AutoDetailDeviceEnv): AnimationQuality {
  return isPhoneOrTouchTablet(env) ? 'medium' : 'high';
}

export function classifyBenchmarkFps(
  avgFps: number,
  maxAutoLevel: AnimationQuality = getMaxAutoDetailLevel()
): AnimationQuality {
  const raw: AnimationQuality = avgFps >= 50 ? 'high' : avgFps >= 40 ? 'medium' : 'low';
  if (raw === 'high' && maxAutoLevel === 'medium') return 'medium';
  if (maxAutoLevel === 'low') return 'low';
  return raw;
}

/**
 * 1-second startup frame test at game start to choose initial detail level targeting 50 fps
 * (capped at Medium on phones and touch tablets).
 */
export function runOneSecondFrameBenchmark(signal?: AbortSignal): Promise<{
  avgFps: number;
  quality: AnimationQuality;
}> {
  const maxAuto = getMaxAutoDetailLevel();
  if (typeof requestAnimationFrame !== 'function' || typeof performance === 'undefined') {
    return Promise.resolve({ avgFps: 60, quality: maxAuto });
  }

  return new Promise((resolve) => {
    let frames = 0;
    const startMs = performance.now();
    let rafId = 0;

    const onAbort = () => {
      if (rafId) cancelAnimationFrame(rafId);
      resolve({ avgFps: 60, quality: maxAuto });
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const tick = (nowMs: number) => {
      if (signal?.aborted) return;
      frames += 1;
      const elapsed = nowMs - startMs;
      if (elapsed >= 1000) {
        signal?.removeEventListener('abort', onAbort);
        const avgFps = Number(((frames / elapsed) * 1000).toFixed(1));
        resolve({ avgFps, quality: classifyBenchmarkFps(avgFps, maxAuto) });
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}

export interface AdaptiveFpsMonitor {
  below45Ms: number;
  emaFps: number;
  downgradeQueued: AnimationQuality | null;
}

export function createAdaptiveFpsMonitor(): AdaptiveFpsMonitor {
  return { below45Ms: 0, emaFps: 60, downgradeQueued: null };
}

/**
 * Tracks live FPS during a capture. If FPS stays under 45 fps for 1 full second,
 * queues a single-step downgrade for the NEXT capture (never mid-animation).
 */
export function updateAdaptiveFpsMonitor(
  monitor: AdaptiveFpsMonitor,
  dtMs: number,
  activeQuality: AnimationQuality
): AnimationQuality | null {
  if (activeQuality === 'low' || monitor.downgradeQueued !== null) {
    return monitor.downgradeQueued;
  }

  const clampedDt = Math.min(100, Math.max(1, dtMs));
  const instFps = 1000 / clampedDt;
  monitor.emaFps = monitor.emaFps * 0.85 + instFps * 0.15;

  if (monitor.emaFps < 45) {
    monitor.below45Ms += clampedDt;
    if (monitor.below45Ms >= 1000) {
      monitor.downgradeQueued = stepQualityDown(activeQuality);
    }
  } else {
    monitor.below45Ms = 0;
  }

  return monitor.downgradeQueued;
}

