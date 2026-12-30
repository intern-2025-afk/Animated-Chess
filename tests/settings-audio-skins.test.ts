import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BACKGROUND_THEMES, BOARD_THEMES } from '../src/config/themes.ts';
import { getPiecePalette, buildPieceSvgDocument } from '../src/components/pieceSvg.ts';
import { getSequenceTiming } from '../src/features/animations/camera.ts';
import { CAPTURE_ANIMATIONS, CapturePresentationPlanner } from '../src/features/animations/catalog.ts';
import {
  getAudioPlayLog,
  hasUserInteractedForAudio,
  playGameplaySound,
  resetAudioStateForTests,
  sliderToGain,
  stopAllAudio,
} from '../src/features/audio/soundEngine.ts';
import {
  AUDIO_SPRITE_OFFSETS,
  SOUND_EVENT_TO_SPRITE,
} from '../src/features/audio/soundSpriteMap.ts';
import { loadSettings } from '../src/features/settings/storage.ts';
import { ALL_ANIMATION_IDS, DEFAULT_SETTINGS } from '../src/features/settings/types.ts';
import type { MoveMadeEvent } from '../src/features/chess/types.ts';

function makeCaptureEvent(overrides: Partial<MoveMadeEvent> = {}): MoveMadeEvent {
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
    ply: 3,
    ...overrides,
  };
}

test('settings defaults and sanitization guard invalid values', () => {
  assert.equal(DEFAULT_SETTINGS.soundEnabled, true);
  assert.equal(DEFAULT_SETTINGS.soundVolume, 0.75);
  assert.equal(DEFAULT_SETTINGS.animationSpeed, 'full');
  assert.equal(DEFAULT_SETTINGS.boardTheme, 'classic');
  assert.equal(DEFAULT_SETTINGS.backgroundTheme, 'midnight-gold');
  assert.equal(DEFAULT_SETTINGS.customLogoDataUrl, null);
  assert.equal(ALL_ANIMATION_IDS.length, 25);

  const g = globalThis as unknown as { window?: unknown };
  const prevWindow = g.window;
  const store = new Map<string, string>();
  store.set(
    'chess:settings:v2',
    JSON.stringify({
      soundEnabled: false,
      soundVolume: 4.2,
      animationSpeed: 'quick',
      boardTheme: 'invalid-skin',
      backgroundTheme: 'emerald-club',
      disabledAnimations: ['spear-thrust', 'not-a-real-anim', 'spear-thrust'],
      customLogoDataUrl: 'javascript:alert(1)',
    })
  );

  g.window = {
    matchMedia: () => ({ matches: false }),
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  };

  try {
    const loaded = loadSettings();
    assert.equal(loaded.soundEnabled, false);
    assert.equal(loaded.soundVolume, 1);
    assert.equal(loaded.animationSpeed, 'quick');
    assert.equal(loaded.boardTheme, 'classic');
    assert.equal(loaded.backgroundTheme, 'emerald-club');
    assert.deepEqual(loaded.disabledAnimations, ['spear-thrust']);
    assert.equal(loaded.customLogoDataUrl, null);
  } finally {
    g.window = prevWindow;
  }
});

test('Gallery toggles: disabling all 4 animations of a piece triggers 400ms fade fallback', () => {
  const planner = new CapturePresentationPlanner('gallery-test');
  const pawnIds = CAPTURE_ANIMATIONS.filter((a) => a.piece === 'p').map((a) => a.id);
  assert.equal(pawnIds.length, 4);

  // Keeping 1 Pawn animation enabled plays full capture using that remaining animation
  const onlyOneLeft = new Set(pawnIds.slice(0, 3));
  const reqRemaining = planner.planForMove(makeCaptureEvent(), null, {
    disabledIds: onlyOneLeft,
  });
  assert.ok(reqRemaining);
  assert.equal(reqRemaining.fadeOnlyFallback, false);
  assert.equal(reqRemaining.animation.id, pawnIds[3]);

  // Disabling all 4 Pawn animations triggers 400ms fade fallback
  const reqAllOff = planner.planForMove(makeCaptureEvent({ ply: 5 }), null, {
    disabledIds: new Set(pawnIds),
  });
  assert.ok(reqAllOff);
  assert.equal(reqAllOff.fadeOnlyFallback, true);

  const timing = getSequenceTiming({
    animationsEnabled: true,
    reducedMotion: false,
    isCheckmate: false,
    fadeOnlyFallback: reqAllOff.fadeOnlyFallback,
  });
  assert.equal(timing.mode, 'fade-only');
  assert.equal(timing.animateMs, 400);
  assert.equal(timing.totalMs, 400);
  assert.equal(timing.targetZoom, 1);
});

test('Audio sprite files and mapping cover gameplay and all animation sound events', () => {
  const webmPath = path.resolve('public/assets/audio/sfx-sprite.webm');
  const mp3Path = path.resolve('public/assets/audio/sfx-sprite.mp3');
  assert.ok(fs.existsSync(webmPath), 'sfx-sprite.webm should exist');
  assert.ok(fs.existsSync(mp3Path), 'sfx-sprite.mp3 fallback should exist');
  assert.ok(fs.statSync(webmPath).size > 4000 && fs.statSync(webmPath).size < 200_000);
  assert.ok(fs.statSync(mp3Path).size > 4000 && fs.statSync(mp3Path).size < 250_000);

  for (const gameplayCue of ['move', 'capture', 'check', 'game_start', 'game_end', 'low_time']) {
    const sprite = SOUND_EVENT_TO_SPRITE[gameplayCue];
    assert.ok(sprite, `Gameplay cue ${gameplayCue} must map to a sprite`);
    assert.ok(sprite in AUDIO_SPRITE_OFFSETS, `Sprite ${sprite} must exist in atlas`);
  }

  // Scan all animation files to verify every literal emitSound('<name>', ...) is mapped
  const animDir = path.resolve('src/features/animations');
  const animFiles = fs.readdirSync(animDir).filter((f) => f.endsWith('.ts'));
  const foundEvents = new Set<string>();
  const re = /emitSound\('([a-z0-9_]+)'/g;
  for (const file of animFiles) {
    const src = fs.readFileSync(path.join(animDir, file), 'utf8');
    for (const match of src.matchAll(re)) {
      foundEvents.add(match[1]);
    }
  }
  const helperRe = /emitOnce\([^,]+,\s*'([a-z0-9_]+)'/g;
  for (const file of animFiles) {
    const src = fs.readFileSync(path.join(animDir, file), 'utf8');
    for (const match of src.matchAll(helperRe)) {
      foundEvents.add(match[1]);
    }
  }

  assert.ok(foundEvents.size >= 40);
  for (const evtName of foundEvents) {
    const sprite = SOUND_EVENT_TO_SPRITE[evtName];
    assert.ok(sprite, `Animation sound "${evtName}" missing from SOUND_EVENT_TO_SPRITE`);
    assert.ok(sprite in AUDIO_SPRITE_OFFSETS, `Sprite "${sprite}" missing from AUDIO_SPRITE_OFFSETS`);
  }
});

test('Audio engine enforces first-tap gate, quadratic volume curve, and safe stop', () => {
  assert.equal(sliderToGain(0), 0);
  assert.ok(sliderToGain(0.5) < sliderToGain(1));
  assert.ok(Math.abs(sliderToGain(0.5) - 0.225) < 0.002);

  resetAudioStateForTests();
  assert.equal(hasUserInteractedForAudio(), false);
  playGameplaySound('move', { square: 'e4', orientation: 'w' });
  assert.equal(getAudioPlayLog().length, 0, 'No sound should play before first user tap');
  stopAllAudio();
});

test('Skins provide 4 board/piece themes and 3 backgrounds with distinct SVG palettes', () => {
  assert.equal(BOARD_THEMES.length, 4);
  assert.deepEqual(
    BOARD_THEMES.map((t) => t.id),
    ['classic', 'wood', 'marble', 'neon']
  );

  assert.equal(BACKGROUND_THEMES.length, 3);
  assert.deepEqual(
    BACKGROUND_THEMES.map((b) => b.id),
    ['midnight-gold', 'royal-slate', 'emerald-club']
  );

  for (const theme of BOARD_THEMES) {
    const w = getPiecePalette('w', theme.id);
    const b = getPiecePalette('b', theme.id);
    assert.notEqual(w.fill, b.fill);
    const svg = buildPieceSvgDocument('w', 'q', theme.id);
    assert.ok(svg.includes(w.fill));
  }
});

