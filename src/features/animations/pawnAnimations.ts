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
 * P2. Dagger Backstab (`dagger-backstab`)
 * Section 12/13/14: 8% squash+gather, shadow glide stretch+afterimages, curling smoke,
 * blade reflection, dimmed spotlight, 80ms hit-stop, 0.5x->7/6x slow-mo, material shards, fading smoke ring.
 */
export const daggerBackstabAnimation = createTimelineAnimation({
  id: 'dagger-backstab',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;
    const behindPos = { x: d.x * 0.6, y: d.y * 0.6 };

    once(state, 's_vanish', tMs, 200, () =>
      ctx.emitSound('vanish', 200, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_step', tMs, 1300, () =>
      ctx.emitSound('footstep_soft', 1300, { layers: ['cue'] })
    );
    once(state, 's_stab', tMs, 2200, () =>
      ctx.emitSound('stab', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_thud', tMs, 3200, () =>
      ctx.emitSound('thud', 3200, { layers: ['debris_tail'] })
    );

    // 80ms hit-stop inside 2230..2310ms
    let actorT = tMs;
    if (tMs > 2230 && tMs <= 2310) {
      actorT = 2230;
    } else if (tMs > 2310 && tMs <= 2600) {
      actorT = 2230 + ((tMs - 2310) / 290) * 370;
    }

    g?.clear();
    ground?.clear();

    const breathY = idleBreathScaleY(tMs);
    const drawCurlingSmoke = (cx: number, cy: number, ageP: number) => {
      if (!g || ageP <= 0 || ageP >= 1) return;
      for (let i = 0; i < 3; i += 1) {
        const lift = ageP * (0.45 + i * 0.15);
        const curl = Math.sin(ageP * Math.PI * 3 + i * 1.9) * 0.16;
        g.arc((cx + curl) * sq, (cy - lift) * sq, (0.12 + i * 0.05) * sq, i, i + Math.PI * 1.25).stroke({
          width: Math.max(2, 0.035 * sq),
          color: 0xcbd5e1,
          alpha: (1 - ageP) * 0.6,
          cap: 'round',
        });
      }
    };

    if (actorT < 1000) {
      const p0 = cubicOut(actorT / 1000);
      const sq0 = anticipationSquashScale(actorT / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      attacker.alpha = lerp(1, 0.2, p0);
      attacker.visible = true;
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0x94a3b8, 0xcbd5e1]);
      drawShrinkingShadow(ctx, A.x, A.y, 0.04);
      drawCurlingSmoke(A.x, A.y, actorT / 1000);

      once(state, 'smoke', tMs, 180, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: A.x,
          y: A.y,
          count: ctx.quality === 'high' ? 25 : ctx.quality === 'medium' ? 16 : 8,
          speedMin: 0.35,
          speedMax: 1.4,
          sizeMin: 0.06,
          sizeMax: 0.14,
          lifeMin: 0.45,
          lifeMax: 0.85,
          gravity: -0.25,
          colors: [0x64748b, 0x94a3b8, 0xcbd5e1],
          shape: 'dot',
        });
      });

      if (victim) {
        victim.x = 0;
        victim.y = 0;
        victim.scaleY = idleBreathScaleY(tMs, 260);
        victim.alpha = 1;
        victim.visible = true;
      }
    } else if (actorT < 2200) {
      const p1 = cubicInOut((actorT - 1000) / 1200);
      const shadow = lerpPoint(A, behindPos, p1);
      attacker.x = shadow.x;
      attacker.y = shadow.y;
      attacker.alpha = 0.16;
      const stride = Math.sin(((actorT - 1000) / 1200) * Math.PI);
      attacker.scaleX = 1 + 0.1 * stride;
      attacker.scaleY = 1 - 0.06 * stride;
      spawnMotionAfterimages(ctx, attacker, A, behindPos, p1, 0x64748b);
      drawShrinkingShadow(ctx, shadow.x, shadow.y, 0.05);

      // Dimmed spotlight focus builds on V
      ctx.setBoardDim(0.28 * p1);
      if (ctx.detail.dynamicGlow) {
        ctx.glowLights.push({
          x: 0,
          y: 0,
          radius: 1.05,
          color: 0xf8fafc,
          alpha: 0.32 * p1,
          isLight: ctx.detail.dynamicLight,
        });
      }

      if (g) {
        g.ellipse(shadow.x * sq, shadow.y * sq + 0.14 * sq, 0.28 * sq, 0.13 * sq).fill({
          color: 0x050811,
          alpha: 0.42,
        });
      }

      if (victim) {
        const lookPhase = (actorT - 1000) / 1200;
        const turnAngle =
          lookPhase < 0.5
            ? Math.sin((lookPhase / 0.5) * Math.PI) * -0.24
            : Math.sin(((lookPhase - 0.5) / 0.5) * Math.PI) * 0.24;
        victim.x = 0;
        victim.y = 0;
        victim.rotation = turnAngle;
        victim.scaleX = lookPhase > 0.48 && lookPhase < 0.88 ? -1 : 1;
        victim.scaleY = breathY;
      }
    } else if (actorT < 2600) {
      const reappearP = cubicOut((actorT - 2200) / 90);
      const stabP = expoOut((actorT - 2200) / 100);
      attacker.x = lerp(behindPos.x, d.x * 0.35, stabP);
      attacker.y = lerp(behindPos.y, d.y * 0.35, stabP);
      attacker.alpha = lerp(0.2, 1, reappearP);
      attacker.scaleX = 1.1;
      attacker.scaleY = 0.94;
      attacker.rotation = 0;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.08);
      ctx.setBoardDim(0.32);

      emitOrderedImpact(ctx, state, tMs, 2230, {
        flashAlpha: 0.46,
        flashColor: 0xfff1f2,
        hitStopMs: 80,
        shakeUnits: 0.04,
        shakeDurationMs: 240,
        sparkColors: [0xf43f5e, 0xffffff, 0x38bdf8],
        glowColor: 0xf43f5e,
      });

      if (g) {
        const daggerAngle = Math.atan2(-d.y, -d.x);
        const cx = lerp(behindPos.x, 0, stabP) * sq;
        const cy = lerp(behindPos.y, 0, stabP) * sq;
        const bladeLen = 0.5 * sq;
        const bsx = cx - Math.cos(daggerAngle) * 0.2 * sq;
        const bsy = cy - Math.sin(daggerAngle) * 0.2 * sq;
        const bex = cx + Math.cos(daggerAngle) * bladeLen;
        const bey = cy + Math.sin(daggerAngle) * bladeLen;
        g.moveTo(bsx, bsy)
          .lineTo(bex, bey)
          .stroke({ width: Math.max(3.5, 0.055 * sq), color: 0xe2e8f0, alpha: 1, cap: 'round' });

        // Section 14: Steel blade reflection glint moving along the dagger edge
        const reflP = ((tMs - 2200) % 240) / 240;
        const rx = lerp(bsx, bex, reflP);
        const ry = lerp(bsy, bey, reflP);
        g.circle(rx, ry, 0.055 * sq).fill({ color: 0xffffff, alpha: 0.95 });

        // Red-white slash line (0.8 units) across victim
        const slashAlpha = tMs < 2480 ? 1 : 1 - (tMs - 2480) / 120;
        const sx = (p.x * 0.4 - d.x * 0.2) * sq;
        const sy = (p.y * 0.4 - d.y * 0.2) * sq;
        const ex = (-p.x * 0.4 + d.x * 0.2) * sq;
        const ey = (-p.y * 0.4 + d.y * 0.2) * sq;
        g.moveTo(sx, sy).lineTo(ex, ey).stroke({
          width: Math.max(7, 0.11 * sq),
          color: 0xf43f5e,
          alpha: slashAlpha * 0.88,
          cap: 'round',
        });
        g.moveTo(sx, sy).lineTo(ex, ey).stroke({
          width: Math.max(3, 0.045 * sq),
          color: 0xffffff,
          alpha: slashAlpha,
          cap: 'round',
        });
      }

      if (victim) {
        victim.scaleX = 1;
        victim.scaleY = 1;
        victim.rotation = 0;
        victim.tint = 0xffcbd5;
      }
    } else if (actorT < 3800) {
      const slowT = mapReactionSlowMo(actorT);
      attacker.x = d.x * 0.35;
      attacker.y = d.y * 0.35;
      attacker.alpha = 1;
      attacker.scaleX = 1;
      attacker.scaleY = breathY;
      ctx.setBoardDim(lerp(0.32, 0.1, (slowT - 2600) / 1200));
      drawCurlingSmoke(0, 0, (slowT - 2600) / 1200);
      emitOrderedImpact(ctx, state, tMs, 2230);

      if (victim) {
        if (slowT < 2900) {
          victim.x = 0;
          victim.y = 0;
          victim.tint = 0x94a3b8;
          victim.alpha = 1;
        } else {
          const sinkP = cubicIn((slowT - 2900) / 860);
          victim.x = 0;
          victim.y = sinkP * 0.45;
          victim.tint = 0x64748b;
          victim.alpha = Math.max(0, 1 - sinkP);
          victim.visible = victim.alpha > 0.01;
          once(state, 'dagger_shards', tMs, 3450, () => {
            if (victim) emitMaterialVictimShards(ctx, victim.x, victim.y, victim.color);
          });
        }
      }
    } else {
      ctx.setBoardDim(0);
      settleWalkToD(ctx, tMs, { x: d.x * 0.35, y: d.y * 0.35 });
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.05);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: fading smoke ring on victim square
    const afterA = getAftermathAlpha(tMs, 2320);
    if (ground && afterA > 0) {
      ground.ellipse(0, 0.12 * sq, 0.42 * sq, 0.24 * sq).stroke({
        width: Math.max(3, 0.06 * sq),
        color: 0x94a3b8,
        alpha: afterA * 0.55,
      });
    }
  },
});

/**
 * P3. Shield Bash (`shield-bash`)
 * Section 12/13/14: 8% squash+gather, travel stretch+LOD afterimages (6/3/0)+dust wake,
 * 100ms hit-stop kept, dented-metal sparks, compression ring, 0.5x->7/6x slow-mo, material shards, skid marks aftermath.
 */
export const shieldBashAnimation = createTimelineAnimation({
  id: 'shield-bash',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, d, p, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_raise', tMs, 300, () =>
      ctx.emitSound('shield_raise', 300, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    once(state, 's_charge', tMs, 1100, () =>
      ctx.emitSound('charge', 1100, { layers: ['cue'] })
    );
    once(state, 's_clang', tMs, 2200, () =>
      ctx.emitSound('clang', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_whoosh', tMs, 2650, () =>
      ctx.emitSound('whoosh', 2650, { layers: ['debris_tail'] })
    );

    // Keep Shield Bash's spec 100ms hit-stop right after collision (2230..2330)
    let actorT = tMs;
    if (tMs > 2230 && tMs <= 2330) {
      actorT = 2230;
    } else if (tMs > 2330 && tMs <= 2600) {
      actorT = 2230 + ((tMs - 2330) / 270) * 370;
    }

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);
    const chargeEnd = { x: -d.x * 0.6, y: -d.y * 0.6 };
    let shieldAlpha = 1;
    let shieldPos = { x: attacker.x + d.x * 0.32, y: attacker.y + d.y * 0.32 };

    if (actorT < 1000) {
      const p0 = cubicOut(actorT / 1000);
      const sq0 = anticipationSquashScale(actorT / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = lerp(1, 0.85, p0) * sq0.scaleY * breathY;
      attacker.scaleX = lerp(1, 1.08, p0);
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfde68a, 0xd97706]);
      drawShrinkingShadow(ctx, A.x, A.y, 0.02);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 300);
      shieldPos = {
        x: A.x + d.x * 0.34,
        y: A.y + d.y * 0.34 + (1 - p0) * 0.25,
      };
      shieldAlpha = p0;
    } else if (actorT < 2200) {
      const tC = (actorT - 1000) / 1200;
      const chargeP = cubicIn(tC);
      const pos = lerpPoint(A, chargeEnd, chargeP);
      attacker.x = pos.x;
      attacker.y = pos.y;
      attacker.scaleY = 0.85;
      attacker.scaleX = 1.1; // 10% forward charge stretch
      drawShrinkingShadow(ctx, pos.x, pos.y, 0.08);
      shieldPos = { x: pos.x + d.x * 0.34, y: pos.y + d.y * 0.34 };

      // Section 12 LOD afterimages (6 High, 3 Medium, 0 Low)
      spawnMotionAfterimages(ctx, attacker, A, chargeEnd, tC, 0xfde68a);

      // Section 14: Dust wake behind charging shield pawn
      const wakeIdx = Math.floor((actorT - 1000) / 180);
      once(state, `wake_${wakeIdx}`, tMs, 1000 + wakeIdx * 180, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: pos.x - d.x * 0.28,
          y: pos.y + 0.22,
          count: ctx.quality === 'high' ? 6 : 3,
          speedMin: 0.25,
          speedMax: 0.85,
          colors: [0xd6d3d1, 0xfef3c7],
          sizeMin: 0.04,
          sizeMax: 0.09,
          lifeMin: 0.35,
          lifeMax: 0.65,
          shape: 'dot',
        });
      });
    } else if (actorT < 2600) {
      attacker.x = chargeEnd.x;
      attacker.y = chargeEnd.y;
      attacker.scaleY = 0.92;
      attacker.scaleX = 1.05;
      drawShrinkingShadow(ctx, chargeEnd.x, chargeEnd.y, 0.04);
      shieldPos = { x: chargeEnd.x + d.x * 0.38, y: chargeEnd.y + d.y * 0.38 };

      emitOrderedImpact(ctx, state, tMs, 2220, {
        flashAlpha: 0.52,
        flashColor: 0xfef9c3,
        hitStopMs: 100, // keep Shield Bash's spec 100ms hit-stop
        shakeUnits: 0.1,
        shakeDurationMs: 320,
        sparkColors: [0xf59e0b, 0xfde68a, 0xffffff, 0x94a3b8],
        glowColor: 0xf59e0b,
      });

      // Ring + Section 14 compression ring shockwave (0 -> 1.2)
      if (g) {
        const ringP = clamp((tMs - 2200) / 380, 0, 1);
        const radius = lerp(0, 1.2, cubicOut(ringP)) * sq;
        g.circle(0, 0, Math.max(1, radius)).stroke({
          width: Math.max(2, (1 - ringP) * 0.14 * sq),
          color: 0xfde68a,
          alpha: (1 - ringP) * 0.95,
        });
        g.circle(0, 0, Math.max(1, radius * 0.72)).stroke({
          width: Math.max(1.5, (1 - ringP) * 0.07 * sq),
          color: 0xffffff,
          alpha: (1 - ringP) * 0.75,
        });
      }
    } else if (actorT < 3800) {
      const slowT = mapReactionSlowMo(actorT);
      attacker.x = chargeEnd.x;
      attacker.y = chargeEnd.y;
      attacker.scaleY = lerp(0.92, 1, clamp((slowT - 2600) / 400, 0, 1)) * breathY;
      attacker.scaleX = lerp(1.05, 1, clamp((slowT - 2600) / 400, 0, 1));
      shieldPos = { x: chargeEnd.x + d.x * 0.34, y: chargeEnd.y + d.y * 0.34 };
      shieldAlpha = Math.max(0, 1 - (slowT - 2600) / 600);
      emitOrderedImpact(ctx, state, tMs, 2220);

      if (victim) {
        const flyP = clamp((slowT - 2600) / 1000, 0, 1); // gone by 3600
        const dist = 3.0 * cubicOut(flyP);
        victim.x = d.x * dist;
        victim.y = d.y * dist;
        victim.rotation = flyP * Math.PI * 4;
        const sc = lerp(1, 0.3, flyP);
        victim.scaleX = sc;
        victim.scaleY = sc;
        victim.alpha = flyP >= 1 ? 0 : 1 - Math.pow(flyP, 2.2);
        victim.visible = victim.alpha > 0.01;

        once(state, 'bash_shards', tMs, 3450, () => {
          if (victim) emitMaterialVictimShards(ctx, victim.x, victim.y, victim.color);
        });
      }
    } else {
      shieldAlpha = 0;
      settleWalkToD(ctx, tMs, chargeEnd);
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, attacker.y, 0.04);
      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: twin skid marks along attack axis
    const afterA = getAftermathAlpha(tMs, 2320);
    if (ground && afterA > 0) {
      for (const lat of [-0.14, 0.14]) {
        ground
          .moveTo((-0.4 * d.x + p.x * lat) * sq, (-0.4 * d.y + p.y * lat) * sq)
          .lineTo((0.55 * d.x + p.x * lat) * sq, (0.55 * d.y + p.y * lat) * sq)
          .stroke({ width: Math.max(2.5, 0.05 * sq), color: 0x1e293b, alpha: afterA * 0.65, cap: 'round' });
      }
    }

    if (g && shieldAlpha > 0.01) {
      const sx = shieldPos.x * sq;
      const sy = shieldPos.y * sq;
      const rx = 0.28 * sq;
      const ry = 0.4 * sq;
      const pts: number[] = [];
      for (let i = 0; i < 16; i += 1) {
        const a = (i / 16) * Math.PI * 2;
        const lx = Math.cos(a) * rx;
        const ly = Math.sin(a) * ry;
        pts.push(sx + d.x * lx + p.x * ly, sy + d.y * lx + p.y * ly);
      }
      g.poly(pts)
        .fill({ color: 0xb45309, alpha: shieldAlpha * 0.9 })
        .stroke({ width: Math.max(3, 0.06 * sq), color: 0xfde68a, alpha: shieldAlpha });
      g.circle(sx, sy, 0.1 * sq).fill({ color: 0xfef08a, alpha: shieldAlpha });
    }
  },
});

/**
 * P4. Pawn Uprising (`pawn-uprising`)
 * Section 12/13/14: 8% squash+gather, waving flag cloth ripple, footstep dust per ghost,
 * ordered impact, 0.5x->7/6x slow-mo, material shards, scattered tiny footprints aftermath.
 */
export const pawnUprisingAnimation = createTimelineAnimation({
  id: 'pawn-uprising',
  durationMs: 4500,
  step: (ctx, tMs, state) => {
    const { attacker, victim, A, D, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_horn', tMs, 0, () =>
      ctx.emitSound('horn_short', 0, { panOffsetX: A.x * 0.12, layers: ['cue'] })
    );
    for (let i = 0; i < 5; i += 1) {
      const popMs = 1000 + i * 150;
      once(state, `s_pop_${i}`, tMs, popMs, () => ctx.emitSound('pop', popMs, { layers: ['cue'] }));
    }
    once(state, 's_stomp', tMs, 2200, () =>
      ctx.emitSound('stomp', 2200, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_cheer', tMs, 3500, () =>
      ctx.emitSound('cheer', 3500, { layers: ['debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    const ghostTargets = Array.from({ length: 5 }, (_, i) => {
      const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
      return { x: Math.cos(angle) * 1.0, y: Math.sin(angle) * 1.0 };
    });

    const drawRipplingFlag = (alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const fx = (A.x + 0.25) * sq;
      const fy = (A.y - 0.1) * sq;
      const wave1 = Math.sin(tMs * 0.018) * 0.05 * sq;
      const wave2 = Math.cos(tMs * 0.022) * 0.06 * sq;
      g.moveTo(fx, fy + 0.3 * sq)
        .lineTo(fx, fy - 0.45 * sq)
        .stroke({ width: Math.max(2.5, 0.04 * sq), color: 0x92400e, alpha });
      g.poly([
        fx, fy - 0.45 * sq,
        fx + 0.2 * sq, fy - 0.4 * sq + wave1,
        fx + 0.38 * sq, fy - 0.34 * sq + wave2,
        fx + 0.2 * sq, fy - 0.24 * sq + wave1 * 0.6,
        fx, fy - 0.2 * sq,
      ]).fill({ color: 0x22c55e, alpha });
    };

    if (tMs < 1000) {
      const p0 = cubicOut(tMs / 1000);
      const sq0 = anticipationSquashScale(tMs / 1000);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleX = sq0.scaleX;
      attacker.scaleY = sq0.scaleY * breathY;
      emitAnticipationGather(ctx, state, tMs, A.x, A.y, [0xfacc15, 0x86efac]);
      if (victim) victim.scaleY = idleBreathScaleY(tMs, 250);

      if (ground) {
        ground.circle(A.x * sq, A.y * sq, 0.55 * sq * p0).fill({
          color: 0xfacc15,
          alpha: 0.34 * p0,
        });
      }
      drawRipplingFlag(p0);
    } else if (tMs < 2200) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      if (ground) {
        ground.circle(A.x * sq, A.y * sq, 0.55 * sq).fill({ color: 0xfacc15, alpha: 0.28 });
      }
      drawRipplingFlag(1 - clamp((tMs - 1900) / 300, 0, 1));

      for (let i = 0; i < 5; i += 1) {
        const spawnT = 1000 + i * 150;
        if (tMs < spawnT) continue;
        const riseP = cubicOut((tMs - spawnT) / 260);
        const gx = ghostTargets[i].x;
        const gy = ghostTargets[i].y + (1 - riseP) * 0.28;
        drawShrinkingShadow(ctx, gx, ghostTargets[i].y, (1 - riseP) * 0.3, 0.25);
        ctx.extraSprites.push(
          makeExtraSprite(attacker, {
            x: gx,
            y: gy,
            scaleX: 0.5,
            scaleY: 0.5,
            alpha: 0.85 * riseP,
            tint: 0x86efac,
          })
        );
        // Section 14: Footstep dust per ghost arrival
        once(state, `ghost_dust_${i}`, tMs, spawnT + 140, () => {
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: gx,
            y: ghostTargets[i].y + 0.16,
            count: ctx.quality === 'high' ? 6 : 3,
            speedMin: 0.25,
            speedMax: 0.7,
            colors: [0xd6d3d1, 0x86efac],
            sizeMin: 0.03,
            sizeMax: 0.06,
            lifeMin: 0.3,
            lifeMax: 0.5,
            shape: 'dot',
          });
        });
      }
    } else if (tMs < 2600) {
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      const leapP = cubicIn((tMs - 2200) / 180);
      for (let i = 0; i < 5; i += 1) {
        const h = Math.sin(leapP * Math.PI) * 0.45;
        const pos = lerpPoint(ghostTargets[i], { x: 0, y: 0 }, leapP);
        drawShrinkingShadow(ctx, pos.x, pos.y, h, 0.22);
        ctx.extraSprites.push(
          makeExtraSprite(attacker, {
            x: pos.x,
            y: pos.y - h,
            scaleX: 0.5 * (1 - 0.05 * Math.sin(leapP * Math.PI)),
            scaleY: 0.5 * (1 + 0.1 * Math.sin(leapP * Math.PI)),
            alpha: 0.88,
            tint: 0xfef08a,
          })
        );
      }

      emitOrderedImpact(ctx, state, tMs, 2360, {
        flashAlpha: 0.45,
        flashColor: 0xfef08a,
        hitStopMs: 80,
        shakeUnits: 0.08,
        shakeDurationMs: 280,
        sparkColors: [0xfde047, 0x86efac, 0xffffff],
        glowColor: 0xfacc15,
      });

      once(state, 'dust_burst', tMs, 2360, () => {
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: 0,
          count: ctx.quality === 'high' ? 40 : ctx.quality === 'medium' ? 24 : 10,
          speedMin: 0.8,
          speedMax: 2.8,
          sizeMin: 0.045,
          sizeMax: 0.1,
          lifeMin: 0.35,
          lifeMax: 0.7,
          colors: [0xfde047, 0x86efac, 0xd6d3d1],
          shape: 'dot',
        });
      });
    } else if (tMs < 3800) {
      const slowT = mapReactionSlowMo(tMs);
      attacker.x = A.x;
      attacker.y = A.y;
      attacker.scaleY = breathY;
      emitOrderedImpact(ctx, state, tMs, 2360);
      const reactP = (slowT - 2600) / 1200;

      const bounce = Math.abs(Math.sin(reactP * Math.PI * 2)) * 0.38;
      for (let i = 0; i < 5; i += 1) {
        const angle = (i / 5) * Math.PI * 2;
        const spread = 0.24 * (1 - reactP * 0.4);
        ctx.extraSprites.push(
          makeExtraSprite(attacker, {
            x: Math.cos(angle) * spread,
            y: Math.sin(angle) * spread - bounce,
            scaleX: 0.5,
            scaleY: 0.5,
            alpha: 0.85,
            tint: 0x86efac,
          })
        );
      }

      if (victim) {
        const flatP = cubicOut(Math.min(1, reactP * 1.35));
        const fadeP = clamp((reactP - 0.55) / 0.42, 0, 1);
        victim.scaleY = lerp(1, 0.05, flatP);
        victim.scaleX = lerp(1, 1.3, flatP);
        victim.y = lerp(0, 0.32, flatP);
        victim.alpha = 1 - fadeP;
        victim.visible = victim.alpha > 0.01;
        once(state, 'uprising_shards', tMs, 3400, () => {
          if (victim) emitMaterialVictimShards(ctx, 0, 0.25, victim.color);
        });
      }
    } else {
      const mergeP = cubicInOut((tMs - 3800) / 700);
      const hopArc = -Math.sin(mergeP * Math.PI) * 0.55;
      attacker.x = lerp(A.x, D.x, mergeP);
      attacker.y = lerp(A.y, D.y, mergeP) + hopArc;
      attacker.scaleY = breathY;
      drawShrinkingShadow(ctx, attacker.x, lerp(A.y, D.y, mergeP), -hopArc);

      if (mergeP < 0.7) {
        const m = mergeP / 0.7;
        for (let i = 0; i < 5; i += 1) {
          const angle = (i / 5) * Math.PI * 2;
          const start = { x: Math.cos(angle) * 0.18, y: Math.sin(angle) * 0.18 };
          const pos = lerpPoint(start, { x: attacker.x, y: attacker.y }, m);
          ctx.extraSprites.push(
            makeExtraSprite(attacker, {
              x: pos.x,
              y: pos.y,
              scaleX: 0.5,
              scaleY: 0.5,
              alpha: 0.8 * (1 - m),
              tint: 0x86efac,
            })
          );
        }
      }

      if (victim) {
        victim.alpha = 0;
        victim.visible = false;
      }
    }

    // Section 14 Aftermath: scattered tiny footprints around V
    const afterA = getAftermathAlpha(tMs, 2400);
    if (ground && afterA > 0) {
      const prints = [
        [-0.22, -0.14],
        [0.18, -0.16],
        [-0.24, 0.18],
        [0.2, 0.22],
        [0.02, -0.26],
        [-0.08, 0.26],
      ];
      for (const [ox, oy] of prints) {
        ground.ellipse(ox * sq, oy * sq, 0.045 * sq, 0.025 * sq).fill({
          color: 0x1e293b,
          alpha: afterA * 0.65,
        });
      }
    }
  },
});

