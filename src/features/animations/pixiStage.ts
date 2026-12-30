import type {
  Application,
  Assets as PixiAssetsType,
  Container,
  Graphics,
  Sprite,
  Texture,
} from 'pixi.js';
import type { BoardThemeId } from '../../config/themes.ts';
import type { PieceColor } from '../chess/types.ts';
import {
  computeUnitVectors,
  getAnimationPhase,
  squareToGridCoords,
  squareToUnitCoords,
} from './camera.ts';
import {
  createAdaptiveFpsMonitor,
  DETAIL_PROFILES,
  updateAdaptiveFpsMonitor,
  type AdaptiveFpsMonitor,
} from './detailBenchmark.ts';
import { UnitParticlePool } from './particlePool.ts';
import {
  clearPieceTextureCache,
  getCachedPieceTexture,
  preloadAllPieceTextures,
  setActivePieceTextureTheme,
} from './pieceTextures.ts';
import { createSeededRng } from './prng.ts';
import { getImplementedAnimation } from './registry.ts';
import { computeSquareStereoPan, emitAnimationSound } from './soundEvents.ts';
import { LevelSpriteSheetManager, type SheetFootprintInfo } from './spriteSheets.ts';
import type {
  AnimationFrameState,
  AnimationPhaseName,
  AnimationQuality,
  CaptureAnimation,
  CaptureContext,
  PieceSprite,
  PresentationRequest,
  SequenceTiming,
} from './types.ts';

interface SpritePoolSlot {
  sprite: Sprite;
  maskGfx: Graphics;
  active: boolean;
}

interface ActiveRun {
  request: PresentationRequest;
  timing: SequenceTiming;
  orientation: PieceColor;
  impl: CaptureAnimation | null;
  frameState: AnimationFrameState;
  ctx: CaptureContext;
  attackerSprite: Sprite | null;
  victimSprite: Sprite | null;
  victimMask: Graphics | null;
  dimAlpha: number;
  dimColor: number;
  bannerText: string | null;
  bannerAlpha: number;
  shakeAmplitude: number;
  shakeDurationMs: number;
  shakeRemainingMs: number;
  flashAlpha: number;
  flashColor: number;
  flashDurationMs: number;
  flashRemainingMs: number;
  lastFlashWallMs: number;
  hitStopRemainingMs: number;
  fpsMonitor: AdaptiveFpsMonitor;
  finishedCalled: boolean;
}

const PIECE_SCALE_FACTOR = 0.84;
let activeStageCount = 0;

function defaultFrameState(): AnimationFrameState {
  return { firedKeys: new Set(), numbers: {}, points: {} };
}

export class LazyPixiStage {
  private app: Application | null = null;
  private host: HTMLElement | null = null;

  private dimLayer: Graphics | null = null;
  private worldRoot: Container | null = null;
  private groundLayer: Graphics | null = null;
  private piecesLayer: Container | null = null;
  private glowLayer: Graphics | null = null;
  private effectsLayer: Graphics | null = null;
  private sheetLayer: Container | null = null;
  private particleLayer: Graphics | null = null;
  private distortionLayer: Graphics | null = null;
  private flashLayer: Graphics | null = null;

  private SpriteCtor: typeof Sprite | null = null;
  private GraphicsCtor: typeof Graphics | null = null;
  private TextureCtor: typeof Texture | null = null;
  private AssetsRef: typeof PixiAssetsType | null = null;
  private extraSlotPool: SpritePoolSlot[] = [];
  private sheetSpritePool: Sprite[] = [];
  private sheetManager = new LevelSpriteSheetManager();

  private particles = new UnitParticlePool();
  private activeRun: ActiveRun | null = null;
  private initPromise: Promise<boolean> | null = null;
  private failed = false;
  private lastError: string | null = null;
  private disposed = false;

  constructor() {
    activeStageCount += 1;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  isReady(host?: HTMLElement | null): boolean {
    if (this.disposed || this.failed || !this.app) return false;
    return host ? this.host === host : true;
  }

  preload(
    host?: HTMLElement | null,
    quality: AnimationQuality = 'high',
    boardTheme: BoardThemeId = 'classic'
  ): void {
    if (this.disposed || this.failed || !host) return;
    setActivePieceTextureTheme(boardTheme);
    void this.ensureReady(host, quality, boardTheme);
  }

  private warmUpGpu(boardTheme: BoardThemeId): void {
    const app = this.app;
    if (!app || this.disposed) return;
    try {
      const prep = (
        app.renderer as unknown as { prepare?: { upload?: (target: unknown) => void } }
      ).prepare;
      const samplePiece = getCachedPieceTexture('w', 'p', boardTheme);
      if (prep?.upload) {
        if (samplePiece) prep.upload(samplePiece);
        for (const sheet of this.sheetManager.getLoadedSheets()) {
          const firstTex = Object.values(sheet.textures)[0];
          if (firstTex) prep.upload(firstTex);
        }
      }
      if (this.effectsLayer) {
        this.effectsLayer.clear();
        this.effectsLayer.rect(0, 0, 4, 4).fill({ color: 0xffffff, alpha: 0.002 });
      }
      app.render();
      this.effectsLayer?.clear();
    } catch {
      // Non-fatal GPU warmup; normal frame rendering still succeeds.
    }
  }

  private detachSheetSprites(): void {
    for (const sp of this.sheetSpritePool) {
      sp.visible = false;
      if (this.TextureCtor) sp.texture = this.TextureCtor.EMPTY;
      sp.removeFromParent();
      sp.destroy({ texture: false });
    }
    this.sheetSpritePool = [];
  }

  async ensureSheetsForLevel(quality: AnimationQuality): Promise<void> {
    if (!this.AssetsRef || this.disposed) return;
    await this.sheetManager.loadForLevel(quality, this.AssetsRef, () => this.detachSheetSprites());
  }

  async ensureThemeTextures(boardTheme: BoardThemeId): Promise<void> {
    setActivePieceTextureTheme(boardTheme);
    if (!this.TextureCtor || this.disposed) return;
    await preloadAllPieceTextures(this.TextureCtor, boardTheme);
    this.warmUpGpu(boardTheme);
  }

  getSheetFootprint(quality: AnimationQuality): SheetFootprintInfo {
    return this.sheetManager.getFootprint(quality);
  }

  async ensureReady(
    host: HTMLElement,
    initialQuality: AnimationQuality = 'high',
    boardTheme: BoardThemeId = 'classic'
  ): Promise<boolean> {
    setActivePieceTextureTheme(boardTheme);
    if (this.disposed || this.failed) return false;
    if (this.app && this.host === host) {
      await Promise.all([
        this.TextureCtor
          ? preloadAllPieceTextures(this.TextureCtor, boardTheme)
          : Promise.resolve(),
        this.sheetManager.loadForLevel(initialQuality, this.AssetsRef ?? undefined, () =>
          this.detachSheetSprites()
        ),
      ]);
      this.warmUpGpu(boardTheme);
      return true;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        const {
          Application: PixiApp,
          Assets: PixiAssets,
          Container: PixiContainer,
          Graphics: PixiGraphics,
          Sprite: PixiSprite,
          Texture: PixiTexture,
        } = await import('pixi.js');

        const app = new PixiApp();
        await app.init({
          backgroundAlpha: 0,
          resizeTo: host,
          antialias: true,
          autoDensity: true,
          resolution: Math.min((window.devicePixelRatio || 1) * 1.5, 3),
        });

        await Promise.all([
          preloadAllPieceTextures(PixiTexture, boardTheme),
          this.sheetManager.loadForLevel(initialQuality, PixiAssets),
        ]);

        if (this.disposed) {
          await this.sheetManager.unload();
          app.destroy({ removeView: true, releaseGlobalResources: true });
          return false;
        }

        app.canvas.style.position = 'absolute';
        app.canvas.style.inset = '0';
        app.canvas.style.width = '100%';
        app.canvas.style.height = '100%';
        app.canvas.style.pointerEvents = 'none';
        host.innerHTML = '';
        host.appendChild(app.canvas);

        const dimLayer = new PixiGraphics();
        const worldRoot = new PixiContainer();
        const groundLayer = new PixiGraphics();
        const piecesLayer = new PixiContainer();
        const glowLayer = new PixiGraphics();
        const effectsLayer = new PixiGraphics();
        const sheetLayer = new PixiContainer();
        const particleLayer = new PixiGraphics();
        const distortionLayer = new PixiGraphics();
        const flashLayer = new PixiGraphics();

        // Layer order bottom -> top: board(DOM) -> dim -> ground decals -> pieces -> glow -> effects -> sheets -> particles -> distortion -> flash
        worldRoot.addChild(
          groundLayer,
          piecesLayer,
          glowLayer,
          effectsLayer,
          sheetLayer,
          particleLayer,
          distortionLayer
        );
        app.stage.addChild(dimLayer, worldRoot, flashLayer);

        this.app = app;
        this.host = host;
        this.SpriteCtor = PixiSprite;
        this.GraphicsCtor = PixiGraphics;
        this.TextureCtor = PixiTexture;
        this.AssetsRef = PixiAssets;
        this.dimLayer = dimLayer;
        this.worldRoot = worldRoot;
        this.groundLayer = groundLayer;
        this.piecesLayer = piecesLayer;
        this.glowLayer = glowLayer;
        this.effectsLayer = effectsLayer;
        this.sheetLayer = sheetLayer;
        this.particleLayer = particleLayer;
        this.distortionLayer = distortionLayer;
        this.flashLayer = flashLayer;
        this.lastError = null;
        this.warmUpGpu(boardTheme);
        return true;
      } catch (err) {
        this.failed = true;
        this.lastError = err instanceof Error ? err.message : String(err);
        return false;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  startEffect(
    request: PresentationRequest,
    timing: SequenceTiming,
    orientation: PieceColor,
    quality: AnimationQuality = 'high'
  ): void {
    this.stopEffect();
    const app = this.app;
    if (!app || !this.piecesLayer || !this.groundLayer || !this.effectsLayer) return;

    // Kick off sheet load/unload cleanly for active quality (never blocks animation start)
    void this.ensureSheetsForLevel(quality);

    const boardPx = Math.min(app.screen.width, app.screen.height);
    const sq = boardPx / 8;

    const vGrid = squareToGridCoords(request.targetSquare, orientation);
    const originPxX = (vGrid.col + 0.5) * sq;
    const originPxY = (vGrid.row + 0.5) * sq;
    if (this.worldRoot) {
      this.worldRoot.position.set(originPxX, originPxY);
    }

    const A = squareToUnitCoords(request.attackerSquare, request.targetSquare, orientation);
    const V = { x: 0, y: 0 };
    const D = squareToUnitCoords(request.landingSquare, request.targetSquare, orientation);
    const { d, p } = computeUnitVectors(A, V);
    const rng = createSeededRng(request.seed);
    const basePan = computeSquareStereoPan(request.targetSquare, orientation);

    const winningPieces = (request.winningSquares ?? []).map((wp) => {
      const u = squareToUnitCoords(wp.square, request.targetSquare, orientation);
      return { square: wp.square, type: wp.type, color: wp.color, x: u.x, y: u.y };
    });

    const attackerHandle: PieceSprite = {
      color: request.event.color,
      type: request.event.piece,
      x: A.x,
      y: A.y,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      alpha: 1,
      tint: 0xffffff,
      visible: true,
    };

    const victimHandle: PieceSprite | null = request.victim
      ? {
          color: request.victim.color,
          type: request.victim.type,
          x: 0,
          y: 0,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          alpha: 1,
          tint: 0xffffff,
          visible: true,
        }
      : request.isCheckmate
        ? {
            color: request.event.color === 'w' ? 'b' : 'w',
            type: 'k',
            x: 0,
            y: 0,
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            alpha: 1,
            tint: 0xffffff,
            visible: true,
          }
        : null;

    const SpriteCtor = this.SpriteCtor;
    const GraphicsCtor = this.GraphicsCtor;

    let attackerSprite: Sprite | null = null;
    const attTex = getCachedPieceTexture(attackerHandle.color, attackerHandle.type);
    if (attTex && SpriteCtor) {
      attackerSprite = new SpriteCtor(attTex);
      attackerSprite.anchor.set(0.5);
      attackerSprite.width = sq * PIECE_SCALE_FACTOR;
      attackerSprite.height = sq * PIECE_SCALE_FACTOR;
      attackerSprite.position.set(A.x * sq, A.y * sq);
    }

    let victimSprite: Sprite | null = null;
    let victimMask: Graphics | null = null;
    if (victimHandle && SpriteCtor) {
      const vicTex = getCachedPieceTexture(victimHandle.color, victimHandle.type);
      if (vicTex) {
        victimSprite = new SpriteCtor(vicTex);
        victimSprite.anchor.set(0.5);
        victimSprite.width = sq * PIECE_SCALE_FACTOR;
        victimSprite.height = sq * PIECE_SCALE_FACTOR;
        victimSprite.position.set(0, 0);
        if (GraphicsCtor) {
          victimMask = new GraphicsCtor();
          this.piecesLayer.addChild(victimMask);
        }
      }
    }

    if (victimSprite) this.piecesLayer.addChild(victimSprite);
    if (attackerSprite) this.piecesLayer.addChild(attackerSprite);

    const impl = getImplementedAnimation(request.animation.id);
    const frameState = impl?.createState ? impl.createState() : defaultFrameState();
    const detail = DETAIL_PROFILES[quality];

    const ctx: CaptureContext = {
      attacker: attackerHandle,
      victim: victimHandle,
      extraSprites: [],
      sheetEffects: [],
      glowLights: [],
      distortions: [],
      victimWorldClip: null,
      A,
      V,
      D,
      d,
      p,
      seed: request.seed,
      quality,
      detail,
      rng,
      sq,
      boardPx,
      groundLayer: this.groundLayer,
      effectsLayer: this.effectsLayer,
      particles: this.particles,
      winningPieces,
      setBoardDim: (alpha, color = 0x050811) => {
        if (!this.activeRun) return;
        this.activeRun.dimAlpha = Math.min(0.85, Math.max(0, alpha));
        this.activeRun.dimColor = color;
      },
      setBanner: (text, alpha = 1) => {
        if (!this.activeRun) return;
        this.activeRun.bannerText = text;
        this.activeRun.bannerAlpha = Math.min(1, Math.max(0, alpha));
      },
      emitSound: (name, timeMs, opts) => {
        const pan =
          opts?.panOffsetX !== undefined
            ? Math.max(-1, Math.min(1, basePan + opts.panOffsetX / 4))
            : basePan;
        emitAnimationSound(name, timeMs, request.animation.id, {
          durationMs: opts?.durationMs,
          layers: opts?.layers,
          pan,
        });
      },
      addShake: (amplitudeUnits, durationMs = 260) => {
        if (!this.activeRun) return;
        this.activeRun.shakeAmplitude = Math.max(this.activeRun.shakeAmplitude, amplitudeUnits);
        this.activeRun.shakeDurationMs = durationMs;
        this.activeRun.shakeRemainingMs = durationMs;
      },
      triggerFlash: (peakAlpha = 0.55, color = 0xffffff, durationMs = 60) => {
        if (!this.activeRun) return;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - this.activeRun.lastFlashWallMs < 500) return;
        this.activeRun.lastFlashWallMs = now;
        this.activeRun.flashAlpha = Math.min(0.6, Math.max(0, peakAlpha));
        this.activeRun.flashColor = color;
        this.activeRun.flashDurationMs = durationMs;
        this.activeRun.flashRemainingMs = durationMs;
      },
      triggerHitStop: (durationMs) => {
        if (!this.activeRun) return;
        this.activeRun.hitStopRemainingMs = Math.max(
          this.activeRun.hitStopRemainingMs,
          durationMs
        );
      },
    };

    const run: ActiveRun = {
      request,
      timing,
      orientation,
      impl,
      frameState,
      ctx,
      attackerSprite,
      victimSprite,
      victimMask,
      dimAlpha: 0,
      dimColor: 0x050811,
      bannerText: null,
      bannerAlpha: 0,
      shakeAmplitude: 0,
      shakeDurationMs: 260,
      shakeRemainingMs: 0,
      flashAlpha: 0,
      flashColor: 0xffffff,
      flashDurationMs: 60,
      flashRemainingMs: 0,
      lastFlashWallMs: -10000,
      hitStopRemainingMs: 0,
      fpsMonitor: createAdaptiveFpsMonitor(),
      finishedCalled: false,
    };

    this.activeRun = run;

    if (impl?.step) {
      impl.step(ctx, 0, frameState);
    }
    this.syncSprites(run, sq);
  }

  private ensureExtraSlot(index: number): SpritePoolSlot | null {
    if (this.extraSlotPool[index]) return this.extraSlotPool[index];
    const SpriteCtor = this.SpriteCtor;
    const GraphicsCtor = this.GraphicsCtor;
    if (!SpriteCtor || !GraphicsCtor || !this.piecesLayer) return null;

    const tex = getCachedPieceTexture('w', 'p');
    if (!tex) return null;
    const sprite = new SpriteCtor(tex);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    const maskGfx = new GraphicsCtor();
    maskGfx.visible = false;
    this.piecesLayer.addChild(maskGfx, sprite);
    const slot: SpritePoolSlot = { sprite, maskGfx, active: false };
    this.extraSlotPool.push(slot);
    return slot;
  }

  private ensureSheetSprite(index: number): Sprite | null {
    if (this.sheetSpritePool[index]) return this.sheetSpritePool[index];
    const SpriteCtor = this.SpriteCtor;
    if (!SpriteCtor || !this.sheetLayer) return null;
    const tex = getCachedPieceTexture('w', 'p');
    if (!tex) return null;
    const sprite = new SpriteCtor(tex);
    sprite.anchor.set(0.5);
    this.sheetLayer.addChild(sprite);
    this.sheetSpritePool.push(sprite);
    return sprite;
  }

  private syncSprites(run: ActiveRun, sq: number): void {
    const baseScale = (sq * PIECE_SCALE_FACTOR) / 256;

    if (run.attackerSprite) {
      const a = run.ctx.attacker;
      run.attackerSprite.visible = a.visible;
      run.attackerSprite.alpha = a.alpha;
      run.attackerSprite.position.set(a.x * sq, a.y * sq);
      run.attackerSprite.rotation = a.rotation;
      run.attackerSprite.scale.set(baseScale * a.scaleX, baseScale * a.scaleY);
      run.attackerSprite.tint = a.tint;
    }

    if (run.victimSprite && run.ctx.victim) {
      const v = run.ctx.victim;
      run.victimSprite.visible = v.visible;
      run.victimSprite.alpha = v.alpha;
      run.victimSprite.position.set(v.x * sq, v.y * sq);
      run.victimSprite.rotation = v.rotation;
      run.victimSprite.scale.set(baseScale * v.scaleX, baseScale * v.scaleY);
      run.victimSprite.tint = v.tint;

      if (run.victimMask) {
        run.victimMask.clear();
        const clip = run.ctx.victimWorldClip ?? v.clipRect;
        if (clip) {
          const rx = run.ctx.victimWorldClip ? clip.x * sq : (v.x + clip.x) * sq;
          const ry = run.ctx.victimWorldClip ? clip.y * sq : (v.y + clip.y) * sq;
          run.victimMask
            .rect(rx, ry, clip.w * sq, clip.h * sq)
            .fill({ color: 0xffffff, alpha: 1 });
          run.victimSprite.mask = run.victimMask;
        } else {
          run.victimSprite.mask = null;
        }
      }
    }

    // Extra pooled sprites (afterimages, ghost pawns, soul copy, slices) capped cleanly by detail LOD
    const extras = run.ctx.extraSprites;
    for (let i = 0; i < extras.length; i += 1) {
      const desc = extras[i];
      const slot = this.ensureExtraSlot(i);
      if (!slot) continue;
      const tex = getCachedPieceTexture(desc.color, desc.type);
      if (tex && slot.sprite.texture !== tex) {
        slot.sprite.texture = tex;
      }
      slot.active = true;
      slot.sprite.visible = desc.visible;
      slot.sprite.alpha = desc.alpha;
      slot.sprite.position.set(desc.x * sq, desc.y * sq);
      slot.sprite.rotation = desc.rotation;
      slot.sprite.scale.set(baseScale * desc.scaleX, baseScale * desc.scaleY);
      slot.sprite.tint = desc.tint;

      slot.maskGfx.clear();
      if (desc.clipRect) {
        const piecePx = sq * PIECE_SCALE_FACTOR;
        slot.maskGfx
          .rect(
            desc.x * sq + desc.clipRect.x * piecePx,
            desc.y * sq + desc.clipRect.y * piecePx,
            desc.clipRect.w * piecePx,
            desc.clipRect.h * piecePx
          )
          .fill({ color: 0xffffff, alpha: 1 });
        slot.maskGfx.visible = true;
        slot.sprite.mask = slot.maskGfx;
      } else {
        slot.maskGfx.visible = false;
        slot.sprite.mask = null;
      }
    }

    for (let i = extras.length; i < this.extraSlotPool.length; i += 1) {
      const slot = this.extraSlotPool[i];
      slot.active = false;
      slot.sprite.visible = false;
      slot.sprite.mask = null;
      slot.maskGfx.visible = false;
      slot.maskGfx.clear();
    }

    // Sprite sheet overlays (High 512px 30fps, Medium 256px 24fps, Low omitted)
    const sheets = run.ctx.detail.sheetSizePx > 0 ? run.ctx.sheetEffects : [];
    let sheetIdx = 0;
    for (const fx of sheets) {
      const tex = this.sheetManager.getFrameTexture(fx.sheet, fx.progress);
      if (!tex) continue;
      const sp = this.ensureSheetSprite(sheetIdx);
      if (!sp) continue;
      sheetIdx += 1;
      sp.texture = tex;
      sp.visible = fx.alpha > 0.01;
      sp.alpha = fx.alpha;
      sp.position.set(fx.x * sq, fx.y * sq);
      sp.rotation = fx.rotation ?? 0;
      sp.tint = fx.tint ?? 0xffffff;
      const frameScale = (fx.scale * sq) / run.ctx.detail.sheetSizePx;
      sp.scale.set(frameScale, frameScale);
    }
    for (let i = sheetIdx; i < this.sheetSpritePool.length; i += 1) {
      this.sheetSpritePool[i].visible = false;
    }

    // Dynamic glow & light layer (High: glow + light, Medium: glow only, Low: none)
    if (this.glowLayer) {
      this.glowLayer.clear();
      if (run.ctx.detail.dynamicGlow) {
        for (const gl of run.ctx.glowLights) {
          if (gl.isLight && !run.ctx.detail.dynamicLight) continue;
          const r = gl.radius * sq;
          this.glowLayer
            .circle(gl.x * sq, gl.y * sq, r)
            .fill({ color: gl.color, alpha: gl.alpha * (gl.isLight ? 0.35 : 0.28) });
          this.glowLayer
            .circle(gl.x * sq, gl.y * sq, r * 0.52)
            .fill({ color: gl.color, alpha: gl.alpha * 0.45 });
        }
      }
    }

    // Shockwave / heat distortion layer (High only)
    if (this.distortionLayer) {
      this.distortionLayer.clear();
      if (run.ctx.detail.distortion) {
        for (const dw of run.ctx.distortions) {
          const r = Math.max(2, dw.radius * sq);
          this.distortionLayer.circle(dw.x * sq, dw.y * sq, r).stroke({
            width: Math.max(3, 0.09 * sq * (1 - dw.progress * 0.5)),
            color: 0xffffff,
            alpha: dw.alpha * 0.32,
          });
          this.distortionLayer.circle(dw.x * sq, dw.y * sq, r * 0.88).stroke({
            width: Math.max(2, 0.05 * sq),
            color: 0x38bdf8,
            alpha: dw.alpha * 0.24,
          });
        }
      }
    }
  }

  step(
    dtMs: number,
    elapsedTotalMs: number,
    wallDtMs: number = dtMs
  ): {
    shakeX: number;
    shakeY: number;
    animElapsedMs: number;
    phase: AnimationPhaseName;
    quality: AnimationQuality;
    downgradeQueued: AnimationQuality | null;
    bannerText: string | null;
    bannerAlpha: number;
  } {
    const run = this.activeRun;
    const app = this.app;
    if (!run || !app) {
      return {
        shakeX: 0,
        shakeY: 0,
        animElapsedMs: 0,
        phase: 'done',
        quality: 'high',
        downgradeQueued: null,
        bannerText: null,
        bannerAlpha: 0,
      };
    }

    const clampedDtMs = Math.min(80, Math.max(1, dtMs));
    const dtSec = clampedDtMs / 1000;
    // Track <45fps sustained for 1s; queues downgrade for the NEXT capture only (never mid-animation!)
    const downgradeQueued = updateAdaptiveFpsMonitor(
      run.fpsMonitor,
      wallDtMs,
      run.ctx.quality
    );

    const boardPx = Math.min(app.screen.width, app.screen.height);
    const sq = boardPx / 8;
    run.ctx.sq = sq;
    run.ctx.boardPx = boardPx;

    const vGrid = squareToGridCoords(run.request.targetSquare, run.orientation);
    if (this.worldRoot) {
      this.worldRoot.position.set((vGrid.col + 0.5) * sq, (vGrid.row + 0.5) * sq);
    }

    const animStart = run.timing.zoomDelayMs > 0 ? 0 : run.timing.zoomInMs;
    const rawAnimMs = elapsedTotalMs - animStart;
    const animElapsedMs = Math.max(0, Math.min(run.timing.animateMs, rawAnimMs));

    if (this.groundLayer) {
      this.groundLayer.clear();
      if (rawAnimMs >= 0 && animElapsedMs < run.timing.animateMs && !run.request.isCheckmate) {
        const fadeOut = animElapsedMs > 3800 ? 1 - (animElapsedMs - 3800) / 700 : 1;
        if (run.request.consecutiveCaptures >= 2) {
          this.groundLayer
            .circle(0, 0, sq * 0.52)
            .stroke({ width: Math.max(3, 0.055 * sq), color: 0xfacc15, alpha: 0.82 * fadeOut });
        }
        if (run.request.event.capturedPiece === 'q' && animElapsedMs >= 2600) {
          const ringP = Math.min(1, (animElapsedMs - 2600) / 900);
          this.groundLayer.circle(0, 0, sq * (0.35 + ringP * 0.9)).stroke({
            width: Math.max(3, 0.065 * sq * (1 - ringP * 0.6)),
            color: 0xe879f9,
            alpha: (1 - ringP) * 0.88,
          });
        }
      }
    }

    if (rawAnimMs >= 0 && animElapsedMs < run.timing.animateMs) {
      run.ctx.extraSprites.length = 0;
      run.ctx.sheetEffects.length = 0;
      run.ctx.glowLights.length = 0;
      run.ctx.distortions.length = 0;
      run.ctx.victimWorldClip = null;
      if (run.impl?.step) {
        run.impl.step(run.ctx, animElapsedMs, run.frameState);
      }
    } else if (rawAnimMs >= run.timing.animateMs && !run.finishedCalled) {
      run.finishedCalled = true;
      run.dimAlpha = 0;
      run.bannerText = null;
      run.bannerAlpha = 0;
      run.impl?.finish(run.ctx);
    }

    if (this.dimLayer) {
      this.dimLayer.clear();
      if (run.dimAlpha > 0.005) {
        this.dimLayer
          .rect(0, 0, app.screen.width, app.screen.height)
          .fill({ color: run.dimColor, alpha: run.dimAlpha });
      }
    }

    if (run.hitStopRemainingMs > 0) {
      run.hitStopRemainingMs = Math.max(0, run.hitStopRemainingMs - clampedDtMs);
    }

    if (this.particleLayer) {
      this.particleLayer.clear();
      const pDt = run.hitStopRemainingMs > 0 ? 0 : dtSec;
      this.particles.stepAndDraw(pDt, this.particleLayer, 0, 0, sq);
    }

    this.syncSprites(run, sq);

    if (this.flashLayer) {
      this.flashLayer.clear();
      if (run.flashRemainingMs > 0) {
        run.flashRemainingMs = Math.max(0, run.flashRemainingMs - clampedDtMs);
        const fRatio = run.flashRemainingMs / Math.max(1, run.flashDurationMs);
        const alpha = Math.min(0.6, run.flashAlpha * fRatio);
        if (alpha > 0.005) {
          this.flashLayer
            .rect(0, 0, app.screen.width, app.screen.height)
            .fill({ color: run.flashColor, alpha });
        }
      }
    }

    let shakeX = 0;
    let shakeY = 0;
    if (run.shakeRemainingMs > 0 && run.shakeAmplitude > 0) {
      run.shakeRemainingMs = Math.max(0, run.shakeRemainingMs - clampedDtMs);
      const decay = run.shakeRemainingMs / Math.max(1, run.shakeDurationMs);
      const ampPx = run.shakeAmplitude * sq * decay * decay;
      const tSec = elapsedTotalMs / 1000;
      shakeX = Math.sin(tSec * 47.0) * ampPx;
      shakeY = Math.sin(tSec * 53.0 + 1.3) * ampPx;
    }

    return {
      shakeX,
      shakeY,
      animElapsedMs,
      phase: getAnimationPhase(animElapsedMs, run.timing.animateMs),
      quality: run.ctx.quality,
      downgradeQueued,
      bannerText: run.bannerText,
      bannerAlpha: run.bannerAlpha,
    };
  }

  finishActiveEffect(): void {
    if (!this.activeRun) return;
    if (!this.activeRun.finishedCalled) {
      this.activeRun.finishedCalled = true;
      this.activeRun.impl?.finish(this.activeRun.ctx);
    }
    this.stopEffect();
  }

  resize(): void {
    this.app?.resize();
  }

  stopEffect(): void {
    if (this.activeRun) {
      this.activeRun.attackerSprite?.destroy();
      this.activeRun.victimSprite?.destroy();
      this.activeRun.victimMask?.destroy();
      this.activeRun = null;
    }
    for (const slot of this.extraSlotPool) {
      slot.active = false;
      slot.sprite.visible = false;
      slot.sprite.mask = null;
      slot.maskGfx.visible = false;
      slot.maskGfx.clear();
    }
    for (const sp of this.sheetSpritePool) {
      sp.visible = false;
      if (this.TextureCtor) sp.texture = this.TextureCtor.EMPTY;
    }
    this.particles.clear();
    this.dimLayer?.clear();
    this.groundLayer?.clear();
    this.glowLayer?.clear();
    this.effectsLayer?.clear();
    this.particleLayer?.clear();
    this.distortionLayer?.clear();
    this.flashLayer?.clear();
    if (this.piecesLayer) {
      const children = this.piecesLayer.children.slice();
      for (const child of children) {
        const isPooled = this.extraSlotPool.some(
          (slot) => slot.sprite === child || slot.maskGfx === child
        );
        if (!isPooled) {
          this.piecesLayer.removeChild(child);
          child.destroy({ children: true });
        }
      }
    }
  }

  getStats(): {
    activeParticles: number;
    visiblePieceNodes: number;
    unpooledPieceNodes: number;
    visibleSheetSprites: number;
    hasActiveRun: boolean;
    initialized: boolean;
    failed: boolean;
    quality: AnimationQuality;
  } {
    const pieceChildren = this.piecesLayer?.children ?? [];
    const visiblePieceNodes = pieceChildren.filter((c) => c.visible).length;
    const unpooledPieceNodes = pieceChildren.filter(
      (c) => !this.extraSlotPool.some((slot) => slot.sprite === c || slot.maskGfx === c)
    ).length;
    const visibleSheetSprites = (this.sheetLayer?.children ?? []).filter((c) => c.visible).length;

    return {
      activeParticles: this.particles.countAlive(),
      visiblePieceNodes,
      unpooledPieceNodes,
      visibleSheetSprites,
      hasActiveRun: this.activeRun !== null,
      initialized: this.app !== null,
      failed: this.failed,
      quality: this.activeRun?.ctx.quality ?? 'high',
    };
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    activeStageCount = Math.max(0, activeStageCount - 1);
    this.stopEffect();
    this.detachSheetSprites();
    void this.sheetManager.unload();
    if (activeStageCount === 0) {
      clearPieceTextureCache();
    }
    this.extraSlotPool = [];
    this.sheetSpritePool = [];
    this.dimLayer?.destroy();
    if (this.worldRoot) {
      this.worldRoot.destroy({ children: true });
      this.worldRoot = null;
    }
    this.flashLayer?.destroy();
    this.dimLayer = null;
    this.groundLayer = null;
    this.piecesLayer = null;
    this.glowLayer = null;
    this.effectsLayer = null;
    this.sheetLayer = null;
    this.particleLayer = null;
    this.distortionLayer = null;
    this.flashLayer = null;
    if (this.app) {
      this.app.destroy({
        removeView: true,
        releaseGlobalResources: activeStageCount === 0,
      });
      this.app = null;
    }
    this.host = null;
  }
}
