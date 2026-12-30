import type { Assets as PixiAssetsType, Spritesheet, Texture } from 'pixi.js';
import type { AnimationQuality } from './types.ts';

export type SpriteSheetId = 'fx-sparks' | 'fx-smoke' | 'fx-fire';

const SHEET_IDS: readonly SpriteSheetId[] = ['fx-sparks', 'fx-smoke', 'fx-fire'];

export interface SheetFootprintInfo {
  quality: AnimationQuality;
  frameSizePx: 512 | 256 | 0;
  atlasDimensions: string;
  downloadBytes: number;
  vramMB: number;
  loadedCount: number;
}

const SHEET_BYTES: Record<'high' | 'medium', number> = {
  // Exact measured sum of public/assets/sheets/{high,medium}/*.{webp,json}
  high: 469_075,
  medium: 185_208,
};

const SHEET_VRAM_MB: Record<'high' | 'medium', number> = {
  high: 24, // 3 * (2048 * 1024 * 4 bytes)
  medium: 6, // 3 * (1024 * 512 * 4 bytes)
};

// Pixi Assets.load/unload shares a global texture cache; ref-count per quality so closing a secondary stage (e.g. Settings preview) never destroys sheets used by an active game.
const sharedLevelRefCounts = new Map<'high' | 'medium', number>();

function sheetUrl(level: 'high' | 'medium', id: SpriteSheetId): string {
  return `/assets/sheets/${level}/${id}.json`;
}

export class LevelSpriteSheetManager {
  private loadedLevel: 'high' | 'medium' | null = null;
  private sheets = new Map<SpriteSheetId, Spritesheet>();
  private loadingPromise: Promise<void> | null = null;
  private AssetsRef: typeof PixiAssetsType | null = null;

  async loadForLevel(
    quality: AnimationQuality,
    AssetsModule?: typeof PixiAssetsType,
    beforeUnload?: () => void
  ): Promise<void> {
    if (AssetsModule) this.AssetsRef = AssetsModule;
    const Assets = this.AssetsRef;
    if (!Assets) return;

    if (quality === 'low') {
      if (this.loadedLevel) {
        beforeUnload?.();
        await this.unload();
      }
      return;
    }

    if (this.loadedLevel === quality && this.sheets.size === SHEET_IDS.length) {
      return;
    }

    if (this.loadingPromise) {
      await this.loadingPromise;
      if (this.loadedLevel === quality && this.sheets.size === SHEET_IDS.length) return;
    }

    this.loadingPromise = (async () => {
      try {
        if (this.loadedLevel && this.loadedLevel !== quality) {
          beforeUnload?.();
          await this.unload();
        }
        const prev = this.loadedLevel;
        const loadedEntries = await Promise.all(
          SHEET_IDS.map(async (id) => {
            const url = sheetUrl(quality, id);
            const sheet = (await Assets.load(url)) as Spritesheet;
            return [id, sheet] as const;
          })
        );
        this.sheets.clear();
        for (const [id, sheet] of loadedEntries) {
          this.sheets.set(id, sheet);
        }
        this.loadedLevel = quality;
        if (prev !== quality) {
          sharedLevelRefCounts.set(quality, (sharedLevelRefCounts.get(quality) ?? 0) + 1);
        }
      } catch {
        // Keep graceful fallback to code-drawn shapes if offline or fetch fails
      } finally {
        this.loadingPromise = null;
      }
    })();

    await this.loadingPromise;
  }

  getFrameTexture(id: SpriteSheetId, normalizedProgress: number): Texture | null {
    const sheet = this.sheets.get(id);
    if (!sheet) return null;
    const animKey = id.replace('fx-', '');
    const frames = sheet.animations?.[animKey] ?? Object.values(sheet.textures);
    if (!frames || frames.length === 0) return null;
    const clamped = Math.min(0.999, Math.max(0, normalizedProgress));
    const idx = Math.floor(clamped * frames.length);
    return frames[idx] ?? null;
  }

  getLoadedSheets(): readonly Spritesheet[] {
    return Array.from(this.sheets.values());
  }

  getFootprint(quality: AnimationQuality): SheetFootprintInfo {
    if (quality === 'low') {
      return {
        quality: 'low',
        frameSizePx: 0,
        atlasDimensions: 'none (code shapes)',
        downloadBytes: 0,
        vramMB: 0,
        loadedCount: 0,
      };
    }
    return {
      quality,
      frameSizePx: quality === 'high' ? 512 : 256,
      atlasDimensions: quality === 'high' ? '3 × 2048×1024' : '3 × 1024×512',
      downloadBytes: SHEET_BYTES[quality],
      vramMB: SHEET_VRAM_MB[quality],
      loadedCount: this.loadedLevel === quality ? this.sheets.size : 0,
    };
  }

  async unload(): Promise<void> {
    const Assets = this.AssetsRef;
    const prev = this.loadedLevel;
    this.sheets.clear();
    this.loadedLevel = null;
    if (!Assets || !prev) return;
    const remaining = Math.max(0, (sharedLevelRefCounts.get(prev) ?? 1) - 1);
    if (remaining > 0) {
      sharedLevelRefCounts.set(prev, remaining);
      return;
    }
    sharedLevelRefCounts.delete(prev);
    await Promise.allSettled(SHEET_IDS.map((id) => Assets.unload(sheetUrl(prev, id))));
  }
}
