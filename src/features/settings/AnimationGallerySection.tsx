import { useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import { ChessBoard } from '../../components/ChessBoard.tsx';
import { CAPTURE_ANIMATIONS, getAnimationById } from '../animations/catalog.ts';
import { hashSeed } from '../animations/prng.ts';
import type { AnimationId, AnimationMeta, PresentationRequest } from '../animations/types.ts';
import { useCaptureSequence } from '../animations/useCaptureSequence.ts';
import { requestStopAllSounds } from '../audio/audioStopBus.ts';
import type { BoardPiece, PieceColor, PieceType } from '../chess/types.ts';
import { ALL_ANIMATION_IDS, type AppSettings } from './types.ts';

interface AnimationGallerySectionProps {
  settings: AppSettings;
  onUpdate: (next: AppSettings, statusMsg: string) => void;
}

const PIECE_GROUPS: readonly { key: AnimationMeta['piece']; label: string; isPiecePool: boolean }[] =
  [
    { key: 'p', label: 'Pawn (4)', isPiecePool: true },
    { key: 'n', label: 'Knight (4)', isPiecePool: true },
    { key: 'b', label: 'Bishop (4)', isPiecePool: true },
    { key: 'r', label: 'Rook (4)', isPiecePool: true },
    { key: 'q', label: 'Queen (4)', isPiecePool: true },
    { key: 'k', label: 'King (4)', isPiecePool: true },
    { key: 'special', label: 'Checkmate Finisher', isPiecePool: false },
  ];

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function buildGalleryBoard(animId: AnimationId): {
  board: BoardPiece[][];
  attackerSquare: Square;
  targetSquare: Square;
  attackerType: PieceType;
  isCheckmate: boolean;
} {
  const meta = getAnimationById(animId);
  const attackerType: PieceType = meta.piece === 'special' ? 'q' : meta.piece;
  const attackerSquare: Square = 'c4';
  const targetSquare: Square = 'e5';
  const isCheckmate = animId === 'checkmate-finisher';

  const board: BoardPiece[][] = RANKS.map((rank) =>
    FILES.map((file): BoardPiece => {
      const square = `${file}${rank}` as Square;
      if (square === attackerSquare) {
        return { square, type: attackerType, color: 'w' as PieceColor };
      }
      if (square === targetSquare) {
        return { square, type: (isCheckmate ? 'k' : 'n') as PieceType, color: 'b' as PieceColor };
      }
      if (isCheckmate) {
        if (square === 'a1') return { square, type: 'r' as PieceType, color: 'w' as PieceColor };
        if (square === 'f2') return { square, type: 'b' as PieceType, color: 'w' as PieceColor };
      }
      return null;
    })
  );

  return { board, attackerSquare, targetSquare, attackerType, isCheckmate };
}

export function AnimationGallerySection({
  settings,
  onUpdate,
}: AnimationGallerySectionProps) {
  const [previewId, setPreviewId] = useState<AnimationId | null>(null);
  const previewSeqRef = useRef(0);

  const disabledSet = useMemo(
    () => new Set<AnimationId>(settings.disabledAnimations),
    [settings.disabledAnimations]
  );

  const activeCount = CAPTURE_ANIMATIONS.length - disabledSet.size;

  const previewSetup = useMemo(
    () => buildGalleryBoard(previewId ?? 'spear-thrust'),
    [previewId]
  );

  const previewSettings = useMemo<AppSettings>(
    () => ({
      ...settings,
      animationsEnabled: true,
      disabledAnimations: [],
    }),
    [settings]
  );

  const {
    cameraStageRef,
    pixiHostRef,
    activePresentation,
    isPresenting,
    runCustomRequest,
    skipPresentation,
    resetPresentation,
  } = useCaptureSequence({
    settings: previewSettings,
    orientation: 'w',
    gameId: 'settings-gallery',
    forceFullMotion: true,
  });

  useEffect(() => {
    return () => {
      requestStopAllSounds();
      resetPresentation();
    };
  }, [resetPresentation]);

  const handlePreviewAnimation = (anim: AnimationMeta) => {
    setPreviewId(anim.id);
    const setup = buildGalleryBoard(anim.id);
    previewSeqRef.current += 1;
    const req: PresentationRequest = {
      id: `gallery-${previewSeqRef.current}`,
      animation: anim,
      attackerSquare: setup.attackerSquare,
      targetSquare: setup.targetSquare,
      landingSquare: setup.targetSquare,
      victim: setup.isCheckmate
        ? null
        : { type: 'n', color: 'b', square: setup.targetSquare },
      winningSquares: setup.isCheckmate
        ? [
            { square: 'c4', type: 'q', color: 'w' },
            { square: 'a1', type: 'r', color: 'w' },
            { square: 'f2', type: 'b', color: 'w' },
          ]
        : undefined,
      event: {
        from: setup.attackerSquare,
        to: setup.targetSquare,
        piece: setup.attackerType,
        color: 'w',
        san: `${setup.attackerType === 'p' ? 'c' : setup.attackerType.toUpperCase()}xe5${
          setup.isCheckmate ? '#' : ''
        }`,
        capturedPiece: setup.isCheckmate ? null : 'n',
        capturedColor: setup.isCheckmate ? null : 'b',
        capturedSquare: setup.isCheckmate ? null : setup.targetSquare,
        isEnPassant: false,
        isPromotion: false,
        promotionPiece: null,
        isCheck: setup.isCheckmate,
        isCheckmate: setup.isCheckmate,
        fenAfter: '8/8/8/4N3/8/8/8/8 b - - 0 1',
        ply: previewSeqRef.current,
      },
      seed: hashSeed('settings-gallery', previewSeqRef.current + anim.id.length),
      intensity: setup.isCheckmate ? 1.65 : 1.1,
      consecutiveCaptures: 1,
      isCheckmate: setup.isCheckmate,
      fadeOnlyFallback: false,
    };

    const noopHidden = setup.isCheckmate
      ? ([setup.attackerSquare, setup.targetSquare, 'a1', 'f2'] as Square[])
      : [setup.targetSquare];
    void runCustomRequest(req, {
      allowWaitForInit: true,
      hiddenSquares: noopHidden,
    });
  };

  const toggleAnimation = (id: AnimationId, enabled: boolean) => {
    const next = new Set(disabledSet);
    if (enabled) next.delete(id);
    else next.add(id);
    onUpdate(
      { ...settings, disabledAnimations: Array.from(next) },
      `${getAnimationById(id).name} ${enabled ? 'enabled' : 'disabled'}.`
    );
  };

  const setAll = (enabled: boolean) => {
    onUpdate(
      {
        ...settings,
        disabledAnimations: enabled ? [] : [...ALL_ANIMATION_IDS],
      },
      enabled
        ? 'All 25 animations enabled.'
        : 'All animations off (captures use 400ms fade).'
    );
  };

  return (
    <div className="gallery-root">
      <div className="gallery-toolbar">
        <span className="gallery-counter" aria-live="polite">
          {activeCount} / {CAPTURE_ANIMATIONS.length} active
        </span>
        <div className="gallery-bulk-btns">
          <button
            type="button"
            className="btn-secondary btn-xs"
            onClick={() => setAll(true)}
            data-testid="gallery-all-on"
          >
            All On
          </button>
          <button
            type="button"
            className="btn-secondary btn-xs"
            onClick={() => setAll(false)}
            data-testid="gallery-all-off"
          >
            All Off
          </button>
        </div>
      </div>

      {!settings.animationsEnabled && (
        <p className="gallery-notice">
          Capture animations are currently turned off above; individual choices stay saved.
        </p>
      )}

      <div className={`gallery-stage-card ${previewId ? 'is-visible' : ''}`}>
        <div className="gallery-stage-header">
          <span className="gallery-stage-title">
            {previewId
              ? `Preview: ${getAnimationById(previewId).name} (${
                  settings.animationSpeed === 'quick' ? '1.5× Quick' : 'Full 1×'
                })`
              : 'Live Preview Stage — click Preview on any effect below'}
          </span>
          {isPresenting && (
            <button
              type="button"
              className="btn-secondary btn-xs"
              onClick={() => skipPresentation()}
            >
              Stop Preview
            </button>
          )}
        </div>
        <div className="gallery-board-wrap">
          <ChessBoard
            board={previewSetup.board}
            boardTheme={settings.boardTheme}
            turn="w"
            orientation="w"
            disabled
            selectedSquare={null}
            legalDestinations={[]}
            lastMove={null}
            checkedKingSquare={previewSetup.isCheckmate ? previewSetup.targetSquare : null}
            pendingPromotion={null}
            reducedMotion={false}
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
      </div>

      <div className="gallery-groups">
        {PIECE_GROUPS.map((group) => {
          const items = CAPTURE_ANIMATIONS.filter((a) => a.piece === group.key);
          const allOffForPiece = items.every((a) => disabledSet.has(a.id));

          return (
            <section key={group.key} className="gallery-group" aria-label={group.label}>
              <div className="gallery-group-header">
                <h3 className="gallery-group-title">{group.label}</h3>
                {allOffForPiece && (
                  <span className="gallery-fallback-note">
                    {group.isPiecePool ? 'All off: short fade' : 'Off: short fade'}
                  </span>
                )}
              </div>

              <div className="gallery-items">
                {items.map((anim) => {
                  const enabled = !disabledSet.has(anim.id);
                  const isPreviewing = previewId === anim.id && isPresenting;
                  return (
                    <div key={anim.id} className="gallery-item">
                      <label className="gallery-item-check" htmlFor={`anim-toggle-${anim.id}`}>
                        <input
                          id={`anim-toggle-${anim.id}`}
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => toggleAnimation(anim.id, e.target.checked)}
                        />
                        <span className="gallery-item-text">
                          <span className="gallery-item-name">{anim.name}</span>
                          <span className="gallery-item-desc">{anim.description}</span>
                        </span>
                      </label>

                      <button
                        type="button"
                        className={`btn-secondary btn-xs ${isPreviewing ? 'is-active-preview' : ''}`}
                        onClick={() => handlePreviewAnimation(anim)}
                        data-testid={`preview-${anim.id}`}
                        aria-label={`Preview ${anim.name}`}
                      >
                        {isPreviewing ? 'Playing…' : 'Preview'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
