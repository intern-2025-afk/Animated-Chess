import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import { ChessBoard } from '../../components/ChessBoard.tsx';
import { collectWinningPieces, findOpponentKingSquare } from '../animations/catalog.ts';
import { useCaptureSequence } from '../animations/useCaptureSequence.ts';
import type {
  BoardPiece,
  MoveMadeEvent,
  PieceColor,
  PieceType,
  PromotionPiece,
  TimeControlConfig,
} from '../chess/types.ts';
import type { PlayerProfile } from '../profiles/types.ts';
import type { AppSettings } from '../settings/types.ts';
import { buildMatchPgn } from './pgn.ts';

export interface AfterGameReviewProps {
  movesSan: readonly string[];
  result: {
    winner: PieceColor | 'draw';
    reason: string;
    title: string;
    detail: string;
  };
  whiteProfile: PlayerProfile;
  blackProfile: PlayerProfile;
  timeControl: TimeControlConfig;
  modeLabel: string;
  defaultOrientation: PieceColor;
  settings: AppSettings;
  rematchLabel?: string;
  rematchDisabled?: boolean;
  onRematch?: () => void;
  onHome: () => void;
  onBackToBoard?: () => void;
}

interface ReplayFrame {
  ply: number;
  fen: string;
  board: BoardPiece[][];
  turn: PieceColor;
  lastMove: { from: Square; to: Square } | null;
  checkedKingSquare: Square | null;
  san: string | null;
  event: MoveMadeEvent | null;
}

function buildReplayFrames(movesSan: readonly string[]): ReplayFrame[] {
  const chess = new Chess();
  const initial: ReplayFrame = {
    ply: 0,
    fen: chess.fen(),
    board: chess.board(),
    turn: chess.turn(),
    lastMove: null,
    checkedKingSquare: null,
    san: null,
    event: null,
  };
  const frames: ReplayFrame[] = [initial];

  for (let i = 0; i < movesSan.length; i += 1) {
    const move = chess.move(movesSan[i]);
    const isCheck = chess.isCheck();
    const checkedKingSquare = isCheck
      ? (chess.findPiece({ type: 'k', color: chess.turn() })[0] ?? null)
      : null;
    const capturedSquare: Square | null = move.captured
      ? move.isEnPassant()
        ? (`${move.to[0]}${move.from[1]}` as Square)
        : move.to
      : null;

    const event: MoveMadeEvent = {
      from: move.from,
      to: move.to,
      piece: move.piece,
      color: move.color,
      san: move.san,
      capturedPiece: move.captured ?? null,
      capturedColor: move.captured ? (move.color === 'w' ? 'b' : 'w') : null,
      capturedSquare,
      isEnPassant: move.isEnPassant(),
      isPromotion: move.isPromotion(),
      promotionPiece: (move.promotion as PromotionPiece | undefined) ?? null,
      isCheck,
      isCheckmate: chess.isCheckmate(),
      fenAfter: move.after,
      ply: i + 1,
    };

    frames.push({
      ply: i + 1,
      fen: chess.fen(),
      board: chess.board(),
      turn: chess.turn(),
      lastMove: { from: move.from, to: move.to },
      checkedKingSquare,
      san: move.san,
      event,
    });
  }

  return frames;
}

export default function AfterGameReview({
  movesSan,
  result,
  whiteProfile,
  blackProfile,
  timeControl,
  modeLabel,
  defaultOrientation,
  settings,
  rematchLabel = 'Rematch',
  rematchDisabled = false,
  onRematch,
  onHome,
  onBackToBoard,
}: AfterGameReviewProps) {
  const frames = useMemo(() => buildReplayFrames(movesSan), [movesSan]);
  const maxPly = frames.length - 1;

  const [plyIndex, setPlyIndex] = useState(maxPly);
  const [isPlaying, setIsPlaying] = useState(false);
  const [orientation, setOrientation] = useState<PieceColor>(defaultOrientation);
  const [replayAnimations, setReplayAnimations] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');
  const firstFocusRef = useRef<HTMLButtonElement>(null);

  const replaySettings = useMemo<AppSettings>(
    () => ({
      ...settings,
      animationsEnabled: replayAnimations,
    }),
    [replayAnimations, settings]
  );

  const {
    cameraStageRef,
    pixiHostRef,
    activePresentation,
    isPresenting,
    effectiveReducedMotion,
    triggerMovePresentation,
    skipPresentation,
    resetPresentation,
  } = useCaptureSequence({
    settings: replaySettings,
    orientation,
    gameId: 'in-memory-review',
  });

  useEffect(() => {
    firstFocusRef.current?.focus();
  }, []);

  useEffect(() => {
    return () => {
      resetPresentation();
    };
  }, [resetPresentation]);

  const { pgn, finalFen } = useMemo(
    () =>
      buildMatchPgn({
        movesSan,
        timeControl,
        whiteName: whiteProfile.name,
        blackName: blackProfile.name,
        whiteElo: whiteProfile.elo,
        blackElo: blackProfile.elo,
        result,
        eventName: `${modeLabel} Match`,
      }),
    [blackProfile.elo, blackProfile.name, modeLabel, movesSan, result, timeControl, whiteProfile.elo, whiteProfile.name]
  );

  const jumpToPly = useCallback(
    (nextPly: number, allowAnimation: boolean) => {
      const clamped = Math.max(0, Math.min(maxPly, nextPly));
      skipPresentation();
      setPlyIndex(clamped);

      if (allowAnimation && replayAnimations && clamped > 0) {
        const frame = frames[clamped];
        if (frame.event && (frame.event.capturedPiece || frame.event.isCheckmate)) {
          const oppKing = findOpponentKingSquare(frame.board, frame.event.color);
          const winningSquares:
            | { square: Square; type: PieceType; color: PieceColor }[]
            | undefined = frame.event.isCheckmate
            ? collectWinningPieces(frame.board, frame.event.color)
            : undefined;
          triggerMovePresentation(frame.event, oppKing, winningSquares);
        }
      }
    },
    [frames, maxPly, replayAnimations, skipPresentation, triggerMovePresentation]
  );

  // Auto-step when Play is active (pauses cleanly while optional replay capture animation runs).
  useEffect(() => {
    if (!isPlaying || isPresenting) return;
    if (plyIndex >= maxPly) {
      const doneTimer = window.setTimeout(() => setIsPlaying(false), 0);
      return () => window.clearTimeout(doneTimer);
    }
    const timer = window.setTimeout(() => {
      jumpToPly(plyIndex + 1, true);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [isPlaying, isPresenting, jumpToPly, maxPly, plyIndex]);

  const activeFrame = frames[plyIndex] ?? frames[maxPly];

  const movePairs = useMemo(() => {
    const rows: { num: number; white?: ReplayFrame; black?: ReplayFrame }[] = [];
    for (let i = 1; i < frames.length; i += 1) {
      const frame = frames[i];
      const moveNumber = Math.floor((i - 1) / 2) + 1;
      let row = rows.at(-1);
      if (!row || row.num !== moveNumber) {
        row = { num: moveNumber };
        rows.push(row);
      }
      if (i % 2 === 1) row.white = frame;
      else row.black = frame;
    }
    return rows;
  }, [frames]);

  const handleCopy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus(`${label} copied to clipboard.`);
    } catch {
      setCopyStatus(`Unable to copy ${label}; select or download instead.`);
    }
  };

  const handleDownloadPgn = () => {
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chess-${modeLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pgn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setCopyStatus('PGN file downloaded.');
  };

  return (
    <div
      className="review-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="aftergame-title"
      data-testid="aftergame-review"
    >
      <div className="review-panel">
        <div className="review-header">
          <div>
            <span className="review-kicker">{modeLabel} review</span>
            <h2 id="aftergame-title" className="review-title">
              {result.title}
            </h2>
            <p className="review-subtitle">
              {result.detail} — {whiteProfile.name} ({whiteProfile.elo}) vs {blackProfile.name} (
              {blackProfile.elo})
            </p>
          </div>
          {onBackToBoard && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={onBackToBoard}
            >
              Inspect Board
            </button>
          )}
        </div>

        <div className="review-body">
          <div className="review-board-col">
            <div className="review-board-wrap">
              <ChessBoard
                board={activeFrame.board}
                boardTheme={settings.boardTheme}
                turn={activeFrame.turn}
                orientation={orientation}
                disabled
                selectedSquare={null}
                legalDestinations={[]}
                lastMove={activeFrame.lastMove}
                checkedKingSquare={activeFrame.checkedKingSquare}
                pendingPromotion={null}
                reducedMotion={effectiveReducedMotion}
                cameraStageRef={cameraStageRef}
                pixiHostRef={pixiHostRef}
                activePresentation={activePresentation}
                onSkipPresentation={skipPresentation}
                onSelectSquare={() => {}}
                onAttemptMove={() => {}}
                onChoosePromotion={() => {}}
                onCancelPromotion={() => {}}
              />
            </div>

            <div className="replay-controls" role="group" aria-label="Replay controls">
              <button
                ref={firstFocusRef}
                type="button"
                className="btn-secondary btn-sm"
                disabled={plyIndex === 0}
                aria-label="Jump to start"
                data-testid="replay-start"
                onClick={() => {
                  setIsPlaying(false);
                  jumpToPly(0, false);
                }}
              >
                |&lt;
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={plyIndex === 0}
                aria-label="Previous move"
                data-testid="replay-back"
                onClick={() => {
                  setIsPlaying(false);
                  jumpToPly(plyIndex - 1, false);
                }}
              >
                &lt;
              </button>
              <button
                type="button"
                className="btn-primary-sm"
                disabled={maxPly === 0}
                aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
                data-testid="replay-play"
                onClick={() => {
                  if (plyIndex >= maxPly) {
                    jumpToPly(0, false);
                    setIsPlaying(true);
                  } else {
                    setIsPlaying((prev) => !prev);
                  }
                }}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={plyIndex >= maxPly}
                aria-label="Next move"
                data-testid="replay-forward"
                onClick={() => {
                  setIsPlaying(false);
                  jumpToPly(plyIndex + 1, true);
                }}
              >
                &gt;
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={plyIndex >= maxPly}
                aria-label="Jump to end"
                data-testid="replay-end"
                onClick={() => {
                  setIsPlaying(false);
                  jumpToPly(maxPly, false);
                }}
              >
                &gt;|
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                aria-label="Flip board orientation"
                data-testid="replay-flip"
                onClick={() => setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))}
              >
                Flip
              </button>
            </div>

            <label className="replay-anim-toggle" htmlFor="replay-anim-checkbox">
              <input
                id="replay-anim-checkbox"
                type="checkbox"
                checked={replayAnimations}
                onChange={(e) => {
                  setReplayAnimations(e.target.checked);
                  if (!e.target.checked) skipPresentation();
                }}
              />
              <span>Animate captures during replay (off by default)</span>
            </label>
          </div>

          <div className="review-side-col">
            <div className="review-moves-box">
              <div className="review-moves-head">
                <span>Move List ({maxPly} plies)</span>
                <span className="review-ply-counter">
                  Ply {plyIndex}/{maxPly}
                </span>
              </div>
              {movePairs.length === 0 ? (
                <p className="history-empty">No moves were played in this match.</p>
              ) : (
                <ol className="review-move-list">
                  {movePairs.map((pair) => (
                    <li key={pair.num} className="review-move-row">
                      <span className="history-num">{pair.num}.</span>
                      {pair.white && (
                        <button
                          type="button"
                          className={`review-ply-btn ${
                            plyIndex === pair.white.ply ? 'is-current' : ''
                          }`}
                          onClick={() => {
                            setIsPlaying(false);
                            jumpToPly(pair.white!.ply, false);
                          }}
                        >
                          {pair.white.san}
                        </button>
                      )}
                      {pair.black && (
                        <button
                          type="button"
                          className={`review-ply-btn ${
                            plyIndex === pair.black.ply ? 'is-current' : ''
                          }`}
                          onClick={() => {
                            setIsPlaying(false);
                            jumpToPly(pair.black!.ply, false);
                          }}
                        >
                          {pair.black.san}
                        </button>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <div className="review-export-grid">
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void handleCopy(pgn, 'PGN')}
                data-testid="copy-pgn-btn"
              >
                Copy PGN
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleDownloadPgn}
                data-testid="download-pgn-btn"
              >
                Download PGN
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={() => void handleCopy(finalFen, 'Final FEN')}
                data-testid="copy-fen-btn"
              >
                Copy Final FEN
              </button>
            </div>

            <p className="review-copy-status" aria-live="polite">
              {copyStatus || 'Match history stays in memory only and clears when you leave.'}
            </p>

            <div className="review-footer-actions">
              {onRematch && (
                <button
                  type="button"
                  className="back-btn"
                  disabled={rematchDisabled}
                  onClick={onRematch}
                  data-testid="review-rematch-btn"
                >
                  {rematchLabel}
                </button>
              )}
              <button
                type="button"
                className="btn-secondary"
                onClick={onHome}
                data-testid="review-home-btn"
              >
                Home
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

