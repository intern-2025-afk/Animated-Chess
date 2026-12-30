import type { PieceColor } from '../features/chess/types.ts';

export type BoardThemeId = 'classic' | 'wood' | 'marble' | 'neon';
export type BackgroundThemeId = 'midnight-gold' | 'royal-slate' | 'emerald-club';

export interface PieceSkinPalette {
  fill: string;
  stroke: string;
  accent: string;
  fillNum: number;
  strokeNum: number;
  accentNum: number;
}

export interface BoardThemeDefinition {
  id: BoardThemeId;
  name: string;
  description: string;
  lightSquare: string;
  darkSquare: string;
  pieces: Record<PieceColor, PieceSkinPalette>;
}

export interface BackgroundThemeDefinition {
  id: BackgroundThemeId;
  name: string;
  description: string;
  swatch: string;
}

export const BOARD_THEMES: readonly BoardThemeDefinition[] = [
  {
    id: 'classic',
    name: 'Green & Cream',
    description: 'Traditional green and cream tournament squares.',
    lightSquare: '#eeeed2',
    darkSquare: '#769656',
    pieces: {
      w: {
        fill: '#ffffff',
        stroke: '#252420',
        accent: '#a3a38c',
        fillNum: 0xffffff,
        strokeNum: 0x252420,
        accentNum: 0xa3a38c,
      },
      b: {
        fill: '#2b2926',
        stroke: '#f5f4ec',
        accent: '#769656',
        fillNum: 0x2b2926,
        strokeNum: 0xf5f4ec,
        accentNum: 0x769656,
      },
    },
  },
  {
    id: 'wood',
    name: 'Wood',
    description: 'Maple and oiled walnut.',
    lightSquare: '#e0c296',
    darkSquare: '#7a4d30',
    pieces: {
      w: {
        fill: '#fbf2e0',
        stroke: '#361f0e',
        accent: '#be8c4a',
        fillNum: 0xfbf2e0,
        strokeNum: 0x361f0e,
        accentNum: 0xbe8c4a,
      },
      b: {
        fill: '#2b170b',
        stroke: '#f0d8b6',
        accent: '#dca656',
        fillNum: 0x2b170b,
        strokeNum: 0xf0d8b6,
        accentNum: 0xdca656,
      },
    },
  },
  {
    id: 'marble',
    name: 'Marble',
    description: 'Limestone and honed basalt.',
    lightSquare: '#e8eae6',
    darkSquare: '#4b5563',
    pieces: {
      w: {
        fill: '#fafbf9',
        stroke: '#111827',
        accent: '#6b7280',
        fillNum: 0xfafbf9,
        strokeNum: 0x111827,
        accentNum: 0x6b7280,
      },
      b: {
        fill: '#141923',
        stroke: '#e5e7eb',
        accent: '#7dd3fc',
        fillNum: 0x141923,
        strokeNum: 0xe5e7eb,
        accentNum: 0x7dd3fc,
      },
    },
  },
  {
    id: 'neon',
    name: 'Neon',
    description: 'High-contrast slate grid with bright cyan and gold pieces.',
    lightSquare: '#344152',
    darkSquare: '#0c1016',
    pieces: {
      w: {
        fill: '#e6fffb',
        stroke: '#06b6d4',
        accent: '#22d3ee',
        fillNum: 0xe6fffb,
        strokeNum: 0x06b6d4,
        accentNum: 0x22d3ee,
      },
      b: {
        fill: '#1e160d',
        stroke: '#fbbf24',
        accent: '#f59e0b',
        fillNum: 0x1e160d,
        strokeNum: 0xfbbf24,
        accentNum: 0xf59e0b,
      },
    },
  },
] as const;

export const BACKGROUND_THEMES: readonly BackgroundThemeDefinition[] = [
  {
    id: 'midnight-gold',
    name: 'Warm Charcoal',
    description: 'Flat matte charcoal studio.',
    swatch: '#262421',
  },
  {
    id: 'royal-slate',
    name: 'Slate Hall',
    description: 'Architectural blue-grey room.',
    swatch: '#1c2330',
  },
  {
    id: 'emerald-club',
    name: 'Club Baize',
    description: 'Deep tournament forest green.',
    swatch: '#16261d',
  },
] as const;

const BOARD_THEME_MAP: Record<BoardThemeId, BoardThemeDefinition> = Object.fromEntries(
  BOARD_THEMES.map((t) => [t.id, t])
) as Record<BoardThemeId, BoardThemeDefinition>;

export function getBoardTheme(themeId: BoardThemeId = 'classic'): BoardThemeDefinition {
  return BOARD_THEME_MAP[themeId] ?? BOARD_THEMES[0];
}

export function isValidBoardTheme(value: unknown): value is BoardThemeId {
  return value === 'classic' || value === 'wood' || value === 'marble' || value === 'neon';
}

export function isValidBackgroundTheme(value: unknown): value is BackgroundThemeId {
  return value === 'midnight-gold' || value === 'royal-slate' || value === 'emerald-club';
}

