import { useState } from 'react';
import type { BoardThemeId } from '../config/themes.ts';
import { formatClockMs } from '../features/chess/clock.ts';
import type { GameResult, PieceColor, PieceType } from '../features/chess/types.ts';
import type { PlayerProfile } from '../features/profiles/types.ts';
import { ChessPieceSvg } from './ChessPieceSvg.tsx';

interface PlayerCardProps {
  profile: PlayerProfile;
  color: PieceColor;
  boardTheme?: BoardThemeId;
  isTurn: boolean;
  isCheck: boolean;
  gameResult: GameResult | null;
  clockMs: number | null;
  clockRunning: boolean;
  capturedPieces: readonly PieceType[];
  materialLead: number;
}

export function PlayerCard({
  profile,
  color,
  boardTheme = 'classic',
  isTurn,
  isCheck,
  gameResult,
  clockMs,
  clockRunning,
  capturedPieces,
  materialLead,
}: PlayerCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const colorLabel = color === 'w' ? 'White' : 'Black';
  const capturedColor: PieceColor = color === 'w' ? 'b' : 'w';
  const isLowTime = clockMs !== null && clockMs > 0 && clockMs <= 10_000;

  let outcomeLabel: 'Win' | 'Loss' | 'Draw' | null = null;
  if (gameResult) {
    if (gameResult.winner === 'draw') outcomeLabel = 'Draw';
    else outcomeLabel = gameResult.winner === color ? 'Win' : 'Loss';
  }

  return (
    <div
      className={[
        'player-bar',
        isTurn ? 'is-active-turn' : '',
        outcomeLabel === 'Win' ? 'is-winner-card' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="player-meta">
        {imgFailed ? (
          <span className="player-avatar-fallback" aria-hidden="true">
            {profile.name.slice(0, 2).toUpperCase()}
          </span>
        ) : (
          <img
            src={profile.avatarUrl}
            alt={`${profile.name} avatar`}
            width={44}
            height={44}
            className="player-avatar"
            onError={() => setImgFailed(true)}
          />
        )}

        <div className="player-text">
          <div className="player-name-row">
            <span className="player-name" translate="no">
              {profile.name}
            </span>
            <span className="player-elo">Elo {profile.elo}</span>
          </div>

          <div className="player-sub-row">
            <span className="player-color-chip">
              <span
                className={`player-swatch ${color === 'w' ? 'swatch-white' : 'swatch-black'}`}
                aria-hidden="true"
              />
              <span>{colorLabel}</span>
            </span>

            {isTurn && <span className="player-tag tag-turn">Turn</span>}
            {isCheck && <span className="player-tag tag-check">Check</span>}
            {outcomeLabel && (
              <span
                className={`player-tag tag-outcome outcome-${outcomeLabel.toLowerCase()}`}
              >
                {outcomeLabel}
              </span>
            )}
          </div>

          {capturedPieces.length > 0 || materialLead > 0 ? (
            <div className="captured-row" aria-label={`${profile.name} captured pieces`}>
              {capturedPieces.map((piece, idx) => (
                <ChessPieceSvg
                  key={`${piece}-${idx}`}
                  color={capturedColor}
                  type={piece}
                  boardTheme={boardTheme}
                  size={17}
                />
              ))}
              {materialLead > 0 && <span className="material-lead">+{materialLead}</span>}
            </div>
          ) : null}
        </div>
      </div>

      <div
        className={[
          'clock-display',
          clockRunning ? 'is-running' : '',
          isLowTime ? 'is-low-time' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label={`${profile.name} (${colorLabel}) clock: ${formatClockMs(clockMs)}`}
      >
        {formatClockMs(clockMs)}
      </div>
    </div>
  );
}

