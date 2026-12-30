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
 * K1. Royal Execution (`royal-execution`)
 * Section 12/13/14: 8% squash+gather, carpet folds, blade reflection, crowd_hush cue,
 * ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, deep cut line aftermath.
 */
export const royalExecutionAnimation = createTimelineAnimation({
  id: 'royal-execution',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_drum', tMs, 0, () =>
      ctx.emitSound('drum_roll', 0, { durationMs: 2200, panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_hush', tMs, 2100, () =>
      ctx.emitSound('crowd_hush', 2100, { layers: ['cue'] })
    );
    once(state, 's_drop', tMs, 2200, () =>
      ctx.emitSound('blade_drop', 2200, { layers: ['sharp_hit'] })
    );
    once(state, 's_gong', tMs, 2600, () =>
      ctx.emitSound('gong', 2600, { layers: ['low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const walkSpot = { x: -0.8 * d.x, y: -0.8 * d.y };

    const drawCarpet = (progress: number, alpha: number) => {
      if (!ground || progress <= 0.01 || alpha <= 0.01) return;
      const end = lerpPoint(A, { x: 0, y: 0 }, progress);
      ground.poly([
        (A.x + p.x * 0.28) * sq, (A.y + p.y * 0.28) * sq,
        (A.x - p.x * 0.28) * sq, (A.y - p.y * 0.28) * sq,
        (end.x - p.x * 0.28) * sq, (end.y - p.y * 0.28) * sq,
        (end.x + p.x * 0.28) * sq, (end.y + p.y * 0.28) * sq,
      ])
        .fill({ color: 0x991b1b, alpha: alpha * 0.92 })
        .stroke({ width: 2, color: 0xfacc15, alpha: alpha * 0.85 });

      // Section 14: Carpet folds rippling across runner
      const folds = 5;
      for (let i = 1; i < folds; i += 1) {
        const frac = (i / folds) * progress;
        const fp = lerpPoint(A, { x: 0, y: 0 }, frac);
        ground
          .moveTo((fp.x - p.x * 0.24) * sq, (fp.y - p.y * 0.24) * sq)
          .lineTo((fp.x + p.x * 0.24) * sq, (fp.y + p.y * 0.24) * sq)
          .stroke({ width: 2, color: 0x7f1d1d, alpha: alpha * 0.55 });
      }
    };

    const drawGiantSword = (tipYUnits: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const tipY = tipYUnits * sq;
      const hiltY = tipY - 1.45 * sq;
      g.poly([
        0, tipY,
        -0.12 * sq, tipY - 0.25 * sq,
        -0.1 * sq, hiltY + 0.3 * sq,
        0.1 * sq, hiltY + 0.3 * sq,
        0.12 * sq, tipY - 0.25 * sq,
      ])
        .fill({ color: 0xe2e8f0, alpha })
        .stroke({ width: 2.5, color: 0x475569, alpha });
      // Section 14: Sweeping blade reflection glint
      const glintFrac = ((tMs % 520) / 520);
      const gy = lerp(hiltY + 0.32 * sq, tipY - 0.1 * sq, glintFrac);
      g.moveTo(-0.08 * sq, gy - 0.08 * sq)
        .lineTo(0.08 * sq, gy + 0.08 * sq)
        .stroke({ width: 2.5, color: 0xffffff, alpha: alpha * 0.9 });
      g.rect(-0.32 * sq, hiltY + 0.24 * sq, 0.64 * sq, 0.09 * sq).fill({ color: 0xfacc15, alpha });
      g.rect(-0.06 * sq, hiltY, 0.12 * sq, 0.24 * sq).fill({ color: 0x78350f, alpha });
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfacc15, 0xe2e8f0]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      ctx.setBoardDim(0.3 * p0);
      drawCarpet(p0, 1);
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      const pos = lerpPoint(A, walkSpot, p1);
      attacker.x = pos.x;
      attacker.y = pos.y;
      attacker.scaleX = 1.06;
      attacker.scaleY = 0.96 * breathY;
      drawShrinkingShadow(ctx, pos.x, pos.y, 0.04);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      ctx.setBoardDim(0.3);
      drawCarpet(1, 1);
      drawGiantSword(-1.35, cubicOut(clamp((tMs - 1200) / 800, 0, 1)));
    } else if (tMs < 2600) {
      attacker.x = walkSpot.x;
      attacker.y = walkSpot.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.3);
      drawCarpet(1, 1);

      const nodP = Math.sin(clamp((tMs - 2200) / 220, 0, 1) * Math.PI);
      attacker.rotation = (d.x < 0 ? -1 : 1) * 0.2 * nodP;

      const dropP = tMs >= 2300 ? expoOut((tMs - 2300) / 120) : 0;
      drawGiantSword(lerp(-1.35, 0.25, dropP), 1);

      emitOrderedImpact(ctx, state, tMs, 2410, {
        flashAlpha: 0.56,
        flashColor: 0xffffff,
        hitStopMs: 80,
        shakeUnits: 0.1,
        shakeDurationMs: 300,
        sparkColors: [0xfacc15, 0xffffff, 0xc084fc],
        glowColor: 0xfacc15,
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = walkSpot.x;
      attacker.y = walkSpot.y;
      attacker.rotation = 0;
      attacker.scaleY = breathY;
      ctx.setBoardDim(0.3);
      drawCarpet(1, 1);
      drawGiantSword(0.25, Math.max(0, 1 - (slowT - 2600) / 450));
      emitOrderedImpact(ctx, state, tMs, 2410);

      if (victim) {
        victim.visible = false;
        victim.alpha = 0;
        const splitP = clamp((slowT - 2600) / 1140, 0, 1);
        const sep = 0.42 * cubicOut(splitP);
        const tilt = (Math.PI / 4) * cubicInOut(splitP);
        const alpha = 1 - Math.pow(splitP, 1.8);

        ctx.extraSprites.push(
          makeExtraSprite(victim, {
            x: -sep,
            y: sep * 0.25,
            rotation: -tilt,
            alpha,
            clipRect: { x: -0.55, y: -0.55, w: 0.55, h: 1.1 },
          }),
          makeExtraSprite(victim, {
            x: sep,
            y: sep * 0.25,
            rotation: tilt,
            alpha,
            clipRect: { x: 0, y: -0.55, w: 0.55, h: 1.1 },
          })
        );
        once(state, 'exec_shards', tMs, 3500, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, 0.15, victim.color);
        });
      }
    } else {
      const p4 = cubicInOut((tMs - 3800) / 700);
      ctx.setBoardDim(0.3 * (1 - p4));
      drawCarpet(1, 1 - p4);
      settleWalkToD(ctx, tMs, walkSpot);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: deep cut line etched on board
    const afterA = getAftermathAlpha(tMs, 2450);
    if (ground && afterA > 0) {
      ground
        .moveTo(0, -0.34 * sq)
        .lineTo(0, 0.34 * sq)
        .stroke({ width: 3.5, color: 0x090d16, alpha: afterA * 0.88, cap: 'round' });
    }
  },
});

/**
 * K2. Sword Slash (`sword-slash`)
 * Section 12/13/14: 8% squash+gather, travel stretch+afterimages, gold crescent trail,
 * clean cut face on halves, 80ms hit-stop kept, 0.5x->7/6x slow-mo, material shards, thin gold scar aftermath.
 */
export const swordSlashAnimation = createTimelineAnimation({
  id: 'sword-slash',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_unsheathe', tMs, 200, () =>
      ctx.emitSound('unsheathe', 200, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_slash', tMs, 2200, () =>
      ctx.emitSound('slash', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_slide', tMs, 3100, () =>
      ctx.emitSound('slide', 3100, { layers: ['debris_tail'] })
    );

    // Keep Sword Slash's 80ms hit-stop inside 2340..2420
    let actorT = tMs;
    if (tMs > 2340 && tMs <= 2420) {
      actorT = 2340;
    } else if (tMs > 2420 && tMs <= 2600) {
      actorT = 2340 + ((tMs - 2420) / 180) * 260;
    }

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);
    const advanceSpot = { x: -0.9 * d.x, y: -0.9 * d.y };
    const attackAngle = Math.atan2(d.y, d.x);

    const drawGoldSword = (ox: number, oy: number, angleRad: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const hx = ox * sq;
      const hy = oy * sq;
      const tx = hx + Math.cos(angleRad) * 0.95 * sq;
      const ty = hy + Math.sin(angleRad) * 0.95 * sq;
      g.moveTo(hx, hy).lineTo(tx, ty).stroke({
        width: Math.max(4, 0.08 * sq),
        color: 0xfbbf24,
        alpha,
        cap: 'round',
      });
      g.moveTo(hx, hy).lineTo(tx, ty).stroke({
        width: 2,
        color: 0xffffff,
        alpha: alpha * 0.85,
        cap: 'round',
      });
    };

    if (actorT < 1000) {
      const p0 = cubicOut(actorT / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfbbf24, 0xffffff]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      drawGoldSword(A.x, A.y, attackAngle - 0.6 * (1 - p0), p0);

      if (tMs >= 780 && tMs <= 980 && g) {
        const gp = Math.sin(((tMs - 780) / 200) * Math.PI);
        const gx = (A.x + Math.cos(attackAngle) * 0.8) * sq;
        const gy = (A.y + Math.sin(attackAngle) * 0.8) * sq;
        g.moveTo(gx - 0.16 * sq, gy).lineTo(gx + 0.16 * sq, gy).stroke({ width: 2.5, color: 0xffffff, alpha: gp });
        g.moveTo(gx, gy - 0.16 * sq).lineTo(gx, gy + 0.16 * sq).stroke({ width: 2.5, color: 0xffffff, alpha: gp });
      }
    } else if (actorT < 2200) {
      const p1 = cubicInOut((actorT - 1000) / 1200);
      const pos = lerpPoint(A, advanceSpot, p1);
      attacker.x = pos.x;
      attacker.y = pos.y;
      const stride = Math.sin(((actorT - 1000) / 1200) * Math.PI);
      attacker.scaleX = 1 + 0.1 * stride;
      attacker.scaleY = 1 - 0.06 * stride;
      drawShrinkingShadow(ctx, pos.x, pos.y, stride * 0.1);
      spawnMotionAfterimages(ctx, attacker, A, advanceSpot, p1, 0xfbbf24);
      const raised = attackAngle - ((120 * Math.PI) / 180) * p1;
      drawGoldSword(pos.x, pos.y, raised, 1);
    } else if (actorT < 2600) {
      attacker.x = advanceSpot.x;
      attacker.y = advanceSpot.y;
      attacker.scaleX = 1.08;
      attacker.scaleY = 0.94;
      const swingP = expoOut((actorT - 2200) / 140);
      const startA = attackAngle - (120 * Math.PI) / 180;
      const endA = attackAngle + (60 * Math.PI) / 180;
      const curA = lerp(startA, endA, swingP);
      drawGoldSword(advanceSpot.x, advanceSpot.y, curA, 1);

      // Section 14: Gold crescent trail arc
      if (g) {
        const trailAlpha = 1 - clamp((actorT - 2280) / 300, 0, 1);
        if (trailAlpha > 0.01) {
          g.arc(advanceSpot.x * sq, advanceSpot.y * sq, 0.98 * sq, startA, curA).stroke({
            width: Math.max(7, 0.18 * sq),
            color: 0xfde047,
            alpha: trailAlpha * 0.38,
            cap: 'round',
          });
          g.arc(advanceSpot.x * sq, advanceSpot.y * sq, 0.92 * sq, startA, curA).stroke({
            width: Math.max(5, 0.11 * sq),
            color: 0xfbbf24,
            alpha: trailAlpha * 0.9,
            cap: 'round',
          });
        }
      }

      emitOrderedImpact(ctx, state, tMs, 2280, {
        flashAlpha: 0.45,
        flashColor: 0xfef9c3,
        hitStopMs: 80,
        shakeUnits: 0.07,
        shakeDurationMs: 250,
        sparkColors: [0xfbbf24, 0xf87171, 0xffffff],
        glowColor: 0xfbbf24,
      });
    } else if (actorT < 3800) {
      const slowT = mapReactionSlowMo(actorT);
      attacker.x = advanceSpot.x;
      attacker.y = advanceSpot.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawGoldSword(advanceSpot.x, advanceSpot.y, attackAngle + 1.0, Math.max(0, 1 - (slowT - 2600) / 400));
      emitOrderedImpact(ctx, state, tMs, 2280);

      if (victim) {
        if (slowT < 3100) {
          if (g) {
            const glow = Math.sin(((slowT - 2600) / 500) * Math.PI);
            g.moveTo((-0.48 + p.x * 0.15) * sq, -0.05 * sq)
              .lineTo((0.48 - p.x * 0.15) * sq, 0.05 * sq)
              .stroke({ width: 3.5, color: 0xfef08a, alpha: glow });
          }
        } else {
          victim.visible = false;
          victim.alpha = 0;
          const slP = clamp((slowT - 3100) / 650, 0, 1);
          const off = cubicOut(slP);
          const fade = 1 - Math.pow(slP, 1.7);
          const topX = d.x * 0.32 * off + 0.25 * off;
          const topY = -0.18 * off + d.y * 0.32 * off;
          ctx.extraSprites.push(
            makeExtraSprite(victim, {
              x: topX,
              y: topY,
              rotation: 0.28 * off,
              alpha: fade,
              clipRect: { x: -0.55, y: -0.55, w: 1.1, h: 0.55 },
            }),
            makeExtraSprite(victim, {
              x: 0,
              y: 0,
              alpha: fade,
              clipRect: { x: -0.55, y: 0, w: 1.1, h: 0.55 },
            })
          );
          // Section 14: Clean gleaming gold cut face along both slice rims
          if (g) {
            g.moveTo((topX - 0.38) * sq, (topY + 0.01) * sq)
              .lineTo((topX + 0.38) * sq, (topY + 0.01) * sq)
              .stroke({ width: 3, color: 0xfef08a, alpha: fade * 0.9 });
            g.moveTo(-0.38 * sq, 0)
              .lineTo(0.38 * sq, 0)
              .stroke({ width: 3, color: 0xfbbf24, alpha: fade * 0.9 });
          }
          once(state, 'sword_shards', tMs, 3550, () => {
            if (victim) emitMaterialVictimShards(ctx, 0, 0, victim.color);
          });
        }
      }
    } else {
      settleWalkToD(ctx, tMs, advanceSpot);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: thin gold scar fading 3800-4500ms
    const afterA = getAftermathAlpha(tMs, 2400);
    if (ground && afterA > 0) {
      ground
        .moveTo((-0.44 + p.x * 0.14) * sq, -0.06 * sq)
        .lineTo((0.44 - p.x * 0.14) * sq, 0.06 * sq)
        .stroke({ width: 2.5, color: 0xfacc15, alpha: afterA * 0.78, cap: 'round' });
    }
  },
});

/**
 * K3. Hammer Smash (`hammer-smash`)
 * Section 12/13/14: 8% squash+gather, travel stretch+afterimages, ground bulge, stone chips,
 * double shockwave, ordered impact+hit-stop, 0.5x->7/6x slow-mo, material shards, web of cracks aftermath.
 */
export const hammerSmashAnimation = createTimelineAnimation({
  id: 'hammer-smash',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_heave', tMs, 500, () =>
      ctx.emitSound('heave', 500, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_whoosh', tMs, 2100, () => ctx.emitSound('whoosh', 2100, { layers: ['cue'] }));
    once(state, 's_boom', tMs, 2200, () =>
      ctx.emitSound('boom', 2200, { layers: ['sharp_hit', 'low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const stepPos = { x: -1.0 * d.x, y: -1.0 * d.y };
    const attackAngle = Math.atan2(d.y, d.x);

    const drawHammer = (ox: number, oy: number, angleRad: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const hx = ox * sq;
      const hy = oy * sq;
      const tipX = hx + Math.cos(angleRad) * 0.9 * sq;
      const tipY = hy + Math.sin(angleRad) * 0.9 * sq;
      const nx = -Math.sin(angleRad);
      const ny = Math.cos(angleRad);
      g.moveTo(hx, hy).lineTo(tipX, tipY).stroke({
        width: Math.max(3.5, 0.07 * sq),
        color: 0x92400e,
        alpha,
        cap: 'round',
      });
      g.poly([
        tipX + nx * 0.24 * sq - Math.cos(angleRad) * 0.14 * sq,
        tipY + ny * 0.24 * sq - Math.sin(angleRad) * 0.14 * sq,
        tipX + nx * 0.24 * sq + Math.cos(angleRad) * 0.14 * sq,
        tipY + ny * 0.24 * sq + Math.sin(angleRad) * 0.14 * sq,
        tipX - nx * 0.24 * sq + Math.cos(angleRad) * 0.14 * sq,
        tipY - ny * 0.24 * sq + Math.sin(angleRad) * 0.14 * sq,
        tipX - nx * 0.24 * sq - Math.cos(angleRad) * 0.14 * sq,
        tipY - ny * 0.24 * sq - Math.sin(angleRad) * 0.14 * sq,
      ])
        .fill({ color: 0x94a3b8, alpha })
        .stroke({ width: 2.5, color: 0xf59e0b, alpha });
    };

    const drawWebOfCracks = (alpha: number) => {
      if (!ground || alpha <= 0.01) return;
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 + 0.35;
        ground
          .moveTo(0, 0)
          .lineTo(Math.cos(a) * 0.85 * sq, Math.sin(a) * 0.85 * sq)
          .stroke({ width: Math.max(2.5, 0.045 * sq), color: 0x1e293b, alpha: alpha * 0.9, cap: 'round' });
      }
      ground.circle(0, 0, 0.42 * sq).stroke({ width: 2, color: 0x334155, alpha: alpha * 0.68 });
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(p0);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = lerp(1, 0.9, Math.sin(p0 * Math.PI)) * sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xf59e0b, 0x94a3b8]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      drawHammer(A.x, A.y, attackAngle - 1.2 * p0, p0);
    } else if (tMs < 2200) {
      const p1 = cubicInOut((tMs - 1000) / 1200);
      const pos = lerpPoint(A, stepPos, p1);
      attacker.x = pos.x;
      attacker.y = pos.y;
      const stride = Math.sin(p1 * Math.PI);
      attacker.scaleX = 1 + 0.1 * stride;
      attacker.scaleY = 1 - 0.06 * stride;
      drawShrinkingShadow(ctx, pos.x, pos.y, stride * 0.1);
      spawnMotionAfterimages(ctx, attacker, A, stepPos, p1, 0xf59e0b);
      drawHammer(pos.x, pos.y, lerp(attackAngle - 1.2, attackAngle - 2.1, p1), 1);
    } else if (tMs < 2600) {
      attacker.x = stepPos.x;
      attacker.y = stepPos.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      const smashP = clamp((tMs - 2200) / 150, 0, 1);
      drawHammer(stepPos.x, stepPos.y, lerp(attackAngle - 2.1, attackAngle, cubicIn(smashP)), 1);

      if (smashP >= 1) {
        if (victim) {
          victim.scaleY = 0.08;
          victim.scaleX = 1.35;
          victim.y = 0.3;
        }
        // Section 14: Ground bulge + double shockwave rings
        if (g) {
          const wp = clamp((tMs - 2340) / 260, 0, 1);
          g.ellipse(0, 0.16 * sq, 0.56 * sq, (0.2 + Math.sin(wp * Math.PI) * 0.14) * sq).stroke({
            width: 3,
            color: 0xf59e0b,
            alpha: (1 - wp) * 0.72,
          });
          g.circle(0, 0, lerp(0.15, 1.35, cubicOut(wp)) * sq).stroke({
            width: Math.max(3, 0.1 * sq * (1 - wp)),
            color: 0xfef08a,
            alpha: 1 - wp,
          });
          g.circle(0, 0, lerp(0.08, 0.9, cubicOut(wp)) * sq).stroke({
            width: 2.5,
            color: 0xffffff,
            alpha: (1 - wp) * 0.85,
          });
        }
      }

      emitOrderedImpact(ctx, state, tMs, 2340, {
        flashAlpha: 0.5,
        flashColor: 0xfef9c3,
        hitStopMs: 80,
        shakeUnits: 0.16,
        shakeDurationMs: 360,
        sparkColors: [0xf59e0b, 0xfef08a, 0xffffff],
        glowColor: 0xf59e0b,
      });

      once(state, 'hammer_hit', tMs, 2340, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.15,
          count: ctx.quality === 'high' ? 30 : ctx.quality === 'medium' ? 20 : 10,
          speedMin: 0.9,
          speedMax: 3.1,
          gravity: 1.7,
          sizeMin: 0.04,
          sizeMax: 0.09,
          lifeMin: 0.4,
          lifeMax: 0.75,
          colors: [0x94a3b8, 0xf59e0b, 0xf8fafc],
          shape: 'shard',
        });
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = stepPos.x;
      attacker.y = stepPos.y;
      attacker.scaleY = breathY;
      drawHammer(stepPos.x, stepPos.y, attackAngle, Math.max(0, 1 - (slowT - 2600) / 500));
      emitOrderedImpact(ctx, state, tMs, 2340);

      if (victim) {
        const wob = Math.sin((slowT - 2600) * 0.025) * 0.14 * Math.max(0, 1 - (slowT - 2600) / 800);
        victim.scaleY = 0.08;
        victim.scaleX = 1.35;
        victim.y = 0.3;
        victim.rotation = wob;
        const fadeP = clamp((slowT - 3400) / 360, 0, 1);
        victim.alpha = 1 - fadeP;
        victim.visible = victim.alpha > 0.01;
        once(state, 'hammer_shards', tMs, 3420, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, 0.2, victim.color);
        });
      }
    } else {
      settleWalkToD(ctx, tMs, stepPos);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: web of cracks fading 3800-4500ms
    const afterA = getAftermathAlpha(tMs, 2340);
    if (afterA > 0) drawWebOfCracks(afterA);
  },
});

/**
 * K4. Trapdoor Drop (`trapdoor-drop`)
 * Section 12/13/14: 8% squash+gather, wood grain & swinging hinges, draught dust,
 * ordered impact, 0.5x->7/6x slow-mo, material shards, door seams aftermath.
 */
export const trapdoorDropAnimation = createTimelineAnimation({
  id: 'trapdoor-drop',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_tap1', tMs, 400, () =>
      ctx.emitSound('tap', 400, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_tap2', tMs, 800, () =>
      ctx.emitSound('tap', 800, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_creak', tMs, 2200, () =>
      ctx.emitSound('creak', 2200, { layers: ['cue'] })
    );
    once(state, 's_fall', tMs, 2600, () =>
      ctx.emitSound('fall_whistle', 2600, { layers: ['cue'] })
    );
    once(state, 's_slam', tMs, 3400, () =>
      ctx.emitSound('slam', 3400, { layers: ['sharp_hit', 'low_thump', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const drawTrapdoor = (outlineP: number, openFrac: number, alpha: number) => {
      if (!ground || outlineP <= 0.01 || alpha <= 0.01) return;
      const half = 0.44 * sq;
      const size = half * 2;
      if (openFrac > 0.01) {
        ground.rect(-half, -half, size, size).fill({ color: 0x05070b, alpha: alpha * 0.96 });
      }
      const leafW = half * (1 - openFrac * 0.85);
      if (openFrac > 0.01 || outlineP >= 1) {
        ground.rect(-half, -half, leafW, size).fill({ color: 0x78350f, alpha: alpha * 0.86 });
        ground.rect(half - leafW, -half, leafW, size).fill({ color: 0x78350f, alpha: alpha * 0.86 });
        // Section 14: Wood grain seams & brass hinge knuckles on outer frame
        if (leafW > 0.08 * sq) {
          for (const gy of [-0.2, 0.2]) {
            ground.moveTo(-half, gy * sq).lineTo(-half + leafW, gy * sq).stroke({ width: 1.5, color: 0x451a03, alpha: alpha * 0.7 });
            ground.moveTo(half - leafW, gy * sq).lineTo(half, gy * sq).stroke({ width: 1.5, color: 0x451a03, alpha: alpha * 0.7 });
            ground.circle(-half, gy * sq, 0.04 * sq).fill({ color: 0xfacc15, alpha });
            ground.circle(half, gy * sq, 0.04 * sq).fill({ color: 0xfacc15, alpha });
          }
        }
      }
      ground.rect(-half, -half, size * outlineP, size).stroke({
        width: 3,
        color: 0xf0c95c,
        alpha: alpha * 0.95,
      });
    };

    if (tMs < 1000) {
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xf0c95c, 0xfef08a]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 260);
      for (const tapMs of [400, 800]) {
        if (tMs >= tapMs && tMs <= tapMs + 220 && ground) {
          const tp = (tMs - tapMs) / 220;
          ground.circle(A.x * sq, (A.y + 0.2) * sq, (0.2 + tp * 0.35) * sq).stroke({
            width: 2.5,
            color: 0xf0c95c,
            alpha: 1 - tp,
          });
        }
      }
      if (g) {
        const dip =
          (tMs >= 340 && tMs <= 460 ? Math.sin(((tMs - 340) / 120) * Math.PI) : 0) +
          (tMs >= 740 && tMs <= 860 ? Math.sin(((tMs - 740) / 120) * Math.PI) : 0);
        g.moveTo((A.x + 0.25) * sq, (A.y - 0.35 + dip * 0.14) * sq)
          .lineTo((A.x + 0.25) * sq, (A.y + 0.25 + dip * 0.14) * sq)
          .stroke({ width: Math.max(3, 0.045 * sq), color: 0xf0c95c, alpha: 1 });
      }
    } else if (tMs < 2200) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, A.x, A.y, 0.03);
      const p1 = cubicOut((tMs - 1000) / 1200);
      drawTrapdoor(p1, 0, 1);
      if (victim) {
        victim.rotation = 0.18 * Math.sin(p1 * Math.PI);
        victim.scaleY = lerp(1, 0.94, p1);
      }
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      const openP = cubicOut((tMs - 2200) / 360);
      drawTrapdoor(1, openP, 1);
      if (victim) {
        victim.y = Math.sin(tMs * 0.04) * 0.02;
        victim.rotation = 0;
        victim.scaleY = 1;
      }
      // Section 14: Draught dust wisps rising out of open trapdoor shaft
      once(state, 'trap_draught', tMs, 2320, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0.05,
          count: ctx.quality === 'high' ? 10 : 5,
          speedMin: 0.25,
          speedMax: 0.7,
          angleMin: -Math.PI * 0.85,
          angleMax: -Math.PI * 0.15,
          gravity: -0.4,
          colors: [0xcbd5e1, 0xfef3c7],
          shape: 'dot',
        });
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      const closeP = slowT >= 3400 ? cubicIn(clamp((slowT - 3400) / 160, 0, 1)) : 0;
      drawTrapdoor(1, 1 - closeP, 1);
      emitOrderedImpact(ctx, state, tMs, 3400, {
        flashAlpha: 0.28,
        flashColor: 0xfef9c3,
        hitStopMs: 80,
        shakeUnits: 0.08,
        shakeDurationMs: 220,
        sparkColors: [0xd6d3d1, 0x94a3b8, 0xf0c95c],
        glowColor: 0xf0c95c,
      });

      if (victim) {
        const dropP = clamp((slowT - 2600) / 500, 0, 1);
        victim.y = dropP * 0.65;
        const sc = lerp(1, 0.15, dropP);
        victim.scaleX = sc;
        victim.scaleY = sc;
        victim.alpha = 1 - dropP;
        victim.visible = dropP < 0.98;
      }

      once(state, 'trap_slam', tMs, 3400, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0,
          count: 24,
          speedMin: 0.6,
          speedMax: 1.9,
          colors: [0xd6d3d1, 0x94a3b8, 0xf0c95c],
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
      // Section 14 Aftermath: subtle trapdoor door seams fading 3800-4500ms
      const afterA = getAftermathAlpha(tMs, 3400);
      if (ground && afterA > 0) {
        const half = 0.44 * sq;
        ground.rect(-half, -half, half * 2, half * 2).stroke({
          width: 2,
          color: 0x334155,
          alpha: afterA * 0.65,
        });
        ground.moveTo(0, -half).lineTo(0, half).stroke({
          width: 2,
          color: 0x1e293b,
          alpha: afterA * 0.72,
        });
      }
    }
  },
});

