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
import { createSeededRng } from './prng.ts';

/**
 * R1. Tower Crush (`tower-crush`)
 * Section 12/13/14: 8% squash+gather, brick seams, falling mortar, heavy dust wall,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, square-shaped crater aftermath.
 */
export const towerCrushAnimation = createTimelineAnimation({
  id: 'tower-crush',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, D, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_rumble', tMs, 0, () =>
      ctx.emitSound('rumble', 0, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_whoosh', tMs, 2000, () => ctx.emitSound('whoosh', 2000, { layers: ['cue'] }));
    once(state, 's_boom', tMs, 2200, () =>
      ctx.emitSound('boom', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_crack', tMs, 3000, () =>
      ctx.emitSound('stone_crack', 3000, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const drawTower = (cx: number, bottomY: number, heightUnits: number, rot: number, alpha: number) => {
      if (!g || heightUnits <= 0.05 || alpha <= 0.01) return;
      const w = 0.85 * sq;
      const h = heightUnits * sq;
      const px = cx * sq;
      const py = bottomY * sq;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const tx = (lx: number, ly: number) => px + lx * cos - ly * sin;
      const ty = (lx: number, ly: number) => py + lx * sin + ly * cos;

      g.poly([
        tx(-w / 2, 0), ty(-w / 2, 0),
        tx(w / 2, 0), ty(w / 2, 0),
        tx(w * 0.44, -h), ty(w * 0.44, -h),
        tx(-w * 0.44, -h), ty(-w * 0.44, -h),
      ])
        .fill({ color: 0x64748b, alpha: alpha * 0.94 })
        .stroke({ width: 3, color: 0x1e293b, alpha });

      // Section 14: Brick seams (horizontal courses + staggered vertical mortar joints)
      const rows = Math.max(2, Math.floor(heightUnits * 3));
      for (let r = 1; r < rows; r += 1) {
        const ly = -(r / rows) * h;
        const hw = lerp(w / 2, w * 0.44, r / rows);
        g.moveTo(tx(-hw, ly), ty(-hw, ly))
          .lineTo(tx(hw, ly), ty(hw, ly))
          .stroke({ width: 1.5, color: 0x334155, alpha: alpha * 0.72 });
        const vx = (r % 2 === 0 ? -0.14 : 0.14) * sq;
        g.moveTo(tx(vx, ly), ty(vx, ly))
          .lineTo(tx(vx, ly + h / rows), ty(vx, ly + h / rows))
          .stroke({ width: 1.5, color: 0x334155, alpha: alpha * 0.6 });
      }

      for (const bx of [-0.34, 0, 0.34]) {
        const bw = 0.22 * sq;
        const bh = 0.16 * sq;
        const cxTop = bx * sq;
        g.poly([
          tx(cxTop - bw / 2, -h), ty(cxTop - bw / 2, -h),
          tx(cxTop + bw / 2, -h), ty(cxTop + bw / 2, -h),
          tx(cxTop + bw / 2, -h - bh), ty(cxTop + bw / 2, -h - bh),
          tx(cxTop - bw / 2, -h - bh), ty(cxTop - bw / 2, -h - bh),
        ])
          .fill({ color: 0x94a3b8, alpha })
          .stroke({ width: 2, color: 0x1e293b, alpha });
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
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0x94a3b8, 0xd6d3d1]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      once(state, 'rumble_shake', tMs, 80, () => ctx.addShake(0.02, 850));
      drawTower(A.x, A.y + 0.38, 1.8 * p0, 0, p0);
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      attacker.alpha = 0;
      attacker.visible = false;
      const pos = lerpPoint({ x: A.x, y: A.y + 0.38 }, { x: 0, y: -1.1 }, p1);
      if (g) {
        g.ellipse(0, 0.22 * sq, lerp(0.15, 0.55, p1) * sq, lerp(0.08, 0.24, p1) * sq).fill({
          color: 0x050811,
          alpha: 0.48,
        });
      }
      drawTower(pos.x, pos.y, 1.8, 0, 1);

      // Section 14: Falling mortar crumbs beneath floating tower
      const mIdx = Math.floor((tMs - 1000) / 220);
      once(state, `mortar_${mIdx}`, tMs, 1000 + mIdx * 220, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: pos.x,
          y: pos.y,
          count: ctx.quality === 'high' ? 4 : 2,
          speedMin: 0.2,
          speedMax: 0.7,
          gravity: 1.6,
          sizeMin: 0.025,
          sizeMax: 0.05,
          lifeMin: 0.4,
          lifeMax: 0.65,
          colors: [0xe2e8f0, 0x94a3b8],
          shape: 'dot',
        });
      });
    } else if (tMs < 2600) {
      const slamP = clamp((tMs - 2200) / 160, 0, 1);
      const bottomY = lerp(-1.1, 0.38, cubicIn(slamP));
      attacker.visible = false;
      drawTower(0, bottomY, 1.8, 0, 1);

      emitOrderedImpact(ctx, state, tMs, 2350, {
        flashAlpha: 0.5,
        flashColor: 0xe2e8f0,
        hitStopMs: 80,
        shakeUnits: 0.18,
        shakeDurationMs: 360,
        sparkColors: [0xf59e0b, 0xe2e8f0, 0xffffff],
        glowColor: 0x94a3b8,
      });

      once(state, 'crush_hit', tMs, 2350, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.2,
          count: ctx.quality === 'high' ? 30 : ctx.quality === 'medium' ? 20 : 10,
          speedMin: 0.9,
          speedMax: 3.1,
          gravity: 1.5,
          sizeMin: 0.045,
          sizeMax: 0.1,
          lifeMin: 0.4,
          lifeMax: 0.75,
          colors: [0x94a3b8, 0x64748b, 0xf59e0b],
          shape: 'shard',
        });
      });

      // Section 14: Heavy dust wall flanking impact
      if (g && tMs >= 2350) {
        const dp = (tMs - 2350) / 250;
        for (const side of [-1, 1]) {
          g.ellipse(side * (0.35 + dp * 0.55) * sq, 0.22 * sq, (0.28 + dp * 0.2) * sq, 0.22 * sq).fill({
            color: 0xd6d3d1,
            alpha: (1 - dp * 0.4) * 0.52,
          });
        }
      }

      if (victim && tMs >= 2350) {
        victim.scaleY = 0.08;
        victim.scaleX = 1.35;
        victim.y = 0.3;
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      const reactP = (slowT - 2600) / 1200;
      attacker.visible = false;
      emitOrderedImpact(ctx, state, tMs, 2350);
      let rot = 0;
      let liftY = 0.38;
      if (reactP < 0.4) {
        rot = Math.sin((reactP / 0.4) * Math.PI * 2) * 0.12;
      } else {
        const upP = cubicOut((reactP - 0.4) / 0.6);
        liftY = lerp(0.38, -0.65, upP);
      }

      if (victim) {
        victim.scaleY = 0.08;
        victim.scaleX = 1.35;
        victim.y = 0.3;
        const fadeP = clamp((slowT - 3000) / 740, 0, 1);
        victim.alpha = 1 - fadeP;
        victim.visible = victim.alpha > 0.01;
        once(state, 'tower_shards', tMs, 3300, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, 0.2, victim.color);
        });
      }

      drawTower(0, liftY, 1.8, rot, 1);
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      const pos = lerpPoint({ x: 0, y: -0.65 }, { x: D.x, y: D.y + 0.35 }, p4);
      drawTower(pos.x, pos.y, 1.8 * (1 - p4), 0, 1 - p4);
      attacker.visible = true;
      attacker.alpha = p4;
      attacker.x = D.x;
      attacker.y = D.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, D.x, D.y, 0.04, 0.38 * p4);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: square-shaped crater on V
    const afterA = getAftermathAlpha(tMs, 2360);
    if (ground && afterA > 0) {
      ground
        .rect(-0.44 * sq, -0.32 * sq, 0.88 * sq, 0.64 * sq)
        .fill({ color: 0x0f172a, alpha: afterA * 0.45 })
        .stroke({ width: 3, color: 0x334155, alpha: afterA * 0.8 });
    }
  },
});

/**
 * R2. Cannon Blast (`cannon-blast`)
 * Section 12/13/14: 8% squash+gather, muzzle flash, rolling fx-smoke, hot shrapnel,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, black scorch aftermath.
 */
export const cannonBlastAnimation = createTimelineAnimation({
  id: 'cannon-blast',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_fuse', tMs, 1000, () =>
      ctx.emitSound('fuse', 1000, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_cannon', tMs, 1800, () =>
      ctx.emitSound('cannon', 1800, { panOffsetX: A.x * 0.12, layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_expl', tMs, 2200, () =>
      ctx.emitSound('explosion', 2200, { layers: ['sharp_hit', 'low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const angle = Math.atan2(d.y, d.x);
    const cannonBase = { x: A.x + d.x * 0.42, y: A.y + d.y * 0.42 };

    const drawCannon = (cx: number, cy: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const px = cx * sq;
      const py = cy * sq;
      const barrelEndX = px + d.x * 0.45 * sq;
      const barrelEndY = py + d.y * 0.45 * sq;
      const barrelBackX = px - d.x * 0.28 * sq;
      const barrelBackY = py - d.y * 0.28 * sq;
      g.moveTo(barrelBackX, barrelBackY).lineTo(barrelEndX, barrelEndY).stroke({
        width: Math.max(8, 0.24 * sq),
        color: 0x1e293b,
        alpha,
        cap: 'round',
      });
      g.moveTo(barrelBackX, barrelBackY).lineTo(barrelEndX, barrelEndY).stroke({
        width: Math.max(4, 0.11 * sq),
        color: 0x475569,
        alpha: alpha * 0.9,
        cap: 'round',
      });
      for (const s of [-1, 1]) {
        g.circle(px + p.x * s * 0.18 * sq, py + p.y * s * 0.18 * sq, 0.14 * sq)
          .fill({ color: 0x92400e, alpha })
          .stroke({ width: 2, color: 0x451a03, alpha });
      }
    };

    if (tMs < 1000) {
      const rollP = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(rollP);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfef08a, 0xf97316]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      const cPos = lerpPoint(A, cannonBase, rollP);
      drawCannon(cPos.x, cPos.y, rollP);
    } else if (tMs < 2200) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      let recoil = 0;
      if (tMs >= 1800) {
        const recP = (tMs - 1800) / 400;
        recoil = 0.3 * Math.sin(clamp(recP, 0, 1) * Math.PI);
      }
      const cPos = { x: cannonBase.x - d.x * recoil, y: cannonBase.y - d.y * recoil };
      drawCannon(cPos.x, cPos.y, 1);

      if (tMs < 1800) {
        const tick = Math.floor((tMs - 1000) / 90);
        once(state, `fuse_sp_${tick}`, tMs, 1000 + tick * 90, () => {
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: cPos.x - d.x * 0.25,
            y: cPos.y - d.y * 0.25 - 0.12,
            count: 4,
            speedMin: 0.4,
            speedMax: 1.2,
            colors: [0xfef08a, 0xf97316],
            shape: 'spark',
          });
        });
      } else {
        const muzzle = { x: cannonBase.x + d.x * 0.45, y: cannonBase.y + d.y * 0.45 };
        // Section 14: Muzzle flash + rolling fx-smoke puff
        if (g && tMs <= 1980) {
          const mp = (tMs - 1800) / 180;
          g.circle(muzzle.x * sq, muzzle.y * sq, lerp(0.18, 0.48, mp) * sq).fill({
            color: 0xfef08a,
            alpha: 1 - mp,
          });
          ctx.sheetEffects.push({
            sheet: 'fx-smoke',
            x: muzzle.x,
            y: muzzle.y,
            scale: 0.9,
            progress: mp,
            alpha: 1 - mp * 0.3,
          });
        }
        const flyP = clamp((tMs - 1800) / 400, 0, 1);
        const ballPos = lerpPoint(muzzle, { x: 0, y: 0 }, flyP);
        drawShrinkingShadow(ctx, ballPos.x, ballPos.y, 0.25, 0.35);
        g?.circle(ballPos.x * sq, ballPos.y * sq, 0.16 * sq)
          .fill({ color: 0x0f172a, alpha: 1 })
          .stroke({ width: 2, color: 0xf97316, alpha: 0.9 });
      }
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      drawCannon(cannonBase.x, cannonBase.y, 1 - (tMs - 2200) / 400);

      emitOrderedImpact(ctx, state, tMs, 2210, {
        flashAlpha: 0.58,
        flashColor: 0xfef08a,
        hitStopMs: 80,
        shakeUnits: 0.14,
        shakeDurationMs: 340,
        sparkColors: [0xf97316, 0xfef08a, 0xffffff],
        glowColor: 0xf97316,
      });

      once(state, 'boom_hit', tMs, 2210, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0,
          count: 20,
          speedMin: 1.0,
          speedMax: 3.4,
          colors: [0xf97316, 0xfef08a, 0xffffff],
          shape: 'spark',
        });
        // Section 14: Hot metal shrapnel
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0,
          count: ctx.quality === 'high' ? 14 : 7,
          speedMin: 1.3,
          speedMax: 3.6,
          gravity: 1.4,
          colors: [0xf97316, 0x334155, 0xfde047],
          shape: 'fragment',
        });
      });

      if (g) {
        const expP = clamp((tMs - 2200) / 380, 0, 1);
        const r = lerp(0.2, 1.2, cubicOut(expP)) * sq;
        g.circle(0, 0, r).fill({ color: 0xf97316, alpha: (1 - expP) * 0.72 });
        g.circle(0, 0, r * 0.55).fill({ color: 0xfef08a, alpha: (1 - expP) * 0.9 });
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      emitOrderedImpact(ctx, state, tMs, 2210);

      if (victim) {
        const tumbleP = clamp((slowT - 2600) / 800, 0, 1);
        victim.x = d.x * 2.0 * cubicOut(tumbleP);
        victim.y = d.y * 2.0 * cubicOut(tumbleP);
        victim.rotation = tumbleP * Math.PI * 3;
        victim.alpha = slowT < 3400 ? 1 : 0;
        victim.visible = slowT < 3400;

        const smk = Math.floor((tMs - 2600) / 140);
        if (tMs < 3350) {
          once(state, `smk_${smk}`, tMs, 2600 + smk * 140, () => {
            ctx.particles.emitBurst({
              quality: ctx.quality,
              rng: ctx.rng,
              x: victim.x,
              y: victim.y,
              count: 4,
              speedMin: 0.2,
              speedMax: 0.6,
              colors: [0x94a3b8, 0x475569],
              shape: 'dot',
            });
          });
        }

        once(state, 'burst_50', tMs, 3400, () => {
          emitMaterialVictimShards(ctx, d.x * 2.0, d.y * 2.0, victim.color);
        });
      }
    } else {
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: black scorch decal
    const afterA = getAftermathAlpha(tMs, 2260);
    if (ground && afterA > 0) {
      ground.circle(0, 0, 0.56 * sq).fill({ color: 0x090d16, alpha: afterA * 0.72 });
      ground.circle(0, 0, 0.34 * sq).fill({ color: 0x1c1917, alpha: afterA * 0.85 });
    }
    void angle;
  },
});

/**
 * R3. Catapult Strike (`catapult-strike`)
 * Section 12/13/14: 8% squash+gather, rope tension, wood flex on arm, soil spray,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, boulder dent aftermath.
 */
export const catapultStrikeAnimation = createTimelineAnimation({
  id: 'catapult-strike',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_creak', tMs, 1000, () =>
      ctx.emitSound('wood_creak', 1000, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_release', tMs, 1500, () =>
      ctx.emitSound('release', 1500, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_rock', tMs, 2200, () =>
      ctx.emitSound('impact_rock', 2200, { layers: ['sharp_hit', 'low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const catPos = { x: A.x + p.x * 0.6, y: A.y + p.y * 0.6 };

    const drawCatapult = (partsAlpha: number, armAngle: number, flexAmt = 0) => {
      if (!g || partsAlpha <= 0.01) return;
      const cx = catPos.x * sq;
      const cy = catPos.y * sq;
      const show = (idx: number) => clamp(partsAlpha * 6 - idx, 0, 1);

      const a1 = show(0);
      if (a1 > 0) {
        g.rect(cx - 0.35 * sq, cy + 0.12 * sq, 0.7 * sq, 0.1 * sq).fill({ color: 0x78350f, alpha: a1 });
      }
      const a2 = show(1);
      if (a2 > 0) g.circle(cx - 0.24 * sq, cy + 0.24 * sq, 0.12 * sq).fill({ color: 0x451a03, alpha: a2 });
      const a3 = show(2);
      if (a3 > 0) g.circle(cx + 0.24 * sq, cy + 0.24 * sq, 0.12 * sq).fill({ color: 0x451a03, alpha: a3 });
      const a4 = show(3);
      if (a4 > 0) {
        g.moveTo(cx, cy + 0.14 * sq).lineTo(cx, cy - 0.32 * sq).stroke({
          width: Math.max(4, 0.08 * sq),
          color: 0x92400e,
          alpha: a4,
        });
      }
      const a5 = show(4);
      if (a5 > 0) {
        const ax = cx + Math.cos(armAngle) * 0.48 * sq;
        const ay = cy - Math.sin(armAngle) * 0.48 * sq;
        // Section 14: Wood flex curvature under tension + taut rope
        const mx = (cx + ax) / 2 - Math.sin(armAngle) * flexAmt * sq;
        const my = (cy + 0.08 * sq + ay) / 2 - Math.cos(armAngle) * flexAmt * sq;
        g.moveTo(cx, cy + 0.08 * sq).quadraticCurveTo(mx, my, ax, ay).stroke({
          width: Math.max(3.5, 0.07 * sq),
          color: 0xb45309,
          alpha: a5,
          cap: 'round',
        });
        if (flexAmt > 0.01) {
          g.moveTo(cx, cy - 0.3 * sq).lineTo(ax, ay).stroke({
            width: 1.8,
            color: 0xfde68a,
            alpha: a5 * 0.8,
          });
        }
        const a6 = show(5);
        if (a6 > 0) g.circle(ax, ay, 0.1 * sq).fill({ color: 0xd97706, alpha: a6 });
      }
    };

    const drawBoulder = (bx: number, by: number, rot: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const px = bx * sq;
      const py = by * sq;
      g.circle(px, py, 0.3 * sq)
        .fill({ color: 0x78716c, alpha })
        .stroke({ width: 2.5, color: 0x292524, alpha });
      g.circle(px + Math.cos(rot) * 0.1 * sq, py + Math.sin(rot) * 0.1 * sq, 0.09 * sq).fill({
        color: 0xa8a29e,
        alpha: alpha * 0.7,
      });
    };

    if (tMs < 1000) {
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xa8a29e, 0xfde68a]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      drawCatapult(cubicOut(tMs / 1000), Math.PI * 0.75, 0);
    } else if (tMs < 2200) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      if (tMs < 1500) {
        const crankP = (tMs - 1000) / 500;
        const armAngle = lerp(Math.PI * 0.75, Math.PI * 1.15, crankP);
        drawCatapult(1, armAngle, crankP * 0.12);
        const bx = catPos.x + Math.cos(armAngle) * 0.48;
        const by = catPos.y - Math.sin(armAngle) * 0.48;
        drawBoulder(bx, by, 0, 1);
      } else {
        const snapP = expoOut((tMs - 1500) / 140);
        drawCatapult(1, lerp(Math.PI * 1.15, Math.PI * 0.35, snapP), 0);
        const flyP = clamp((tMs - 1500) / 700, 0, 1);
        const groundPt = lerpPoint(catPos, { x: 0, y: 0 }, flyP);
        const arcH = Math.sin(flyP * Math.PI) * 2.0;
        drawShrinkingShadow(ctx, groundPt.x, groundPt.y, arcH, 0.38);
        drawBoulder(groundPt.x, groundPt.y - arcH, flyP * Math.PI * 4, 1);
      }
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      drawCatapult(1 - (tMs - 2200) / 400, Math.PI * 0.35, 0);
      drawBoulder(0, 0, 0, 1);

      emitOrderedImpact(ctx, state, tMs, 2210, {
        flashAlpha: 0.44,
        flashColor: 0xfef9c3,
        hitStopMs: 80,
        shakeUnits: 0.13,
        shakeDurationMs: 320,
        sparkColors: [0xd97706, 0xfef08a, 0xffffff],
        glowColor: 0xb45309,
      });

      once(state, 'dirt_30', tMs, 2210, () => {
        // Section 14: Soil spray clods arcing upward around V
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.15,
          count: ctx.quality === 'high' ? 30 : ctx.quality === 'medium' ? 20 : 10,
          speedMin: 0.8,
          speedMax: 2.7,
          angleMin: -Math.PI * 0.9,
          angleMax: -Math.PI * 0.1,
          gravity: 1.8,
          sizeMin: 0.04,
          sizeMax: 0.09,
          lifeMin: 0.4,
          lifeMax: 0.75,
          colors: [0x78350f, 0xa8a29e, 0xd97706],
          shape: 'shard',
        });
      });

      if (victim) {
        victim.scaleY = 0.1;
        victim.scaleX = 1.3;
        victim.y = 0.3;
      }
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      emitOrderedImpact(ctx, state, tMs, 2210);
      const rollP = clamp((slowT - 2600) / 850, 0, 1);
      const rollDist = 1.5 * cubicOut(rollP);
      const crumbleAlpha = slowT < 3450 ? 1 : 1 - (slowT - 3450) / 300;
      drawBoulder(d.x * rollDist, d.y * rollDist, rollP * Math.PI * 3, Math.max(0, crumbleAlpha));

      if (victim) {
        victim.scaleY = 0.1;
        victim.scaleX = 1.3;
        victim.y = 0.3;
        const fadeP = clamp((slowT - 2900) / 840, 0, 1);
        victim.alpha = 1 - fadeP;
        victim.visible = victim.alpha > 0.01;
        once(state, 'cat_shards', tMs, 3350, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, 0.2, victim.color);
        });
      }
    } else {
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: boulder dent
    const afterA = getAftermathAlpha(tMs, 2260);
    if (ground && afterA > 0) {
      ground
        .ellipse(0, 0.14 * sq, 0.42 * sq, 0.26 * sq)
        .fill({ color: 0x1c1917, alpha: afterA * 0.62 })
        .stroke({ width: 2, color: 0x57534e, alpha: afterA * 0.72 });
    }
  },
});

/**
 * R4. Earthquake Swallow (`earthquake-swallow`)
 * Section 12/13/14: 8% squash+gather, depth gradient in pit, falling rubble, red glow,
 * ordered impact, 0.5x->7/6x slow-mo, material shards on snap shut, seam line aftermath.
 */
export const earthquakeSwallowAnimation = createTimelineAnimation({
  id: 'earthquake-swallow',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_slam', tMs, 900, () =>
      ctx.emitSound('slam', 900, { panOffsetX: A.x * 0.12, layers: ['low_thump'] })
    );
    once(state, 's_quake', tMs, 1000, () =>
      ctx.emitSound('quake', 1000, { durationMs: 2400, layers: ['low_thump', 'debris_tail'] })
    );
    once(state, 's_snap', tMs, 3500, () =>
      ctx.emitSound('snap_shut', 3500, { layers: ['sharp_hit', 'low_thump'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const drawCrack = (progress: number) => {
      if (!g || progress <= 0.01) return;
      const crackRng = createSeededRng(ctx.seed ^ 0x4f1bbcdc);
      const pts: number[] = [A.x * sq, A.y * sq];
      const segs = 7;
      for (let i = 1; i <= segs; i += 1) {
        const frac = Math.min(progress, i / segs);
        const pos = lerpPoint(A, { x: 0, y: 0 }, frac);
        const jag = i < segs ? (crackRng() - 0.5) * 0.28 : 0;
        pts.push((pos.x + p.x * jag) * sq, (pos.y + p.y * jag) * sq);
        if (i / segs >= progress) break;
      }
      g.poly(pts, false).stroke({
        width: Math.max(4, 0.09 * sq),
        color: 0x0f172a,
        alpha: 0.92,
        join: 'round',
        cap: 'round',
      });
    };

    const drawPitWithDepthAndGlow = (w: number, alpha = 1) => {
      if (!g || w <= 0.02 || alpha <= 0.01) return;
      const rx = (w / 2) * sq;
      const ry = 0.45 * sq;
      // Section 14: depth gradient rings + inner magma red glow
      g.ellipse(0, 0.1 * sq, rx, ry)
        .fill({ color: 0x1c1917, alpha: 0.96 * alpha })
        .stroke({ width: 3, color: 0xb45309, alpha: 0.9 * alpha });
      g.ellipse(0, 0.12 * sq, rx * 0.72, ry * 0.72).fill({ color: 0x090d16, alpha: alpha * 0.96 });
      g.ellipse(0, 0.14 * sq, rx * 0.42, ry * 0.42).fill({ color: 0x991b1b, alpha: alpha * 0.55 });
      if (ctx.detail.dynamicGlow) {
        ctx.glowLights.push({
          x: 0,
          y: 0.12,
          radius: w * 0.85,
          color: 0xef4444,
          alpha: 0.42 * alpha,
          isLight: ctx.detail.dynamicLight,
        });
      }
    };

    if (tMs < 1000) {
      const sq0 = anticipationSquashScale(tMs / 1000);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xb45309, 0xfef08a]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      if (tMs < 720) {
        attacker.x = A.x;
        attacker.y = A.y - 0.4 * cubicOut(tMs / 720);
        attacker.scaleX = sq0.scaleX;
        attacker.scaleY = sq0.scaleY * breathY;
      } else if (tMs < 900) {
        attacker.x = A.x;
        attacker.y = A.y - 0.4 * (1 - cubicIn((tMs - 720) / 180));
        attacker.scaleX = 0.95;
        attacker.scaleY = 1.08;
      } else {
        attacker.x = A.x;
        attacker.y = A.y;
        attacker.scaleX = 1.08;
        attacker.scaleY = 0.92;
      }
      once(state, 'slam_hit', tMs, 900, () => ctx.addShake(0.08, 220));
    } else if (tMs < 2200) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      const p1 = (tMs - 1000) / 1200;
      drawCrack(p1);
      const tick = Math.floor((tMs - 1000) / 350);
      once(state, `qshake_a_${tick}`, tMs, 1000 + tick * 350, () => ctx.addShake(0.08, 360));
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      drawCrack(1);
      const openP = cubicOut((tMs - 2200) / 380);
      drawPitWithDepthAndGlow(0.9 * openP, 1);
      emitOrderedImpact(ctx, state, tMs, 2250, {
        flashAlpha: 0.36,
        flashColor: 0xfef3c7,
        hitStopMs: 80,
        shakeUnits: 0.1,
        shakeDurationMs: 1150,
        sparkColors: [0xef4444, 0xf97316, 0xd6d3d1],
        glowColor: 0xef4444,
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      emitOrderedImpact(ctx, state, tMs, 2250);
      const snapP = slowT >= 3500 ? cubicIn(clamp((slowT - 3500) / 180, 0, 1)) : 0;
      const pitW = 0.9 * (1 - snapP);

      if (pitW > 0.02) {
        drawCrack(1 - snapP);
        drawPitWithDepthAndGlow(pitW, 1 - snapP * 0.6);
      }

      // Section 14: Falling rubble tumbling down pit rim
      if (slowT < 3450) {
        const rubIdx = Math.floor((tMs - 2600) / 220);
        once(state, `rubble_${rubIdx}`, tMs, 2600 + rubIdx * 220, () => {
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: (ctx.rng() - 0.5) * 0.5,
            y: -0.05,
            count: ctx.quality === 'high' ? 4 : 2,
            speedMin: 0.2,
            speedMax: 0.6,
            gravity: 2.0,
            colors: [0x57534e, 0x78716c, 0xb45309],
            shape: 'shard',
          });
        });
      }

      if (victim) {
        const sinkP = clamp((slowT - 2600) / 860, 0, 1);
        victim.rotation = (ctx.d.x < 0 ? -1 : 1) * 0.42 * cubicOut(sinkP * 1.4);
        victim.y = sinkP * 0.95;
        victim.alpha = slowT >= 3460 ? 0 : 1 - sinkP * 0.35;
        victim.visible = slowT < 3460;
        ctx.victimWorldClip = { x: -0.6, y: -0.6, w: 1.2, h: 0.95 };
      }

      once(state, 'snap_dust', tMs, 3500, () => {
        ctx.addShake(0.08, 200);
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.1,
          count: 24,
          speedMin: 0.6,
          speedMax: 2.0,
          colors: [0xd6d3d1, 0xb45309],
          shape: 'dot',
        });
        if (victim) emitMaterialVictimShards(ctx, 0, 0.1, victim.color);
      });
    } else {
      ctx.victimWorldClip = null;
      settleWalkToD(ctx, tMs, A);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: stitched seam crack line fading 3800-4500ms
    const afterA = getAftermathAlpha(tMs, 3500);
    if (ground && afterA > 0) {
      ground
        .moveTo(-0.45 * sq, 0.08 * sq)
        .lineTo(0, 0.14 * sq)
        .lineTo(0.45 * sq, 0.06 * sq)
        .stroke({ width: 3, color: 0x1c1917, alpha: afterA * 0.85, cap: 'round' });
    }
  },
});

