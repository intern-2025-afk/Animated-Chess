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
  mapReactionSlowMo,
  once,
  settleWalkToD,
} from './helpers.ts';

/**
 * Q1. Magic Burst (`magic-burst`)
 * Section 12/13/14: 8% squash+gather, orbiting glyphs, two-colour bloom,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, glitter drift aftermath.
 */
export const magicBurstAnimation = createTimelineAnimation({
  id: 'magic-burst',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_chg', tMs, 0, () =>
      ctx.emitSound('charge_magic', 0, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_whoosh', tMs, 1000, () => ctx.emitSound('whoosh', 1000, { layers: ['cue'] }));
    once(state, 's_burst', tMs, 2900, () =>
      ctx.emitSound('burst', 2900, { layers: ['sharp_hit', 'low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const orbChargePos = { x: A.x, y: A.y - 0.55 };

    const drawOrb = (x: number, y: number, r: number, alpha: number) => {
      if (!g || r <= 0.01 || alpha <= 0.01) return;
      g.circle(x * sq, y * sq, r * 1.45 * sq).fill({ color: 0xe879f9, alpha: alpha * 0.35 });
      g.circle(x * sq, y * sq, r * sq).fill({ color: 0xd946ef, alpha: alpha * 0.85 });
      g.circle(x * sq, y * sq, r * 0.5 * sq).fill({ color: 0xfde047, alpha });

      // Section 14: Orbiting diamond glyphs + two-colour bloom
      for (let i = 0; i < 4; i += 1) {
        const ang = tMs * 0.008 + (i * Math.PI) / 2;
        const gx = (x + Math.cos(ang) * (r + 0.14)) * sq;
        const gy = (y + Math.sin(ang) * (r + 0.14)) * sq;
        const gr = 0.045 * sq;
        g.poly([gx, gy - gr, gx + gr, gy, gx, gy + gr, gx - gr, gy]).fill({
          color: i % 2 === 0 ? 0xfde047 : 0x38bdf8,
          alpha: alpha * 0.9,
        });
      }
      if (ctx.detail.dynamicGlow) {
        ctx.glowLights.push(
          {
            x,
            y,
            radius: r * 2.5,
            color: 0xe879f9,
            alpha: alpha * 0.35,
            isLight: ctx.detail.dynamicLight,
          },
          {
            x,
            y,
            radius: r * 1.4,
            color: 0xfde047,
            alpha: alpha * 0.28,
            isLight: ctx.detail.dynamicLight,
          }
        );
      }
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y - 0.3 * p0;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.3 * p0);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y - 0.3, [0xe879f9, 0xfde047]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      drawOrb(orbChargePos.x, orbChargePos.y, 0.24 * p0, p0);

      once(state, 'motes_30', tMs, 120, () => {
        for (let i = 0; i < 30; i += 1) {
          const ang = (i / 30) * Math.PI * 2;
          const dist = 0.85 + ctx.rng() * 0.35;
          const sx = orbChargePos.x + Math.cos(ang) * dist;
          const sy = orbChargePos.y + Math.sin(ang) * dist;
          const sp = dist / 0.78;
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: sx,
            y: sy,
            count: 1,
            speedMin: sp,
            speedMax: sp,
            angleMin: Math.atan2(orbChargePos.y - sy, orbChargePos.x - sx),
            angleMax: Math.atan2(orbChargePos.y - sy, orbChargePos.x - sx),
            sizeMin: 0.03,
            sizeMax: 0.055,
            lifeMin: 0.7,
            lifeMax: 0.8,
            drag: 0.99,
            colors: [0xe879f9, 0xf472b6, 0xfde047],
            shape: 'diamond',
          });
        }
      });
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y - 0.3;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.3);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      const base = lerpPoint(orbChargePos, { x: 0, y: 0 }, p1);
      const sOff = Math.sin(p1 * Math.PI * 2) * 0.45;
      const orbPos = { x: base.x + p.x * sOff, y: base.y + p.y * sOff };
      drawShrinkingShadow(ctx, orbPos.x, orbPos.y, 0.45, 0.3);
      drawOrb(orbPos.x, orbPos.y, 0.26, 1);

      const trailIdx = Math.floor((tMs - 1000) / 70);
      once(state, `otrail_${trailIdx}`, tMs, 1000 + trailIdx * 70, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: orbPos.x,
          y: orbPos.y,
          count: 3,
          speedMin: 0.1,
          speedMax: 0.4,
          sizeMin: 0.03,
          sizeMax: 0.06,
          lifeMin: 0.3,
          lifeMax: 0.55,
          colors: [0xe879f9, 0xf472b6],
          shape: 'diamond',
        });
      });
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y - 0.3;
      attacker.scaleY = breathY;
      const p2 = (tMs - 2200) / 400;
      if (p2 < 0.3) {
        drawOrb(0, 0, lerp(0.26, 0.04, p2 / 0.3), 1 - p2 / 0.3);
      }
      if (victim) {
        const swell = lerp(1, 1.3, cubicOut(Math.min(1, p2 * 2))) + Math.sin(p2 * Math.PI * 6) * 0.12;
        victim.scaleX = swell;
        victim.scaleY = swell;
        victim.tint = 0xf5d0fe;
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y - 0.3;
      attacker.scaleY = breathY;

      if (slowT < 2900) {
        if (victim) {
          const prePulse = 1.3 + Math.sin(((slowT - 2600) / 300) * Math.PI * 4) * 0.14;
          victim.scaleX = prePulse;
          victim.scaleY = prePulse;
          victim.tint = 0xf472b6;
        }
      } else {
        if (victim) {
          victim.alpha = 0;
          victim.visible = false;
        }
        emitOrderedImpact(ctx, state, tMs, 2900, {
          flashAlpha: 0.5,
          flashColor: 0xf5d0fe,
          hitStopMs: 80,
          shakeUnits: 0.1,
          shakeDurationMs: 300,
          sparkColors: [0xe879f9, 0xf472b6, 0xfde047],
          glowColor: 0xe879f9,
        });
        once(state, 'star_burst_80', tMs, 2900, () => {
          for (let wave = 0; wave < 2; wave += 1) {
            ctx.particles.emitBurst({
              quality: ctx.quality,
              rng: ctx.rng,
              x: 0,
              y: 0,
              count: ctx.quality === 'high' ? 35 : ctx.quality === 'medium' ? 20 : 8,
              speedMin: wave === 0 ? 1.0 : 1.8,
              speedMax: wave === 0 ? 2.6 : 4.0,
              sizeMin: 0.04,
              sizeMax: 0.095,
              lifeMin: 0.45,
              lifeMax: 0.85,
              colors: [0xe879f9, 0xf472b6, 0xfde047],
              shape: 'diamond',
            });
          }
          if (victim) emitMaterialVictimShards(ctx, 0, 0, victim.color);
        });

        if (g) {
          const ringP = clamp((slowT - 2900) / 650, 0, 1);
          g.circle(0, 0, lerp(0.1, 1.5, cubicOut(ringP)) * sq).stroke({
            width: Math.max(3, 0.08 * sq * (1 - ringP)),
            color: 0xf472b6,
            alpha: 1 - ringP,
          });
        }
      }
    } else {
      settleWalkToD(ctx, tMs, { x: A.x, y: A.y - 0.3 });
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: glittering cyan/gold/magenta specks drifting over V
    const afterA = getAftermathAlpha(tMs, 2950);
    if (ground && afterA > 0) {
      for (let i = 0; i < 6; i += 1) {
        const ax = Math.cos(i * 1.1) * (0.18 + (i % 3) * 0.12) * sq;
        const ay = Math.sin(i * 1.5 + tMs * 0.002) * 0.25 * sq;
        ground.circle(ax, ay, 0.03 * sq).fill({
          color: i % 2 === 0 ? 0xfde047 : 0xe879f9,
          alpha: afterA * 0.78,
        });
      }
    }
  },
});

/**
 * Q2. Freeze and Shatter (`freeze-and-shatter`)
 * Section 12/13/14: 8% squash+gather, refracting ice, cold mist, sliding shards,
 * ordered impact, 0.5x->7/6x slow-mo, material shards, frost patch aftermath.
 */
export const freezeShatterAnimation = createTimelineAnimation({
  id: 'freeze-and-shatter',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_frost', tMs, 300, () =>
      ctx.emitSound('frost', 300, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_ice', tMs, 2200, () =>
      ctx.emitSound('ice_form', 2200, { layers: ['low_thump'] })
    );
    once(state, 's_crack1', tMs, 2800, () =>
      ctx.emitSound('ice_crack', 2800, { layers: ['sharp_hit'] })
    );
    once(state, 's_crack2', tMs, 3050, () =>
      ctx.emitSound('ice_crack', 3050, { layers: ['sharp_hit'] })
    );
    once(state, 's_shatter', tMs, 3300, () =>
      ctx.emitSound('shatter', 3300, { layers: ['sharp_hit', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const drawIceTrail = (progress: number, alpha: number) => {
      if (!g || progress <= 0.01 || alpha <= 0.01) return;
      const end = lerpPoint(A, { x: 0, y: 0 }, progress);
      g.moveTo(A.x * sq, A.y * sq).lineTo(end.x * sq, end.y * sq).stroke({
        width: Math.max(4, 0.1 * sq),
        color: 0x67e8f9,
        alpha: alpha * 0.72,
        cap: 'round',
      });
      // Section 14: Cold mist clouds hugging ice trail
      if (ctx.quality !== 'low') {
        ctx.sheetEffects.push({
          sheet: 'fx-smoke',
          x: end.x * 0.5,
          y: end.y * 0.5,
          scale: 1.1,
          progress: (tMs % 1200) / 1200,
          alpha: alpha * 0.35,
        });
      }
      const count = 5;
      for (let i = 1; i <= count; i += 1) {
        const frac = i / (count + 1);
        if (progress < frac) break;
        const pt = lerpPoint(A, { x: 0, y: 0 }, frac);
        const side = i % 2 === 0 ? 1 : -1;
        g.poly([
          pt.x * sq, pt.y * sq,
          (pt.x + p.x * side * 0.18) * sq, (pt.y + p.y * side * 0.18 - 0.18) * sq,
          (pt.x + p.x * side * 0.05) * sq, (pt.y + p.y * side * 0.05) * sq,
        ]).fill({ color: 0xe0f2fe, alpha: alpha * 0.9 });
      }
    };

    const drawIceBlock = (scale: number, crackStage: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const w = 0.86 * scale * sq;
      const h = 0.94 * scale * sq;
      g.poly([
        -w * 0.45, -h * 0.5,
        w * 0.45, -h * 0.5,
        w * 0.5, h * 0.45,
        -w * 0.5, h * 0.45,
      ])
        .fill({ color: 0x67e8f9, alpha: alpha * 0.42 })
        .stroke({ width: 3, color: 0xe0f2fe, alpha: alpha * 0.95 });

      // Section 14: Refracting prismatic ice facets
      g.poly([
        -w * 0.36, -h * 0.42,
        w * 0.12, -h * 0.42,
        -w * 0.12, h * 0.25,
        -w * 0.42, h * 0.05,
      ]).fill({ color: 0xffffff, alpha: alpha * 0.26 });

      if (crackStage >= 1) {
        g.moveTo(-w * 0.35, -h * 0.42)
          .lineTo(0, -0.05 * sq)
          .lineTo(w * 0.25, h * 0.18)
          .stroke({ width: 2.5, color: 0xffffff, alpha });
      }
      if (crackStage >= 2) {
        g.moveTo(w * 0.34, -h * 0.35)
          .lineTo(-0.04 * sq, 0.04 * sq)
          .lineTo(-w * 0.3, h * 0.35)
          .stroke({ width: 2.5, color: 0xffffff, alpha });
      }
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y - 0.1 * p0;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.1 * p0);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0x67e8f9, 0xe0f2fe]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      ctx.setBoardDim(0.2 * p0, 0x38bdf8);
      if (g) {
        g.circle(A.x * sq, A.y * sq, 0.6 * sq * p0).fill({
          color: 0x67e8f9,
          alpha: 0.22 * p0,
        });
      }
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y - 0.1;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.1);
      ctx.setBoardDim(0.2, 0x38bdf8);
      drawIceTrail(p1, 1);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y - 0.1;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.2, 0x38bdf8);
      drawIceTrail(1, 0.8);
      const encP = expoOut((tMs - 2200) / 300);
      drawIceBlock(lerp(0.3, 1.0, encP), 0, encP);
      if (victim) victim.tint = 0xa5f3fc;
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y - 0.1;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.2, 0x38bdf8);
      drawIceTrail(1, Math.max(0, 0.8 - (slowT - 2600) / 600));

      if (slowT < 3300) {
        const crackStage = slowT >= 3050 ? 2 : slowT >= 2800 ? 1 : 0;
        drawIceBlock(1.0, crackStage, 1);
        if (victim) victim.tint = 0xa5f3fc;
      } else {
        if (victim) {
          victim.alpha = 0;
          victim.visible = false;
        }
        emitOrderedImpact(ctx, state, tMs, 3300, {
          flashAlpha: 0.45,
          flashColor: 0xe0f2fe,
          hitStopMs: 80,
          shakeUnits: 0.08,
          shakeDurationMs: 260,
          sparkColors: [0x67e8f9, 0xe0f2fe, 0xffffff],
          glowColor: 0x38bdf8,
        });
        once(state, 'shatter_45', tMs, 3300, () => {
          // Section 14: sliding ice shards gliding outward + material shards
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: 0,
            y: 0,
            count: ctx.quality === 'high' ? 20 : 10,
            speedMin: 1.2,
            speedMax: 3.1,
            gravity: 0.35,
            drag: 0.985,
            sizeMin: 0.04,
            sizeMax: 0.095,
            lifeMin: 0.45,
            lifeMax: 0.75,
            colors: [0x67e8f9, 0xe0f2fe, 0xffffff],
            shape: 'shard',
          });
          if (victim) emitMaterialVictimShards(ctx, 0, 0, victim.color);
        });
      }
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      ctx.setBoardDim(0.2 * (1 - p4), 0x38bdf8);
      settleWalkToD(ctx, tMs, { x: A.x, y: A.y - 0.1 });
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: crystalline frost patch on ground
    const afterA = getAftermathAlpha(tMs, 2400);
    if (ground && afterA > 0) {
      ground
        .ellipse(0, 0.05 * sq, 0.52 * sq, 0.38 * sq)
        .fill({ color: 0xbae6fd, alpha: afterA * 0.45 })
        .stroke({ width: 2, color: 0xffffff, alpha: afterA * 0.65 });
    }
  },
});

/**
 * Q3. Black Hole Vortex (`black-hole-vortex`)
 * Section 12/13/14: 8% squash+gather, lens distortion (High), accretion streaks,
 * ordered impact, 0.5x->7/6x slow-mo, material shards, brief ripple aftermath.
 */
export const blackHoleVortexAnimation = createTimelineAnimation({
  id: 'black-hole-vortex',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_drone', tMs, 0, () =>
      ctx.emitSound('drone_low', 0, { durationMs: 3600, panOffsetX: A.x * 0.12, layers: ['low_thump'] })
    );
    once(state, 's_suck', tMs, 2600, () =>
      ctx.emitSound('suck', 2600, { layers: ['cue'] })
    );
    once(state, 's_thump', tMs, 3600, () =>
      ctx.emitSound('thump', 3600, { layers: ['sharp_hit', 'low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const holeCenter = { x: 0, y: -0.35 };

    const drawBlackHole = (diamUnits: number, spinRad: number, alpha: number) => {
      if (!g || diamUnits <= 0.02 || alpha <= 0.01) return;
      const hx = holeCenter.x * sq;
      const hy = holeCenter.y * sq;
      const r = (diamUnits / 2) * sq;
      g.circle(hx, hy, r * 1.25).stroke({
        width: Math.max(4, 0.11 * sq),
        color: 0x8b5cf6,
        alpha: alpha * 0.72,
      });
      // Section 14: glowing accretion streaks + High lens distortion
      for (let i = 0; i < 3; i += 1) {
        const a = spinRad + i * ((Math.PI * 2) / 3);
        g.arc(hx, hy, r * (1.02 + i * 0.12), a, a + Math.PI * 0.9).stroke({
          width: Math.max(2.5, 0.05 * sq),
          color: i % 2 === 0 ? 0x38bdf8 : 0xe879f9,
          alpha: alpha * 0.85,
          cap: 'round',
        });
      }
      g.circle(hx, hy, r * 0.85).fill({ color: 0x040509, alpha });

      if (ctx.detail.distortion) {
        ctx.distortions.push({
          x: holeCenter.x,
          y: holeCenter.y,
          radius: diamUnits * 0.88,
          progress: (tMs % 900) / 900,
          alpha: alpha * 0.7,
        });
      }
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0x8b5cf6, 0x38bdf8]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      ctx.setBoardDim(0.55 * p0);
      if (g) {
        g.circle(A.x * sq, (A.y - 0.25) * sq, 0.26 * sq * p0).fill({
          color: 0xa855f7,
          alpha: 0.68 * p0,
        });
      }
    } else if (tMs < 2200) {
      const p1 = cubicOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      ctx.setBoardDim(0.55);
      drawBlackHole(1.2 * p1, tMs * 0.008, p1);
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.55);
      drawBlackHole(1.2, tMs * 0.01, 1);

      once(state, 'spiral_60', tMs, 2220, () => {
        for (let i = 0; i < 60; i += 1) {
          const ang = (i / 60) * Math.PI * 2 + ctx.rng() * 0.25;
          const dist = 0.8 + ctx.rng() * 0.5;
          const sx = holeCenter.x + Math.cos(ang) * dist;
          const sy = holeCenter.y + Math.sin(ang) * dist;
          const toCenter = Math.atan2(holeCenter.y - sy, holeCenter.x - sx) + 0.45;
          const sp = dist / 0.55;
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: sx,
            y: sy,
            count: 1,
            speedMin: sp,
            speedMax: sp,
            angleMin: toCenter,
            angleMax: toCenter,
            sizeMin: 0.028,
            sizeMax: 0.055,
            lifeMin: 0.45,
            lifeMax: 0.7,
            drag: 0.98,
            colors: [0x8b5cf6, 0x38bdf8, 0xffffff],
            shape: 'dot',
          });
        }
      });

      if (victim) {
        const stretchP = (tMs - 2200) / 400;
        victim.scaleY = lerp(1, 1.25, stretchP);
        victim.scaleX = lerp(1, 0.78, stretchP);
        victim.y = lerp(0, -0.08, stretchP);
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.55);

      if (slowT < 3600) {
        const holeDiam = slowT > 3400 ? lerp(1.2, 0.12, cubicIn((slowT - 3400) / 200)) : 1.2;
        drawBlackHole(holeDiam, tMs * 0.014, 1);
      } else {
        const ringP = clamp((slowT - 3600) / 200, 0, 1);
        g?.circle(holeCenter.x * sq, holeCenter.y * sq, lerp(0.1, 1.4, ringP) * sq).stroke({
          width: Math.max(3, 0.09 * sq * (1 - ringP)),
          color: 0xa855f7,
          alpha: 1 - ringP,
        });
      }

      emitOrderedImpact(ctx, state, tMs, 3600, {
        flashAlpha: 0.35,
        flashColor: 0xe9d5ff,
        hitStopMs: 80,
        shakeUnits: 0.1,
        shakeDurationMs: 280,
        sparkColors: [0xa855f7, 0x38bdf8, 0xffffff],
        glowColor: 0x8b5cf6,
      });

      if (victim) {
        const spP = clamp((slowT - 2600) / 800, 0, 1);
        const r = (1 - spP) * 0.25;
        const ang = spP * Math.PI * 6;
        victim.x = lerp(0, holeCenter.x, spP) + Math.cos(ang) * r;
        victim.y = lerp(-0.08, holeCenter.y, spP) + Math.sin(ang) * r;
        victim.rotation = ang;
        victim.scaleX = Math.max(0, (1 - spP) * 0.65);
        victim.scaleY = Math.max(0, (1 - spP) * 1.35);
        victim.alpha = 1 - Math.pow(spP, 2);
        victim.visible = spP < 0.98;
        once(state, 'bh_shards', tMs, 3550, () => {
          if (victim) emitMaterialVictimShards(ctx, holeCenter.x, holeCenter.y, victim.color);
        });
      }
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      ctx.setBoardDim(0.55 * (1 - p4));
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: brief concentric ripple fading 3800-4500ms
    const afterA = getAftermathAlpha(tMs, 3600);
    if (ground && afterA > 0) {
      ground.circle(0, 0, (0.35 + (1 - afterA) * 0.2) * sq).stroke({
        width: 2.5,
        color: 0xa855f7,
        alpha: afterA * 0.65,
      });
    }
  },
});

/**
 * Q4. Meteor Strike (`meteor-strike`)
 * Section 12/13/14: 8% squash+gather, fx-smoke tail, fx-fire fireball sheet, falling ash,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, glowing crater aftermath.
 */
export const meteorStrikeAnimation = createTimelineAnimation({
  id: 'meteor-strike',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_whistle', tMs, 1000, () =>
      ctx.emitSound('fall_whistle', 1000, { panOffsetX: -0.4, layers: ['cue'] })
    );
    once(state, 's_expbig', tMs, 2200, () =>
      ctx.emitSound('explosion_big', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_crackle', tMs, 2600, () =>
      ctx.emitSound('fire_crackle', 2600, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xf97316, 0xfef08a]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      if (ground) {
        const pulse = 0.48 + Math.sin(tMs * 0.015) * 0.1;
        ground.circle(0, 0, pulse * sq).stroke({
          width: Math.max(3, 0.055 * sq),
          color: 0xef4444,
          alpha: p0 * 0.9,
        });
        ground.circle(0, 0, pulse * 0.55 * sq).stroke({
          width: 2,
          color: 0xfca5a5,
          alpha: p0 * 0.8,
        });
      }
    } else if (tMs < 2200) {
      const p1 = cubicIn((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      ground?.circle(0, 0, 0.5 * sq).stroke({
        width: Math.max(3, 0.055 * sq),
        color: 0xef4444,
        alpha: 0.85,
      });

      const mPos = lerpPoint({ x: -4.2, y: -4.8 }, { x: 0, y: 0 }, p1);
      // Growing target shadow as meteor descends
      drawShrinkingShadow(ctx, 0, 0, (1 - p1) * 3.0, 0.45 * p1);
      // Section 14: billowing smoke tail behind descending meteor
      ctx.sheetEffects.push({
        sheet: 'fx-smoke',
        x: mPos.x - 0.35,
        y: mPos.y - 0.4,
        scale: 1.3,
        progress: p1,
        alpha: 0.65,
      });
      if (g) {
        const r = 0.45 * sq;
        g.moveTo((mPos.x - 1.3) * sq, (mPos.y - 1.5) * sq)
          .lineTo(mPos.x * sq, mPos.y * sq)
          .stroke({ width: Math.max(10, 0.65 * sq), color: 0xf97316, alpha: 0.45, cap: 'round' });
        g.circle(mPos.x * sq, mPos.y * sq, r * 1.25).fill({ color: 0xf97316, alpha: 0.65 });
        g.circle(mPos.x * sq, mPos.y * sq, r).fill({ color: 0x451a03, alpha: 0.96 });
        g.circle(mPos.x * sq, mPos.y * sq, r * 0.55).fill({ color: 0xfef08a, alpha: 0.9 });
      }
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;

      emitOrderedImpact(ctx, state, tMs, 2210, {
        flashAlpha: 0.6,
        flashColor: 0xfef08a,
        hitStopMs: 80,
        shakeUnits: 0.2,
        shakeDurationMs: 380,
        sparkColors: [0xf97316, 0xfef08a, 0xef4444],
        glowColor: 0xf97316,
      });

      // Section 14: Fireball sprite sheet burst at ground zero
      const expP = cubicOut((tMs - 2200) / 380);
      ctx.sheetEffects.push({
        sheet: 'fx-fire',
        x: 0,
        y: -0.08,
        scale: 1.9,
        progress: (tMs - 2200) / 900,
        alpha: 1,
      });

      if (g) {
        const r = lerp(0.45, 1.5, expP) * sq;
        g.circle(0, 0, r).fill({ color: 0xf97316, alpha: 0.78 * (1 - expP * 0.35) });
        g.circle(0, 0, r * 0.62).fill({ color: 0xfef08a, alpha: 0.92 * (1 - expP * 0.4) });
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      emitOrderedImpact(ctx, state, tMs, 2210);

      if (tMs <= 3100) {
        ctx.sheetEffects.push({
          sheet: 'fx-fire',
          x: 0,
          y: -0.08,
          scale: 1.9,
          progress: (tMs - 2200) / 900,
          alpha: 1 - (tMs - 2600) / 500,
        });
      }

      if (slowT < 2850 && g) {
        const fbAlpha = 1 - (slowT - 2600) / 250;
        g.circle(0, 0, 1.5 * sq).fill({ color: 0xf97316, alpha: fbAlpha * 0.55 });
      }

      if (victim) {
        victim.visible = slowT < 2700;
        victim.alpha = slowT < 2700 ? 1 - (slowT - 2600) / 100 : 0;
      }

      once(state, 'embers_60', tMs, 2650, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0,
          count: ctx.quality === 'high' ? 40 : ctx.quality === 'medium' ? 24 : 10,
          speedMin: 0.6,
          speedMax: 2.3,
          angleMin: -Math.PI * 0.85,
          angleMax: -Math.PI * 0.15,
          gravity: -0.7,
          sizeMin: 0.035,
          sizeMax: 0.075,
          lifeMin: 0.65,
          lifeMax: 1.15,
          colors: [0xf97316, 0xfef08a, 0xef4444],
          shape: 'spark',
        });
        // Section 14: Falling ash drifting slowly downward
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: -0.8,
          count: ctx.quality === 'high' ? 16 : 8,
          speedMin: 0.2,
          speedMax: 0.6,
          gravity: 0.45,
          colors: [0x57534e, 0xa8a29e],
          shape: 'dot',
        });
        if (victim) emitMaterialVictimShards(ctx, 0, 0, victim.color);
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

    // Section 14 Aftermath: glowing crater fading 3800-4500ms
    const afterA = getAftermathAlpha(tMs, 2600);
    if (ground && afterA > 0) {
      ground.circle(0, 0, 0.72 * sq).fill({ color: 0x1c1917, alpha: afterA * 0.82 });
      ground.circle(0, 0, 0.72 * sq).stroke({ width: 3, color: 0xf97316, alpha: afterA * 0.65 });
      ground.circle(0, 0, 0.32 * sq).fill({ color: 0xea580c, alpha: afterA * 0.32 });
    }
  },
});

