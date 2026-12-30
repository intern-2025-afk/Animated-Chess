import { useState } from 'react';
import { ChessPieceSvg } from '../components/ChessPieceSvg.tsx';
import { GameIcon } from '../components/GameIcons.tsx';
import { GAME_MODES, type GameModeId } from '../config/app.ts';
import type { BoardThemeId } from '../config/themes.ts';
import type { PieceColor, PieceType, TimeControlId } from '../features/chess/types.ts';

type BoardPositionMap = Readonly<Record<string, { color: PieceColor; type: PieceType }>>;

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

const MODE_CTA_LABELS: Record<GameModeId, string> = {
  bot: 'Play Bot',
  local: 'Play 2 Players',
  online: 'Create Room',
};

interface HomePageProps {
  boardTheme: BoardThemeId;
  defaultTimeControl: TimeControlId;
  onStartMode: (modeId: GameModeId, timeControlId: TimeControlId) => void;
}

const TIME_CHOICES: readonly { id: TimeControlId; label: string }[] = [
  { id: 'blitz_3_2', label: '3+2' },
  { id: 'rapid_10_0', label: '10+0' },
  { id: 'untimed', label: 'Untimed' },
];

const BOT_BOARD: BoardPositionMap = {
  a8: { color: 'b', type: 'r' },
  b8: { color: 'b', type: 'n' },
  c8: { color: 'b', type: 'b' },
  d8: { color: 'b', type: 'q' },
  e8: { color: 'b', type: 'k' },
  f8: { color: 'b', type: 'b' },
  g8: { color: 'b', type: 'n' },
  h8: { color: 'b', type: 'r' },
  a7: { color: 'b', type: 'p' },
  b7: { color: 'b', type: 'p' },
  e7: { color: 'b', type: 'p' },
  f7: { color: 'b', type: 'p' },
  g7: { color: 'b', type: 'p' },
  h7: { color: 'b', type: 'p' },
  d6: { color: 'b', type: 'p' },
  d4: { color: 'w', type: 'n' },
  e4: { color: 'w', type: 'p' },
  a2: { color: 'w', type: 'p' },
  b2: { color: 'w', type: 'p' },
  c2: { color: 'w', type: 'p' },
  f2: { color: 'w', type: 'p' },
  g2: { color: 'w', type: 'p' },
  h2: { color: 'w', type: 'p' },
  a1: { color: 'w', type: 'r' },
  b1: { color: 'w', type: 'n' },
  c1: { color: 'w', type: 'b' },
  d1: { color: 'w', type: 'q' },
  e1: { color: 'w', type: 'k' },
  f1: { color: 'w', type: 'b' },
  h1: { color: 'w', type: 'r' },
};

const LOCAL_BOARD: BoardPositionMap = {
  a8: { color: 'b', type: 'r' },
  c8: { color: 'b', type: 'b' },
  d8: { color: 'b', type: 'q' },
  e8: { color: 'b', type: 'k' },
  g8: { color: 'b', type: 'n' },
  h8: { color: 'b', type: 'r' },
  a7: { color: 'b', type: 'p' },
  b7: { color: 'b', type: 'p' },
  c7: { color: 'b', type: 'p' },
  d7: { color: 'b', type: 'p' },
  f7: { color: 'b', type: 'p' },
  g7: { color: 'b', type: 'p' },
  h7: { color: 'b', type: 'p' },
  c6: { color: 'b', type: 'n' },
  c5: { color: 'b', type: 'b' },
  e5: { color: 'b', type: 'p' },
  c4: { color: 'w', type: 'b' },
  e4: { color: 'w', type: 'p' },
  f3: { color: 'w', type: 'n' },
  a2: { color: 'w', type: 'p' },
  b2: { color: 'w', type: 'p' },
  c2: { color: 'w', type: 'p' },
  d2: { color: 'w', type: 'p' },
  f2: { color: 'w', type: 'p' },
  g2: { color: 'w', type: 'p' },
  h2: { color: 'w', type: 'p' },
  a1: { color: 'w', type: 'r' },
  b1: { color: 'w', type: 'n' },
  c1: { color: 'w', type: 'b' },
  d1: { color: 'w', type: 'q' },
  e1: { color: 'w', type: 'k' },
  h1: { color: 'w', type: 'r' },
};

const ONLINE_BOARD: BoardPositionMap = {
  a8: { color: 'b', type: 'r' },
  b8: { color: 'b', type: 'n' },
  c8: { color: 'b', type: 'b' },
  d8: { color: 'b', type: 'q' },
  e8: { color: 'b', type: 'k' },
  f8: { color: 'b', type: 'b' },
  h8: { color: 'b', type: 'r' },
  a7: { color: 'b', type: 'p' },
  b7: { color: 'b', type: 'p' },
  c7: { color: 'b', type: 'p' },
  f7: { color: 'b', type: 'p' },
  g7: { color: 'b', type: 'p' },
  h7: { color: 'b', type: 'p' },
  e6: { color: 'b', type: 'p' },
  f6: { color: 'b', type: 'n' },
  d5: { color: 'b', type: 'p' },
  c4: { color: 'w', type: 'p' },
  d4: { color: 'w', type: 'p' },
  c3: { color: 'w', type: 'n' },
  a2: { color: 'w', type: 'p' },
  b2: { color: 'w', type: 'p' },
  e2: { color: 'w', type: 'p' },
  f2: { color: 'w', type: 'p' },
  g2: { color: 'w', type: 'p' },
  h2: { color: 'w', type: 'p' },
  a1: { color: 'w', type: 'r' },
  c1: { color: 'w', type: 'b' },
  d1: { color: 'w', type: 'q' },
  e1: { color: 'w', type: 'k' },
  f1: { color: 'w', type: 'b' },
  g1: { color: 'w', type: 'n' },
  h1: { color: 'w', type: 'r' },
};

const PREVIEW_CONFIG: Record<GameModeId, { pieces: BoardPositionMap; highlights: [string, string] }> = {
  bot: { pieces: BOT_BOARD, highlights: ['f3', 'd4'] },
  local: { pieces: LOCAL_BOARD, highlights: ['f1', 'c4'] },
  online: { pieces: ONLINE_BOARD, highlights: ['c2', 'c4'] },
};

export function HomePage({ boardTheme, defaultTimeControl, onStartMode }: HomePageProps) {
  const [timeControl, setTimeControl] = useState<TimeControlId>(defaultTimeControl);
  const [selectedMode, setSelectedMode] = useState<GameModeId>('bot');

  const modeIcon = (id: GameModeId) => (id === 'bot' ? 'bot' : id === 'local' ? 'local' : 'online');
  const preview = PREVIEW_CONFIG[selectedMode];
  const activeModeMeta = GAME_MODES.find((m) => m.id === selectedMode) ?? GAME_MODES[0];

  return (
    <section className="home-dashboard" aria-labelledby="play-panel-title">
      <div className="play-panel">
        <h1 id="play-panel-title" className="play-panel-title">
          Play
        </h1>

        <div className="play-tc-row" role="group" aria-label="Time control">
          {TIME_CHOICES.map((tc) => {
            const active = timeControl === tc.id;
            return (
              <button
                key={tc.id}
                type="button"
                className={`play-tc-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setTimeControl(tc.id)}
              >
                {tc.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn-primary-green play-start-btn"
          onClick={() => onStartMode(selectedMode, timeControl)}
          data-testid="home-start-btn"
        >
          {MODE_CTA_LABELS[selectedMode]}
        </button>

        <div className="play-mode-rows" role="group" aria-label="Choose game mode">
          {GAME_MODES.map((mode) => {
            const isSelected = selectedMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                className={`play-mode-row${isSelected ? ' is-selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => setSelectedMode(mode.id)}
              >
                <span className="play-row-icon">
                  <GameIcon name={modeIcon(mode.id)} />
                </span>
                <span className="play-row-text">
                  <span className="play-row-title">{mode.title}</span>
                  <span className="play-row-sub">{mode.subtitle}</span>
                </span>
                {isSelected && <span className="play-row-check" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="home-previews-col" aria-label={`${activeModeMeta.title} board preview`}>
        <button
          type="button"
          className="home-board-stage"
          onClick={() => onStartMode(selectedMode, timeControl)}
          aria-label={`${MODE_CTA_LABELS[selectedMode]} — preview of ${activeModeMeta.title}`}
        >
          <div className="preview-board-grid" data-testid="preview-board-hero" aria-hidden="true">
            {RANKS.map((rank, rIdx) =>
              FILES.map((file, fIdx) => {
                const sq = `${file}${rank}`;
                const isLight = (rIdx + fIdx) % 2 === 0;
                const piece = preview.pieces[sq];
                const isHighlight =
                  sq === preview.highlights[0] || sq === preview.highlights[1];
                return (
                  <div
                    key={sq}
                    data-preview-square={sq}
                    className={`preview-sq ${isLight ? 'is-light' : 'is-dark'}${isHighlight ? ' is-accent' : ''}`}
                  >
                    {piece ? (
                      <ChessPieceSvg
                        color={piece.color}
                        type={piece.type}
                        boardTheme={boardTheme}
                        size="84%"
                      />
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </button>
      </div>
    </section>
  );
}
