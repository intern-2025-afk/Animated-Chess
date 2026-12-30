import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const PUBLIC_SHEETS_DIR = path.resolve(process.cwd(), 'public/assets/sheets');

// Precomputed CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.allocUnsafe(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([lenBuf, combined, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.allocUnsafe(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowOut = y * stride;
    raw[rowOut] = 0; // filter type 0
    rgba.copy(raw, rowOut + 1, y * width * 4, (y + 1) * width * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function blendPixel(buf, width, x, y, r, g, b, a) {
  if (a <= 0.002) return;
  const idx = (y * width + x) * 4;
  const srcA = clamp(a, 0, 1);
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0.001) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function hash2(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm(x, y, seed) {
  return (
    valueNoise(x, y, seed) * 0.55 +
    valueNoise(x * 2.1, y * 2.1, seed + 17) * 0.3 +
    valueNoise(x * 4.3, y * 4.3, seed + 53) * 0.15
  );
}

function paintSparksFrame(buf, sheetW, ox, oy, size, frameIdx, totalFrames) {
  const t = frameIdx / (totalFrames - 1); // 0..1
  const half = size * 0.5;
  const rays = 14;
  for (let py = 0; py < size; py += 1) {
    const ny = (py - half) / half;
    for (let px = 0; px < size; px += 1) {
      const nx = (px - half) / half;
      const dist = Math.hypot(nx, ny);
      if (dist > 0.98) continue;

      const ang = Math.atan2(ny, nx);
      const rayPattern = Math.pow(Math.max(0, Math.cos(ang * rays + t * 1.4)), 6);
      const ringCenter = 0.08 + t * 0.72;
      const ringBand = Math.exp(-Math.pow((dist - ringCenter) / (0.14 + t * 0.1), 2));
      const core = Math.exp(-Math.pow(dist / Math.max(0.08, 0.32 * (1 - t * 0.75)), 2));

      const intensity = clamp((core * 0.95 + ringBand * rayPattern * 1.15) * (1 - t * 0.55), 0, 1);
      if (intensity < 0.02) continue;

      const r = 255;
      const g = Math.round(215 + 40 * core);
      const b = Math.round(90 + 165 * core);
      blendPixel(buf, sheetW, ox + px, oy + py, r, g, b, intensity);
    }
  }
}

function paintSmokeFrame(buf, sheetW, ox, oy, size, frameIdx, totalFrames) {
  const t = frameIdx / (totalFrames - 1);
  const half = size * 0.5;
  const radiusScale = 0.38 + t * 0.56;
  const fade = Math.sin(clamp(t * 0.85 + 0.15, 0, 1) * Math.PI);
  for (let py = 0; py < size; py += 1) {
    const ny = (py - half) / half + t * 0.08;
    for (let px = 0; px < size; px += 1) {
      const nx = (px - half) / half;
      const dist = Math.hypot(nx, ny) / radiusScale;
      if (dist > 1.05) continue;

      const n = fbm(nx * 3.5 + t * 0.9, ny * 3.5 - t * 1.2, 101 + frameIdx * 7);
      const density = clamp((1 - dist) * 1.25 * (0.45 + 0.75 * n) * fade, 0, 0.85);
      if (density < 0.02) continue;

      const tone = Math.round(165 + 55 * n);
      blendPixel(buf, sheetW, ox + px, oy + py, tone, tone + 4, Math.min(255, tone + 12), density);
    }
  }
}

function paintFireFrame(buf, sheetW, ox, oy, size, frameIdx, totalFrames) {
  const t = frameIdx / (totalFrames - 1);
  const half = size * 0.5;
  const radiusScale = 0.32 + Math.sin(t * Math.PI * 0.85) * 0.62;
  const fade = 1 - Math.pow(t, 2.2);
  for (let py = 0; py < size; py += 1) {
    const ny = (py - half) / half;
    for (let px = 0; px < size; px += 1) {
      const nx = (px - half) / half;
      const dist = Math.hypot(nx, ny) / Math.max(0.18, radiusScale);
      if (dist > 1.05) continue;

      const n = fbm(nx * 4.2 + t * 1.8, ny * 4.2 - t * 2.1, 307 + frameIdx * 13);
      const heat = clamp((1 - dist * 0.92) * (0.65 + 0.6 * n) * fade, 0, 1);
      if (heat < 0.02) continue;

      const core = clamp((1 - dist * 1.35) * (0.7 + 0.3 * n), 0, 1);
      const r = 255;
      const g = Math.round(95 + 155 * core);
      const b = Math.round(20 + 215 * Math.pow(core, 2));
      blendPixel(buf, sheetW, ox + px, oy + py, r, g, b, heat);
    }
  }
}

const SHEETS = [
  { id: 'fx-sparks', anim: 'sparks', paint: paintSparksFrame },
  { id: 'fx-smoke', anim: 'smoke', paint: paintSmokeFrame },
  { id: 'fx-fire', anim: 'fire', paint: paintFireFrame },
];

const LEVELS = [
  { level: 'high', frameSize: 512 },
  { level: 'medium', frameSize: 256 },
];

const COLS = 4;
const ROWS = 2;
const FRAMES = COLS * ROWS;

const summary = [];

for (const { level, frameSize } of LEVELS) {
  const dir = path.join(PUBLIC_SHEETS_DIR, level);
  fs.mkdirSync(dir, { recursive: true });
  const sheetW = COLS * frameSize;
  const sheetH = ROWS * frameSize;

  for (const sheet of SHEETS) {
    const rgba = Buffer.alloc(sheetW * sheetH * 4);
    const framesObj = {};
    const animList = [];

    for (let i = 0; i < FRAMES; i += 1) {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const ox = col * frameSize;
      const oy = row * frameSize;
      sheet.paint(rgba, sheetW, ox, oy, frameSize, i, FRAMES);

      const frameName = `${sheet.id}_${i}.png`;
      animList.push(frameName);
      framesObj[frameName] = {
        frame: { x: ox, y: oy, w: frameSize, h: frameSize },
        rotated: false,
        trimmed: false,
        spriteSourceSize: { x: 0, y: 0, w: frameSize, h: frameSize },
        sourceSize: { w: frameSize, h: frameSize },
      };
    }

    const pngName = `${sheet.id}.png`;
    const webpName = `${sheet.id}.webp`;
    const tmpPngPath = path.join(os.tmpdir(), `chess-${level}-${sheet.id}-${process.pid}.png`);
    const legacyPngPath = path.join(dir, pngName);
    const webpPath = path.join(dir, webpName);
    const jsonPath = path.join(dir, `${sheet.id}.json`);
    const pngBuf = encodeRgbaPng(sheetW, sheetH, rgba);
    fs.writeFileSync(tmpPngPath, pngBuf);
    try {
      execFileSync(
        'ffmpeg',
        ['-y', '-loglevel', 'error', '-i', tmpPngPath, '-c:v', 'libwebp', '-quality', '84', webpPath]
      );
      if (fs.existsSync(legacyPngPath)) fs.unlinkSync(legacyPngPath);
    } finally {
      if (fs.existsSync(tmpPngPath)) fs.unlinkSync(tmpPngPath);
    }

    const webpBytes = fs.statSync(webpPath).size;

    const atlas = {
      frames: framesObj,
      animations: { [sheet.anim]: animList },
      meta: {
        app: 'chess-capture-sheet-generator',
        version: '1.0',
        image: webpName,
        format: 'RGBA8888',
        size: { w: sheetW, h: sheetH },
        scale: '1',
      },
    };
    fs.writeFileSync(jsonPath, JSON.stringify(atlas, null, 2));

    const vramBytes = sheetW * sheetH * 4;
    summary.push({
      level,
      id: sheet.id,
      frameSize,
      atlasDims: `${sheetW}x${sheetH}`,
      pngBytes: pngBuf.length,
      webpBytes,
      jsonBytes: fs.statSync(jsonPath).size,
      vramMB: Number((vramBytes / (1024 * 1024)).toFixed(2)),
    });
  }
}

console.table(summary);

