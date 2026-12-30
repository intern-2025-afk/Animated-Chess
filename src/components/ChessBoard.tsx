import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import type { BoardThemeId } from '../config/themes.ts';
import { trapDialogTabKey } from '../features/a11y/dialogFocus.ts';
import type { ActivePresentationView } from '../features/animations/useCaptureSequence.ts';
import type { BoardPiece, PieceColor, PieceType, PromotionPiece } from '../features/chess/types.ts';
import { ChessPieceSvg } from './ChessPieceSvg.tsx';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
const PROMOTION_OPTIONS: readonly { piece: PromotionPiece; label: string }[] = [
  { piece: 'q', label: 'Queen' },
  { piece: 'r', label: 'Rook' },
  { piece: 'b', label: 'Bishop' },
  { piece: 'n', label: 'Knight' },
];

const PIECE_NAMES: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const DRAG_THRESHOLD_PX = 6;

const PIECE_SLIDE_MS = 250;

function squareToDisplayCoords(
  square: Square,
  orientation: PieceColor
): { col: number; row: number } {
  const fileIdx = FILES.indexOf(square[0] as (typeof FILES)[number]);
  const rankIdx = RANKS.indexOf(square[1] as (typeof RANKS)[number]);
  return orientation === 'w'
    ? { col: fileIdx, row: rankIdx }
    : { col: 7 - fileIdx, row: 7 - rankIdx };
}

interface DragSession {
  pointerId: number;
  from: Square;
  piece: { color: PieceColor; type: PieceType };
  startX: number;
  startY: number;
  clientX: number;
  clientY: number;
  active: boolean;
  squareSize: number;
}

export interface PendingPromotion {
  from: Square;
  to: Square;
  color: PieceColor;
}

interface ChessBoardProps {
  board: BoardPiece[][];
  boardTheme?: BoardThemeId;
  turn: PieceColor;
  orientation: PieceColor;
  disabled?: boolean;
  selectedSquare: Square | null;
  legalDestinations: readonly Square[];
  lastMove: { from: Square; to: Square } | null;
  hintMove?: { from: Square; to: Square } | null;
  checkedKingSquare: Square | null;
  pendingPromotion: PendingPromotion | null;
  reducedMotion?: boolean;
  onSelectSquare: (square: Square) => void;
  onAttemptMove: (from: Square, to: Square) => void;
  onChoosePromotion: (piece: PromotionPiece) => void;
  onCancelPromotion: () => void;
  cameraStageRef?: React.RefObject<HTMLDivElement | null>;
  pixiHostRef?: React.Ref<HTMLDivElement>;
  activePresentation?: ActivePresentationView | null;
  onSkipPresentation?: () => void;
}

export function ChessBoard({
  board,
  boardTheme = 'classic',
  turn,
  orientation,
  disabled = false,
  selectedSquare,
  legalDestinations,
  lastMove,
  hintMove = null,
  checkedKingSquare,
  pendingPromotion,
  reducedMotion = false,
  onSelectSquare,
  onAttemptMove,
  onChoosePromotion,
  onCancelPromotion,
  cameraStageRef,
  pixiHostRef,
  activePresentation = null,
  onSkipPresentation,
}: ChessBoardProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const promoPanelRef = useRef<HTMLDivElement>(null);
  const promoFirstBtnRef = useRef<HTMLButtonElement>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);
  const suppressNextClickRef = useRef(false);
  const lastMoveWasDragRef = useRef(false);
  const prevLastMoveKeyRef = useRef<string | null>(null);
  const legalSet = new Set(legalDestinations);
  const hiddenSquares = activePresentation?.hiddenSquares ?? [];
  const isHiddenMoveDest = Boolean(lastMove && hiddenSquares.includes(lastMove.to));

  useLayoutEffect(() => {
    const moveKey = lastMove ? `${lastMove.from}-${lastMove.to}` : null;
    if (moveKey === prevLastMoveKeyRef.current) return;
    prevLastMoveKeyRef.current = moveKey;

    const wasDrag = lastMoveWasDragRef.current;
    lastMoveWasDragRef.current = false;

    if (!lastMove || wasDrag || reducedMotion || isHiddenMoveDest) return;

    const grid = gridRef.current;
    if (!grid) return;
    const pieceEl = grid.querySelector<HTMLElement>(
      `[data-square="${lastMove.to}"] .board-piece:not(.victim-ghost-piece)`
    );
    if (!pieceEl || typeof pieceEl.animate !== 'function') return;

    const sqPx = grid.clientWidth / 8;
    if (sqPx <= 0) return;

    const fromPos = squareToDisplayCoords(lastMove.from, orientation);
    const toPos = squareToDisplayCoords(lastMove.to, orientation);
    const dx = (fromPos.col - toPos.col) * sqPx;
    const dy = (fromPos.row - toPos.row) * sqPx;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

    const anim = pieceEl.animate(
      [
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      { duration: PIECE_SLIDE_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    return () => anim.cancel();
  }, [isHiddenMoveDest, lastMove, orientation, reducedMotion]);

  useEffect(() => {
    if (!pendingPromotion) return;
    promoFirstBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancelPromotion();
        return;
      }
      trapDialogTabKey(promoPanelRef.current, event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingPromotion, onCancelPromotion]);

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-square]');
    const sq = btn?.dataset.square as Square | undefined;
    if (!sq) return;

    const { col: displayCol, row: displayRow } = squareToDisplayCoords(sq, orientation);
    let nextCol = displayCol;
    let nextRow = displayRow;

    switch (event.key) {
      case 'ArrowLeft':
        nextCol = Math.max(0, displayCol - 1);
        break;
      case 'ArrowRight':
        nextCol = Math.min(7, displayCol + 1);
        break;
      case 'ArrowUp':
        nextRow = Math.max(0, displayRow - 1);
        break;
      case 'ArrowDown':
        nextRow = Math.min(7, displayRow + 1);
        break;
      case 'Home':
        nextCol = 0;
        break;
      case 'End':
        nextCol = 7;
        break;
      case 'Escape':
        if (selectedSquare) {
          event.preventDefault();
          onCancelPromotion();
        }
        return;
      default:
        return;
    }

    event.preventDefault();
    const boardCol = orientation === 'w' ? nextCol : 7 - nextCol;
    const boardRow = orientation === 'w' ? nextRow : 7 - nextRow;
    const targetSq = `${FILES[boardCol]}${RANKS[boardRow]}` as Square;
    event.currentTarget.querySelector<HTMLButtonElement>(`[data-square="${targetSq}"]`)?.focus();
  };

  const liveAnnouncement = (() => {
    const parts: string[] = [];
    if (lastMove) {
      parts.push(`Last move ${lastMove.from} to ${lastMove.to}.`);
    }
    if (checkedKingSquare) {
      parts.push(`King on ${checkedKingSquare} is in check.`);
    }
    if (selectedSquare) {
      parts.push(
        `Selected ${selectedSquare}, ${legalDestinations.length} legal ${
          legalDestinations.length === 1 ? 'destination' : 'destinations'
        }.`
      );
    }
    return parts.join(' ');
  })();

  const squareFromClientPoint = (clientX: number, clientY: number): Square | null => {
    const grid = gridRef.current;
    if (!grid) return null;
    const rect = grid.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const col = Math.min(7, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 8)));
    const row = Math.min(7, Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * 8)));
    const file = orientation === 'w' ? FILES[col] : FILES[7 - col];
    const rank = orientation === 'w' ? RANKS[row] : RANKS[7 - row];
    return `${file}${rank}` as Square;
  };

  const handleSquarePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    square: Square,
    piece: BoardPiece
  ) => {
    if (disabled || pendingPromotion || event.button !== 0) return;
    if (!piece || piece.color !== turn) return;

    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      pointerId: event.pointerId,
      from: square,
      piece: { color: piece.color, type: piece.type },
      startX: event.clientX,
      startY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      active: false,
      squareSize: rect.width,
    });
  };

  const handleSquarePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    setDrag((prev) => {
      if (!prev || prev.pointerId !== event.pointerId) return prev;
      const dist = Math.hypot(event.clientX - prev.startX, event.clientY - prev.startY);
      const becameActive = prev.active || dist >= DRAG_THRESHOLD_PX;
      if (!prev.active && becameActive) {
        onSelectSquare(prev.from);
      }
      return {
        ...prev,
        active: becameActive,
        clientX: event.clientX,
        clientY: event.clientY,
      };
    });
  };

  const finishDrag = (event: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const current = drag;
    setDrag(null);

    if (cancelled || !current.active) {
      return;
    }

    suppressNextClickRef.current = true;
    const targetSquare = squareFromClientPoint(event.clientX, event.clientY);
    if (targetSquare && targetSquare !== current.from) {
      lastMoveWasDragRef.current = true;
      onAttemptMove(current.from, targetSquare);
    }
  };

  const rows = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const cols = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const victimGhost = activePresentation?.victimGhost ?? null;
  const reducedFadeSquare = activePresentation?.reducedFadeSquare ?? null;

  return (
    <div className="board-frame">
      <div ref={cameraStageRef} className="board-camera-stage">
        <div
          ref={gridRef}
          className="chess-grid"
          role="grid"
          aria-label="Chessboard"
          onKeyDown={handleGridKeyDown}
        >
          {rows.map((boardRow, displayRow) =>
            cols.map((boardCol, displayCol) => {
              const piece = board[boardRow][boardCol];
              const square = `${FILES[boardCol]}${RANKS[boardRow]}` as Square;
              const isLight = (boardRow + boardCol) % 2 === 0;
              const isSelected = selectedSquare === square;
              const isLegal = legalSet.has(square);
              const isCaptureTarget = isLegal && piece !== null;
              const isLastMove =
                lastMove !== null && (lastMove.from === square || lastMove.to === square);
              const isHint =
                hintMove !== null && (hintMove.from === square || hintMove.to === square);
              const isCheck = checkedKingSquare === square;
              const isDraggedSource = drag?.active && drag.from === square;
              const isHiddenByPresentation = hiddenSquares.includes(square);
              const hasVictimHere = victimGhost !== null && victimGhost.square === square;
              const isAttackerClash =
                hasVictimHere && piece !== null && !isHiddenByPresentation;
              const isReducedFadeHere = reducedFadeSquare === square;

              const pieceDesc = piece
                ? `${piece.color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[piece.type]}`
                : 'empty';
              const moveDesc = isCaptureTarget
                ? ', legal capture'
                : isLegal
                  ? ', legal move'
                  : '';
              const checkDesc = isCheck ? ', in check' : '';

              const showRankCoord = displayCol === 0;
              const showFileCoord = displayRow === 7;

              return (
                <button
                  key={square}
                  type="button"
                  data-square={square}
                  className={[
                    'board-square',
                    isLight ? 'square-light' : 'square-dark',
                    isLastMove ? 'is-last-move' : '',
                    isHint ? 'is-hint' : '',
                    isSelected ? 'is-selected' : '',
                    isCheck ? 'is-check' : '',
                    isLegal ? 'is-legal' : '',
                    isCaptureTarget ? 'is-legal-capture' : '',
                    isReducedFadeHere
                      ? activePresentation?.mode === 'fade-only'
                        ? 'is-fade-only-capture'
                        : 'is-reduced-capture-fade'
                      : '',
                    piece && piece.color === turn && !disabled ? 'is-movable' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  disabled={disabled}
                  aria-label={`${square}, ${pieceDesc}${moveDesc}${checkDesc}`}
                  onPointerDown={(event) => handleSquarePointerDown(event, square, piece)}
                  onPointerMove={handleSquarePointerMove}
                  onPointerUp={(event) => finishDrag(event, false)}
                  onPointerCancel={(event) => finishDrag(event, true)}
                  onClick={() => {
                    if (suppressNextClickRef.current) {
                      suppressNextClickRef.current = false;
                      return;
                    }
                    onSelectSquare(square);
                  }}
                >
                  {showRankCoord && (
                    <span className="coord-rank" aria-hidden="true">
                      {RANKS[boardRow]}
                    </span>
                  )}
                  {showFileCoord && (
                    <span className="coord-file" aria-hidden="true">
                      {FILES[boardCol]}
                    </span>
                  )}

                  {hasVictimHere && victimGhost && (
                    <ChessPieceSvg
                      color={victimGhost.color}
                      type={victimGhost.type}
                      boardTheme={boardTheme}
                      className={`board-piece victim-ghost-piece ${
                        activePresentation?.mode === 'fade-only' ? 'is-fade-only-victim' : ''
                      }`}
                    />
                  )}

                  {piece && !isDraggedSource && !isHiddenByPresentation && (
                    <ChessPieceSvg
                      color={piece.color}
                      type={piece.type}
                      boardTheme={boardTheme}
                      className={`board-piece ${isAttackerClash ? 'is-attacker-clash' : ''}`}
                    />
                  )}

                  {isLegal && !piece && <span className="legal-dot" aria-hidden="true" />}
                  {isCaptureTarget && <span className="capture-ring" aria-hidden="true" />}
                </button>
              );
            })
          )}
        </div>

        <div ref={pixiHostRef} className="pixi-effects-layer" aria-hidden="true" />
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </p>

      {activePresentation?.bannerText && activePresentation.bannerAlpha > 0.02 && (
        <div
          className="checkmate-banner"
          style={{ opacity: activePresentation.bannerAlpha }}
          role="status"
          aria-live="polite"
        >
          {activePresentation.bannerText}
        </div>
      )}

      {activePresentation && (
        <div className="capture-hud" role="status" aria-live="polite">
          <span className="capture-hud-label">
            {activePresentation.animationName}
            {activePresentation.consecutiveCaptures >= 2
              ? ` • ${activePresentation.consecutiveCaptures}× Combo`
              : ''}
          </span>
          {onSkipPresentation && (
            <button
              type="button"
              className="skip-anim-btn"
              onClick={onSkipPresentation}
              data-testid="skip-animation-btn"
            >
              Skip
            </button>
          )}
        </div>
      )}

      {drag?.active && (
        <div
          className="drag-ghost"
          aria-hidden="true"
          style={{
            width: drag.squareSize,
            height: drag.squareSize,
            transform: `translate3d(${drag.clientX - drag.squareSize / 2}px, ${drag.clientY - drag.squareSize / 2}px, 0)`,
          }}
        >
          <ChessPieceSvg
            color={drag.piece.color}
            type={drag.piece.type}
            boardTheme={boardTheme}
            size="92%"
          />
        </div>
      )}

      {pendingPromotion && (
        <div
          className="board-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="promo-title"
        >
          <div ref={promoPanelRef} className="promotion-picker">
            <h3 id="promo-title" className="promotion-title">
              Choose Promotion Piece
            </h3>
            <div className="promotion-options">
              {PROMOTION_OPTIONS.map((opt, idx) => (
                <button
                  ref={idx === 0 ? promoFirstBtnRef : undefined}
                  key={opt.piece}
                  type="button"
                  className="promotion-btn"
                  aria-label={`Promote to ${opt.label}`}
                  onClick={() => onChoosePromotion(opt.piece)}
                >
                  <ChessPieceSvg
                    color={pendingPromotion.color}
                    type={opt.piece}
                    boardTheme={boardTheme}
                    size={44}
                  />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
            <button type="button" className="promotion-cancel" onClick={onCancelPromotion}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
