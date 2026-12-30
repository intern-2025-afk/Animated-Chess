import { cubicIn, cubicInOut, cubicOut, expoOut } from './camera.ts';
import {
  anticipationSquashScale,
  clamp,
  createTimelineAnimation,
  drawShrinkingShadow,
  emitAnticipationGather,
  emitMaterialVictimShards,
  emitOrderedImpact,
  getAftermathAlpha,
  idleBreathScaleY,
  lerp,
  lerpPoint,
  makeExtraSprite,
  mapReactionSlowMo,
  once,
  settleWalkToD,
} from './helpers.ts';
import { createSeededRng } from './prng.ts';

/**
 * B1. Holy Beam (`holy-beam`)
 * Section 12/13/14: 8% squash+gather, god rays (isLight), rising embers of light,
 * soft bloom, ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, warm glow circle aftermath.
 */
export const holyBeamAnimation = createTimelineAnimation({
  id: 'holy-beam',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_choir', tMs, 0, () =>
      ctx.emitSound('choir_soft', 0, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_beam', tMs, 2200, () =>
      ctx.emitSound('beam', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_chime', tMs, 3600, () =>
      ctx.emitSound('chime', 3600, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const drawHalo = (alpha: number) => {
      if (!g || alpha <= 0.01) return;
      g.ellipse(attacker.x * sq, (attacker.y - 0.58) * sq, 0.28 * sq, 0.1 * sq).stroke({
        width: Math.max(2.5, 0.045 * sq),
        color: 0xfef08a,
        alpha,
      });
    };

    const drawBeam = (widthUnits: number, dropFrac: number, alpha: number) => {
      if (!g || widthUnits <= 0.01 || alpha <= 0.01) return;
      const topY = -6 * sq;
      const bottomY = lerp(topY, 0.15 * sq, dropFrac);
      const w = widthUnits * sq;
      const coreW = w * 0.45;
      // Section 14: soft bloom outer glow + slanted god rays
      if (ctx.detail.dynamicGlow) {
        ctx.glowLights.push({
          x: 0,
          y: -0.1,
          radius: 1.35 * widthUnits,
          color: 0xfef08a,
          alpha: alpha * 0.55,
          isLight: ctx.detail.dynamicLight,
        });
      }
      for (const tilt of [-0.55, 0.55]) {
        g.poly([
          -0.1 * sq, topY,
          0.1 * sq, topY,
          (tilt + 0.35) * sq, bottomY,
          (tilt - 0.35) * sq, bottomY,
        ]).fill({ color: 0xfef9c3, alpha: alpha * 0.16 });
      }
      g.rect(-w / 2, topY, w, bottomY - topY).fill({ color: 0xfacc15, alpha: alpha * 0.42 });
      g.rect(-w / 2, topY, 0.08 * sq, bottomY - topY).fill({ color: 0xfef08a, alpha: alpha * 0.85 });
      g.rect(w / 2 - 0.08 * sq, topY, 0.08 * sq, bottomY - topY).fill({ color: 0xfef08a, alpha: alpha * 0.85 });
      g.rect(-coreW / 2, topY, coreW, bottomY - topY).fill({ color: 0xffffff, alpha: alpha * 0.92 });
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y - 0.3 * p0;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.3 * p0);
      ctx.setBoardDim(0.35 * p0);
      drawHalo(p0);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y - 0.3, [0xfef08a, 0xffffff]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      once(state, 'inward_motes', tMs, 100, () => {
        for (let i = 0; i < 20; i += 1) {
          const ang = (i / 20) * Math.PI * 2 + ctx.rng() * 0.2;
          const dist = 0.95 + ctx.rng() * 0.35;
          const sx = A.x + Math.cos(ang) * dist;
          const sy = A.y - 0.3 + Math.sin(ang) * dist;
          const speed = dist / 0.8;
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: sx,
            y: sy,
            count: 1,
            speedMin: speed,
            speedMax: speed,
            angleMin: Math.atan2(A.y - 0.3 - sy, A.x - sx),
            angleMax: Math.atan2(A.y - 0.3 - sy, A.x - sx),
            sizeMin: 0.03,
            sizeMax: 0.055,
            lifeMin: 0.72,
            lifeMax: 0.82,
            drag: 0.99,
            colors: [0xfef08a, 0xffffff],
            shape: 'dot',
          });
        }
      });
    } else if (tMs < 2200) {
      const p1 = (tMs - 1000) / 1200;
      attacker.x = A.x;
      attacker.y = A.y - 0.3;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.3);
      ctx.setBoardDim(0.35);
      drawHalo(1);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      if (ground) {
        const sweep = -Math.PI / 2 + Math.PI * 2 * cubicInOut(p1);
        ground.circle(0, 0, 0.7 * sq).fill({ color: 0xfef08a, alpha: 0.14 * p1 });
        ground.arc(0, 0, 0.7 * sq, -Math.PI / 2, sweep).stroke({
          width: Math.max(3, 0.06 * sq),
          color: 0xfef08a,
          alpha: 0.9,
          cap: 'round',
        });
      }
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y - 0.3;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.3);
      ctx.setBoardDim(0.35);
      drawHalo(1);
      if (ground) {
        ground.circle(0, 0, 0.7 * sq).fill({ color: 0xfef08a, alpha: 0.24 }).stroke({
          width: Math.max(3, 0.06 * sq),
          color: 0xffffff,
          alpha: 0.95,
        });
      }

      const dropP = expoOut((tMs - 2200) / 160);
      drawBeam(0.9, dropP, 1);

      emitOrderedImpact(ctx, state, tMs, 2240, {
        flashAlpha: 0.5,
        flashColor: 0xffffff,
        hitStopMs: 80,
        shakeUnits: 0.04,
        shakeDurationMs: 240,
        sparkColors: [0xffffff, 0xfef08a, 0xfde047],
        glowColor: 0xfef08a,
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      const reactP = (slowT - 2600) / 1200;
      attacker.x = A.x;
      attacker.y = A.y - 0.3;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.3);
      ctx.setBoardDim(0.35);
      drawHalo(1);
      emitOrderedImpact(ctx, state, tMs, 2240);
      if (ground) {
        ground.circle(0, 0, 0.7 * sq).fill({ color: 0xfef08a, alpha: 0.2 * (1 - reactP) });
      }
      drawBeam(0.9, 1, 1);

      if (victim) {
        victim.tint = 0xffffff;
        victim.y = -0.5 * cubicOut(Math.min(1, reactP * 1.4));
        const disP = clamp((reactP - 0.08) / 0.85, 0, 1);
        victim.alpha = 1 - disP * 0.45;
        victim.clipRect = { x: -0.55, y: -0.55, w: 1.1, h: Math.max(0, 1.1 * (1 - disP)) };
        victim.visible = disP < 0.98;
      }

      once(state, 'motes_a', tMs, 2680, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.1,
          count: 40,
          speedMin: 0.6,
          speedMax: 1.9,
          angleMin: -Math.PI * 0.75,
          angleMax: -Math.PI * 0.25,
          gravity: -0.7,
          sizeMin: 0.03,
          sizeMax: 0.065,
          lifeMin: 0.55,
          lifeMax: 1.0,
          colors: [0xffffff, 0xfef08a, 0xfde047],
          shape: 'dot',
        });
      });
      once(state, 'motes_b', tMs, 3050, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: -0.2,
          count: 40,
          speedMin: 0.7,
          speedMax: 2.1,
          angleMin: -Math.PI * 0.75,
          angleMax: -Math.PI * 0.25,
          gravity: -0.8,
          sizeMin: 0.03,
          sizeMax: 0.065,
          lifeMin: 0.5,
          lifeMax: 0.95,
          colors: [0xfef08a, 0xffffff],
          shape: 'diamond',
        });
        if (victim) emitMaterialVictimShards(ctx, 0, -0.25, victim.color);
      });
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      ctx.setBoardDim(0.35 * (1 - p4));
      drawBeam(0.9 * (1 - p4), 1, 1 - p4);
      settleWalkToD(ctx, tMs, { x: A.x, y: A.y - 0.3 });
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.05);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
        victim.clipRect = null;
      }
    }

    // Section 14 Aftermath: warm glow circle fading smoothly 3800-4500ms
    const afterA = getAftermathAlpha(tMs, 2320);
    if (ground && afterA > 0) {
      ground.circle(0, 0, 0.52 * sq).fill({ color: 0xfef08a, alpha: afterA * 0.28 });
    }
  },
});

/**
 * B2. Lightning Strike (`lightning-strike`)
 * Section 12/13/14: 8% squash+gather, branching side arcs, lingering sparks, rising smoke,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, scorch star aftermath.
 */
export const lightningStrikeAnimation = createTimelineAnimation({
  id: 'lightning-strike',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_charge', tMs, 200, () =>
      ctx.emitSound('electric_charge', 200, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_thunder', tMs, 2200, () =>
      ctx.emitSound('thunder', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_sizzle', tMs, 2600, () =>
      ctx.emitSound('sizzle', 2600, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const staffTip = { x: attacker.x + 0.2, y: attacker.y - 0.45 };

    const drawCloud = (alpha: number, scale: number) => {
      if (!g || alpha <= 0.01) return;
      const cy = -1.8 * sq;
      const puffs = [
        { ox: -0.42, oy: 0.05, r: 0.34 },
        { ox: 0.0, oy: -0.08, r: 0.44 },
        { ox: 0.42, oy: 0.06, r: 0.34 },
      ];
      for (const puff of puffs) {
        g.circle(puff.ox * scale * sq, cy + puff.oy * scale * sq, puff.r * scale * sq).fill({
          color: 0x1e293b,
          alpha: alpha * 0.92,
        });
      }
    };

    const drawSeededBolt = (alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const boltRng = createSeededRng(ctx.seed ^ 0x9e3779b9);
      const segments = 8;
      const pts: number[] = [0, -1.8 * sq];
      const forks: Array<[number, number, number, number]> = [];
      for (let i = 1; i < segments; i += 1) {
        const frac = i / segments;
        const px = (boltRng() - 0.5) * 0.55 * sq;
        const py = lerp(-1.8, 0, frac) * sq;
        pts.push(px, py);
        if (i === 2 || i === 4 || i === 6) {
          const dir = i === 4 ? -1 : 1;
          forks.push([px, py, px + dir * (0.28 + boltRng() * 0.22) * sq, py + 0.24 * sq]);
        }
      }
      pts.push(0, 0);
      g.poly(pts, false).stroke({
        width: Math.max(8, 0.16 * sq),
        color: 0x38bdf8,
        alpha: alpha * 0.55,
        join: 'round',
        cap: 'round',
      });
      g.poly(pts, false).stroke({
        width: Math.max(3.5, 0.065 * sq),
        color: 0xfef9c3,
        alpha,
        join: 'round',
        cap: 'round',
      });
      // Section 14: branching side arcs
      for (const [fx1, fy1, fx2, fy2] of forks) {
        g.moveTo(fx1, fy1).lineTo(fx2, fy2).stroke({
          width: Math.max(2, 0.04 * sq),
          color: 0x7dd3fc,
          alpha: alpha * 0.85,
          cap: 'round',
        });
      }
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y - 0.1 * p0;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.1 * p0);
      ctx.setBoardDim(0.45 * p0);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y - 0.1, [0x38bdf8, 0xfef9c3]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      if (g) {
        g.moveTo((A.x + 0.2) * sq, (A.y + 0.2) * sq)
          .lineTo(staffTip.x * sq, staffTip.y * sq)
          .stroke({ width: Math.max(3, 0.045 * sq), color: 0xfde68a, alpha: p0 });
        for (let i = 0; i < 3; i += 1) {
          const ang = tMs * 0.02 + i * 2.1;
          g.moveTo(staffTip.x * sq, staffTip.y * sq)
            .lineTo(
              staffTip.x * sq + Math.cos(ang) * 0.2 * sq,
              staffTip.y * sq + Math.sin(ang) * 0.2 * sq
            )
            .stroke({ width: 2.5, color: 0x38bdf8, alpha: p0 * 0.9 });
        }
      }
    } else if (tMs < 2200) {
      const p1 = cubicOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y - 0.1;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.1);
      ctx.setBoardDim(0.45);
      drawCloud(p1, lerp(0.4, 1.0, p1));
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y - 0.1;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.45);
      drawCloud(1, 1);

      if (tMs <= 2460) {
        const boltAlpha = tMs <= 2350 ? 1 : 1 - (tMs - 2350) / 110;
        drawSeededBolt(boltAlpha);
      }

      emitOrderedImpact(ctx, state, tMs, 2210, {
        flashAlpha: 0.55,
        flashColor: 0xe0f2fe,
        hitStopMs: 80,
        shakeUnits: 0.12,
        shakeDurationMs: 320,
        sparkColors: [0x38bdf8, 0xfef9c3, 0xffffff],
        glowColor: 0x38bdf8,
      });

      if (victim) victim.tint = 0x111827;
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      const reactP = (slowT - 2600) / 1200;
      attacker.x = A.x;
      attacker.y = A.y - 0.1;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.45 * (1 - reactP * 0.5));
      drawCloud(1 - reactP, 1);
      emitOrderedImpact(ctx, state, tMs, 2210);

      // Section 14: lingering crackling sparks around charred victim
      if (g && reactP < 0.7) {
        for (let i = 0; i < 3; i += 1) {
          const ang = tMs * 0.03 + i * 2.1;
          g.moveTo(Math.cos(ang) * 0.15 * sq, Math.sin(ang) * 0.15 * sq)
            .lineTo(Math.cos(ang + 0.5) * 0.32 * sq, Math.sin(ang + 0.5) * 0.32 * sq)
            .stroke({ width: 2, color: 0x7dd3fc, alpha: (1 - reactP) * 0.8 });
        }
      }

      if (victim) {
        victim.tint = 0x111827;
        if (reactP < 0.45) {
          victim.x = Math.sin(tMs * 0.19) * 0.04;
          victim.y = Math.cos(tMs * 0.23) * 0.04;
        } else {
          const ashP = clamp((reactP - 0.45) / 0.5, 0, 1);
          victim.x = 0;
          victim.y = ashP * 0.25;
          victim.alpha = 1 - ashP;
          victim.visible = victim.alpha > 0.01;
        }
      }

      once(state, 'ash_45', tMs, 3050, () => {
        if (victim) emitMaterialVictimShards(ctx, 0, 0, victim.color);
      });
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      ctx.setBoardDim(0.225 * (1 - p4));
      settleWalkToD(ctx, tMs, { x: A.x, y: A.y - 0.1 });
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: scorch star centered on V
    const afterA = getAftermathAlpha(tMs, 2320);
    if (ground && afterA > 0) {
      const starPts: number[] = [];
      for (let i = 0; i < 12; i += 1) {
        const ang = (i / 12) * Math.PI * 2;
        const rad = (i % 2 === 0 ? 0.46 : 0.16) * sq;
        starPts.push(Math.cos(ang) * rad, Math.sin(ang) * rad * 0.72);
      }
      ground.poly(starPts).fill({ color: 0x0f172a, alpha: afterA * 0.72 });
    }
  },
});

/**
 * B3. Soul Extraction (`soul-extraction`)
 * Section 12/13/14: 8% squash+gather, abstract drifting wisps, rotating rune circle,
 * ordered impact, 0.5x->7/6x slow-mo, material shards on collapse, fading runes aftermath.
 */
export const soulExtractionAnimation = createTimelineAnimation({
  id: 'soul-extraction',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_whisper', tMs, 0, () =>
      ctx.emitSound('whisper', 0, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_drain', tMs, 1500, () => ctx.emitSound('drain', 1500, { layers: ['cue'] }));
    once(state, 's_gasp', tMs, 2300, () =>
      ctx.emitSound('gasp_synth', 2300, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_thud', tMs, 3500, () =>
      ctx.emitSound('thud', 3500, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const staffPos = { x: A.x + 0.18, y: A.y - 0.42 };
    const drawRune = (alpha: number) => {
      if (!ground || alpha <= 0.01) return;
      ground.circle(0, 0, 0.56 * sq).stroke({
        width: Math.max(2.5, 0.045 * sq),
        color: 0xc084fc,
        alpha: alpha * 0.9,
      });
      ground.circle(0, 0, 0.38 * sq).stroke({
        width: 2,
        color: 0x5eead4,
        alpha: alpha * 0.75,
      });
      // Section 14: Rotating inner rune spokes
      const spin = tMs * 0.0022;
      for (let i = 0; i < 4; i += 1) {
        const a = spin + (i * Math.PI) / 2;
        ground
          .moveTo(Math.cos(a) * 0.2 * sq, Math.sin(a) * 0.2 * sq)
          .lineTo(Math.cos(a) * 0.54 * sq, Math.sin(a) * 0.54 * sq)
          .stroke({ width: 2, color: 0xc084fc, alpha: alpha * 0.72 });
      }
    };

    const drawWisps = (alpha: number) => {
      if (!g || alpha <= 0.02) return;
      for (let i = 0; i < 4; i += 1) {
        const a = tMs * 0.004 + i * 1.57;
        const wx = Math.cos(a) * 0.42 * sq;
        const wy = (-0.15 + Math.sin(a * 1.4) * 0.24) * sq;
        g.circle(wx, wy, 0.055 * sq).fill({ color: i % 2 === 0 ? 0x5eead4 : 0xc084fc, alpha: alpha * 0.7 });
      }
    };

    const drawTether = (reachP: number, waveAmp: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const sx = staffPos.x * sq;
      const sy = staffPos.y * sq;
      const ex = lerp(staffPos.x, 0, reachP) * sq;
      const ey = lerp(staffPos.y, 0, reachP) * sq;
      const mx = (sx + ex) / 2;
      const my = (sy + ey) / 2;
      const wave = Math.sin(tMs * 0.015) * waveAmp * sq;
      const cx = mx + p.x * wave;
      const cy = my + p.y * wave;

      g.moveTo(sx, sy).quadraticCurveTo(cx, cy, ex, ey).stroke({
        width: Math.max(5, 0.09 * sq),
        color: 0xc084fc,
        alpha: alpha * 0.55,
        cap: 'round',
      });
      g.moveTo(sx, sy).quadraticCurveTo(cx, cy, ex, ey).stroke({
        width: Math.max(2, 0.035 * sq),
        color: 0x5eead4,
        alpha,
        cap: 'round',
      });
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.04);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xc084fc, 0x5eead4]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      drawRune(p0);
      drawWisps(p0 * 0.6);
      if (g) {
        g.moveTo((A.x + 0.18) * sq, (A.y + 0.2) * sq)
          .lineTo(staffPos.x * sq, lerp(A.y, staffPos.y, p0) * sq)
          .stroke({ width: Math.max(3, 0.045 * sq), color: 0xc084fc, alpha: p0 });
      }
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.04);
      drawRune(1);
      drawWisps(0.8);
      drawTether(p1, 0.35, 1);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
    } else if (tMs < 2600) {
      const snapP = expoOut((tMs - 2200) / 180);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      drawRune(1);
      drawWisps(1);
      drawTether(1, lerp(0.35, 0.02, snapP), 1);
      emitOrderedImpact(ctx, state, tMs, 2300, {
        flashAlpha: 0.42,
        flashColor: 0xe9d5ff,
        hitStopMs: 80,
        shakeUnits: 0.05,
        shakeDurationMs: 220,
        sparkColors: [0xc084fc, 0x5eead4, 0xffffff],
        glowColor: 0xc084fc,
      });

      if (victim) {
        const pullPos = lerpPoint({ x: 0, y: 0 }, staffPos, 0.22 * snapP);
        ctx.extraSprites.push(
          makeExtraSprite(victim, {
            x: pullPos.x,
            y: pullPos.y,
            alpha: 0.62,
            tint: 0x5eead4,
          })
        );
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      const reactP = (slowT - 2600) / 1200;
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      drawRune(1 - reactP);
      drawWisps(1 - reactP);
      drawTether(1, 0.03, 1 - reactP * 0.8);
      emitOrderedImpact(ctx, state, tMs, 2300);

      if (victim) {
        const soulP = cubicIn(clamp(reactP / 0.82, 0, 1));
        const startPull = lerpPoint({ x: 0, y: 0 }, staffPos, 0.22);
        const soulPos = lerpPoint(startPull, staffPos, soulP);
        const sc = lerp(1, 0.2, soulP);
        if (soulP < 0.98) {
          ctx.extraSprites.push(
            makeExtraSprite(victim, {
              x: soulPos.x,
              y: soulPos.y,
              scaleX: sc,
              scaleY: sc,
              alpha: 0.65 * (1 - soulP),
              tint: 0x5eead4,
            })
          );
        }

        victim.tint = 0x64748b;
        if (slowT >= 3450) {
          const colP = cubicIn(clamp((slowT - 3450) / 300, 0, 1));
          victim.scaleY = lerp(1, 0.1, colP);
          victim.scaleX = lerp(1, 1.2, colP);
          victim.y = colP * 0.3;
          victim.alpha = 1 - colP;
          victim.visible = victim.alpha > 0.01;
          once(state, 'soul_shards', tMs, 3500, () => {
            if (victim) emitMaterialVictimShards(ctx, 0, 0.2, victim.color);
          });
        }
      }
    } else {
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      const afterA = getAftermathAlpha(tMs, 2400);
      drawRune(afterA * 0.45);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }
  },
});

/**
 * B4. Celestial Ascension (`celestial-ascension`)
 * Section 12/13/14: 8% squash+gather, layered swaying feathers, star twinkles,
 * ordered impact, 0.5x->7/6x slow-mo, material shards, one resting feather aftermath.
 */
export const celestialAscensionAnimation = createTimelineAnimation({
  id: 'celestial-ascension',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_harp', tMs, 200, () =>
      ctx.emitSound('harp', 200, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_shimmer', tMs, 2200, () =>
      ctx.emitSound('shimmer', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_chime', tMs, 3700, () =>
      ctx.emitSound('chime', 3700, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const bowSign = d.x < -0.05 ? -1 : 1;
    const bowRad = bowSign * ((20 * Math.PI) / 180);

    const drawWings = (vx: number, vy: number, unfold: number, alpha: number) => {
      if (!g || unfold <= 0.02 || alpha <= 0.01) return;
      for (const side of [-1, 1]) {
        const sway = Math.sin(tMs * 0.008 + side) * 0.06;
        const tipX = (vx + side * 0.95 * unfold) * sq;
        const tipY = (vy - (0.55 - sway) * unfold) * sq;
        const rootX = vx * sq;
        const rootY = (vy + 0.05) * sq;
        g.poly([
          rootX, rootY,
          tipX, tipY,
          tipX * 0.72 + rootX * 0.28, (vy + 0.15) * sq,
          rootX, (vy + 0.22) * sq,
        ])
          .fill({ color: 0xfef08a, alpha: alpha * 0.55 })
          .stroke({ width: 2.5, color: 0xffffff, alpha: alpha * 0.9 });
        // Section 14: layered feather ribs swaying along wing span
        for (let k = 1; k <= 3; k += 1) {
          const frac = k / 4;
          const fx = lerp(rootX, tipX, frac);
          const fy = lerp(rootY, tipY, frac);
          g.moveTo(fx, fy)
            .lineTo(fx - side * 0.08 * sq, fy + 0.16 * sq)
            .stroke({ width: 2, color: 0xffffff, alpha: alpha * 0.75, cap: 'round' });
        }
      }
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.rotation = bowRad * p0;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfef08a, 0xffffff]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      // Section 14: Star twinkles above V
      if (g) {
        for (let i = 0; i < 4; i += 1) {
          const sx = (-0.36 + i * 0.24) * sq;
          const sy = (-0.65 - (i % 2) * 0.16) * sq;
          const tw = (0.55 + 0.45 * Math.sin(tMs * 0.015 + i * 1.3)) * 0.08 * sq * p0;
          g.moveTo(sx - tw, sy).lineTo(sx + tw, sy).stroke({ width: 1.8, color: 0xfef08a, alpha: p0 });
          g.moveTo(sx, sy - tw).lineTo(sx, sy + tw).stroke({ width: 1.8, color: 0xffffff, alpha: p0 });
        }
      }
    } else if (tMs < 2200) {
      const p1 = cubicOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      attacker.rotation = bowRad;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      drawWings(0, 0, p1, 0.95);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      attacker.rotation = bowRad * (1 - (tMs - 2200) / 400);
      drawWings(0, 0, 1, 1);

      emitOrderedImpact(ctx, state, tMs, 2220, {
        flashAlpha: 0.44,
        flashColor: 0xfef9c3,
        hitStopMs: 80,
        shakeUnits: 0.04,
        shakeDurationMs: 200,
        sparkColors: [0xffffff, 0xfef08a, 0x93c5fd],
        glowColor: 0xfef08a,
      });

      if (g) {
        const ringP = clamp((tMs - 2200) / 380, 0, 1);
        g.circle(0, 0, lerp(0, 1.0, cubicOut(ringP)) * sq).stroke({
          width: Math.max(2.5, 0.07 * sq * (1 - ringP)),
          color: 0xfef08a,
          alpha: 1 - ringP,
        });
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      const reactP = (slowT - 2600) / 1200;
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      attacker.rotation = 0;
      emitOrderedImpact(ctx, state, tMs, 2220);

      if (victim) {
        const floatY = -2.5 * cubicInOut(reactP);
        victim.x = 0;
        victim.y = floatY;
        victim.tint = 0xfbbf24;
        victim.alpha = clamp(1 - Math.pow(reactP, 2.2), 0, 1);
        victim.visible = victim.alpha > 0.01 && reactP < 0.96;
        drawShrinkingShadow(ctx, 0, 0.1, -floatY, 0.25);
        drawWings(0, floatY, 1, victim.alpha);
      }

      once(state, 'feathers_12', tMs, 2700, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: -0.6,
          count: 12,
          speedMin: 0.2,
          speedMax: 0.75,
          angleMin: 0,
          angleMax: Math.PI * 2,
          gravity: 0.65,
          drag: 0.97,
          sizeMin: 0.045,
          sizeMax: 0.085,
          lifeMin: 0.85,
          lifeMax: 1.2,
          colors: [0xffffff, 0xfef08a, 0x93c5fd],
          shape: 'diamond',
        });
      });
      once(state, 'asc_shards', tMs, 3450, () => {
        if (victim) emitMaterialVictimShards(ctx, 0, -1.6, victim.color);
      });
    } else {
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: one resting feather on V's square
    const afterA = getAftermathAlpha(tMs, 2900);
    if (ground && afterA > 0) {
      ground
        .ellipse(0.06 * sq, 0.08 * sq, 0.16 * sq, 0.04 * sq)
        .fill({ color: 0xfef9c3, alpha: afterA * 0.85 })
        .stroke({ width: 1.5, color: 0xfde047, alpha: afterA * 0.7 });
    }
  },
});

