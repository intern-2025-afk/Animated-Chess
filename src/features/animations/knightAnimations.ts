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
  spawnMotionAfterimages,
} from './helpers.ts';

/**
 * N1. Cavalry Charge (`cavalry-charge`)
 * Section 12/13/14: 8% squash+gather, mane sway, hoof clods, speed lines, LOD afterimages,
 * ordered impact + hit-stop, 0.5x->7/6x slow-mo, material shards (48/24/8), hoof prints aftermath.
 */
export const cavalryChargeAnimation = createTimelineAnimation({
  id: 'cavalry-charge',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_neigh', tMs, 100, () =>
      ctx.emitSound('neigh', 100, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_gallop', tMs, 1000, () => ctx.emitSound('gallop', 1000, { layers: ['cue'] }));
    once(state, 's_clash', tMs, 2200, () =>
      ctx.emitSound('clash', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_shatter', tMs, 3300, () =>
      ctx.emitSound('shatter', 3300, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const rearSign = d.x < -0.05 ? 1 : -1;
    const rearRad = rearSign * ((20 * Math.PI) / 180);
    const windupPos = { x: -1.5 * d.x, y: -1.5 * d.y };
    const passPos = { x: 0.8 * d.x, y: 0.8 * d.y };
    const attackAngle = Math.atan2(d.y, d.x);

    let lanceExtend = 0;
    let lanceAlpha = 0;

    const drawManeSway = (kx: number, ky: number, swayAmp: number, alpha: number) => {
      if (!g || alpha <= 0.02) return;
      for (let i = 0; i < 3; i += 1) {
        const wy = Math.sin(tMs * 0.02 + i * 1.4) * swayAmp;
        g.moveTo((kx - d.x * 0.12) * sq, (ky - 0.18 + i * 0.08) * sq)
          .quadraticCurveTo(
            (kx - d.x * 0.34 + p.x * wy) * sq,
            (ky - 0.16 + i * 0.07 + p.y * wy) * sq,
            (kx - d.x * 0.52) * sq,
            (ky - 0.08 + i * 0.08) * sq
          )
          .stroke({
            width: Math.max(2, 0.036 * sq),
            color: i === 1 ? 0xfef08a : 0xfde68a,
            alpha: alpha * 0.75,
            cap: 'round',
          });
      }
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.rotation = rearRad * Math.sin(p0 * Math.PI * 0.65);
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfef08a, 0xd6d3d1]);
      drawShrinkingShadow(ctx, A.x, A.y, 0.04);
      drawManeSway(attacker.x, attacker.y, 0.08, p0);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);

      once(state, 'rear_dust', tMs, 240, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: A.x,
          y: A.y + 0.3,
          count: 14,
          speedMin: 0.3,
          speedMax: 1.1,
          angleMin: Math.PI * 0.85,
          angleMax: Math.PI * 2.15,
          sizeMin: 0.04,
          sizeMax: 0.09,
          lifeMin: 0.35,
          lifeMax: 0.65,
          colors: [0xd6d3d1, 0xa8a29e],
          shape: 'dot',
        });
      });
    } else if (tMs < 2200) {
      const t1 = (tMs - 1000) / 1200;
      const accelP = t1 < 0.5 ? lerp(0, 0.45, cubicOut(t1 / 0.5)) : lerp(0.45, 1, cubicIn((t1 - 0.5) / 0.5));
      const basePos = lerpPoint(A, windupPos, accelP);
      const hopOffset = Math.abs(Math.sin(t1 * Math.PI * 3)) * 0.3;
      attacker.x = basePos.x;
      attacker.y = basePos.y - hopOffset;
      attacker.rotation = rearSign * 0.08 * Math.cos(t1 * Math.PI * 6);
      attacker.scaleX = 1.1; // 10% travel stretch
      attacker.scaleY = 0.94;
      drawShrinkingShadow(ctx, basePos.x, basePos.y, hopOffset);
      spawnMotionAfterimages(ctx, attacker, A, windupPos, accelP, 0xfef08a);
      drawManeSway(attacker.x, attacker.y, 0.14, 1);

      lanceExtend = cubicOut(Math.min(1, t1 * 1.4));
      lanceAlpha = lanceExtend;

      // Speed lines during sprint
      if (g && t1 > 0.4) {
        for (let i = -1; i <= 1; i += 1) {
          const sx = (attacker.x + p.x * i * 0.25) * sq;
          const sy = (attacker.y + p.y * i * 0.25) * sq;
          g.moveTo(sx, sy)
            .lineTo(sx - d.x * 0.6 * sq, sy - d.y * 0.6 * sq)
            .stroke({ width: 2, color: 0xf8fafc, alpha: 0.48 * t1, cap: 'round' });
        }
      }

      // Dust + hoof turf clods behind hooves
      const stepIdx = Math.floor((tMs - 1000) / 150);
      once(state, `dust_${stepIdx}`, tMs, 1000 + stepIdx * 150, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: basePos.x - d.x * 0.25,
          y: basePos.y + 0.28,
          count: 5,
          speedMin: 0.25,
          speedMax: 0.8,
          sizeMin: 0.035,
          sizeMax: 0.075,
          lifeMin: 0.25,
          lifeMax: 0.45,
          colors: [0xd6d3d1, 0xfef08a],
          shape: 'dot',
        });
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: basePos.x - d.x * 0.2,
          y: basePos.y + 0.3,
          count: ctx.quality === 'high' ? 4 : 2,
          speedMin: 0.4,
          speedMax: 1.2,
          gravity: 1.6,
          sizeMin: 0.035,
          sizeMax: 0.06,
          lifeMin: 0.35,
          lifeMax: 0.55,
          colors: [0x78350f, 0x92400e],
          shape: 'fragment',
        });
      });
    } else if (tMs < 2600) {
      const chargeP = expoOut((tMs - 2200) / 300);
      const pos = lerpPoint(windupPos, passPos, chargeP);
      attacker.x = pos.x;
      attacker.y = pos.y;
      attacker.rotation = -rearSign * 0.14 * (1 - chargeP);
      attacker.scaleX = 1.1;
      attacker.scaleY = 0.94;
      drawShrinkingShadow(ctx, pos.x, pos.y, 0.1);
      spawnMotionAfterimages(ctx, attacker, windupPos, passPos, chargeP, 0xfef08a);
      drawManeSway(pos.x, pos.y, 0.18, 1);
      lanceExtend = 1;
      lanceAlpha = 1;

      if (g) {
        for (let i = -1; i <= 1; i += 1) {
          const sx = (pos.x + p.x * i * 0.28) * sq;
          const sy = (pos.y + p.y * i * 0.28) * sq;
          g.moveTo(sx, sy)
            .lineTo(sx - d.x * 0.85 * sq, sy - d.y * 0.85 * sq)
            .stroke({ width: 2.5, color: 0xffffff, alpha: (1 - chargeP) * 0.65, cap: 'round' });
        }
      }

      emitOrderedImpact(ctx, state, tMs, 2260, {
        flashAlpha: 0.55,
        flashColor: 0xffffff,
        hitStopMs: 80,
        shakeUnits: 0.1,
        shakeDurationMs: 300,
        sparkColors: [0xfef08a, 0xfb923c, 0xffffff],
        glowColor: 0xfef08a,
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = passPos.x;
      attacker.y = passPos.y;
      attacker.rotation = 0;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, passPos.x, passPos.y, 0.02);
      lanceExtend = 1;
      lanceAlpha = Math.max(0, 1 - (slowT - 2600) / 400);
      emitOrderedImpact(ctx, state, tMs, 2260);

      if (victim) {
        const flyT = clamp((slowT - 2600) / 700, 0, 1);
        const arc = Math.sin(flyT * Math.PI) * 1.5;
        victim.x = 0;
        victim.y = -arc;
        victim.rotation = flyT * Math.PI * 3;
        victim.alpha = slowT < 3300 ? 1 : 0;
        victim.visible = slowT < 3300;
        drawShrinkingShadow(ctx, 0, 0.1, arc, 0.3);

        once(state, 'shatter_50', tMs, 3300, () => {
          ctx.addShake(0.06, 220);
          emitMaterialVictimShards(ctx, 0, 0, victim.color);
        });
      }
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      const trotHop = Math.abs(Math.sin(p4 * Math.PI * 2)) * 0.14;
      const toD = lerpPoint(passPos, ctx.D, p4);
      attacker.x = toD.x;
      attacker.y = toD.y - trotHop;
      attacker.scaleX = p4 < 0.15 ? lerp(1, -1, p4 / 0.15) : p4 > 0.85 ? lerp(-1, 1, (p4 - 0.85) / 0.15) : -1;
      attacker.scaleY = breathY;
      attacker.rotation = 0;
      drawShrinkingShadow(ctx, toD.x, toD.y, trotHop);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: hoof prints trailing across charge line
    const afterA = getAftermathAlpha(tMs, 2320);
    if (ground && afterA > 0) {
      for (let i = -2; i <= 2; i += 1) {
        const hx = (d.x * i * 0.28 + p.x * (i % 2 === 0 ? 0.1 : -0.1)) * sq;
        const hy = (d.y * i * 0.28 + p.y * (i % 2 === 0 ? 0.1 : -0.1) + 0.15) * sq;
        ground.arc(hx, hy, 0.055 * sq, attackAngle - 1.1, attackAngle + 1.1).stroke({
          width: 2.5,
          color: 0x3e2723,
          alpha: afterA * 0.65,
          cap: 'round',
        });
      }
    }

    if (g && lanceAlpha > 0.01) {
      const len = (0.35 + 1.05 * lanceExtend) * sq;
      const sx = (attacker.x + p.x * 0.18 - d.x * 0.25) * sq;
      const sy = (attacker.y + p.y * 0.18 - d.y * 0.25) * sq;
      const tipX = sx + Math.cos(attackAngle) * len;
      const tipY = sy + Math.sin(attackAngle) * len;
      g.moveTo(sx, sy)
        .lineTo(tipX, tipY)
        .stroke({ width: Math.max(4, 0.075 * sq), color: 0xd97706, alpha: lanceAlpha, cap: 'round' });
      g.poly([
        tipX + Math.cos(attackAngle) * 0.22 * sq,
        tipY + Math.sin(attackAngle) * 0.22 * sq,
        tipX - p.x * 0.1 * sq,
        tipY - p.y * 0.1 * sq,
        tipX + p.x * 0.1 * sq,
        tipY + p.y * 0.1 * sq,
      ]).fill({ color: 0xfef08a, alpha: lanceAlpha });
    }
  },
});

/**
 * N2. Horse Stomp (`horse-stomp`)
 * Section 12/13/14: 8% squash+gather, leap stretch+afterimages+shadow, flying board chips,
 * rolling dust cloud, ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, radial cracks aftermath.
 */
export const horseStompAnimation = createTimelineAnimation({
  id: 'horse-stomp',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, D, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_neigh', tMs, 200, () =>
      ctx.emitSound('neigh', 200, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_whoosh', tMs, 1100, () => ctx.emitSound('whoosh', 1100, { layers: ['cue'] }));
    once(state, 's_boom', tMs, 2200, () =>
      ctx.emitSound('boom', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_stomp', tMs, 3000, () =>
      ctx.emitSound('stomp', 3000, { layers: ['low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    let shadowR = 0;

    if (tMs < 1000) {
      const p0 = tMs / 1000;
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xd6d3d1, 0xa3e635]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 240);
      if (p0 < 0.6) {
        const c = cubicOut(p0 / 0.6);
        attacker.scaleY = lerp(1, 0.8, c) * sq0.scaleY;
        attacker.scaleX = lerp(1, 1.12, c);
      } else {
        const s = cubicOut((p0 - 0.6) / 0.4);
        attacker.scaleY = lerp(0.8, 1.18, s);
        attacker.scaleX = lerp(1.12, 0.92, s);
      }
    } else if (tMs < 2200) {
      const p1 = (tMs - 1000) / 1200;
      const moveP = cubicInOut(p1);
      const airPos = { x: lerp(A.x, 0, moveP), y: lerp(A.y, -2.5, moveP) - Math.sin(p1 * Math.PI) * 0.4 };
      attacker.x = airPos.x;
      attacker.y = airPos.y;
      const sc = lerp(1.1, 1.4, cubicOut(p1));
      attacker.scaleX = sc * 0.95;
      attacker.scaleY = sc * 1.1; // vertical leap stretch
      shadowR = lerp(0.15, 0.52, p1);
      spawnMotionAfterimages(ctx, attacker, A, { x: 0, y: -2.5 }, moveP, 0xd6d3d1);
    } else if (tMs < 2600) {
      const slamP = clamp((tMs - 2200) / 150, 0, 1);
      attacker.x = 0;
      attacker.y = lerp(-2.5, -0.15, cubicIn(slamP));
      const sc = lerp(1.4, 1.0, slamP);
      attacker.scaleX = sc * (slamP > 0.95 ? 1.14 : 1);
      attacker.scaleY = sc * (slamP > 0.95 ? 0.88 : 1);
      shadowR = lerp(0.52, 0.1, slamP);

      emitOrderedImpact(ctx, state, tMs, 2340, {
        flashAlpha: 0.48,
        flashColor: 0xfef9c3,
        hitStopMs: 80,
        shakeUnits: 0.15,
        shakeDurationMs: 360,
        sparkColors: [0xfef08a, 0xd6d3d1, 0xffffff],
        glowColor: 0xf59e0b,
      });

      once(state, 'slam_hit', tMs, 2340, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.15,
          count: 32,
          speedMin: 1.0,
          speedMax: 2.8,
          sizeMin: 0.045,
          sizeMax: 0.1,
          lifeMin: 0.35,
          lifeMax: 0.7,
          colors: [0xd6d3d1, 0xa3e635, 0xf8fafc],
          shape: 'dot',
        });
        // Section 14: flying board chips erupting on stomp
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.2,
          count: ctx.quality === 'high' ? 16 : 8,
          speedMin: 0.8,
          speedMax: 2.5,
          gravity: 1.8,
          angleMin: -Math.PI * 0.9,
          angleMax: -Math.PI * 0.1,
          colors: [0x92400e, 0xd6d3d1, 0x334155],
          textured: ctx.detail.shardMode !== 'flat',
          allowBounce: ctx.detail.debrisPhysics === 'bounce',
          floorY: 0.35,
          shape: 'fragment',
        });
      });

      if (victim && tMs >= 2340) {
        victim.scaleY = 0.08;
        victim.scaleX = 1.35;
        victim.y = 0.32;
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      emitOrderedImpact(ctx, state, tMs, 2340);
      const t3 = slowT - 2600;
      attacker.x = 0;
      if (t3 < 350) {
        const upP = cubicOut(t3 / 350);
        attacker.y = lerp(-0.15, -0.85, upP);
        attacker.scaleX = 1;
        attacker.scaleY = 1.06;
      } else if (t3 < 520) {
        const dnP = cubicIn((t3 - 350) / 170);
        attacker.y = lerp(-0.85, -0.1, dnP);
        attacker.scaleX = 1.12;
        attacker.scaleY = 0.9;
      } else {
        attacker.y = lerp(-0.1, 0, cubicOut((t3 - 520) / 300));
        attacker.scaleX = 1;
        attacker.scaleY = breathY;
      }

      once(state, 'second_stomp', tMs, 3000, () => {
        ctx.addShake(0.08, 220);
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.15,
          count: 16,
          speedMin: 0.7,
          speedMax: 2.0,
          colors: [0xd6d3d1, 0xa3e635],
          shape: 'dot',
        });
      });

      if (victim) {
        victim.scaleY = 0.08;
        victim.scaleX = 1.35;
        victim.y = 0.32;
        const fadeP = clamp((slowT - 3150) / 600, 0, 1);
        victim.alpha = 1 - fadeP;
        victim.visible = victim.alpha > 0.01;
        once(state, 'stomp_shards', tMs, 3350, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, 0.2, victim.color);
        });
      }
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      const hopArc = -Math.sin(p4 * Math.PI) * 0.45;
      attacker.x = lerp(0, D.x, p4);
      attacker.y = lerp(0, D.y, p4) + hopArc;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, lerp(0, D.y, p4), -hopArc);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14: Rolling dust cloud expanding radially after stomp
    if (g && tMs >= 2340 && tMs <= 3400) {
      const cp = (tMs - 2340) / 1060;
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2 + 0.3;
        const r = lerp(0.18, 0.95, cubicOut(cp)) * sq;
        g.circle(Math.cos(ang) * r, 0.22 * sq + Math.sin(ang) * r * 0.42, (0.14 + cp * 0.12) * sq).fill({
          color: 0xd6d3d1,
          alpha: (1 - cp) * 0.48,
        });
      }
    }

    if (g && shadowR > 0.02) {
      g.ellipse(0, 0.2 * sq, shadowR * sq, shadowR * 0.48 * sq).fill({
        color: 0x050811,
        alpha: 0.48,
      });
    }

    // Section 14 Aftermath: 6 radial cracks fading cleanly 3800-4500ms
    const cracksAlpha = getAftermathAlpha(tMs, 2340);
    if (ground && cracksAlpha > 0) {
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 + 0.2;
        const mx = Math.cos(a + 0.14) * 0.48 * sq;
        const my = Math.sin(a + 0.14) * 0.48 * sq;
        const ex = Math.cos(a) * 1.0 * sq;
        const ey = Math.sin(a) * 1.0 * sq;
        ground
          .moveTo(0, 0)
          .lineTo(mx, my)
          .lineTo(ex, ey)
          .stroke({ width: Math.max(2.5, 0.045 * sq), color: 0x1e293b, alpha: cracksAlpha * 0.9, cap: 'round' });
      }
    }
  },
});

/**
 * N3. Tornado Sweep (`tornado-sweep`)
 * Section 12/13/14: 8% squash+gather, twisting dust bands, orbiting pebbles,
 * ordered impact, 0.5x->7/6x slow-mo, material shards, spiral scuff aftermath.
 */
export const tornadoSweepAnimation = createTimelineAnimation({
  id: 'tornado-sweep',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_rise', tMs, 0, () =>
      ctx.emitSound('wind_rise', 0, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_loop', tMs, 1000, () =>
      ctx.emitSound('wind_loop', 1000, { durationMs: 2600, layers: ['cue', 'debris_tail'] })
    );
    once(state, 's_pop', tMs, 3600, () =>
      ctx.emitSound('pop', 3600, { layers: ['sharp_hit'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const drawFunnel = (cx: number, cy: number, scale: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const rings = ctx.quality === 'low' ? 6 : 8;
      for (let i = 0; i < rings; i += 1) {
        const frac = i / (rings - 1);
        const ryOffset = -frac * 2.0 * scale * sq;
        const rx = lerp(0.18, 0.72, frac) * scale * sq;
        const ry = rx * 0.34;
        const wobbleX = Math.sin(tMs * 0.016 + i * 1.1) * 0.08 * sq * scale;
        g.ellipse(cx * sq + wobbleX, cy * sq + ryOffset, rx, ry).stroke({
          width: Math.max(2, (0.04 + 0.03 * frac) * sq),
          color: i % 2 === 0 ? 0x2dd4bf : 0xe0f2fe,
          alpha: alpha * (0.85 - frac * 0.2),
        });
      }

      // Section 14: twisting dust bands + orbiting pebbles inside vortex
      const pebbles = ctx.quality === 'low' ? 3 : 6;
      for (let i = 0; i < pebbles; i += 1) {
        const ph = tMs * 0.012 + i * 1.05;
        const hFrac = ((tMs * 0.0008 + i * 0.17) % 1);
        const rad = lerp(0.18, 0.65, hFrac) * scale * sq;
        const px = cx * sq + Math.cos(ph) * rad;
        const py = cy * sq - hFrac * 1.9 * scale * sq + Math.sin(ph) * rad * 0.25;
        g.circle(px, py, 0.038 * sq).fill({ color: 0x475569, alpha: alpha * 0.9 });
      }
      g.moveTo((cx - 0.18 * scale) * sq, cy * sq)
        .bezierCurveTo(
          (cx + 0.55 * scale) * sq, (cy - 0.65 * scale) * sq,
          (cx - 0.6 * scale) * sq, (cy - 1.3 * scale) * sq,
          (cx + 0.45 * scale) * sq, (cy - 1.9 * scale) * sq
        )
        .stroke({ width: 3, color: 0xcbd5e1, alpha: alpha * 0.52, cap: 'round' });
    };

    if (tMs < 1000) {
      const p0 = tMs / 1000;
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.rotation = p0 * Math.PI * 6;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0x2dd4bf, 0xe0f2fe]);
      drawShrinkingShadow(ctx, A.x, A.y, 0.05);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 220);

      if (g) {
        for (let i = 0; i < 3; i += 1) {
          const r = (0.35 + i * 0.14) * sq;
          const a = tMs * 0.012 + i * 2.1;
          g.arc(A.x * sq, A.y * sq, r, a, a + Math.PI * 1.1).stroke({
            width: Math.max(2, 0.04 * sq),
            color: 0x2dd4bf,
            alpha: p0 * 0.85,
            cap: 'round',
          });
        }
      }
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      attacker.rotation = lerp(Math.PI * 6, Math.PI * 8, p1);
      const funnelPos = lerpPoint(A, { x: 0, y: 0 }, p1);
      drawShrinkingShadow(ctx, funnelPos.x, funnelPos.y, 0.12, 0.35);
      drawFunnel(funnelPos.x, funnelPos.y, lerp(0.55, 1.0, p1), 0.95);
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      attacker.rotation = 0;
      drawShrinkingShadow(ctx, 0, 0, 0.08, 0.4);
      drawFunnel(0, 0, 1.05, 1);

      emitOrderedImpact(ctx, state, tMs, 2240, {
        flashAlpha: 0.42,
        flashColor: 0xe0f2fe,
        hitStopMs: 80,
        shakeUnits: 0.06,
        shakeDurationMs: 260,
        sparkColors: [0x2dd4bf, 0xe0f2fe, 0xffffff],
        glowColor: 0x2dd4bf,
      });

      once(state, 'debris_40', tMs, 2240, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: -0.4,
          count: ctx.quality === 'high' ? 40 : ctx.quality === 'medium' ? 24 : 10,
          speedMin: 0.7,
          speedMax: 2.2,
          gravity: -0.6,
          sizeMin: 0.035,
          sizeMax: 0.08,
          lifeMin: 0.6,
          lifeMax: 1.2,
          colors: [0x2dd4bf, 0xe0f2fe, 0x94a3b8],
          shape: 'shard',
        });
      });

      if (victim) {
        const s = (tMs - 2200) * 0.015;
        victim.x = Math.cos(s) * 0.12;
        victim.y = Math.sin(s) * 0.06;
        victim.rotation = s * 0.5;
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      emitOrderedImpact(ctx, state, tMs, 2240);
      drawFunnel(0, 0, lerp(1.05, 0.75, clamp((slowT - 3400) / 400, 0, 1)), 0.95);

      if (victim) {
        const spiralP = clamp((slowT - 2600) / 1000, 0, 1);
        const radius = (1 - spiralP) * 0.35;
        const angle = spiralP * Math.PI * 8;
        victim.x = Math.cos(angle) * radius;
        victim.y = -spiralP * 2.5 + Math.sin(angle) * radius * 0.4;
        const sc = Math.max(0, 1 - spiralP);
        victim.scaleX = sc;
        victim.scaleY = sc;
        victim.rotation = angle;
        victim.alpha = sc;
        victim.visible = spiralP < 0.98;
        once(state, 'tornado_shards', tMs, 3550, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, -1.8, victim.color);
        });
      }
    } else {
      const unwindP = cubicOut(clamp((tMs - 3800) / 450, 0, 1));
      drawFunnel(0, 0, lerp(0.75, 0.1, unwindP), 1 - unwindP);
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: spiral scuff mark etched onto square
    const afterA = getAftermathAlpha(tMs, 2400);
    if (ground && afterA > 0) {
      const pts: number[] = [];
      for (let i = 0; i <= 20; i += 1) {
        const a = (i / 20) * Math.PI * 3.5;
        const r = (i / 20) * 0.44 * sq;
        pts.push(Math.cos(a) * r, Math.sin(a) * r * 0.65);
      }
      ground.poly(pts, false).stroke({
        width: 2.5,
        color: 0x334155,
        alpha: afterA * 0.65,
        cap: 'round',
      });
    }
  },
});

/**
 * N4. Spin Slash (`spin-slash`)
 * Section 12/13/14: 8% squash+gather, travel stretch+afterimages, ribbon blade trail,
 * edge glow on cuts, ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, three slash marks aftermath.
 */
export const spinSlashAnimation = createTimelineAnimation({
  id: 'spin-slash',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_ring', tMs, 300, () =>
      ctx.emitSound('blade_ring', 300, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_w1', tMs, 2200, () => ctx.emitSound('whoosh', 2200, { layers: ['sharp_hit'] }));
    once(state, 's_w2', tMs, 2320, () => ctx.emitSound('whoosh', 2320, { layers: ['sharp_hit'] }));
    once(state, 's_w3', tMs, 2440, () => ctx.emitSound('whoosh', 2440, { layers: ['sharp_hit'] }));
    once(state, 's_slice', tMs, 3000, () =>
      ctx.emitSound('slice', 3000, { layers: ['low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const windAngle = (d.x < -0.05 ? 1 : -1) * ((45 * Math.PI) / 180);
    const arrivePos = { x: -0.8 * d.x, y: -0.8 * d.y };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.rotation = windAngle * p0;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0x38bdf8, 0xe2e8f0]);
      drawShrinkingShadow(ctx, A.x, A.y, 0.04);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 240);

      if (g) {
        const bladeA = Math.atan2(d.y, d.x) + attacker.rotation - 0.5;
        g.arc(A.x * sq, A.y * sq, 0.52 * sq, bladeA, bladeA + 1.4).stroke({
          width: Math.max(3, 0.065 * sq),
          color: 0xe2e8f0,
          alpha: p0,
          cap: 'round',
        });
      }
    } else if (tMs < 2200) {
      const tSec = (tMs - 1000) / 1000;
      const p1 = cubicInOut((tMs - 1000) / 1200);
      const pos = lerpPoint(A, arrivePos, p1);
      attacker.x = pos.x;
      attacker.y = pos.y;
      attacker.scaleX = 1.1; // 10% travel stretch
      attacker.scaleY = 0.94;
      const turns = tSec + 1.25 * tSec * tSec;
      attacker.rotation = windAngle + turns * Math.PI * 2;
      drawShrinkingShadow(ctx, pos.x, pos.y, 0.08);
      spawnMotionAfterimages(ctx, attacker, A, arrivePos, p1, 0x38bdf8);

      // Section 14: Ribbon blade trail sweeping behind spinning knight
      if (g) {
        const a = attacker.rotation;
        g.arc(pos.x * sq, pos.y * sq, 0.62 * sq, a - 1.2, a + 1.8).stroke({
          width: Math.max(6, 0.13 * sq),
          color: 0x38bdf8,
          alpha: 0.42,
          cap: 'round',
        });
        g.arc(pos.x * sq, pos.y * sq, 0.58 * sq, a, a + 1.8).stroke({
          width: Math.max(4, 0.075 * sq),
          color: 0xe0f2fe,
          alpha: 0.95,
          cap: 'round',
        });
      }
    } else if (tMs < 2600) {
      attacker.x = arrivePos.x;
      attacker.y = arrivePos.y;
      attacker.scaleX = 1.05;
      attacker.scaleY = 0.95;
      attacker.rotation = ((tMs - 2200) / 1000) * Math.PI * 8;
      drawShrinkingShadow(ctx, arrivePos.x, arrivePos.y, 0.05);

      emitOrderedImpact(ctx, state, tMs, 2320, {
        flashAlpha: 0.48,
        flashColor: 0xe0f2fe,
        hitStopMs: 80,
        shakeUnits: 0.05,
        shakeDurationMs: 180,
        sparkColors: [0x38bdf8, 0xffffff],
        glowColor: 0x38bdf8,
      });

      const slashTimes = [2200, 2320, 2440];
      slashTimes.forEach((st, idx) => {
        once(state, `shake_s_${idx}`, tMs, st, () => {
          ctx.addShake(0.05, 160);
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: 0,
            y: 0,
            count: 8,
            speedMin: 1.0,
            speedMax: 2.6,
            colors: [0x38bdf8, 0xffffff],
            shape: 'spark',
          });
        });

        if (g && tMs >= st && tMs <= st + 260) {
          const lp = (tMs - st) / 260;
          const startA = idx * 1.1;
          const head = startA + Math.PI * 1.5 * cubicOut(lp);
          const tail = head - Math.PI * 0.85;
          g.arc(0, 0, (0.55 + idx * 0.12) * sq, tail, head).stroke({
            width: Math.max(4, (0.09 - idx * 0.015) * sq),
            color: idx % 2 === 0 ? 0xe2e8f0 : 0x38bdf8,
            alpha: 1 - lp,
            cap: 'round',
          });
        }
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = arrivePos.x;
      attacker.y = arrivePos.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      attacker.rotation = 0;
      emitOrderedImpact(ctx, state, tMs, 2320);

      if (victim) {
        if (slowT < 3000) {
          victim.visible = true;
          victim.alpha = 1;
        } else {
          victim.visible = false;
          victim.alpha = 0;
          const sliceP = clamp((slowT - 3000) / 760, 0, 1);
          const slideEase = cubicOut(sliceP);
          const alpha = 1 - Math.pow(sliceP, 1.8);
          const strips = [
            { clipY: -0.5, clipH: 0.34, offX: p.x * 0.38 * slideEase, offY: -0.08 * slideEase + p.y * 0.38 * slideEase },
            { clipY: -0.17, clipH: 0.34, offX: 0, offY: 0 },
            { clipY: 0.17, clipH: 0.34, offX: -p.x * 0.38 * slideEase, offY: 0.1 * slideEase - p.y * 0.38 * slideEase },
          ];
          for (const st of strips) {
            ctx.extraSprites.push(
              makeExtraSprite(victim, {
                x: st.offX,
                y: st.offY,
                alpha,
                clipRect: { x: -0.55, y: st.clipY, w: 1.1, h: st.clipH },
              })
            );
          }

          // Section 14: Edge glow along the cut lines
          if (g) {
            for (const cy of [-0.17, 0.17]) {
              g.moveTo(-0.46 * sq, cy * sq)
                .lineTo(0.46 * sq, cy * sq)
                .stroke({ width: 3.5, color: 0x38bdf8, alpha: alpha * 0.9, cap: 'round' });
              g.moveTo(-0.46 * sq, cy * sq)
                .lineTo(0.46 * sq, cy * sq)
                .stroke({ width: 1.5, color: 0xffffff, alpha, cap: 'round' });
            }
          }

          once(state, 'slash_shards', tMs, 3550, () => {
            if (victim) emitMaterialVictimShards(ctx, 0, 0, victim.color);
          });
        }
      }
    } else {
      settleWalkToD(ctx, tMs, arrivePos);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: three parallel slash marks etched onto victim square
    const afterA = getAftermathAlpha(tMs, 2400);
    if (ground && afterA > 0) {
      for (let i = -1; i <= 1; i += 1) {
        const oy = i * 0.15;
        ground
          .moveTo(-0.34 * sq, (oy - 0.12) * sq)
          .lineTo(0.34 * sq, (oy + 0.12) * sq)
          .stroke({ width: 2.5, color: 0x1e293b, alpha: afterA * 0.75, cap: 'round' });
      }
    }
  },
});

