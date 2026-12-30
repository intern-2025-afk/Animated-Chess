import { Howl, Howler } from 'howler';
import { AUDIO_SPRITE_OFFSETS, AUDIO_SPRITE_SOURCES } from './soundSpriteMap.ts';

let sharedHowl: Howl | null = null;
let loadError: string | null = null;

function ensureHowl(): Howl | null {
  if (sharedHowl) return sharedHowl;
  try {
    sharedHowl = new Howl({
      src: [...AUDIO_SPRITE_SOURCES],
      sprite: AUDIO_SPRITE_OFFSETS,
      preload: true,
      volume: 1,
      onloaderror: (_id, err) => {
        loadError = String(err ?? 'Audio load error');
      },
    });
    return sharedHowl;
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
    return null;
  }
}

export function warmUpHowler(): void {
  const howl = ensureHowl();
  if (!howl) return;
  try {
    const ctx = Howler.ctx as AudioContext | undefined;
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore autoplay policy rejections until next gesture
  }
}

export function playSpriteCue(opts: {
  spriteKey: string;
  gain: number;
  pan: number;
  rate?: number;
}): boolean {
  const howl = ensureHowl();
  if (!howl || opts.gain <= 0.0005) return false;
  if (!(opts.spriteKey in AUDIO_SPRITE_OFFSETS)) return false;

  try {
    const ctx = Howler.ctx as AudioContext | undefined;
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const id = howl.play(opts.spriteKey);
    if (typeof id === 'number') {
      howl.volume(Math.min(1, Math.max(0, opts.gain)), id);
      howl.stereo(Math.min(1, Math.max(-1, opts.pan)), id);
      if (opts.rate && Number.isFinite(opts.rate)) {
        howl.rate(Math.min(1.5, Math.max(0.65, opts.rate)), id);
      }
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function setHowlerGlobalState(muted: boolean, masterGain: number): void {
  try {
    Howler.mute(muted);
    Howler.volume(Math.min(1, Math.max(0, masterGain)));
  } catch {
    // Ignore if Howler unavailable
  }
}

export function stopAllHowlerSounds(): void {
  try {
    sharedHowl?.stop();
  } catch {
    // Ignore stop errors
  }
}

export function getHowlerStatus(): { loaded: boolean; error: string | null } {
  return {
    loaded: sharedHowl !== null && sharedHowl.state() === 'loaded',
    error: loadError,
  };
}

