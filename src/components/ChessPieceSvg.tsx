import type { BoardThemeId } from '../config/themes.ts';
import type { PieceColor, PieceType } from '../features/chess/types.ts';
import { getPiecePalette } from './pieceSvg.ts';

interface ChessPieceSvgProps {
  color: PieceColor;
  type: PieceType;
  boardTheme?: BoardThemeId;
  size?: number | string;
  className?: string;
}

export function ChessPieceSvg({
  color,
  type,
  boardTheme = 'classic',
  size = '84%',
  className,
}: ChessPieceSvgProps) {
  const { fill, stroke, accent } = getPiecePalette(color, boardTheme);

  return (
    <svg
      viewBox="0 0 45 45"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <g
        fill={fill}
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {type === 'p' && (
          <path d="M22.5 9a4 4 0 0 0-4 4c0 1.38.7 2.6 1.77 3.31a5.49 5.49 0 0 0-3.27 5.02c0 1.98 1.07 3.72 2.66 4.67-2.64.94-5.16 3.7-5.16 10.5h16c0-6.8-2.52-9.56-5.16-10.5 1.59-.95 2.66-2.69 2.66-4.67a5.49 5.49 0 0 0-3.27-5.02A3.99 3.99 0 0 0 26.5 13a4 4 0 0 0-4-4Z" />
        )}

        {type === 'r' && (
          <>
            <path d="M9 39h27v-3H9v3ZM12 36v-4h21v4H12ZM14 29.5v-13h17v13H14Z" />
            <path d="M14 16.5 11 14h23l-3 2.5H14ZM11 14V9h4v2h5V9h5v2h5V9h4v5H11Z" />
            <path d="M12 32h21M14 29.5h17" stroke={accent} strokeWidth="1.2" />
          </>
        )}

        {type === 'n' && (
          <>
            <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
            <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.04-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
            <circle cx="15" cy="15.5" r="1" fill={stroke} stroke="none" />
          </>
        )}

        {type === 'b' && (
          <>
            <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2Z" />
            <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2Z" />
            <circle cx="22.5" cy="8" r="2.2" />
            <path d="M18 25.5h9M22.5 15.5v5M20 18h5" stroke={accent} strokeWidth="1.4" />
          </>
        )}

        {type === 'q' && (
          <>
            <circle cx="6" cy="12" r="2.3" />
            <circle cx="14" cy="9" r="2.3" />
            <circle cx="22.5" cy="8" r="2.3" />
            <circle cx="31" cy="9" r="2.3" />
            <circle cx="39" cy="12" r="2.3" />
            <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26Z" />
            <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0Z" />
            <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" stroke={accent} strokeWidth="1.2" />
          </>
        )}

        {type === 'k' && (
          <>
            <path d="M22.5 11.63V6M20 8h5" />
            <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5Z" />
            <path d="M12.5 37c5.5 3.5 14.5 3.5 20 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5v7Z" />
            <path d="M12.5 30c5.5-3 14.5-3 20 0M12.5 33.5c5.5-3 14.5-3 20 0M12.5 37c5.5-3 14.5-3 20 0" stroke={accent} strokeWidth="1.2" />
          </>
        )}
      </g>
    </svg>
  );
}
