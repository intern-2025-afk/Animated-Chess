import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Builds normalized CC0 sound sprites (public/assets/audio/sfx-sprite.mp3 & .webm)
 * exclusively from verified CC0 1.0 recordings (no synthesized cues).
 */

const DEFAULT_CC0_DIR = path.resolve(os.tmpdir(), 'chess-cc0-sfx');
const CC0_ROOT = process.env.CC0_SFX_DIR || DEFAULT_CC0_DIR;

const SAMPLE_RATE = 44100;
const GAP_SAMPLES = Math.round(SAMPLE_RATE * 0.06); // 60ms silence guard

/** Verified CC0 1.0 source mappings per sprite key */
const CUE_DEFS = [
  // Gameplay cues + 3 wood/knock variations for move and capture
  { key: 'move', file: 'sharechess/sc_move_mh2o.mp3', maxMs: 130, targetDb: -16, startSec: 0 },
  { key: 'move_2', file: 'oga-kenney-rpg/OGG/bookPlace1.ogg', maxMs: 140, targetDb: -16, startSec: 0 },
  { key: 'move_3', file: 'oga-100/wooden_01.ogg', maxMs: 140, targetDb: -16, startSec: 0 },
  { key: 'capture', file: 'sharechess/sc_snap_alegemaate.mp3', maxMs: 185, targetDb: -14, startSec: 0 },
  { key: 'capture_2', file: 'oga-100-2/sfx100v2_wood_hit_01.ogg', maxMs: 185, targetDb: -14, startSec: 0 },
  { key: 'capture_3', file: 'oga-break/bfh1_wood_hit_02.ogg', maxMs: 185, targetDb: -14, startSec: 0 },
  { key: 'check', file: 'oga-bell-chime/bell_ding1.wav', maxMs: 420, targetDb: -18, startSec: 0 },
  { key: 'game_start', file: 'oga-ui-notifs/ui_wav/chimes.wav', maxMs: 560, targetDb: -17, startSec: 0 },
  { key: 'game_end', file: 'oga-win-jingle/WinGrandPiano.wav', maxMs: 700, targetDb: -16, startSec: 0 },
  { key: 'low_time', file: 'oga-ui-notifs/ui_wav/Ding.wav', maxMs: 240, targetDb: -18, startSec: 0 },
  { key: 'ui_click', file: 'oga-ui-notifs/ui_wav/click_1.wav', maxMs: 95, targetDb: -20, startSec: 0 },

  // Animation sound layer sprites (all event names preserved verbatim)
  { key: 'blade_ring', file: 'oga-kenney-rpg/OGG/drawKnife1.ogg', maxMs: 360, targetDb: -16, startSec: 0 },
  { key: 'slash', file: 'oga-spells/RPG Sound Pack/battle/swing2.wav', maxMs: 260, targetDb: -15, startSec: 0 },
  { key: 'clang', file: 'oga-100-2/sfx100v2_metal_hit_01.ogg', maxMs: 380, targetDb: -15, startSec: 0 },
  { key: 'whoosh', file: 'oga-100-2/sfx100v2_air_01.ogg', maxMs: 380, targetDb: -16, startSec: 0 },
  { key: 'fall_whistle', file: 'oga-break/bfh1_falling_02.ogg', maxMs: 480, targetDb: -16, startSec: 0 },
  { key: 'thud', file: 'oga-100/hit_02.ogg', maxMs: 300, targetDb: -14, startSec: 0 },
  { key: 'boom', file: 'oga-100/explosion.ogg', maxMs: 560, targetDb: -13, startSec: 0 },
  { key: 'cannon', file: 'oga-cannon/cannon_fire_0.ogg', maxMs: 520, targetDb: -13, startSec: 0 },
  { key: 'quake', file: 'oga-100/slam_05.ogg', maxMs: 560, targetDb: -14, startSec: 0 },
  { key: 'heartbeat', file: 'oga-heartbeat/heartbeat_fast_0.wav', maxMs: 460, targetDb: -16, startSec: 0 },
  { key: 'thunder', file: 'oga-100-2/sfx100v2_thunder_01.ogg', maxMs: 600, targetDb: -14, startSec: 0.1 },
  { key: 'electric_charge', file: 'oga-electric/charge.wav', maxMs: 420, targetDb: -16, startSec: 0 },
  { key: 'frost', file: 'oga-freeze/freeze.wav', maxMs: 450, targetDb: -16, startSec: 0 },
  { key: 'shatter', file: 'oga-ice-shatter/IceShatters/LedasLuzta.ogg', maxMs: 420, targetDb: -15, startSec: 0 },
  { key: 'choir_soft', file: 'oga-magic-heal/magic_words.wav', maxMs: 520, targetDb: -17, startSec: 0 },
  { key: 'shimmer', file: 'oga-magic-pack/magical_2.ogg', maxMs: 480, targetDb: -17, startSec: 0 },
  { key: 'gong', file: 'oga-100/gong_01.ogg', maxMs: 620, targetDb: -15, startSec: 0 },
  { key: 'fanfare', file: 'oga-fanfare-lick/fanfare_3.ogg', maxMs: 660, targetDb: -15, startSec: 0 },
  { key: 'gallop', file: 'oga-horse-trot/Trot.ogg', maxMs: 450, targetDb: -16, startSec: 0 },
  { key: 'neigh', file: 'sharechess/sc_horsy_take_tuesdayal.mp3', maxMs: 460, targetDb: -15, startSec: 0 },
  { key: 'horn_short', file: 'oga-horn/theircoming_0.ogg', maxMs: 440, targetDb: -15, startSec: 0 },
  { key: 'drum_roll', file: 'oga-drum-war/horde_war_drums.wav', maxMs: 520, targetDb: -15, startSec: 0 },
  { key: 'pop', file: 'oga-100/plop_01.ogg', maxMs: 140, targetDb: -17, startSec: 0 },
  { key: 'creak', file: 'oga-kenney-rpg/OGG/creak1.ogg', maxMs: 340, targetDb: -17, startSec: 0 },
  { key: 'crackle', file: 'oga-rpg/spell_fire_03.ogg', maxMs: 380, targetDb: -16, startSec: 0 },
];

const EVENT_TO_SPRITE = {
  // Core gameplay events (plus move_2/3 & capture_2/3 variations selected in soundEngine)
  move: 'move',
  move_2: 'move_2',
  move_3: 'move_3',
  capture: 'capture',
  capture_2: 'capture_2',
  capture_3: 'capture_3',
  check: 'check',
  game_start: 'game_start',
  game_end: 'game_end',
  low_time: 'low_time',
  ui_click: 'ui_click',

  // Animation named sound events (all preserved identically)
  spear_draw: 'blade_ring',
  blade_ring: 'blade_ring',
  unsheathe: 'blade_ring',
  whoosh: 'whoosh',
  wind_rise: 'whoosh',
  wind_loop: 'whoosh',
  suck: 'whoosh',
  vanish: 'whoosh',
  release: 'whoosh',
  fall_whistle: 'fall_whistle',
  hit_pierce: 'slash',
  stab: 'slash',
  slash: 'slash',
  slice: 'slash',
  blade_drop: 'slash',
  shield_raise: 'clang',
  clang: 'clang',
  clash: 'clang',
  crown_drop: 'clang',
  crumble: 'shatter',
  shatter: 'shatter',
  ice_crack: 'shatter',
  stone_crack: 'shatter',
  thud: 'thud',
  stomp: 'thud',
  slam: 'thud',
  thump: 'thud',
  impact_rock: 'thud',
  snap_shut: 'thud',
  heave: 'thud',
  footstep_soft: 'move',
  tap: 'pop',
  pop: 'pop',
  cannon: 'cannon',
  explosion: 'boom',
  explosion_big: 'boom',
  boom: 'boom',
  burst: 'boom',
  rumble: 'quake',
  quake: 'quake',
  drone_low: 'quake',
  heartbeat: 'heartbeat',
  electric_charge: 'electric_charge',
  charge_magic: 'electric_charge',
  thunder: 'thunder',
  beam: 'thunder',
  sizzle: 'crackle',
  fuse: 'crackle',
  fire_crackle: 'crackle',
  frost: 'frost',
  ice_form: 'frost',
  choir_soft: 'choir_soft',
  rise: 'choir_soft',
  cheer: 'choir_soft',
  whisper: 'choir_soft',
  drain: 'whoosh',
  gasp_synth: 'whoosh',
  crowd_hush: 'choir_soft',
  harp: 'shimmer',
  shimmer: 'shimmer',
  chime: 'shimmer',
  gong: 'gong',
  fanfare: 'fanfare',
  neigh: 'neigh',
  gallop: 'gallop',
  charge: 'gallop',
  horn_short: 'horn_short',
  drum_roll: 'drum_roll',
  wood_creak: 'creak',
  creak: 'creak',
  slide: 'creak',
};

function decodeNormalizedCue(srcPath, def, tmpWav) {
  const maxSec = def.maxMs / 1000;
  const fadeOutDur = Math.min(0.055, maxSec * 0.22);
  const fadeStart = Math.max(0.015, maxSec - fadeOutDur);
  // Decode trimmed CC0 clip to float PCM mono at 44100 Hz
  const args = [
    '-y',
    '-v',
    'error',
    ...(def.startSec > 0 ? ['-ss', String(def.startSec)] : []),
    '-i',
    srcPath,
    '-ac',
    '1',
    '-ar',
    String(SAMPLE_RATE),
    '-af',
    `highpass=f=45,silenceremove=start_periods=1:start_threshold=-40dB:start_silence=0.002,atrim=0:${maxSec.toFixed(3)},afade=t=in:st=0:d=0.004,afade=t=out:st=${fadeStart.toFixed(3)}:d=${fadeOutDur.toFixed(3)}`,
    '-f',
    'f32le',
    tmpWav,
  ];
  execFileSync('ffmpeg', args);
  const raw = fs.readFileSync(tmpWav);
  const samples = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  if (samples.length < 256) {
    throw new Error(`Cue ${def.key} (${def.file}) decoded too short (${samples.length} samples)`);
  }

  // RMS + Peak normalization with transparent soft limiting (no clipping or harsh spikes)
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.abs(samples[i]);
    sumSq += samples[i] * samples[i];
    if (v > peak) peak = v;
  }
  const rms = Math.sqrt(sumSq / samples.length) || 1e-6;
  const targetRms = Math.pow(10, def.targetDb / 20);
  const gain = Math.min(targetRms / rms, 0.86 / (peak || 1));

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    // Transparent soft-clip limiter below -1.2 dBFS (0.87)
    out[i] = Math.tanh(samples[i] * gain * 1.05) * 0.85;
  }
  return out;
}

function writeWavFromFloat32(samples, outPath) {
  const dataBytes = samples.length * 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataBytes, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataBytes, 40);

  const pcm = Buffer.alloc(dataBytes);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm.writeInt16LE(Math.round(s * 32767), i * 2);
  }
  fs.writeFileSync(outPath, Buffer.concat([header, pcm]));
}

function main() {
  if (!fs.existsSync(CC0_ROOT)) {
    throw new Error(`Verified CC0 SFX source directory not found: ${CC0_ROOT}`);
  }
  for (const def of CUE_DEFS) {
    const full = path.join(CC0_ROOT, def.file);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing verified CC0 recording for ${def.key}: ${full}`);
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chess-cc0-sfx-'));
  const tmpCueRaw = path.join(tmpDir, 'cue.f32');
  const decodedCues = CUE_DEFS.map((def) => ({
    key: def.key,
    samples: decodeNormalizedCue(path.join(CC0_ROOT, def.file), def, tmpCueRaw),
  }));

  let totalSamples = 0;
  for (let i = 0; i < decodedCues.length; i += 1) {
    totalSamples += decodedCues[i].samples.length;
    if (i < decodedCues.length - 1) totalSamples += GAP_SAMPLES;
  }

  const master = new Float32Array(totalSamples);
  const offsets = {};
  let cursor = 0;
  for (let i = 0; i < decodedCues.length; i += 1) {
    const { key, samples } = decodedCues[i];
    const startMs = Math.round((cursor / SAMPLE_RATE) * 1000);
    const durMs = Math.round((samples.length / SAMPLE_RATE) * 1000);
    offsets[key] = [startMs, durMs];
    master.set(samples, cursor);
    cursor += samples.length;
    if (i < decodedCues.length - 1) cursor += GAP_SAMPLES;
  }

  const audioDir = path.resolve('public/assets/audio');
  fs.mkdirSync(audioDir, { recursive: true });
  const wavLegacy = path.join(audioDir, 'sfx-sprite.wav');
  if (fs.existsSync(wavLegacy)) fs.unlinkSync(wavLegacy);

  const tmpMasterWav = path.join(tmpDir, 'sfx-master.wav');
  writeWavFromFloat32(master, tmpMasterWav);

  const mp3Path = path.join(audioDir, 'sfx-sprite.mp3');
  const webmPath = path.join(audioDir, 'sfx-sprite.webm');

  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-i',
    tmpMasterWav,
    '-c:a',
    'libmp3lame',
    '-q:a',
    '5',
    '-ar',
    String(SAMPLE_RATE),
    mp3Path,
  ]);
  execFileSync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-i',
    tmpMasterWav,
    '-c:a',
    'libopus',
    '-b:a',
    '56k',
    '-vbr',
    'on',
    '-ar',
    '48000',
    webmPath,
  ]);

  const volCheck = execFileSync(
    'ffmpeg',
    ['-i', mp3Path, '-af', 'volumedetect', '-f', 'null', process.platform === 'win32' ? 'NUL' : '/dev/null'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  // ffmpeg prints volumedetect on stderr
  const statOut = execFileSync(
    'ffmpeg',
    ['-hide_banner', '-i', mp3Path, '-af', 'volumedetect', '-f', 'null', process.platform === 'win32' ? 'NUL' : '/dev/null'],
    { encoding: 'utf8', stdio: 'pipe' }
  ).toString();
  void volCheck;
  void statOut;

  fs.rmSync(tmpDir, { recursive: true, force: true });

  const mapPath = path.resolve('src/features/audio/soundSpriteMap.ts');
  const mapSource = `// Generated by scripts/generate-sounds.mjs from verified CC0 1.0 recordings — do not edit manually.
export const AUDIO_SPRITE_SOURCES: readonly string[] = [
  '/assets/audio/sfx-sprite.mp3',
  '/assets/audio/sfx-sprite.webm',
];

export const AUDIO_SPRITE_URL = '/assets/audio/sfx-sprite.mp3';

export const MOVE_VARIATIONS: readonly string[] = ['move', 'move_2', 'move_3'];
export const CAPTURE_VARIATIONS: readonly string[] = ['capture', 'capture_2', 'capture_3'];

export const AUDIO_SPRITE_OFFSETS: Record<string, [number, number]> = ${JSON.stringify(
    offsets,
    null,
    2
  )};

export const SOUND_EVENT_TO_SPRITE: Record<string, string> = ${JSON.stringify(
    EVENT_TO_SPRITE,
    null,
    2
  )};
`;
  fs.writeFileSync(mapPath, mapSource, 'utf8');

  const mp3Size = fs.statSync(mp3Path).size;
  const webmSize = fs.statSync(webmPath).size;
  console.log(
    `Generated CC0 audio sprites: MP3=${mp3Size} B, WebM=${webmSize} B (${decodedCues.length} cues, total=${Math.round((totalSamples / SAMPLE_RATE) * 1000)}ms)`
  );
}

main();
