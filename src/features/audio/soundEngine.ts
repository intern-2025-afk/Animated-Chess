import { computeSquareStereoPan, subscribeAnimationSounds, type AnimationSoundEvent, type SoundLayerRole } from '../animations/soundEvents.ts';
import type { Square } from 'chess.js';
import type { MoveMadeEvent, PieceColor } from '../chess/types.ts';
import { registerAudioStopListener } from './audioStopBus.ts';
import {
  CAPTURE_VARIATIONS,
  MOVE_VARIATIONS,
  SOUND_EVENT_TO_SPRITE,
} from './soundSpriteMap.ts';

export type GameplaySoundEvent =
  | 'move'
  | 'capture'
  | 'check'
  | 'game_start'
  | 'game_end'
  | 'low_time';

export interface AudioPlayRecord {
  event: string;
  sprite: string;
  gain: number;
  pan: number;
  rate: number;
  timestamp: number;
}

interface BackendApi {
  warmUpHowler: () => void;
  playSpriteCue: (opts: { spriteKey: string; gain: number; pan: number; rate?: number }) => boolean;
  setHowlerGlobalState: (muted: boolean, masterGain: number) => void;
  stopAllHowlerSounds: () => void;
}

const LAYER_WEIGHTS: Record<SoundLayerRole, number> = {
  sharp_hit: 0.96,
  low_thump: 0.88,
  cue: 0.78,
  debris_tail: 0.64,
};

let backend: BackendApi | null = null;
let backendPromise: Promise<BackendApi | null> | null = null;
let userHasTapped = false;
let currentEnabled = true;
let currentEffectsVolume = 0.75;
let currentUiVolume = 0.7;
let lastMoveVariant: string | null = null;
let lastCaptureVariant: string | null = null;
let lifecycleInstalled = false;
const audioLog: AudioPlayRecord[] = [];
const MAX_LOG = 60;

/** Maps linear 0..1 UI volume slider to perceived exponential gain curve with 0 = true silence. */
export function sliderToGain(sliderVolume: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(sliderVolume) ? sliderVolume : 0));
  if (clamped <= 0.005) return 0;
  return Number((clamped * clamped * 0.9).toFixed(4));
}

function pickNonRepeating(pool: readonly string[], last: string | null): string {
  if (pool.length <= 1) return pool[0] ?? 'move';
  const candidates = pool.filter((k) => k !== last);
  const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? pool[0];
  return chosen;
}

export function resolveLayerWeight(layers: readonly SoundLayerRole[] | undefined): number {
  if (!layers || layers.length === 0) return 0.8;
  let peak = 0;
  for (const layer of layers) {
    const w = LAYER_WEIGHTS[layer] ?? 0.75;
    if (w > peak) peak = w;
  }
  return peak;
}

export function hasUserInteractedForAudio(): boolean {
  return userHasTapped;
}

export function markUserAudioInteraction(): void {
  userHasTapped = true;
  if (
    currentEnabled &&
    (sliderToGain(currentEffectsVolume) > 0 || sliderToGain(currentUiVolume) > 0)
  ) {
    void loadBackend();
  }
}

export function resetAudioStateForTests(): void {
  userHasTapped = false;
  currentEnabled = true;
  currentEffectsVolume = 0.75;
  currentUiVolume = 0.7;
  lastMoveVariant = null;
  lastCaptureVariant = null;
  audioLog.length = 0;
}

function recordAudioLog(entry: AudioPlayRecord): void {
  audioLog.push(entry);
  if (audioLog.length > MAX_LOG) audioLog.shift();
  if (typeof window !== 'undefined') {
    (window as unknown as { __CHESS_AUDIO_LOG__?: AudioPlayRecord[] }).__CHESS_AUDIO_LOG__ =
      audioLog;
  }
}

export function getAudioPlayLog(): readonly AudioPlayRecord[] {
  return audioLog;
}

async function loadBackend(): Promise<BackendApi | null> {
  if (backend) return backend;
  if (!backendPromise) {
    backendPromise = import('./howlerBackend.ts')
      .then((mod) => {
        backend = mod;
        const maxBus = Math.max(
          sliderToGain(currentEffectsVolume),
          sliderToGain(currentUiVolume)
        );
        mod.setHowlerGlobalState(!currentEnabled, maxBus > 0 ? 1 : 0);
        if (userHasTapped && currentEnabled) {
          mod.warmUpHowler();
        }
        return mod;
      })
      .catch(() => null);
  }
  return backendPromise;
}

export function configureAudioSettings(
  soundEnabled: boolean,
  effectsVolume: number,
  uiVolume = 0.7
): void {
  const prevEnabled = currentEnabled;
  currentEnabled = soundEnabled;
  currentEffectsVolume = Math.min(1, Math.max(0, Number.isFinite(effectsVolume) ? effectsVolume : 0.75));
  currentUiVolume = Math.min(1, Math.max(0, Number.isFinite(uiVolume) ? uiVolume : 0.7));
  const fxGain = sliderToGain(currentEffectsVolume);
  const uiGain = sliderToGain(currentUiVolume);
  const anyOn = fxGain > 0 || uiGain > 0;

  if (!soundEnabled || !anyOn) {
    backend?.stopAllHowlerSounds();
  } else if (!prevEnabled && userHasTapped) {
    void loadBackend();
  }
  backend?.setHowlerGlobalState(!currentEnabled, anyOn ? 1 : 0);
}

export function stopAllAudio(): void {
  backend?.stopAllHowlerSounds();
}

function resolveVariedSpriteKey(eventName: string): string | undefined {
  if (eventName === 'move') {
    const key = pickNonRepeating(MOVE_VARIATIONS, lastMoveVariant);
    lastMoveVariant = key;
    return key;
  }
  if (eventName === 'capture') {
    const key = pickNonRepeating(CAPTURE_VARIATIONS, lastCaptureVariant);
    lastCaptureVariant = key;
    return key;
  }
  return SOUND_EVENT_TO_SPRITE[eventName];
}

function playResolvedEvent(
  eventName: string,
  pan: number,
  layerWeight: number,
  allowVariation: boolean,
  bus: 'effects' | 'ui' = 'effects'
): void {
  if (!userHasTapped || !currentEnabled) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  const busGain =
    bus === 'ui' ? sliderToGain(currentUiVolume) : sliderToGain(currentEffectsVolume);
  if (busGain <= 0) return;

  const spriteKey = resolveVariedSpriteKey(eventName);
  if (!spriteKey) return;

  const clampedPan = Math.min(1, Math.max(-1, Number.isFinite(pan) ? pan : 0));
  const rateJitter = allowVariation ? 0.96 + Math.random() * 0.08 : 1;
  const volJitter = allowVariation ? 0.93 + Math.random() * 0.1 : 1;
  const effectiveGain = Math.min(1, busGain * layerWeight * volJitter);

  const playNow = (api: BackendApi) => {
    api.setHowlerGlobalState(false, 1);
    const played = api.playSpriteCue({
      spriteKey,
      gain: effectiveGain,
      pan: clampedPan,
      rate: rateJitter,
    });
    if (played) {
      recordAudioLog({
        event: eventName,
        sprite: spriteKey,
        gain: Number(effectiveGain.toFixed(4)),
        pan: Number(clampedPan.toFixed(3)),
        rate: Number(rateJitter.toFixed(3)),
        timestamp: Date.now(),
      });
    }
  };

  if (backend) {
    playNow(backend);
  } else {
    void loadBackend().then((api) => {
      if (api && userHasTapped && currentEnabled) {
        playNow(api);
      }
    });
  }
}

export function playUiSound(): void {
  playResolvedEvent('ui_click', 0, 0.72, false, 'ui');
}

export function playSpriteCuePreview(
  spriteKey: string,
  pan = 0,
  rate = 1,
  bus: 'effects' | 'ui' = 'effects'
): void {
  userHasTapped = true;
  const busGain =
    bus === 'ui' ? sliderToGain(currentUiVolume) : sliderToGain(currentEffectsVolume);
  const effectiveGain = busGain > 0 ? Math.min(1, busGain * 0.85) : 0.55;
  const clampedPan = Math.min(1, Math.max(-1, pan));
  const clampedRate = Math.min(1.5, Math.max(0.65, rate));

  const playNow = (api: BackendApi) => {
    api.setHowlerGlobalState(false, 1);
    const played = api.playSpriteCue({
      spriteKey,
      gain: effectiveGain,
      pan: clampedPan,
      rate: clampedRate,
    });
    if (played) {
      recordAudioLog({
        event: `preview:${spriteKey}`,
        sprite: spriteKey,
        gain: Number(effectiveGain.toFixed(4)),
        pan: Number(clampedPan.toFixed(3)),
        rate: Number(clampedRate.toFixed(3)),
        timestamp: Date.now(),
      });
    }
  };

  if (backend) {
    playNow(backend);
  } else {
    void loadBackend().then((api) => {
      if (api) playNow(api);
    });
  }
}

export function handleAnimationSoundEvent(event: AnimationSoundEvent): void {
  playResolvedEvent(event.name, event.pan, resolveLayerWeight(event.layers), true);
}

export function playGameplaySound(
  kind: GameplaySoundEvent,
  opts?: { square?: Square; orientation?: PieceColor }
): void {
  const pan =
    opts?.square && opts?.orientation
      ? computeSquareStereoPan(opts.square, opts.orientation) * 0.65
      : 0;
  const variation = kind === 'move' || kind === 'capture' || kind === 'low_time';
  const weight = kind === 'move' ? 0.72 : kind === 'low_time' ? 0.78 : 0.88;
  playResolvedEvent(kind, pan, weight, variation);
}

export function playMoveAudio(
  event: MoveMadeEvent,
  orientation: PieceColor,
  fullAnimationActive: boolean
): void {
  const opts = { square: event.to, orientation };
  if (event.isCheckmate) {
    if (!fullAnimationActive) {
      playGameplaySound('game_end', opts);
    }
    return;
  }
  if (event.capturedPiece) {
    if (!fullAnimationActive) {
      playGameplaySound('capture', opts);
    }
    if (event.isCheck) {
      playGameplaySound('check', opts);
    }
    return;
  }
  if (event.isCheck) {
    playGameplaySound('check', opts);
    return;
  }
  playGameplaySound('move', opts);
}

export function installAudioLifecycle(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (lifecycleInstalled) return () => {};
  lifecycleInstalled = true;

  const onUserGesture = () => {
    markUserAudioInteraction();
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      stopAllAudio();
    }
  };

  const onPageHide = () => {
    stopAllAudio();
  };

  window.addEventListener('pointerdown', onUserGesture, { passive: true, capture: true });
  window.addEventListener('keydown', onUserGesture, { passive: true, capture: true });
  window.addEventListener('touchstart', onUserGesture, { passive: true, capture: true });
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);

  const unsubAnim = subscribeAnimationSounds(handleAnimationSoundEvent);
  const unsubStop = registerAudioStopListener(stopAllAudio);

  return () => {
    lifecycleInstalled = false;
    window.removeEventListener('pointerdown', onUserGesture, true);
    window.removeEventListener('keydown', onUserGesture, true);
    window.removeEventListener('touchstart', onUserGesture, true);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    unsubAnim();
    unsubStop();
  };
}
