import type { Graphics } from 'pixi.js';
import type { AnimationQuality } from './types.ts';

export type ParticleShape = 'spark' | 'fragment' | 'dot' | 'diamond' | 'shard';

export interface PooledParticle {
  active: boolean;
  /** Position in board units (origin = V). */
  x: number;
  y: number;
  /** Velocity in board units / sec. */
  vx: number;
  vy: number;
  /** Gravity in board units / sec^2. */
  ay: number;
  /** Drag per 60Hz frame. */
  drag: number;
  /** Radius in board units. */
  size: number;
  rotation: number;
  vr: number;
  life: number;
  maxLife: number;
  color: number;
  strokeColor: number | null;
  highlightColor: number | null;
  textured: boolean;
  maxBounces: number;
  bouncesLeft: number;
  floorY: number;
  shape: ParticleShape;
}

export const HIGH_QUALITY_PARTICLE_CAP = 300;
export const MEDIUM_QUALITY_PARTICLE_CAP = 150;
export const LOW_QUALITY_PARTICLE_CAP = 60;

export function getParticleCapForQuality(quality: AnimationQuality): number {
  if (quality === 'high') return HIGH_QUALITY_PARTICLE_CAP;
  if (quality === 'medium') return MEDIUM_QUALITY_PARTICLE_CAP;
  return LOW_QUALITY_PARTICLE_CAP;
}

export class UnitParticlePool {
  readonly slots: PooledParticle[] = [];

  constructor() {
    for (let i = 0; i < HIGH_QUALITY_PARTICLE_CAP; i += 1) {
      this.slots.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        ay: 0,
        drag: 0.94,
        size: 0.05,
        rotation: 0,
        vr: 0,
        life: 0,
        maxLife: 1,
        color: 0xffffff,
        strokeColor: null,
        highlightColor: null,
        textured: false,
        maxBounces: 0,
        bouncesLeft: 0,
        floorY: 0.42,
        shape: 'dot',
      });
    }
  }

  clear(): void {
    for (const slot of this.slots) {
      slot.active = false;
    }
  }

  countAlive(): number {
    let n = 0;
    for (const slot of this.slots) {
      if (slot.active) n += 1;
    }
    return n;
  }

  emitBurst(opts: {
    quality: AnimationQuality;
    rng: () => number;
    x: number;
    y: number;
    count: number;
    speedMin: number;
    speedMax: number;
    angleMin?: number;
    angleMax?: number;
    sizeMin?: number;
    sizeMax?: number;
    lifeMin?: number;
    lifeMax?: number;
    gravity?: number;
    drag?: number;
    colors: readonly number[];
    strokeColor?: number | null;
    highlightColor?: number | null;
    textured?: boolean;
    allowBounce?: boolean;
    allowSpin?: boolean;
    floorY?: number;
    shape?: ParticleShape;
  }): number {
    const cap = getParticleCapForQuality(opts.quality);
    const aMin = opts.angleMin ?? 0;
    const aMax = opts.angleMax ?? Math.PI * 2;
    const sMin = opts.sizeMin ?? 0.04;
    const sMax = opts.sizeMax ?? 0.085;
    const lMin = opts.lifeMin ?? 0.35;
    const lMax = opts.lifeMax ?? 0.78;
    const spinEnabled = opts.allowSpin ?? opts.quality !== 'low';
    const bounceCount =
      (opts.allowBounce ?? opts.quality === 'high') && opts.quality === 'high' ? 1 : 0;

    let alive = this.countAlive();
    let spawned = 0;

    for (let i = 0; i < this.slots.length && spawned < opts.count && alive < cap; i += 1) {
      const slot = this.slots[i];
      if (slot.active) continue;

      const angle = aMin + opts.rng() * (aMax - aMin);
      const speed = opts.speedMin + opts.rng() * (opts.speedMax - opts.speedMin);
      const life = lMin + opts.rng() * (lMax - lMin);

      slot.active = true;
      slot.x = opts.x;
      slot.y = opts.y;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = Math.sin(angle) * speed;
      slot.ay = opts.gravity ?? 0;
      slot.drag = opts.drag ?? 0.93;
      slot.size = sMin + opts.rng() * (sMax - sMin);
      slot.rotation = opts.rng() * Math.PI * 2;
      slot.vr = spinEnabled ? (opts.rng() - 0.5) * 10 : 0;
      slot.life = life;
      slot.maxLife = life;
      slot.color = opts.colors[spawned % opts.colors.length];
      slot.strokeColor = opts.strokeColor ?? null;
      slot.highlightColor = opts.highlightColor ?? null;
      slot.textured = opts.textured ?? false;
      slot.maxBounces = bounceCount;
      slot.bouncesLeft = bounceCount;
      slot.floorY = opts.floorY ?? opts.y + 0.36;
      slot.shape = opts.shape ?? 'dot';

      spawned += 1;
      alive += 1;
    }

    return spawned;
  }

  stepAndDraw(
    dtSec: number,
    g: Graphics | null,
    originPxX: number,
    originPxY: number,
    sqPx: number
  ): void {
    for (const p of this.slots) {
      if (!p.active) continue;

      p.life -= dtSec;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }

      const dragFactor = Math.pow(p.drag, dtSec * 60);
      p.vx *= dragFactor;
      p.vy = (p.vy + p.ay * dtSec) * dragFactor;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.rotation += p.vr * dtSec;

      if (p.bouncesLeft > 0 && p.vy > 0 && p.y >= p.floorY) {
        p.y = p.floorY;
        p.vy = -Math.abs(p.vy) * 0.45;
        p.vx *= 0.72;
        p.bouncesLeft -= 1;
      }

      if (!g) continue;

      const px = originPxX + p.x * sqPx;
      const py = originPxY + p.y * sqPx;
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
      const r = p.size * sqPx * (0.45 + 0.55 * alpha);

      if (p.shape === 'dot') {
        g.circle(px, py, r).fill({ color: p.color, alpha });
      } else if (p.shape === 'diamond') {
        const dx = Math.cos(p.rotation) * r * 1.4;
        const dy = Math.sin(p.rotation) * r * 1.4;
        const nx = -Math.sin(p.rotation) * r * 0.7;
        const ny = Math.cos(p.rotation) * r * 0.7;
        g.poly([px + dx, py + dy, px + nx, py + ny, px - dx, py - dy, px - nx, py - ny]).fill({
          color: p.color,
          alpha,
        });
      } else if (p.shape === 'fragment' || p.shape === 'shard') {
        const c = Math.cos(p.rotation);
        const s = Math.sin(p.rotation);
        const pts = [
          px + c * r * 1.5,
          py + s * r * 1.5,
          px - s * r * 1.05,
          py + c * r * 1.05,
          px - c * r * 1.15,
          py - s * r * 1.15,
          px + s * r * 0.8,
          py - c * r * 0.8,
        ];
        const poly = g.poly(pts).fill({ color: p.color, alpha });
        if (p.highlightColor !== null) {
          // High quality edge highlight
          poly.stroke({ width: 1.8, color: p.highlightColor, alpha: alpha * 0.92 });
        } else if (p.strokeColor !== null) {
          poly.stroke({ width: 1.3, color: p.strokeColor, alpha: alpha * 0.82 });
        }
        if (p.textured) {
          // Inner material grain facet
          g.moveTo(px - c * r * 0.6, py - s * r * 0.6)
            .lineTo(px + c * r * 0.75, py + s * r * 0.75)
            .stroke({
              width: 1.2,
              color: p.highlightColor ?? p.strokeColor ?? 0xffffff,
              alpha: alpha * 0.55,
            });
        }
      } else {
        const len = Math.max(4, r * 2.4);
        const angle = Math.atan2(p.vy, p.vx);
        g.moveTo(px - Math.cos(angle) * len, py - Math.sin(angle) * len)
          .lineTo(px + Math.cos(angle) * len, py + Math.sin(angle) * len)
          .stroke({ width: Math.max(2, r * 0.55), color: p.color, alpha, cap: 'round' });
      }
    }
  }
}
