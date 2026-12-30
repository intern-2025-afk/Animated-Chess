import { cubicInOut, cubicOut, expoOut } from './camera.ts';
import {
  anticipationSquashScale,
  drawShrinkingShadow,
  emitAnticipationGather,
  emitMaterialVictimShards,
  emitOrderedImpact,
  getAftermathAlpha,
  idleBreathScaleY,
  mapReactionSlowMo,
  spawnMotionAfterimages,
} from './helpers.ts';
import type {
  AnimationFrameState,
  CaptureAnimation,
  CaptureContext,
  Point,
} from './types.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/**
 * Helper to draw the 1.2-unit spear (grey tip + brown shaft) centered at `(cx, cy)`
 * oriented along unit direction vector `d`.
 */
function drawSpear(
  ctx: CaptureContext,
  cx: number,
  cy: number,
  angle: number,
  alpha: number
): void {
  const g = ctx.effectsLayer;
  if (!g || alpha <= 0.005) return;

  const { sq } = ctx;
  const originX = (ctx.attacker.x * 0 + ctx.boardPx) * 0; // unused
  void originX;

  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const nx = -sin;
  const ny = cos;

  // Center of V in canvas pixels is ctx.V mapped by caller? Wait: effectsLayer uses unit helper!
  // We draw in pixel coords relative to board center of V = wait -> better: store V center pixel?
  // Note: groundLayer and effectsLayer live inside a container positioned at V=(0,0) in LazyPixiStage!
  // So local (0, 0) in groundLayer / effectsLayer IS V's square center, scaled 1 unit = ctx.sq px!
  const px = cx * sq;
  const py = cy * sq;
  const halfLen = 0.6 * sq; // Total spear length = 1.2 units!
  const shaftStart = -halfLen;
  const shaftEnd = 0.25 * sq;
  const tipEnd = halfLen;

  // Subtle dark rim behind shaft for visibility across light/dark squares
  g.moveTo(px + cos * shaftStart, py + sin * shaftStart)
    .lineTo(px + cos * shaftEnd, py + sin * shaftEnd)
    .stroke({ width: Math.max(6, 0.1 * sq), color: 0x1e140c, alpha: alpha * 0.72, cap: 'round' });

  // Brown wooden shaft
  g.moveTo(px + cos * shaftStart, py + sin * shaftStart)
    .lineTo(px + cos * shaftEnd, py + sin * shaftEnd)
    .stroke({ width: Math.max(4, 0.068 * sq), color: 0x8b5a2b, alpha, cap: 'round' });

  // Warm wood highlight along upper shaft edge
  g.moveTo(px + cos * (shaftStart + 0.06 * sq) + nx * 1.5, py + sin * (shaftStart + 0.06 * sq) + ny * 1.5)
    .lineTo(px + cos * (shaftEnd - 0.04 * sq) + nx * 1.5, py + sin * (shaftEnd - 0.04 * sq) + ny * 1.5)
    .stroke({ width: Math.max(1.5, 0.022 * sq), color: 0xc08a4e, alpha: alpha * 0.85, cap: 'round' });

  // Metal collar ring
  const collarX = px + cos * shaftEnd;
  const collarY = py + sin * shaftEnd;
  g.moveTo(collarX - nx * 0.065 * sq, collarY - ny * 0.065 * sq)
    .lineTo(collarX + nx * 0.065 * sq, collarY + ny * 0.065 * sq)
    .stroke({ width: Math.max(3, 0.045 * sq), color: 0xd97706, alpha, cap: 'round' });

  // Grey steel spearhead
  const tipX = px + cos * tipEnd;
  const tipY = py + sin * tipEnd;
  const baseLeftX = collarX + nx * 0.11 * sq;
  const baseLeftY = collarY + ny * 0.11 * sq;
  const baseRightX = collarX - nx * 0.11 * sq;
  const baseRightY = collarY - ny * 0.11 * sq;
  const ridgeX = px + cos * (shaftEnd + 0.06 * sq);
  const ridgeY = py + sin * (shaftEnd + 0.06 * sq);

  g.poly([tipX, tipY, baseLeftX, baseLeftY, ridgeX, ridgeY, baseRightX, baseRightY])
    .fill({ color: 0xcbd5e1, alpha })
    .stroke({ width: 2, color: 0x334155, alpha: alpha * 0.9 });

  // Bright center ridge gleam
  g.moveTo(ridgeX, ridgeY)
    .lineTo(tipX, tipY)
    .stroke({ width: 2, color: 0xf8fafc, alpha: alpha * 0.9 });

  // Section 14: Steel glint star on spear tip
  const glintAlpha = alpha * 0.85;
  const gr = 0.085 * sq;
  g.moveTo(tipX - gr, tipY).lineTo(tipX + gr, tipY).stroke({ width: 1.8, color: 0xffffff, alpha: glintAlpha });
  g.moveTo(tipX, tipY - gr).lineTo(tipX, tipY + gr).stroke({ width: 1.8, color: 0xffffff, alpha: glintAlpha });
  g.circle(tipX, tipY, 0.03 * sq).fill({ color: 0xffffff, alpha: glintAlpha * 0.75 });
}

function drawTipAirStreak(
  ctx: CaptureContext,
  cx: number,
  cy: number,
  angle: number,
  intensity: number
): void {
  const g = ctx.effectsLayer;
  if (!g || intensity <= 0.02) return;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const nx = -sin;
  const ny = cos;
  const tipX = (cx + cos * 0.6) * ctx.sq;
  const tipY = (cy + sin * 0.6) * ctx.sq;
  const tailLen = (0.65 + intensity * 0.45) * ctx.sq;

  for (const offset of [-0.14, 0, 0.14]) {
    const startX = tipX + nx * offset * ctx.sq;
    const startY = tipY + ny * offset * ctx.sq;
    const endX = startX - cos * tailLen;
    const endY = startY - sin * tailLen;
    g.moveTo(startX, startY)
      .lineTo(endX, endY)
      .stroke({
        width: offset === 0 ? 3.5 : 2,
        color: offset === 0 ? 0xf8fafc : 0xe0f2fe,
        alpha: intensity * (offset === 0 ? 0.7 : 0.45),
        cap: 'round',
      });
  }
}

function drawPunctureAftermath(ctx: CaptureContext, angle: number, alpha: number): void {
  const g = ctx.groundLayer;
  if (!g || alpha <= 0.01) return;
  const { sq } = ctx;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const nx = -sin;
  const ny = cos;

  // Small puncture crack centered at victim square
  g.circle(0, 0, 0.11 * sq).fill({ color: 0x0f172a, alpha: alpha * 0.72 });
  g.moveTo(-cos * 0.18 * sq, -sin * 0.18 * sq)
    .lineTo(cos * 0.22 * sq, sin * 0.22 * sq)
    .stroke({ width: 2.5, color: 0x1e293b, alpha: alpha * 0.85, cap: 'round' });
  g.moveTo(nx * 0.04 * sq, ny * 0.04 * sq)
    .lineTo(cos * 0.15 * sq + nx * 0.14 * sq, sin * 0.15 * sq + ny * 0.14 * sq)
    .stroke({ width: 1.8, color: 0x334155, alpha: alpha * 0.7, cap: 'round' });
  g.moveTo(-nx * 0.04 * sq, -ny * 0.04 * sq)
    .lineTo(cos * 0.14 * sq - nx * 0.13 * sq, sin * 0.14 * sq - ny * 0.13 * sq)
    .stroke({ width: 1.8, color: 0x334155, alpha: alpha * 0.7, cap: 'round' });
}

export interface SpearThrustFrameState {
  spearCenter: Point;
  spearAlpha: number;
  firedSoundKeys: Set<string>;
  firedImpact: boolean;
  firedFragments: boolean;
}

/**
 * Pure frame updater for `spear-thrust`, shared cleanly between live Pixi playback
 * and headless unit tests.
 */
export function stepSpearThrust(
  ctx: CaptureContext,
  tMs: number,
  state: SpearThrustFrameState
): void {
  const { attacker, victim, A, D, d, p } = ctx;
  const attackAngle = Math.atan2(d.y, d.x);
  const leanSign = d.x < -0.05 ? 1 : -1;
  const leanMaxRad = leanSign * ((15 * Math.PI) / 180);
  const lateralOffset = 0.24;

  // Map 80ms hit-stop inside 2320..2400 ms so actor/spear freeze on impact while timeline stays 4500ms.
  let actorT = tMs;
  if (tMs > 2320 && tMs <= 2400) {
    actorT = 2320;
  } else if (tMs > 2400 && tMs <= 2600) {
    actorT = 2320 + ((tMs - 2400) / 200) * 280;
  }

  // Named sound cue emissions at spec timestamps (layered cues + panning)
  const emitOnce = (
    key: string,
    name: string,
    targetMs: number,
    panOffsetX = 0,
    layers: ('cue' | 'sharp_hit' | 'low_thump' | 'debris_tail')[] = ['cue']
  ) => {
    if (tMs >= targetMs && !state.firedSoundKeys.has(key)) {
      state.firedSoundKeys.add(key);
      ctx.emitSound(name, targetMs, { panOffsetX, layers });
    }
  };
  emitOnce('s_draw', 'spear_draw', 800, A.x * 0.12, ['cue']);
  emitOnce('s_whoosh', 'whoosh', 2150, 0, ['cue']);
  emitOnce('s_pierce', 'hit_pierce', 2200, 0, ['sharp_hit', 'low_thump']);
  emitOnce('s_crumble', 'crumble', 2700, 0, ['debris_tail']);

  const shimState: AnimationFrameState = {
    firedKeys: state.firedSoundKeys,
    numbers: {},
    points: {},
  };

  if (ctx.groundLayer) {
    ctx.groundLayer.clear();
  }
  if (ctx.effectsLayer) {
    ctx.effectsLayer.clear();
  }

  // Base step position: Approach (1000..2200) moves A -> V - 1.0d
  const approachP = cubicInOut((actorT - 1000) / 1200);
  const bracePos = { x: -1.0 * d.x, y: -1.0 * d.y };
  const strikePawnPos = { x: -0.82 * d.x, y: -0.82 * d.y };
  const breathY = idleBreathScaleY(tMs);

  // Victim idle breathing when healthy
  if (victim && actorT < 2200) {
    victim.scaleY = idleBreathScaleY(tMs, 350);
  }

  if (actorT < 1000) {
    // 0-1000: Anticipation — 8% squash + inward gather, leans back 15 deg, spear fades in, victim trembles ±0.02
    const p0 = cubicOut(actorT / 1000);
    const sq0 = anticipationSquashScale(actorT / 1000);
    attacker.x = A.x;
    attacker.y = A.y;
    attacker.rotation = leanMaxRad * p0;
    attacker.scaleX = sq0.scaleX;
    attacker.scaleY = sq0.scaleY * breathY;
    attacker.alpha = 1;
    attacker.visible = true;
    emitAnticipationGather(ctx, shimState, tMs, A.x, A.y, [0xfef3c7, 0xcbd5e1, 0xfde68a]);
    drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.02);

    state.spearCenter = {
      x: A.x + p.x * lateralOffset - d.x * 0.05,
      y: A.y + p.y * lateralOffset - d.y * 0.05,
    };
    state.spearAlpha = p0;

    if (victim) {
      victim.x = Math.sin(actorT * 0.075 + ctx.seed) * 0.02;
      victim.y = Math.cos(actorT * 0.095 + ctx.seed * 0.5) * 0.02;
      victim.rotation = 0;
      victim.alpha = 1;
      victim.visible = true;
    }
  } else if (actorT < 2200) {
    // 1000-2200: Approach — 10% travel stretch, ground shadow, LOD afterimages, draw spear back
    const tApproach = (actorT - 1000) / 1200;
    const drawP = cubicInOut(tApproach);
    attacker.x = lerp(A.x, bracePos.x, approachP);
    attacker.y = lerp(A.y, bracePos.y, approachP);
    attacker.rotation = leanMaxRad * lerp(1, 0.7, drawP);
    const stride = Math.sin(tApproach * Math.PI);
    attacker.scaleX = 1 + 0.1 * stride;
    attacker.scaleY = 1 - 0.06 * stride;
    drawShrinkingShadow(ctx, attacker.x, attacker.y, stride * 0.25);
    spawnMotionAfterimages(ctx, attacker, A, bracePos, approachP, 0xe2e8f0);

    const drawBack = lerp(0.05, 0.45, drawP);
    state.spearCenter = {
      x: attacker.x + p.x * lateralOffset - d.x * drawBack,
      y: attacker.y + p.y * lateralOffset - d.y * drawBack,
    };
    state.spearAlpha = 1;

    if (victim) {
      victim.x = Math.sin(actorT * 0.085) * 0.015;
      victim.y = Math.cos(actorT * 0.1) * 0.015;
      victim.alpha = 1;
      victim.visible = true;
    }
  } else if (actorT < 2600) {
    // 2200-2600: Impact — stab 0.8u in 120ms, ordered impact pipeline (60ms flash -> 80ms hit-stop -> sparks -> smoke) + wood splinters + air streak
    const stabP = expoOut((actorT - 2200) / 120);
    const pawnLungeP = expoOut((actorT - 2200) / 150);

    attacker.x = lerp(bracePos.x, strikePawnPos.x, pawnLungeP);
    attacker.y = lerp(bracePos.y, strikePawnPos.y, pawnLungeP);
    attacker.rotation = lerp(leanMaxRad * 0.7, -leanSign * 0.16, pawnLungeP);
    attacker.scaleX = 1.1;
    attacker.scaleY = 0.94;
    drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.15);

    const spearTravel = lerp(-1.4, -0.6, stabP);
    const lat = lerp(lateralOffset, 0.04, stabP);
    state.spearCenter = {
      x: d.x * spearTravel + p.x * lat,
      y: d.y * spearTravel + p.y * lat,
    };
    state.spearAlpha = 1;

    if (tMs >= 2200 && tMs <= 2460) {
      drawTipAirStreak(ctx, state.spearCenter.x, state.spearCenter.y, attackAngle, 1 - (tMs - 2200) / 260);
    }

    emitOrderedImpact(ctx, shimState, tMs, 2245, {
      flashAlpha: 0.55,
      flashColor: 0xffffff,
      hitStopMs: 80,
      shakeUnits: 0.06,
      shakeDurationMs: 260,
      sparkAngleMin: attackAngle - Math.PI / 6,
      sparkAngleMax: attackAngle + Math.PI / 6,
      sparkColors: [0xffffff, 0xfef08a, 0xf59e0b],
      glowColor: 0xfef08a,
    });

    if (!state.firedImpact && tMs >= 2255) {
      state.firedImpact = true;
      // Section 14: flying wood splinters off shaft impact
      ctx.particles.emitBurst({
        quality: ctx.quality,
        rng: ctx.rng,
        x: 0,
        y: 0,
        count: ctx.quality === 'high' ? 12 : ctx.quality === 'medium' ? 7 : 3,
        speedMin: 0.9,
        speedMax: 2.6,
        angleMin: attackAngle - Math.PI * 0.45,
        angleMax: attackAngle + Math.PI * 0.45,
        sizeMin: 0.032,
        sizeMax: 0.065,
        lifeMin: 0.45,
        lifeMax: 0.72,
        gravity: 1.5,
        drag: 0.93,
        colors: [0x8b5a2b, 0xc08a4e, 0x5c3a1a],
        strokeColor: 0x3e2723,
        textured: ctx.detail.shardMode !== 'flat',
        allowBounce: ctx.detail.debrisPhysics === 'bounce',
        floorY: 0.35,
        shape: 'fragment',
      });
    }

    if (victim) {
      const recoil = stabP * 0.06;
      victim.x = d.x * recoil;
      victim.y = d.y * recoil;
      victim.scaleY = 1;
      victim.alpha = 1;
      victim.visible = true;
    }
  } else if (actorT < 3800) {
    // 2600-3800: Reaction — 0.5x (2600-2900) then 7/6x (2900-3800) slow-mo, victim tips 90 deg & breaks into LOD material shards
    const slowT = mapReactionSlowMo(actorT);
    const reactP = (slowT - 2600) / 1200;
    attacker.x = strikePawnPos.x;
    attacker.y = strikePawnPos.y;
    attacker.rotation = lerp(-leanSign * 0.16, 0, cubicOut(reactP * 1.5));
    attacker.scaleX = 1;
    attacker.scaleY = breathY;
    drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.02);

    const pullP = cubicOut(Math.min(1, reactP * 2));
    state.spearCenter = {
      x: lerp(-0.6 * d.x + 0.04 * p.x, -1.05 * d.x + lateralOffset * p.x, pullP),
      y: lerp(-0.6 * d.y + 0.04 * p.y, -1.05 * d.y + lateralOffset * p.y, pullP),
    };
    state.spearAlpha = 1;

    if (victim) {
      const slideP = cubicOut((slowT - 2600) / 420);
      const tipP = cubicInOut((slowT - 2680) / 480);
      const fadeP = clamp((slowT - 3020) / 720, 0, 1);

      victim.x = d.x * (0.06 + 0.24 * slideP);
      victim.y = d.y * (0.06 + 0.24 * slideP);
      const tipSign = d.x < -0.05 ? -1 : 1;
      victim.rotation = tipSign * (Math.PI / 2) * tipP;
      victim.alpha = 1 - fadeP;
      victim.visible = victim.alpha > 0.01;

      if (!state.firedFragments && actorT >= 2980) {
        state.firedFragments = true;
        emitMaterialVictimShards(ctx, victim.x, victim.y, victim.color);
      }
    }
  } else {
    // 3800-4500: Settle — spear fades, pawn walks to D with cubicInOut & breathes
    const settleP = clamp((actorT - 3800) / 700, 0, 1);
    const walkP = cubicInOut(settleP);
    attacker.x = lerp(strikePawnPos.x, D.x, walkP);
    attacker.y = lerp(strikePawnPos.y, D.y, walkP);
    attacker.rotation = 0;
    attacker.scaleX = 1;
    attacker.scaleY = breathY;
    attacker.alpha = 1;
    attacker.visible = true;
    drawShrinkingShadow(ctx, attacker.x, attacker.y, Math.sin(settleP * Math.PI) * 0.12);

    state.spearCenter = {
      x: attacker.x + p.x * lateralOffset - d.x * 0.1,
      y: attacker.y + p.y * lateralOffset - d.y * 0.1,
    };
    state.spearAlpha = Math.max(0, 1 - cubicOut((actorT - 3800) / 420));

    if (victim) {
      victim.alpha = 0;
      victim.visible = false;
    }
  }

  // Keep ordered smoke & shockwave overlays alive across reaction phase
  if (tMs >= 2600 && tMs <= 3600) {
    emitOrderedImpact(ctx, shimState, tMs, 2245);
  }

  const aftermathAlpha = getAftermathAlpha(tMs, 2320);
  if (aftermathAlpha > 0) {
    drawPunctureAftermath(ctx, attackAngle, aftermathAlpha);
  }

  drawSpear(ctx, state.spearCenter.x, state.spearCenter.y, attackAngle, state.spearAlpha);
}

export const spearThrustAnimation: CaptureAnimation = {
  id: 'spear-thrust',
  durationMs: 4500,

  createState() {
    return {
      firedKeys: new Set<string>(),
      numbers: { spearX: 0, spearY: 0, spearAlpha: 0 },
      points: {},
    };
  },

  step(ctx, tMs, state) {
    const adapter: SpearThrustFrameState = {
      spearCenter: state.points.spearCenter ?? { x: ctx.A.x, y: ctx.A.y },
      spearAlpha: state.numbers.spearAlpha ?? 0,
      firedSoundKeys: state.firedKeys,
      firedImpact: state.firedKeys.has('_impact'),
      firedFragments: state.firedKeys.has('_fragments'),
    };
    stepSpearThrust(ctx, tMs, adapter);
    state.points.spearCenter = adapter.spearCenter;
    state.numbers.spearAlpha = adapter.spearAlpha;
    if (adapter.firedImpact) state.firedKeys.add('_impact');
    if (adapter.firedFragments) state.firedKeys.add('_fragments');
  },

  async play(ctx: CaptureContext, signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      this.finish(ctx);
      return;
    }

    const state: SpearThrustFrameState = {
      spearCenter: { x: ctx.A.x, y: ctx.A.y },
      spearAlpha: 0,
      firedSoundKeys: new Set(),
      firedImpact: false,
      firedFragments: false,
    };

    const duration = this.durationMs;
    const stepMs = 1000 / 60;

    return new Promise<void>((resolve) => {
      let elapsedMs = 0;
      let prevWallMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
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
        this.finish(ctx);
        resolve();
      };

      signal.addEventListener('abort', onAbort, { once: true });

      const frame = (nowWallMs: number) => {
        if (finished || signal.aborted) return;

        const rawDt = nowWallMs - prevWallMs;
        prevWallMs = nowWallMs;
        const dtMs = Math.min(50, Math.max(1, rawDt > 0 ? rawDt : stepMs));
        elapsedMs = Math.min(duration, elapsedMs + dtMs);

        ctx.extraSprites.length = 0;
        ctx.sheetEffects.length = 0;
        ctx.glowLights.length = 0;
        ctx.distortions.length = 0;
        ctx.victimWorldClip = null;
        stepSpearThrust(ctx, elapsedMs, state);

        if (elapsedMs >= duration) {
          finished = true;
          cleanup();
          this.finish(ctx);
          resolve();
          return;
        }

        if (typeof requestAnimationFrame === 'function') {
          rafId = requestAnimationFrame(frame);
        }
      };

      stepSpearThrust(ctx, 0, state);
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(frame);
      } else {
        finished = true;
        cleanup();
        this.finish(ctx);
        resolve();
      }
    });
  },

  finish(ctx: CaptureContext): void {
    ctx.attacker.x = ctx.D.x;
    ctx.attacker.y = ctx.D.y;
    ctx.attacker.rotation = 0;
    ctx.attacker.scaleX = 1;
    ctx.attacker.scaleY = 1;
    ctx.attacker.alpha = 1;
    ctx.attacker.tint = 0xffffff;
    ctx.attacker.visible = true;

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
    ctx.victimWorldClip = null;
    ctx.setBoardDim(0);
    ctx.setBanner(null, 0);
    ctx.particles.clear();
    ctx.sheetEffects.length = 0;
    ctx.glowLights.length = 0;
    ctx.distortions.length = 0;
    ctx.groundLayer?.clear();
    ctx.effectsLayer?.clear();
  },
};

