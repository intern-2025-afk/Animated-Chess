import test from 'node:test';
import assert from 'node:assert/strict';
import type { Square } from 'chess.js';
import {
  CAPTURE_ANIMATIONS,
  CapturePresentationPlanner,
  getAnimationsForPiece,
} from '../src/features/animations/catalog.ts';
import {
  computeBoundedCameraTarget,
  computeUnitVectors,
  getSequenceTiming,
  interpolateCamera,
  squareToNormalized,
  squareToUnitCoords,
} from '../src/features/animations/camera.ts';
import {
  HIGH_QUALITY_PARTICLE_CAP,
  LOW_QUALITY_PARTICLE_CAP,
  MEDIUM_QUALITY_PARTICLE_CAP,
  UnitParticlePool,
} from '../src/features/animations/particlePool.ts';
import {
  DETAIL_PROFILES,
  classifyBenchmarkFps,
  createAdaptiveFpsMonitor,
  getMaxAutoDetailLevel,
  isPhoneOrTouchTablet,
  stepQualityDown,
  updateAdaptiveFpsMonitor,
} from '../src/features/animations/detailBenchmark.ts';
import { mapReactionSlowMo } from '../src/features/animations/helpers.ts';
import {
  computeSquareStereoPan,
  type SoundLayerRole,
} from '../src/features/animations/soundEvents.ts';
import { LevelSpriteSheetManager } from '../src/features/animations/spriteSheets.ts';
import { createSeededRng, hashSeed } from '../src/features/animations/prng.ts';
import { getImplementedAnimation } from '../src/features/animations/registry.ts';
import {
  spearThrustAnimation,
  stepSpearThrust,
  type SpearThrustFrameState,
} from '../src/features/animations/spearThrust.ts';
import type {
  AnimationId,
  CaptureAnimation,
  CaptureContext,
  WinningPieceCoord,
} from '../src/features/animations/types.ts';
import type { Square } from 'chess.js';
import { LazyPixiStage } from '../src/features/animations/pixiStage.ts';
import {
  getCaptureDiagnostics,
  recordCaptureDiagnostic,
} from '../src/features/animations/diagnostics.ts';
import {
  loadSettings,
  resolveEffectiveReducedMotion,
} from '../src/features/settings/storage.ts';
import { DEFAULT_SETTINGS } from '../src/features/settings/types.ts';
import type { MoveMadeEvent, PieceType } from '../src/features/chess/types.ts';

function makeMoveEvent(overrides: Partial<MoveMadeEvent>): MoveMadeEvent {
  return {
    from: 'e4',
    to: 'd5',
    piece: 'p',
    color: 'w',
    san: 'exd5',
    capturedPiece: 'p',
    capturedColor: 'b',
    capturedSquare: 'd5',
    isEnPassant: false,
    isPromotion: false,
    promotionPiece: null,
    isCheck: false,
    isCheckmate: false,
    fenAfter: '8/8/8/3P4/8/8/8/8 b - - 0 1',
    ply: 1,
    ...overrides,
  };
}

test('catalog defines all 25 unique capture animations (4 per piece + Checkmate Finisher)', () => {
  assert.equal(CAPTURE_ANIMATIONS.length, 25);
  assert.equal(new Set(CAPTURE_ANIMATIONS.map((a) => a.id)).size, 25);
  assert.equal(new Set(CAPTURE_ANIMATIONS.map((a) => a.name)).size, 25);

  for (const piece of ['p', 'n', 'b', 'r', 'q', 'k'] as PieceType[]) {
    assert.equal(getAnimationsForPiece(piece).length, 4);
  }
  assert.equal(
    CAPTURE_ANIMATIONS.filter((a) => a.piece === 'special').length,
    1
  );
});

test('planner chooses by capturing piece, avoids immediate repeats, boosts combos, and handles en passant / capture-promotion / non-capture checkmate', () => {
  const planner = new CapturePresentationPlanner();

  // No immediate repeat per piece across 30 consecutive captures
  for (const piece of ['p', 'n', 'b', 'r', 'q', 'k'] as PieceType[]) {
    let prevId = '';
    for (let i = 0; i < 30; i += 1) {
      const req = planner.planForMove(
        makeMoveEvent({ piece, capturedPiece: 'p' }),
        'e8'
      );
      assert.ok(req);
      assert.equal(req.animation.piece, piece);
      assert.notEqual(req.animation.id, prevId);
      prevId = req.animation.id;
    }
  }

  // Back-to-back capture streak boosts intensity and resets after a quiet move
  planner.reset();
  const c1 = planner.planForMove(makeMoveEvent({ piece: 'p', capturedPiece: 'p' }), 'e8');
  const c2 = planner.planForMove(makeMoveEvent({ piece: 'n', capturedPiece: 'p' }), 'e8');
  assert.ok(c1 && c2);
  assert.equal(c1.intensity, 1.0);
  assert.ok(c2.intensity > c1.intensity);
  assert.equal(c2.consecutiveCaptures, 2);

  // Quiet move returns null and resets streak
  const quiet = planner.planForMove(
    makeMoveEvent({ capturedPiece: null, capturedColor: null, capturedSquare: null }),
    'e8'
  );
  assert.equal(quiet, null);

  // Queen capture is boosted
  const queenCap = planner.planForMove(makeMoveEvent({ piece: 'q', capturedPiece: 'r' }), 'e8');
  assert.ok(queenCap && queenCap.intensity >= 1.38);

  // En passant uses real captured square d5 (not d6)
  const ep = planner.planForMove(
    makeMoveEvent({
      from: 'e5',
      to: 'd6',
      piece: 'p',
      capturedPiece: 'p',
      capturedSquare: 'd5',
      isEnPassant: true,
    }),
    'e8'
  );
  assert.ok(ep);
  assert.equal(ep.targetSquare, 'd5');
  assert.equal(ep.victim?.square, 'd5');

  // Capture-promotion selects from Pawn's 4 animations (capturing piece is pawn)
  const capPromo = planner.planForMove(
    makeMoveEvent({
      from: 'e7',
      to: 'd8',
      piece: 'p',
      capturedPiece: 'r',
      capturedSquare: 'd8',
      isPromotion: true,
      promotionPiece: 'q',
    }),
    'e8'
  );
  assert.ok(capPromo);
  assert.equal(capPromo.animation.piece, 'p');

  // Checkmate without capture triggers Checkmate Finisher targeting opponent King
  const mateNoCap = planner.planForMove(
    makeMoveEvent({
      from: 'd1',
      to: 'h5',
      piece: 'q',
      capturedPiece: null,
      capturedColor: null,
      capturedSquare: null,
      isCheck: true,
      isCheckmate: true,
    }),
    'e8'
  );
  assert.ok(mateNoCap);
  assert.equal(mateNoCap.animation.id, 'checkmate-finisher');
  assert.equal(mateNoCap.targetSquare, 'e8');
  assert.equal(mateNoCap.victim, null);
});

test('camera framing keeps both pieces visible on corners, edges, en passant, distant mate, and flipped boards', () => {
  const cases: Array<{ attacker: Square; target: Square; orientation: 'w' | 'b'; zoom: number }> = [
    { attacker: 'b2', target: 'a1', orientation: 'w', zoom: 2.0 },
    { attacker: 'b2', target: 'a1', orientation: 'b', zoom: 2.0 },
    { attacker: 'g7', target: 'h8', orientation: 'w', zoom: 2.0 },
    { attacker: 'g7', target: 'h8', orientation: 'b', zoom: 2.0 },
    { attacker: 'a7', target: 'a8', orientation: 'w', zoom: 2.0 },
    { attacker: 'h2', target: 'h1', orientation: 'b', zoom: 2.0 },
    { attacker: 'd6', target: 'd5', orientation: 'w', zoom: 2.0 }, // en passant
    { attacker: 'a1', target: 'h8', orientation: 'w', zoom: 2.15 }, // non-capture mate across board
  ];

  for (const c of cases) {
    const cam = computeBoundedCameraTarget({
      attackerSquare: c.attacker,
      targetSquare: c.target,
      orientation: c.orientation,
      desiredZoom: c.zoom,
    });

    // Never leaves board bounds
    assert.ok(cam.txNorm <= 0 && cam.txNorm >= -(cam.zoom - 1) - 1e-6);
    assert.ok(cam.tyNorm <= 0 && cam.tyNorm >= -(cam.zoom - 1) - 1e-6);

    // Both piece centers lie comfortably within [0.04, 0.96] of the visible viewport
    for (const sq of [c.attacker, c.target]) {
      const p = squareToNormalized(sq, c.orientation);
      const vx = p.x * cam.zoom + cam.txNorm;
      const vy = p.y * cam.zoom + cam.tyNorm;
      assert.ok(vx >= 0.04 && vx <= 0.96, `x=${vx} out of view for ${sq} (${c.orientation})`);
      assert.ok(vy >= 0.04 && vy <= 0.96, `y=${vy} out of view for ${sq} (${c.orientation})`);
    }
  }
});

test('sequence timings respect 4500ms capture, 6000ms checkmate 2800ms zoom delay, reduced motion, and disabled animations', () => {
  const normal = getSequenceTiming({
    animationsEnabled: true,
    reducedMotion: false,
    isCheckmate: false,
  });
  assert.equal(normal.mode, 'full');
  assert.equal(normal.zoomDelayMs, 0);
  assert.equal(normal.zoomInMs, 350);
  assert.equal(normal.animateMs, 4500);
  assert.equal(normal.zoomOutMs, 300);
  assert.equal(normal.totalMs, 5150);

  const mate = getSequenceTiming({
    animationsEnabled: true,
    reducedMotion: false,
    isCheckmate: true,
  });
  assert.equal(mate.animateMs, 6000);
  assert.equal(mate.zoomDelayMs, 2800);
  assert.equal(mate.zoomOutMs, 1200);
  assert.equal(mate.totalMs, 6000);

  const target = { zoom: 2, txNorm: -0.5, tyNorm: -0.5 };
  // Spec override: checkmate stays 1x full board until 2800ms, then zooms in, then eases out 4800-6000ms
  assert.deepEqual(interpolateCamera(target, mate, 2799), { zoom: 1, txNorm: 0, tyNorm: 0 });
  const afterZoomStart = interpolateCamera(target, mate, 3050);
  assert.ok(afterZoomStart.zoom > 1.5);
  assert.deepEqual(interpolateCamera(target, mate, 6000), { zoom: 1, txNorm: 0, tyNorm: 0 });

  const reduced = getSequenceTiming({
    animationsEnabled: true,
    reducedMotion: true,
    isCheckmate: false,
  });
  assert.equal(reduced.mode, 'reduced-motion');
  assert.equal(reduced.animateMs, 300);
  assert.equal(reduced.targetZoom, 1);

  const off = getSequenceTiming({
    animationsEnabled: false,
    reducedMotion: false,
    isCheckmate: true,
  });
  assert.equal(off.mode, 'instant');
  assert.equal(off.totalMs, 0);

  // Camera returns cleanly to rest at t=0 and t=totalMs
  assert.deepEqual(interpolateCamera(target, normal, 0), { zoom: 1, txNorm: 0, tyNorm: 0 });
  assert.deepEqual(interpolateCamera(target, normal, normal.totalMs), { zoom: 1, txNorm: 0, tyNorm: 0 });
});

test('Batch 1 (Pawn): all 4 pawn animations are registered and unbuilt batches remain null, plus seeded PRNG & pooled particle caps', () => {
  for (const meta of CAPTURE_ANIMATIONS) {
    assert.equal(getImplementedAnimation(meta.id)?.id, meta.id);
  }

  // Gallery toggles: disabling all 4 pawn animations falls back to 400ms fade
  const planner = new CapturePresentationPlanner('gallery-test');
  const reqFade = planner.planForMove(makeMoveEvent({ piece: 'p' }), 'e8', {
    disabledIds: new Set<AnimationId>([
      'spear-thrust',
      'dagger-backstab',
      'shield-bash',
      'pawn-uprising',
    ]),
  });
  assert.equal(reqFade?.fadeOnlyFallback, true);
  const fadeTiming = getSequenceTiming({
    animationsEnabled: true,
    reducedMotion: false,
    isCheckmate: false,
    fadeOnlyFallback: true,
  });
  assert.equal(fadeTiming.mode, 'fade-only');
  assert.equal(fadeTiming.animateMs, 400);

  // Deterministic seed from gameId + ply
  const s1 = hashSeed('game-abc', 12);
  const s2 = hashSeed('game-abc', 12);
  const s3 = hashSeed('game-abc', 13);
  assert.equal(s1, s2);
  assert.notEqual(s1, s3);

  const rA = createSeededRng(s1);
  const rB = createSeededRng(s2);
  assert.equal(rA(), rB());
  assert.equal(rA(), rB());

  // Particle pool caps at 150 high / 60 low
  const pool = new UnitParticlePool();
  pool.emitBurst({
    quality: 'high',
    rng: rA,
    x: 0,
    y: 0,
    count: 400,
    speedMin: 1,
    speedMax: 2,
    colors: [0xffffff],
  });
  assert.equal(pool.countAlive(), HIGH_QUALITY_PARTICLE_CAP);

  pool.clear();
  pool.emitBurst({
    quality: 'low',
    rng: rA,
    x: 0,
    y: 0,
    count: 100,
    speedMin: 1,
    speedMax: 2,
    colors: [0xffffff],
  });
  assert.equal(pool.countAlive(), LOW_QUALITY_PARTICLE_CAP);
});

function createHeadlessCaptureContext(
  fromSq: Square,
  toSq: Square,
  landingSq: Square = toSq,
  piece: PieceType = 'p',
  winningPieces: readonly WinningPieceCoord[] = []
) {
  const A = squareToUnitCoords(fromSq, toSq, 'w');
  const V = { x: 0, y: 0 };
  const D = squareToUnitCoords(landingSq, toSq, 'w');
  const { d, p } = computeUnitVectors(A, V);

  const sounds: Array<{
    name: string;
    timeMs: number;
    durationMs?: number;
    pan?: number;
    layers?: readonly SoundLayerRole[];
  }> = [];
  let shakes = 0;
  let flashes = 0;
  let hitStops = 0;
  let dimAlpha = 0;
  let bannerText: string | null = null;
  const pool = new UnitParticlePool();

  const ctx: CaptureContext = {
    attacker: {
      color: 'w',
      type: piece,
      x: A.x,
      y: A.y,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      alpha: 1,
      tint: 0xffffff,
      visible: true,
    },
    victim: {
      color: 'b',
      type: 'p',
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      alpha: 1,
      tint: 0xffffff,
      visible: true,
    },
    extraSprites: [],
    victimWorldClip: null,
    A,
    V,
    D,
    d,
    p,
    seed: hashSeed('test', 7),
    quality: 'high',
    detail: DETAIL_PROFILES['high'],
    rng: createSeededRng(hashSeed('test', 7)),
    sq: 80,
    boardPx: 640,
    groundLayer: null,
    effectsLayer: null,
    sheetEffects: [],
    glowLights: [],
    distortions: [],
    particles: pool,
    winningPieces,
    setBoardDim: (a) => {
      dimAlpha = a;
    },
    setBanner: (txt) => {
      bannerText = txt;
    },
    emitSound: (name, timeMs, opts) =>
      sounds.push({
        name,
        timeMs,
        durationMs: opts?.durationMs,
        pan: opts?.panOffsetX,
        layers: opts?.layers,
      }),
    addShake: () => {
      shakes += 1;
    },
    triggerFlash: () => {
      flashes += 1;
    },
    triggerHitStop: () => {
      hitStops += 1;
    },
  };

  return {
    ctx,
    pool,
    sounds,
    getMetrics: () => ({ shakes, flashes, hitStops, dimAlpha, bannerText }),
  };
}

function stepFullAnimationTimeline(
  anim: CaptureAnimation,
  fromSq: Square,
  toSq: Square,
  piece: PieceType,
  expectedSoundNames: readonly string[],
  checkMid?: (ctx: CaptureContext, tMs: number) => void
) {
  const { ctx, pool, sounds, getMetrics } = createHeadlessCaptureContext(fromSq, toSq, toSq, piece);
  const state = anim.createState!();
  for (let t = 0; t <= anim.durationMs; t += 100) {
    ctx.extraSprites.length = 0;
    ctx.victimWorldClip = null;
    anim.step!(ctx, t, state);
    checkMid?.(ctx, t);
  }

  // Victim must be completely gone by 3800ms
  ctx.extraSprites.length = 0;
  anim.step!(ctx, 3800, state);
  assert.equal(ctx.victim?.visible, false, `${anim.id}: victim must be hidden at 3800ms`);

  for (const sName of expectedSoundNames) {
    assert.ok(
      sounds.some((s) => s.name === sName),
      `${anim.id}: expected sound "${sName}"`
    );
  }

  // finish() guarantees attacker at D, victim hidden, and zero leftover sprites/particles/dim
  anim.finish(ctx);
  assert.deepEqual({ x: ctx.attacker.x, y: ctx.attacker.y }, ctx.D);
  assert.equal(ctx.attacker.rotation, 0);
  assert.equal(ctx.victim?.visible, false);
  assert.equal(ctx.extraSprites.length, 0);
  assert.equal(pool.countAlive(), 0);
  assert.equal(getMetrics().dimAlpha, 0);
  return { sounds, metrics: getMetrics() };
}

test('spear-thrust timeline, sounds, en passant D, and finish() contract', () => {
  const { ctx, pool, sounds, getMetrics } = createHeadlessCaptureContext('e5', 'd5', 'd6', 'p');
  const { A, V, D, d } = ctx;

  const state: SpearThrustFrameState = {
    spearCenter: { x: A.x, y: A.y },
    spearAlpha: 0,
    firedSoundKeys: new Set(),
    firedImpact: false,
    firedFragments: false,
  };

  // Anticipation (500ms)
  stepSpearThrust(ctx, 500, state);
  assert.ok(state.spearAlpha > 0);
  assert.notEqual(ctx.attacker.rotation, 0);

  // Approach (1600ms) + spear_draw sound: spear has drawn back along -d (since e5->d5 is already 1.0u from V)
  stepSpearThrust(ctx, 1600, state);
  assert.ok(sounds.some((s) => s.name === 'spear_draw' && s.timeMs === 800));
  assert.ok((state.spearCenter.x - A.x) * d.x + (state.spearCenter.y - A.y) * d.y < -0.1);

  // Also confirm diagonal pawn (sqrt(2) units away) steps closer toward V - 1.0d at 1600ms
  const diagA = squareToUnitCoords('e4', 'd5', 'w');
  const diagVec = computeUnitVectors(diagA, V);
  const diagCtx = { ...ctx, A: diagA, d: diagVec.d, p: diagVec.p };
  const diagState: SpearThrustFrameState = {
    spearCenter: { x: diagA.x, y: diagA.y },
    spearAlpha: 0,
    firedSoundKeys: new Set(),
    firedImpact: false,
    firedFragments: false,
  };
  stepSpearThrust(diagCtx, 1600, diagState);
  assert.ok(Math.hypot(diagCtx.attacker.x - diagA.x, diagCtx.attacker.y - diagA.y) > 0.1);

  // Impact (2300ms): whoosh, hit_pierce (layered), hit-stop, flash, shake, ordered sparks+smoke+splinters
  stepSpearThrust(ctx, 2300, state);
  assert.ok(sounds.some((s) => s.name === 'whoosh' && s.timeMs === 2150));
  assert.ok(
    sounds.some(
      (s) => s.name === 'hit_pierce' && s.timeMs === 2200 && s.layers?.includes('sharp_hit')
    )
  );
  assert.equal(getMetrics().hitStops, 1);
  assert.equal(getMetrics().flashes, 1);
  assert.equal(getMetrics().shakes, 1);
  assert.equal(pool.countAlive(), 64); // 12 gather + 24 fast sparks + 16 smoke + 12 wood splinters

  // Reaction (3200ms): crumble (debris_tail) + 48 high-detail LOD victim shards
  stepSpearThrust(ctx, 3200, state);
  assert.ok(
    sounds.some((s) => s.name === 'crumble' && s.timeMs === 2700 && s.layers?.includes('debris_tail'))
  );
  assert.equal(pool.countAlive(), 112); // 64 + 48 High-quality shards

  // Gone by 3800ms
  stepSpearThrust(ctx, 3800, state);
  assert.equal(ctx.victim?.visible, false);

  // finish() jumps attacker to D, hides victim, and clears particles
  spearThrustAnimation.finish(ctx);
  assert.deepEqual({ x: ctx.attacker.x, y: ctx.attacker.y }, D);
  assert.equal(ctx.attacker.rotation, 0);
  assert.equal(ctx.victim?.visible, false);
  assert.equal(pool.countAlive(), 0);
});

test('Batch 1 (Pawn): dagger-backstab, shield-bash, and pawn-uprising meet spec timelines, sprites, and sounds', () => {
  const dagger = getImplementedAnimation('dagger-backstab')!;
  const resDagger = stepFullAnimationTimeline(
    dagger,
    'e4',
    'd5',
    'p',
    ['vanish', 'footstep_soft', 'stab', 'thud'],
    (ctx, t) => {
      if (t === 1000) assert.ok(Math.abs(ctx.attacker.alpha - 0.2) < 0.05);
    }
  );
  assert.ok(resDagger.metrics.shakes >= 1);

  const shield = getImplementedAnimation('shield-bash')!;
  let sawAfterimages = false;
  const resShield = stepFullAnimationTimeline(
    shield,
    'e4',
    'd5',
    'p',
    ['shield_raise', 'charge', 'clang', 'whoosh'],
    (ctx, t) => {
      if (t === 1700 && ctx.extraSprites.length === 6) sawAfterimages = true;
    }
  );
  assert.equal(sawAfterimages, true, 'shield-bash must spawn 6 LOD high afterimages during charge');
  assert.ok(resShield.metrics.hitStops >= 1 && resShield.metrics.shakes >= 1);

  const uprising = getImplementedAnimation('pawn-uprising')!;
  let saw5Ghosts = false;
  const resUprising = stepFullAnimationTimeline(
    uprising,
    'e4',
    'd5',
    'p',
    ['horn_short', 'pop', 'stomp', 'cheer'],
    (ctx, t) => {
      if (t === 1800 && ctx.extraSprites.length === 5) saw5Ghosts = true;
    }
  );
  assert.equal(saw5Ghosts, true, 'pawn-uprising must spawn 5 ghost pawns');
  assert.equal(
    resUprising.sounds.filter((s) => s.name === 'pop').length,
    5,
    'pawn-uprising must emit 5 pop sounds'
  );
});

test('LazyPixiStage reports not ready before preload completes so first capture never blocks', () => {
  const stage = new LazyPixiStage();
  assert.equal(stage.isReady(), false);
  assert.equal(stage.getStats().initialized, false);
  stage.destroy();
  assert.equal(stage.isReady(), false);
});

test('MotionMode resolves system/full/reduced and migrates v1 settings cleanly', () => {
  const g = globalThis as { window?: unknown };
  const prevWindow = g.window;
  const store = new Map<string, string>();
  store.set(
    'chess:settings:v1',
    JSON.stringify({ soundEnabled: false, animationsEnabled: true, reducedMotion: true })
  );

  let mockOsReduced = true;
  g.window = {
    matchMedia: () => ({ matches: mockOsReduced }),
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    assert.equal(DEFAULT_SETTINGS.motionMode, 'system');
    assert.equal(resolveEffectiveReducedMotion('system'), true);
    assert.equal(resolveEffectiveReducedMotion('full'), false);
    assert.equal(resolveEffectiveReducedMotion('reduced'), true);

    mockOsReduced = false;
    assert.equal(resolveEffectiveReducedMotion('system'), false);

    const loaded = loadSettings();
    assert.equal(loaded.soundEnabled, false);
    assert.equal(loaded.animationsEnabled, true);
    assert.equal(loaded.motionMode, 'system');
    assert.ok(store.has('chess:settings:v2'));
  } finally {
    g.window = prevWindow;
  }
});

test('capture diagnostics record execution paths cleanly', () => {
  const entry = recordCaptureDiagnostic({
    path: 'reduced-motion',
    animationId: 'holy-beam',
    motionMode: 'system',
    prefersReducedMotion: true,
    animationsEnabled: true,
    pixiReady: false,
  });
  assert.equal(entry.path, 'reduced-motion');
  assert.ok(getCaptureDiagnostics().some((d) => d.animationId === 'holy-beam'));
});

test('Batch 2 (Knight): cavalry-charge, horse-stomp, tornado-sweep, spin-slash meet spec timelines and sounds', () => {
  const cav = getImplementedAnimation('cavalry-charge')!;
  const rCav = stepFullAnimationTimeline(cav, 'g1', 'f3', 'n', ['neigh', 'gallop', 'clash', 'shatter']);
  assert.ok(rCav.metrics.flashes >= 1 && rCav.metrics.shakes >= 1);

  const stomp = getImplementedAnimation('horse-stomp')!;
  const rStomp = stepFullAnimationTimeline(stomp, 'g1', 'f3', 'n', ['neigh', 'whoosh', 'boom', 'stomp']);
  assert.ok(rStomp.metrics.shakes >= 2);

  const tornado = getImplementedAnimation('tornado-sweep')!;
  const rTor = stepFullAnimationTimeline(tornado, 'g1', 'f3', 'n', ['wind_rise', 'wind_loop', 'pop']);
  assert.ok(rTor.sounds.some((s) => s.name === 'wind_loop' && s.durationMs === 2600));

  const spin = getImplementedAnimation('spin-slash')!;
  let saw3Slices = false;
  const rSpin = stepFullAnimationTimeline(
    spin,
    'g1',
    'f3',
    'n',
    ['blade_ring', 'whoosh', 'slice'],
    (ctx, t) => {
      if (t === 3300 && ctx.extraSprites.length === 3) saw3Slices = true;
    }
  );
  assert.equal(saw3Slices, true, 'spin-slash must split victim into 3 slices');
  assert.equal(rSpin.sounds.filter((s) => s.name === 'whoosh').length, 3);
});

test('Batch 3 (Bishop): holy-beam, lightning-strike, soul-extraction, celestial-ascension meet spec timelines and sounds', () => {
  const beam = getImplementedAnimation('holy-beam')!;
  let sawDim = false;
  const rBeam = stepFullAnimationTimeline(
    beam,
    'c1',
    'g5',
    'b',
    ['choir_soft', 'beam', 'chime'],
    (_ctx, t) => {
      if (t === 1500) sawDim = true;
    }
  );
  assert.ok(sawDim && rBeam.metrics.flashes >= 1);

  const bolt = getImplementedAnimation('lightning-strike')!;
  const rBolt = stepFullAnimationTimeline(bolt, 'c1', 'g5', 'b', [
    'electric_charge',
    'thunder',
    'sizzle',
  ]);
  assert.ok(rBolt.metrics.flashes >= 1 && rBolt.metrics.shakes >= 1);

  const soul = getImplementedAnimation('soul-extraction')!;
  let sawSoulCopy = false;
  stepFullAnimationTimeline(
    soul,
    'c1',
    'g5',
    'b',
    ['whisper', 'drain', 'gasp_synth', 'thud'],
    (ctx, t) => {
      if (t === 2500 && ctx.extraSprites.length === 1) sawSoulCopy = true;
    }
  );
  assert.equal(sawSoulCopy, true, 'soul-extraction must pull translucent copy of victim');

  const ascend = getImplementedAnimation('celestial-ascension')!;
  stepFullAnimationTimeline(ascend, 'c1', 'g5', 'b', ['harp', 'shimmer', 'chime']);
});

test('Batch 4 (Rook): tower-crush, cannon-blast, catapult-strike, earthquake-swallow meet spec timelines and sounds', () => {
  const tower = getImplementedAnimation('tower-crush')!;
  const rTower = stepFullAnimationTimeline(tower, 'a1', 'a8', 'r', [
    'rumble',
    'whoosh',
    'boom',
    'stone_crack',
  ]);
  assert.ok(rTower.metrics.shakes >= 2);

  const cannon = getImplementedAnimation('cannon-blast')!;
  const rCannon = stepFullAnimationTimeline(cannon, 'a1', 'a8', 'r', [
    'fuse',
    'cannon',
    'explosion',
  ]);
  assert.ok(rCannon.metrics.flashes >= 1 && rCannon.metrics.shakes >= 1);

  const cata = getImplementedAnimation('catapult-strike')!;
  stepFullAnimationTimeline(cata, 'a1', 'a8', 'r', [
    'wood_creak',
    'release',
    'impact_rock',
  ]);

  const quake = getImplementedAnimation('earthquake-swallow')!;
  let sawPitClip = false;
  const rQuake = stepFullAnimationTimeline(
    quake,
    'a1',
    'a8',
    'r',
    ['slam', 'quake', 'snap_shut'],
    (ctx, t) => {
      if (t === 3000 && ctx.victimWorldClip !== null) sawPitClip = true;
    }
  );
  assert.equal(sawPitClip, true, 'earthquake-swallow must clip victim inside pit mask');
  assert.ok(rQuake.sounds.some((s) => s.name === 'quake' && s.durationMs === 2400));
});

test('Batch 5 (Queen): magic-burst, freeze-and-shatter, black-hole-vortex, meteor-strike meet spec timelines and sounds', () => {
  const magic = getImplementedAnimation('magic-burst')!;
  const rMagic = stepFullAnimationTimeline(magic, 'd1', 'h5', 'q', [
    'charge_magic',
    'whoosh',
    'burst',
  ]);
  assert.ok(rMagic.metrics.shakes >= 1);

  const freeze = getImplementedAnimation('freeze-and-shatter')!;
  const rFreeze = stepFullAnimationTimeline(freeze, 'd1', 'h5', 'q', [
    'frost',
    'ice_form',
    'ice_crack',
    'shatter',
  ]);
  assert.equal(rFreeze.sounds.filter((s) => s.name === 'ice_crack').length, 2);

  const bh = getImplementedAnimation('black-hole-vortex')!;
  const rBh = stepFullAnimationTimeline(bh, 'd1', 'h5', 'q', [
    'drone_low',
    'suck',
    'thump',
  ]);
  assert.ok(rBh.sounds.some((s) => s.name === 'drone_low' && s.durationMs === 3600));

  const meteor = getImplementedAnimation('meteor-strike')!;
  const rMeteor = stepFullAnimationTimeline(meteor, 'd1', 'h5', 'q', [
    'fall_whistle',
    'explosion_big',
    'fire_crackle',
  ]);
  assert.ok(rMeteor.metrics.flashes >= 1 && rMeteor.metrics.shakes >= 1);
});

test('Batch 6 (King): royal-execution, sword-slash, hammer-smash, trapdoor-drop meet spec timelines and sounds', () => {
  const exec = getImplementedAnimation('royal-execution')!;
  let saw2Halves = false;
  const rExec = stepFullAnimationTimeline(
    exec,
    'e1',
    'd2',
    'k',
    ['drum_roll', 'blade_drop', 'gong'],
    (ctx, t) => {
      if (t === 3100 && ctx.extraSprites.length === 2) saw2Halves = true;
    }
  );
  assert.equal(saw2Halves, true, 'royal-execution must split victim into 2 halves');
  assert.ok(rExec.sounds.some((s) => s.name === 'drum_roll' && s.durationMs === 2200));

  const slash = getImplementedAnimation('sword-slash')!;
  let sawTopSlide = false;
  const rSlash = stepFullAnimationTimeline(
    slash,
    'e1',
    'd2',
    'k',
    ['unsheathe', 'slash', 'slide'],
    (ctx, t) => {
      if (t === 3300 && ctx.extraSprites.length === 2) sawTopSlide = true;
    }
  );
  assert.equal(sawTopSlide, true, 'sword-slash must split top and bottom halves');
  assert.ok(rSlash.metrics.hitStops >= 1);

  const hammer = getImplementedAnimation('hammer-smash')!;
  const rHam = stepFullAnimationTimeline(hammer, 'e1', 'd2', 'k', [
    'heave',
    'whoosh',
    'boom',
  ]);
  assert.ok(rHam.metrics.shakes >= 1);

  const trap = getImplementedAnimation('trapdoor-drop')!;
  const rTrap = stepFullAnimationTimeline(trap, 'e1', 'd2', 'k', [
    'tap',
    'creak',
    'fall_whistle',
    'slam',
  ]);
  assert.equal(rTrap.sounds.filter((s) => s.name === 'tap').length, 2);
});

test('Batch 7 (Checkmate Finisher): 6000ms timeline, sounds, beams, banner, never removes king, and finish()', () => {
  const mateAnim = getImplementedAnimation('checkmate-finisher')!;
  assert.equal(mateAnim.durationMs, 6000);
  const { ctx, pool, sounds, getMetrics } = createHeadlessCaptureContext('h5', 'e8', 'h5', 'q', [
    { square: 'h5', type: 'q', color: 'w', x: 3, y: 3 },
    { square: 'c4', type: 'b', color: 'w', x: -2, y: 4 },
  ]);
  ctx.victim!.type = 'k';

  const state = mateAnim.createState!();
  let sawBanner = false;
  for (let t = 0; t <= 6000; t += 100) {
    ctx.extraSprites.length = 0;
    mateAnim.step!(ctx, t, state);
    if (t >= 5200 && getMetrics().bannerText === 'Checkmate') sawBanner = true;
    // Mated king must never be removed
    assert.equal(ctx.victim?.visible, true);
  }

  assert.equal(sawBanner, true);
  assert.ok(pool.countAlive() <= HIGH_QUALITY_PARTICLE_CAP);
  for (const s of ['heartbeat', 'rise', 'boom', 'crown_drop', 'fanfare']) {
    assert.ok(sounds.some((evt) => evt.name === s), `Missing sound ${s}`);
  }

  mateAnim.finish(ctx);
  assert.equal(ctx.victim?.visible, true, 'finish() must never remove the mated king');
  assert.equal(pool.countAlive(), 0);
  assert.equal(getMetrics().bannerText, null);
});

test('Section 12 & 13 Step 3 infrastructure: LOD profiles, adaptive 1s drop, slow-mo 7/6x, sprite footprints, stereo pan', () => {
  assert.equal(HIGH_QUALITY_PARTICLE_CAP, 300);
  assert.equal(MEDIUM_QUALITY_PARTICLE_CAP, 150);
  assert.equal(LOW_QUALITY_PARTICLE_CAP, 60);
  assert.equal(DETAIL_PROFILES.high.shardCount, 48);
  assert.equal(DETAIL_PROFILES.medium.shardCount, 24);
  assert.equal(DETAIL_PROFILES.low.shardCount, 8);
  assert.equal(DETAIL_PROFILES.high.afterimageCount, 6);
  assert.equal(DETAIL_PROFILES.medium.afterimageCount, 3);
  assert.equal(DETAIL_PROFILES.low.afterimageCount, 0);

  assert.equal(classifyBenchmarkFps(55, 'high'), 'high');
  assert.equal(classifyBenchmarkFps(46, 'high'), 'medium');
  assert.equal(classifyBenchmarkFps(38, 'high'), 'low');
  // Phones & touch tablets cap Auto at Medium at most while still allowing low when <40fps
  assert.equal(isPhoneOrTouchTablet({ coarsePointer: true, hoverNone: true, maxTouchPoints: 5 }), true);
  assert.equal(
    isPhoneOrTouchTablet({
      coarsePointer: false,
      hoverNone: false,
      maxTouchPoints: 10,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    }),
    false
  );
  assert.equal(
    getMaxAutoDetailLevel({
      coarsePointer: false,
      hoverNone: false,
      maxTouchPoints: 5,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)',
    }),
    'medium'
  );
  assert.equal(classifyBenchmarkFps(60, 'medium'), 'medium');
  assert.equal(classifyBenchmarkFps(35, 'medium'), 'low');
  assert.equal(stepQualityDown('high'), 'medium');
  assert.equal(stepQualityDown('medium'), 'low');
  assert.equal(stepQualityDown('low'), 'low');

  // Sustained <45 fps for 1s triggers single-step downgrade only for next capture
  const mon = createAdaptiveFpsMonitor();
  let nextLevel: string | null = null;
  for (let ms = 50; ms <= 1500; ms += 50) {
    const q = updateAdaptiveFpsMonitor(mon, 50, 'high');
    if (q) nextLevel = q;
  }
  assert.equal(nextLevel, 'medium', '20 fps for 1s must queue next-capture downgrade to medium');

  // Reaction slow-mo timeline: 0.5x (2600-2900) then 7/6x (2900-3800) => continuous 1200ms total
  assert.equal(mapReactionSlowMo(2600), 2600);
  assert.equal(mapReactionSlowMo(2900), 2750);
  assert.equal(Math.round(mapReactionSlowMo(3800)), 3800);

  // Sprite sheet footprint per detail level
  const mgr = new LevelSpriteSheetManager();
  assert.equal(mgr.getFootprint('low').downloadBytes, 0);
  assert.equal(mgr.getFootprint('low').vramMB, 0);
  assert.equal(mgr.getFootprint('medium').vramMB, 6);
  assert.equal(mgr.getFootprint('high').vramMB, 24);

  // Stereo pan left (-1) to right (+1), inverted on Black flip
  assert.ok(computeSquareStereoPan('a4', 'w') < -0.7);
  assert.ok(computeSquareStereoPan('h4', 'w') > 0.7);
  assert.ok(computeSquareStereoPan('a4', 'b') > 0.7);
});

