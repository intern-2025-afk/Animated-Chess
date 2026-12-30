import type { Texture } from 'pixi.js';
import { buildPieceSvgDocument } from '../../components/pieceSvg.ts';
import type { BoardThemeId } from '../../config/themes.ts';
import type { PieceColor, PieceType } from '../chess/types.ts';

const textureCache = new Map<string, Texture>();
const inFlight = new Map<string, Promise<Texture | null>>();
let activeTheme: BoardThemeId = 'classic';

function keyFor(color: PieceColor, type: PieceType, theme: BoardThemeId): string {
  return `${theme}_${color}_${type}`;
}

async function rasterizePieceTexture(
  color: PieceColor,
  type: PieceType,
  theme: BoardThemeId,
  TextureClass: typeof Texture
): Promise<Texture | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;

  const svg = buildPieceSvgDocument(color, type, theme);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  return new Promise<Texture | null>((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, 256, 256);
        ctx.drawImage(img, 0, 0, 256, 256);
        const tex = TextureClass.from(canvas);
        resolve(tex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export async function getPieceTexture(
  color: PieceColor,
  type: PieceType,
  TextureClass: typeof Texture,
  theme: BoardThemeId = activeTheme
): Promise<Texture | null> {
  const key = keyFor(color, type, theme);
  const cached = textureCache.get(key);
  if (cached) return cached;

  let pending = inFlight.get(key);
  if (!pending) {
    pending = rasterizePieceTexture(color, type, theme, TextureClass).then((tex) => {
      inFlight.delete(key);
      if (tex) textureCache.set(key, tex);
      return tex;
    });
    inFlight.set(key, pending);
  }
  return pending;
}

export async function preloadAllPieceTextures(
  TextureClass: typeof Texture,
  theme: BoardThemeId = activeTheme
): Promise<void> {
  activeTheme = theme;
  const colors: PieceColor[] = ['w', 'b'];
  const types: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
  await Promise.all(
    colors.flatMap((c) => types.map((t) => getPieceTexture(c, t, TextureClass, theme)))
  );
}

export function setActivePieceTextureTheme(theme: BoardThemeId): void {
  activeTheme = theme;
}

export function getCachedPieceTexture(
  color: PieceColor,
  type: PieceType,
  theme: BoardThemeId = activeTheme
): Texture | null {
  return (
    textureCache.get(keyFor(color, type, theme)) ??
    textureCache.get(keyFor(color, type, 'classic')) ??
    null
  );
}

export function clearPieceTextureCache(): void {
  for (const tex of textureCache.values()) {
    tex.destroy(true);
  }
  textureCache.clear();
  inFlight.clear();
}
