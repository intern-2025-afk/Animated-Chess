import type { PieceColor } from '../chess/types.ts';
import { cubicInOut, cubicOut } from './camera.ts';
import type {
  AnimationFrameState,
  AnimationId,
  CaptureAnimation,
  CaptureContext,
  PieceSprite,
  Point,
} from './types.ts';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export function lerpPoint(a: Point, b: Point, t: number): Point {
  const k = clamp(t, 0, 1);
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
  };
}

export function once(
  state: AnimationFrameState,
  key: string,
  tMs: number,
  triggerMs: number,
  fn: () => void
): void {
  if (tMs >= triggerMs && !state.firedKeys.has(key)) {
    state.firedKeys.add(key);
    fn();
  }
}

export function makeExtraSprite(
  base: Pick<PieceSprite, 'color' | 'type'>,
  overrides: Partial<PieceSprite> = {}
): PieceSprite {
  return {
    color: base.color,
    type: base.type,
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    alpha: 1,
    tint: 0xffffff,
    visible: true,
    clipRect: null,
    ...overrides,
  };
}

/**
 * Section 13.1: Idle life breathing (scaleY 1 to 1.02 on a 1.2s cycle).
 */
export function idleBreathScaleY(tMs: number, phaseOffset = 0): number {
  return 1.01 + 0.01 * Math.sin(((tMs + phaseOffset) / 1200) * Math.PI * 2);
}

/**
 * Section 13.2: 8% anticipation squash + inward light/dust gather.
 */
export function anticipationSquashScale(p0: number): { scaleX: number; scaleY: number } {
  const s = Math.sin(clamp(p0, 0, 1) * Math.PI);
  return {
    scaleX: 1 + 0.05 * s,
    scaleY: 1 - 0.08 * s,
  };
}

export function emitAnticipationGather(
  ctx: CaptureContext,
  state: AnimationFrameState,
  tMs: number,
  x: number,
  y: number,
  colors: readonly number[]
): void {
  once(state, '_shared_gather', tMs, 180, () => {
    const count = ctx.quality === 'high' ? 12 : ctx.quality === 'medium' ? 6 : 3;
    for (let i = 0; i < count; i += 1) {
      const ang = (i / count) * Math.PI * 2 + ctx.rng() * 0.25;
      const dist = 0.55 + ctx.rng() * 0.25;
      const sx = x + Math.cos(ang) * dist;
      const sy = y + Math.sin(ang) * dist;
      const sp = dist / 0.65;
      ctx.particles.emitBurst({
        quality: ctx.quality,
        rng: ctx.rng,
        x: sx,
        y: sy,
        count: 1,
        speedMin: sp,
        speedMax: sp,
        angleMin: Math.atan2(y - sy, x - sx),
        angleMax: Math.atan2(y - sy, x - sx),
        sizeMin: 0.025,
        sizeMax: 0.048,
        lifeMin: 0.55,
        lifeMax: 0.72,
        drag: 0.99,
        colors,
        shape: 'dot',
      });
    }
  });
}

/**
 * Section 13.3: Travel stretch (10% along movement), height-shrinking ground shadow,
 * and LOD motion-blur afterimages (6 High, 3 Medium, 0 Low).
 */
export function drawShrinkingShadow(
  ctx: CaptureContext,
  x: number,
  groundY: number,
  heightUnits: number,
  alpha = 0.42
): void {
  const g = ctx.groundLayer;
  if (!g) return;
  const shrink = clamp(1 - Math.max(0, heightUnits) * 0.24, 0.35, 1);
  g.ellipse(x * ctx.sq, (groundY + 0.26) * ctx.sq, 0.34 * shrink * ctx.sq, 0.14 * shrink * ctx.sq).fill({
    color: 0x050811,
    alpha: alpha * shrink,
  });
}

export function spawnMotionAfterimages(
  ctx: CaptureContext,
  sprite: Pick<PieceSprite, 'color' | 'type' | 'rotation' | 'scaleX' | 'scaleY'>,
  fromPos: Point,
  toPos: Point,
  progress01: number,
  tint = 0xffffff
): void {
  const count = ctx.detail.afterimageCount;
  if (count <= 0) return;
  for (let i = 1; i <= count; i += 1) {
    const sampleP = clamp(progress01 - i * 0.055, 0, 1);
    const pos = lerpPoint(fromPos, toPos, sampleP);
    ctx.extraSprites.push(
      makeExtraSprite(sprite, {
        x: pos.x,
        y: pos.y,
        rotation: sprite.rotation,
        scaleX: sprite.scaleX,
        scaleY: sprite.scaleY,
        alpha: (0.42 * (count + 1 - i)) / (count + 1),
        tint,
      })
    );
  }
}

/**
 * Section 13.5 (with conflict resolution):
 * Slow motion 0.5x from 2600-2900ms, then 7/6x from 2900-3800ms, totaling exact 1200ms.
 */
export function mapReactionSlowMo(tMs: number): number {
  if (tMs <= 2600) return tMs;
  if (tMs <= 2900) return 2600 + (tMs - 2600) * 0.5;
  if (tMs <= 3800) return 2750 + (tMs - 2900) * (7 / 6);
  return tMs;
}

/**
 * Section 13.6: Material palettes (white = ivory + warm dust; black = obsidian + glossy chips).
 */
export function getMaterialShardsStyle(victimColor: PieceColor): {
  shardColors: readonly number[];
  dustColors: readonly number[];
  highlightColor: number;
  strokeColor: number;
} {
  if (victimColor === 'w') {
    return {
      shardColors: [0xf8fafc, 0xf5f5f4, 0xe7e5e4],
      dustColors: [0xfef3c7, 0xfde68a, 0xd6d3d1],
      highlightColor: 0xffffff,
      strokeColor: 0xa8a29e,
    };
  }
  return {
    shardColors: [0x1e293b, 0x0f172a, 0x334155],
    dustColors: [0x94a3b8, 0xcbd5e1, 0xd4af37],
    highlightColor: 0xe2e8f0,
    strokeColor: 0x020617,
  };
}

/**
 * Section 12 + 13.6: Emit LOD victim shard burst (48 High textured+highlight+bounce,
 * 24 Medium textured+spin, 8 Low flat fade-and-fall), 900ms lifetime.
 */
export function emitMaterialVictimShards(
  ctx: CaptureContext,
  x: number,
  y: number,
  victimColor: PieceColor
): number {
  const mat = getMaterialShardsStyle(victimColor);
  const count = ctx.detail.shardCount;
  const textured = ctx.detail.shardMode !== 'flat';
  const highlight = ctx.detail.shardMode === 'textured-highlight' ? mat.highlightColor : null;
  const allowBounce = ctx.detail.debrisPhysics === 'bounce';
  const allowSpin = ctx.detail.debrisPhysics !== 'fade-fall';

  return ctx.particles.emitBurst({
    quality: ctx.quality,
    rng: ctx.rng,
    x,
    y,
    count,
    speedMin: 0.65,
    speedMax: 2.6,
    sizeMin: 0.045,
    sizeMax: 0.095,
    lifeMin: 0.85,
    lifeMax: 0.95, // ~900ms per Section 13.4
    gravity: 1.85,
    drag: 0.93,
    colors: mat.shardColors,
    strokeColor: mat.strokeColor,
    highlightColor: highlight,
    textured,
    allowBounce,
    allowSpin,
    floorY: y + 0.36,
    shape: 'fragment',
  });
}

/**
 * Section 13.4 ordered impact pipeline:
 * flash (60ms) -> hit-stop (kept per-animation or 80ms) -> fast sparks (300ms)
 * -> optional shards (900ms) -> smoke (1200ms drifting upward) + layered panned sound.
 */
export function emitOrderedImpact(
  ctx: CaptureContext,
  state: AnimationFrameState,
  tMs: number,
  impactMs: number,
  opts: {
    flashAlpha?: number;
    flashColor?: number;
    hitStopMs?: number;
    shakeUnits?: number;
    shakeDurationMs?: number;
    sparkAngleMin?: number;
    sparkAngleMax?: number;
    sparkColors?: readonly number[];
    glowColor?: number;
    emitShardsAtImpact?: boolean;
    soundName?: string;
    soundTimeMs?: number;
  } = {}
): void {
  const {
    flashAlpha = 0.52,
    flashColor = 0xffffff,
    hitStopMs = 80,
    shakeUnits = 0.08,
    shakeDurationMs = 260,
    sparkAngleMin = 0,
    sparkAngleMax = Math.PI * 2,
    sparkColors = [0xffffff, 0xfef08a, 0xf59e0b],
    glowColor = 0xfef08a,
    emitShardsAtImpact = false,
    soundName,
    soundTimeMs,
  } = opts;

  // 1. Flash (60 ms)
  once(state, `_imp_flash_${impactMs}`, tMs, impactMs, () => {
    ctx.triggerFlash(flashAlpha, flashColor, 60);
    if (soundName) {
      ctx.emitSound(soundName, soundTimeMs ?? impactMs, {
        layers: ['sharp_hit', 'low_thump', 'debris_tail'],
      });
    }
  });

  // 2. Hit-stop (after flash)
  once(state, `_imp_stop_${impactMs}`, tMs, impactMs + 15, () => {
    if (hitStopMs > 0) ctx.triggerHitStop(hitStopMs);
    if (shakeUnits > 0) ctx.addShake(shakeUnits, shakeDurationMs);
  });

  // 3. Fast Sparks (300ms) + distortion + glow
  once(state, `_imp_sparks_${impactMs}`, tMs, impactMs + 25, () => {
    const sparkCount = ctx.quality === 'high' ? 24 : ctx.quality === 'medium' ? 16 : 8;
    ctx.particles.emitBurst({
      quality: ctx.quality,
      rng: ctx.rng,
      x: 0,
      y: 0,
      count: sparkCount,
      speedMin: 1.8,
      speedMax: 4.4,
      angleMin: sparkAngleMin,
      angleMax: sparkAngleMax,
      sizeMin: 0.035,
      sizeMax: 0.075,
      lifeMin: 0.25,
      lifeMax: 0.34, // ~300ms fast sparks
      drag: 0.91,
      colors: sparkColors,
      shape: 'spark',
    });

    if (emitShardsAtImpact && ctx.victim) {
      emitMaterialVictimShards(ctx, 0, 0, ctx.victim.color);
    }
  });

  // 4. Upward Smoke (1200ms)
  once(state, `_imp_smoke_${impactMs}`, tMs, impactMs + 50, () => {
    const victimColor = ctx.victim?.color ?? 'b';
    const mat = getMaterialShardsStyle(victimColor);
    const smokeCount = ctx.quality === 'high' ? 16 : ctx.quality === 'medium' ? 10 : 5;
    ctx.particles.emitBurst({
      quality: ctx.quality,
      rng: ctx.rng,
      x: 0,
      y: 0.08,
      count: smokeCount,
      speedMin: 0.2,
      speedMax: 0.7,
      angleMin: -Math.PI * 0.85,
      angleMax: -Math.PI * 0.15,
      gravity: -0.35, // drifting upward
      drag: 0.96,
      sizeMin: 0.06,
      sizeMax: 0.13,
      lifeMin: 1.05,
      lifeMax: 1.25, // ~1200ms
      colors: mat.dustColors,
      shape: 'dot',
    });
  });

  // Ongoing sheet / glow / shockwave distortion overlays during impact window [impactMs .. impactMs + 420]
  if (tMs >= impactMs && tMs <= impactMs + 420) {
    const p = (tMs - impactMs) / 420;
    ctx.sheetEffects.push({
      sheet: 'fx-sparks',
      x: 0,
      y: 0,
      scale: 1.45,
      progress: p,
      alpha: 1 - p * 0.35,
    });
    if (ctx.detail.dynamicGlow) {
      ctx.glowLights.push({
        x: 0,
        y: 0,
        radius: 0.9 + p * 0.45,
        color: glowColor,
        alpha: (1 - p) * 0.52,
        isLight: ctx.detail.dynamicLight,
      });
    }
    if (ctx.detail.distortion) {
      ctx.distortions.push({
        x: 0,
        y: 0,
        radius: 0.2 + cubicOut(p) * 1.45,
        progress: p,
        alpha: (1 - p) * 0.82,
      });
    }
  }

  // Upward drifting smoke sheet over 1200ms
  if (tMs >= impactMs + 50 && tMs <= impactMs + 1250) {
    const sp = (tMs - impactMs - 50) / 1200;
    ctx.sheetEffects.push({
      sheet: 'fx-smoke',
      x: 0,
      y: -0.25 * sp,
      scale: 1.25 + sp * 0.45,
      progress: sp,
      alpha: (1 - sp) * 0.72,
    });
  }
}

/**
 * Section 13.7: Aftermath decal alpha fades out between 3800 and 4500ms.
 */
export function getAftermathAlpha(tMs: number, startMs = 2350): number {
  if (tMs < startMs) return 0;
  if (tMs <= 3800) return cubicOut(clamp((tMs - startMs) / 220, 0, 1));
  if (tMs < 4500) return 1 - cubicOut((tMs - 3800) / 700);
  return 0;
}

/**
 * Standard 3800-4500ms settle walk from `fromPos` to `ctx.D` with `cubicInOut`.
 */
export function settleWalkToD(
  ctx: CaptureContext,
  tMs: number,
  fromPos: Point,
  fromRotation = 0
): void {
  const p = cubicInOut((tMs - 3800) / 700);
  ctx.attacker.x = lerp(fromPos.x, ctx.D.x, p);
  ctx.attacker.y = lerp(fromPos.y, ctx.D.y, p);
  ctx.attacker.rotation = lerp(fromRotation, 0, cubicOut(p * 1.4));
  ctx.attacker.scaleX = lerp(ctx.attacker.scaleX, 1, p);
  ctx.attacker.scaleY = lerp(ctx.attacker.scaleY, 1, p);
  ctx.attacker.alpha = lerp(ctx.attacker.alpha, 1, p);
  ctx.attacker.visible = true;
}

export function defaultFinish(ctx: CaptureContext): void {
  ctx.attacker.x = ctx.D.x;
  ctx.attacker.y = ctx.D.y;
  ctx.attacker.rotation = 0;
  ctx.attacker.scaleX = 1;
  ctx.attacker.scaleY = 1;
  ctx.attacker.alpha = 1;
  ctx.attacker.tint = 0xffffff;
  ctx.attacker.visible = true;
  ctx.attacker.clipRect = null;

  if (ctx.victim) {
    ctx.victim.alpha = 0;
    ctx.victim.visible = false;
    ctx.victim.rotation = 0;
    ctx.victim.scaleX = 1;
    ctx.victim.scaleY = 1;
    ctx.victim.tint = 0xffffff;
    ctx.victim.clipRect = null;
  }

  ctx.extraSprites.length = 0;
  ctx.sheetEffects.length = 0;
  ctx.glowLights.length = 0;
  ctx.distortions.length = 0;
  ctx.victimWorldClip = null;
  ctx.setBoardDim(0);
  ctx.setBanner(null, 0);
  ctx.particles.clear();
  ctx.groundLayer?.clear();
  ctx.effectsLayer?.clear();
}

export function createTimelineAnimation(opts: {
  id: AnimationId;
  durationMs: 4500 | 6000;
  step: (ctx: CaptureContext, tMs: number, state: AnimationFrameState) => void;
  finish?: (ctx: CaptureContext) => void;
}): CaptureAnimation {
  const finishFn = opts.finish ?? defaultFinish;

  const createState = (): AnimationFrameState => ({
    firedKeys: new Set<string>(),
    numbers: {},
    points: {},
  });

  return {
    id: opts.id,
    durationMs: opts.durationMs,
    createState,
    step: opts.step,

    async play(ctx: CaptureContext, signal: AbortSignal): Promise<void> {
      if (signal.aborted) {
        finishFn(ctx);
        return;
      }

      const state = createState();
      const duration = opts.durationMs;
      const fallbackStepMs = 1000 / 60;

      return new Promise<void>((resolve) => {
        let elapsedMs = 0;
        let prevWall = typeof performance !== 'undefined' ? performance.now() : Date.now();
        let rafId = 0;
        let finished = false;

        const cleanup = () => {
          if (rafId && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(rafId);
          }
          signal.removeEventListener('abort', onAbort);
        };

        const onAbort = () => {
          if (finished) return;
          finished = true;
          cleanup();
          finishFn(ctx);
          resolve();
        };

        signal.addEventListener('abort', onAbort, { once: true });

        const frame = (nowWall: number) => {
          if (finished || signal.aborted) return;
          const rawDt = nowWall - prevWall;
          prevWall = nowWall;
          const dtMs = Math.min(50, Math.max(1, rawDt > 0 ? rawDt : fallbackStepMs));
          elapsedMs = Math.min(duration, elapsedMs + dtMs);

          ctx.extraSprites.length = 0;
          ctx.sheetEffects.length = 0;
          ctx.glowLights.length = 0;
          ctx.distortions.length = 0;
          ctx.victimWorldClip = null;
          opts.step(ctx, elapsedMs, state);

          if (elapsedMs >= duration) {
            finished = true;
            cleanup();
            finishFn(ctx);
            resolve();
            return;
          }

          if (typeof requestAnimationFrame === 'function') {
            rafId = requestAnimationFrame(frame);
          }
        };

        opts.step(ctx, 0, state);
        if (typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(frame);
        } else {
          finished = true;
          cleanup();
          finishFn(ctx);
          resolve();
        }
      });
    },

    finish: finishFn,
  };
}
