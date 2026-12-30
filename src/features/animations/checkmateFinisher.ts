import { cubicIn, cubicInOut, cubicOut, expoOut } from './camera.ts';
import {
  clamp,
  createTimelineAnimation,
  drawShrinkingShadow,
  emitOrderedImpact,
  idleBreathScaleY,
  lerp,
  makeExtraSprite,
  once,
} from './helpers.ts';

/**
 * Section 9 + Spec Override + Section 12/13/14: Checkmate Finisher (`checkmate-finisher`, 6000 ms)
 * Plays on any move that gives checkmate.
 * Spec conflict resolutions:
 * - Camera stays 1x full board until 2800 ms, then zooms in on the mated king.
 * - Never remove or shatter the mated king (`victim.visible` remains `true`, no victim shards!).
 * - Detail layers: converging light ribbons (`isLight`), crown metal bounce, LOD layered confetti (300/150/60), spotlight aftermath.
 */
export const checkmateFinisherAnimation = createTimelineAnimation({
  id: 'checkmate-finisher',
  durationMs: 6000,
  step: (ctx, tMs, state) => {
    const { attacker, victim, D, sq } = ctx;
    const g = ctx.effectsLayer;
    const ground = ctx.groundLayer;

    once(state, 's_hb', tMs, 0, () =>
      ctx.emitSound('heartbeat', 0, { layers: ['low_thump'] })
    );
    once(state, 's_rise', tMs, 1200, () =>
      ctx.emitSound('rise', 1200, { layers: ['cue'] })
    );
    once(state, 's_boom', tMs, 2800, () =>
      ctx.emitSound('boom', 2800, { layers: ['sharp_hit', 'low_thump'] })
    );
    once(state, 's_crown', tMs, 3900, () =>
      ctx.emitSound('crown_drop', 3900, { layers: ['debris_tail'] })
    );
    once(state, 's_fanfare', tMs, 4800, () =>
      ctx.emitSound('fanfare', 4800, { layers: ['cue', 'debris_tail'] })
    );

    g?.clear();
    ground?.clear();
    const breathY = idleBreathScaleY(tMs);

    attacker.x = D.x;
    attacker.y = D.y;
    attacker.rotation = 0;
    attacker.scaleX = 1;
    attacker.scaleY = tMs < 1200 || tMs >= 4800 ? breathY : 1;
    attacker.alpha = 1;
    attacker.visible = true;
    drawShrinkingShadow(ctx, D.x, D.y, 0.02);

    const allies =
      ctx.winningPieces.length > 0
        ? ctx.winningPieces
        : [{ square: 'd1', type: attacker.type, color: attacker.color, x: D.x, y: D.y }];

    const drawGoldCrown = (cx: number, cy: number, rot: number, alpha: number) => {
      if (!g || alpha <= 0.01) return;
      const px = cx * sq;
      const py = cy * sq;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const rx = (lx: number, ly: number) => px + (lx * cos - ly * sin) * sq;
      const ry = (lx: number, ly: number) => py + (lx * sin + ly * cos) * sq;
      g.poly([
        rx(-0.18, 0.08), ry(-0.18, 0.08),
        rx(-0.2, -0.1), ry(-0.2, -0.1),
        rx(-0.08, -0.02), ry(-0.08, -0.02),
        rx(0, -0.14), ry(0, -0.14),
        rx(0.08, -0.02), ry(0.08, -0.02),
        rx(0.2, -0.1), ry(0.2, -0.1),
        rx(0.18, 0.08), ry(0.18, 0.08),
      ])
        .fill({ color: 0xfacc15, alpha })
        .stroke({ width: 2, color: 0x78350f, alpha });
    };

    if (tMs < 1200) {
      const p0 = cubicOut(tMs / 1000);
      ctx.setBoardDim(0.6 * p0);
      ctx.setBanner(null, 0);

      if (g) {
        const beat = (tMs % 600) / 600;
        const pulseR = (0.35 + beat * 0.45) * sq;
        g.circle(0, 0, pulseR).stroke({
          width: 3,
          color: 0xf43f5e,
          alpha: (1 - beat) * 0.72,
        });
      }

      if (victim) {
        victim.x = 0;
        victim.y = 0;
        victim.rotation = 0;
        victim.scaleY = breathY;
        victim.alpha = 1;
        victim.visible = true;
      }
    } else if (tMs < 2800) {
      const p1 = (tMs - 1200) / 1600;
      ctx.setBoardDim(0.6);
      ctx.setBanner(null, 0);

      if (victim) {
        victim.scaleY = 1;
        victim.visible = true;
      }

      // Section 14: Converging light ribbons + dynamic glow on winning pieces
      for (const wp of allies) {
        ctx.extraSprites.push(
          makeExtraSprite(
            { color: wp.color, type: wp.type },
            {
              x: wp.x,
              y: wp.y,
              alpha: 1,
              tint: 0xfef08a,
            }
          )
        );
        if (ctx.detail.dynamicGlow) {
          ctx.glowLights.push({
            x: wp.x,
            y: wp.y,
            radius: 0.75,
            color: 0xfacc15,
            alpha: 0.35 + 0.14 * Math.sin(tMs * 0.01),
            isLight: ctx.detail.dynamicLight,
          });
        }
        if (g) {
          g.circle(wp.x * sq, wp.y * sq, 0.48 * sq).fill({
            color: 0xfacc15,
            alpha: 0.28 + 0.14 * Math.sin(tMs * 0.01),
          });
          const bx = lerp(wp.x, 0, cubicIn(p1)) * sq;
          const by = lerp(wp.y, 0, cubicIn(p1)) * sq;
          const mx = (wp.x * sq + bx) / 2 - by * 0.08;
          const my = (wp.y * sq + by) / 2 + bx * 0.08;
          g.moveTo(wp.x * sq, wp.y * sq).quadraticCurveTo(mx, my, bx, by).stroke({
            width: Math.max(4, 0.1 * sq),
            color: 0xf0c95c,
            alpha: 0.55,
            cap: 'round',
          });
          g.moveTo(wp.x * sq, wp.y * sq).quadraticCurveTo(mx, my, bx, by).stroke({
            width: Math.max(2, 0.04 * sq),
            color: 0xffffff,
            alpha: 0.9,
            cap: 'round',
          });
        }
      }
    } else if (tMs < 3400) {
      const p2 = (tMs - 2800) / 600;
      ctx.setBoardDim(0.6);
      ctx.setBanner(null, 0);

      for (const wp of allies) {
        ctx.extraSprites.push(
          makeExtraSprite(
            { color: wp.color, type: wp.type },
            { x: wp.x, y: wp.y, alpha: 1, tint: 0xfef08a }
          )
        );
        if (g && p2 < 0.75) {
          const bAlpha = 1 - p2 / 0.75;
          g.moveTo(wp.x * sq, wp.y * sq).lineTo(0, 0).stroke({
            width: Math.max(4, 0.1 * sq),
            color: 0xfef08a,
            alpha: bAlpha * 0.85,
            cap: 'round',
          });
        }
      }

      // Flash -> hit-stop -> sparks -> smoke (never shattering the mated king!)
      emitOrderedImpact(ctx, state, tMs, 2810, {
        flashAlpha: 0.6,
        flashColor: 0xffffff,
        hitStopMs: 80,
        shakeUnits: 0.2,
        shakeDurationMs: 420,
        sparkColors: [0xfacc15, 0xfef08a, 0xffffff],
        glowColor: 0xfacc15,
        emitShardsAtImpact: false,
      });

      if (g) {
        const ringP = expoOut(p2);
        g.circle(0, 0, ringP * 4.0 * sq).stroke({
          width: Math.max(3, 0.16 * sq * (1 - p2)),
          color: 0xf0c95c,
          alpha: 1 - p2,
        });
      }
      if (victim) victim.visible = true;
    } else if (tMs < 4800) {
      ctx.setBoardDim(0.6);
      ctx.setBanner(null, 0);
      emitOrderedImpact(ctx, state, tMs, 2810, { emitShardsAtImpact: false });

      if (victim) {
        victim.visible = true;
        victim.alpha = 1;
        const toppleP = cubicInOut(clamp((tMs - 3650) / 1000, 0, 1));
        victim.rotation = (Math.PI / 2) * toppleP;
        victim.x = 0.14 * toppleP;
        victim.y = 0.18 * toppleP;
      }

      if (g) {
        g.moveTo(-0.22 * sq, -0.32 * sq)
          .lineTo(0.02 * sq, -0.04 * sq)
          .lineTo(-0.12 * sq, 0.24 * sq)
          .stroke({ width: 3, color: 0x0f172a, alpha: 0.92, cap: 'round' });
        g.moveTo(0.02 * sq, -0.04 * sq)
          .lineTo(0.24 * sq, 0.18 * sq)
          .stroke({ width: 2.5, color: 0xf43f5e, alpha: 0.85, cap: 'round' });
      }

      // Section 14: Crown metal double bounce + metallic glint sparks
      if (tMs >= 3750) {
        const dropP = cubicOut(clamp((tMs - 3750) / 480, 0, 1));
        const b1 = Math.abs(Math.sin(clamp((tMs - 4180) / 260, 0, 1) * Math.PI)) * 0.16;
        const b2 = Math.abs(Math.sin(clamp((tMs - 4440) / 180, 0, 1) * Math.PI)) * 0.06;
        const cy = lerp(-0.32, 0.34, cubicIn(dropP)) - b1 - b2;
        const cx = lerp(0.05, -0.36, dropP);
        drawShrinkingShadow(ctx, cx, 0.34, 0.34 - cy, 0.35);
        drawGoldCrown(cx, cy, lerp(0, -0.65, dropP), 1);
        once(state, 'crown_clink', tMs, 4180, () => {
          ctx.particles.emitBurst({
            quality: ctx.quality,
            rng: ctx.rng,
            x: -0.34,
            y: 0.32,
            count: ctx.quality === 'high' ? 10 : 5,
            speedMin: 0.5,
            speedMax: 1.4,
            colors: [0xfacc15, 0xffffff],
            shape: 'spark',
          });
        });
      }
    } else {
      const p4 = (tMs - 4800) / 1200;
      ctx.setBoardDim(0.6 * (1 - cubicOut(p4)));
      ctx.setBanner('Checkmate', clamp((tMs - 4800) / 350, 0, 1));

      if (victim) {
        victim.visible = true;
        victim.alpha = 1;
        victim.rotation = Math.PI / 2;
        victim.x = 0.14;
        victim.y = 0.18;
      }

      // Section 14 Aftermath: Golden spotlight beam pooling over fallen king
      if (ground) {
        const spotA = clamp((tMs - 4800) / 300, 0, 1) * (1 - clamp((tMs - 5600) / 400, 0, 1));
        ground.circle(0.14 * sq, 0.18 * sq, 0.78 * sq).fill({
          color: 0xfef08a,
          alpha: 0.24 * spotA,
        });
        ground.circle(0.14 * sq, 0.18 * sq, 0.45 * sq).fill({
          color: 0xfacc15,
          alpha: 0.18 * spotA,
        });
      }
      if (ctx.detail.dynamicGlow) {
        ctx.glowLights.push({
          x: 0.14,
          y: 0.18,
          radius: 1.05,
          color: 0xfef08a,
          alpha: 0.42 * (1 - p4 * 0.45),
          isLight: ctx.detail.dynamicLight,
        });
      }

      drawGoldCrown(-0.36, 0.34, -0.65, 1 - p4 * 0.4);

      // Section 12 + 14: Layered confetti capped strictly to LOD budget (300 High / 150 Medium / 60 Low)
      once(state, 'confetti_a', tMs, 4820, () => {
        const fgCount = ctx.quality === 'high' ? 110 : ctx.quality === 'medium' ? 60 : 25;
        const bgCount = ctx.quality === 'high' ? 80 : ctx.quality === 'medium' ? 40 : 15;
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: -1.8,
          count: fgCount,
          speedMin: 1.0,
          speedMax: 3.4,
          angleMin: 0,
          angleMax: Math.PI * 2,
          gravity: 1.55,
          drag: 0.97,
          sizeMin: 0.055,
          sizeMax: 0.095,
          lifeMin: 0.9,
          lifeMax: 1.25,
          colors: [0xfacc15, 0xfef08a, 0xf43f5e, 0xffffff],
          shape: 'diamond',
        });
        ctx.particles.emitBurst({
          quality: ctx.quality,
          rng: ctx.rng,
          x: 0,
          y: -2.0,
          count: bgCount,
          speedMin: 0.6,
          speedMax: 2.1,
          angleMin: 0,
          angleMax: Math.PI * 2,
          gravity: 1.15,
          drag: 0.98,
          sizeMin: 0.03,
          sizeMax: 0.055,
          lifeMin: 1.0,
          lifeMax: 1.35,
          colors: [0xfef08a, 0x38bdf8, 0xffffff],
          shape: 'dot',
        });
      });
    }
  },
  finish: (ctx) => {
    ctx.attacker.x = ctx.D.x;
    ctx.attacker.y = ctx.D.y;
    ctx.attacker.rotation = 0;
    ctx.attacker.scaleX = 1;
    ctx.attacker.scaleY = 1;
    ctx.attacker.alpha = 1;
    ctx.attacker.visible = true;

    // Spec Section 9: The mated king is never removed.
    if (ctx.victim) {
      ctx.victim.x = 0;
      ctx.victim.y = 0;
      ctx.victim.rotation = 0;
      ctx.victim.scaleX = 1;
      ctx.victim.scaleY = 1;
      ctx.victim.alpha = 1;
      ctx.victim.tint = 0xffffff;
      ctx.victim.visible = true;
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
  },
});

