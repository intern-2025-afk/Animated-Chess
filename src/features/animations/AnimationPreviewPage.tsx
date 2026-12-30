import { useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import { ChessBoard } from '../../components/ChessBoard.tsx';
import type { BoardPiece, PieceColor, PieceType } from '../chess/types.ts';
import { prefersSystemReducedMotion } from '../settings/storage.ts';
import type { AppSettings, DetailLevelSetting } from '../settings/types.ts';
import { CAPTURE_ANIMATIONS, getAnimationById } from './catalog.ts';
import { DETAIL_PROFILES } from './detailBenchmark.ts';
import { hashSeed } from './prng.ts';
import { isAnimationImplemented } from './registry.ts';
import {
  clearEmittedAnimationSounds,
  subscribeAnimationSounds,
  type AnimationSoundEvent,
} from './soundEvents.ts';
import type { AnimationId, PresentationRequest } from './types.ts';
import { useCaptureSequence } from './useCaptureSequence.ts';

interface AnimationPreviewPageProps {
  settings: AppSettings;
  onUpdateSettings?: (next: AppSettings) => void;
  onBack: () => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
const ALL_SQUARES: readonly Square[] = RANKS.flatMap((r) =>
  FILES.map((f) => `${f}${r}` as Square)
);

function buildPreviewBoard(opts: {
  attackerSquare: Square;
  targetSquare: Square;
  attackerColor: PieceColor;
  attackerPiece: PieceType;
  victimType: PieceType;
  isCheckmate: boolean;
}): BoardPiece[][] {
  const { attackerSquare, targetSquare, attackerColor, attackerPiece, victimType, isCheckmate } =
    opts;
  const victimColor: PieceColor = attackerColor === 'w' ? 'b' : 'w';
  return RANKS.map((rank) =>
    FILES.map((file) => {
      const square = `${file}${rank}` as Square;
      if (square === attackerSquare) {
        return { square, type: attackerPiece, color: attackerColor };
      }
      if (square === targetSquare) {
        return { square, type: isCheckmate ? 'k' : victimType, color: victimColor };
      }
      // Provide extra allied pieces during checkmate preview so beams converge visually
      if (isCheckmate) {
        if (square === 'a1') return { square, type: 'r', color: attackerColor };
        if (square === 'c1') return { square, type: 'b', color: attackerColor };
        if (square === 'h1') return { square, type: 'k', color: attackerColor };
      }
      return null;
    })
  );
}

export default function AnimationPreviewPage({
  settings,
  onUpdateSettings,
  onBack,
}: AnimationPreviewPageProps) {
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [attackerColor, setAttackerColor] = useState<PieceColor>('w');
  const [selectedId, setSelectedId] = useState<AnimationId>('spear-thrust');
  const [victimType, setVictimType] = useState<PieceType>('p');
  const [attackerSquare, setAttackerSquare] = useState<Square>('e4');
  const [targetSquare, setTargetSquare] = useState<Square>('d5');
  const [enPassantLanding, setEnPassantLanding] = useState<Square | null>(null);
  const [clickTarget, setClickTarget] = useState<'A' | 'V'>('A');
  const [forceFull, setForceFull] = useState(false);
  const [detailOverride, setDetailOverride] = useState<DetailLevelSetting>('auto');
  const [osReduced, setOsReduced] = useState(() => prefersSystemReducedMotion());
  const [soundLog, setSoundLog] = useState<AnimationSoundEvent[]>([]);

  const previewSeqRef = useRef(0);

  const selectedMeta = getAnimationById(selectedId);
  const attackerPiece: PieceType = selectedMeta.piece === 'special' ? 'q' : selectedMeta.piece;
  const isCheckmate = selectedId === 'checkmate-finisher';

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setOsReduced(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    return subscribeAnimationSounds((evt) => {
      setSoundLog((prev) => [...prev.slice(-11), evt]);
    });
  }, []);

  const board = useMemo(
    () =>
      buildPreviewBoard({
        attackerSquare,
        targetSquare,
        attackerColor,
        attackerPiece,
        victimType,
        isCheckmate,
      }),
    [attackerSquare, targetSquare, attackerColor, attackerPiece, victimType, isCheckmate]
  );

  const {
    cameraStageRef,
    pixiHostRef,
    activePresentation,
    isPresenting,
    effectiveReducedMotion,
    resolvedQuality,
    benchmarkFps,
    lastDiagnostic,
    liveState,
    runCustomRequest,
    skipPresentation,
    getSheetFootprint,
    getPixiStats,
  } = useCaptureSequence({
    settings,
    orientation,
    gameId: 'dev-preview',
    forceFullMotion: forceFull,
    detailOverride,
  });

  const effectiveModeLabel = !settings.animationsEnabled
    ? 'Disabled (Capture Animations Off)'
    : effectiveReducedMotion
      ? 'Reduced Motion (300ms fade, no zoom)'
      : forceFull
        ? 'Full PixiJS v8 + Camera Zoom (Force Full ON)'
        : 'Full PixiJS v8 + Camera Zoom';

  const pixiStats = getPixiStats();
  const sheetFootprint = getSheetFootprint();
  const detailProfile = DETAIL_PROFILES[liveState?.quality ?? resolvedQuality];
  const landingSquare = enPassantLanding ?? targetSquare;

  const playById = (animId: AnimationId = selectedId) => {
    if (attackerSquare === targetSquare) return;
    setSelectedId(animId);
    if (!isAnimationImplemented(animId)) return;

    clearEmittedAnimationSounds();
    setSoundLog([]);
    previewSeqRef.current += 1;

    const meta = getAnimationById(animId);
    const pieceType: PieceType = meta.piece === 'special' ? 'q' : meta.piece;
    const mateMode = animId === 'checkmate-finisher';
    const victimColor: PieceColor = attackerColor === 'w' ? 'b' : 'w';
    const actualVictimType: PieceType = mateMode ? 'k' : victimType;

    const winningSquares = mateMode
      ? ([
          { square: attackerSquare, type: pieceType, color: attackerColor },
          { square: 'a1' as Square, type: 'r' as PieceType, color: attackerColor },
          { square: 'c1' as Square, type: 'b' as PieceType, color: attackerColor },
        ] as const)
      : undefined;

    const hiddenSquares: Square[] = mateMode
      ? [attackerSquare, targetSquare, landingSquare, 'a1', 'c1']
      : [attackerSquare, targetSquare, landingSquare];

    const request: PresentationRequest = {
      id: `preview-${previewSeqRef.current}`,
      animation: meta,
      attackerSquare,
      targetSquare,
      landingSquare,
      event: {
        from: attackerSquare,
        to: landingSquare,
        piece: pieceType,
        color: attackerColor,
        san: `${pieceType === 'p' ? '' : pieceType.toUpperCase()}x${landingSquare}`,
        capturedPiece: actualVictimType,
        capturedColor: victimColor,
        capturedSquare: targetSquare,
        isEnPassant: !mateMode && enPassantLanding !== null && enPassantLanding !== targetSquare,
        isPromotion: false,
        promotionPiece: null,
        isCheck: mateMode,
        isCheckmate: mateMode,
        fenAfter: '',
        ply: previewSeqRef.current,
      },
      victim: { type: actualVictimType, color: victimColor, square: targetSquare },
      winningSquares,
      seed: hashSeed('dev-preview', previewSeqRef.current),
      intensity: mateMode ? 1.65 : meta.piece === 'q' ? 1.38 : 1.0,
      consecutiveCaptures: 1,
      isCheckmate: mateMode,
    };

    void runCustomRequest(request, {
      allowWaitForInit: true,
      hiddenSquares,
      quality: detailOverride === 'auto' ? resolvedQuality : detailOverride,
    });
  };

  const applyPreset = (a: Square, v: Square, d: Square | null = null) => {
    setAttackerSquare(a);
    setTargetSquare(v);
    setEnPassantLanding(d);
  };

  return (
    <section className="game-page" aria-labelledby="dev-anim-title">
      <div className="game-topbar">
        <div className="game-heading-group">
          <button type="button" className="btn-secondary btn-sm" onClick={onBack}>
            ← Back
          </button>
          <div>
            <h1 id="dev-anim-title" className="game-title">
              Dev Animation Lab (All 25)
            </h1>
            <p className="game-status-line" aria-live="polite">
              {isPresenting && liveState
                ? `Playing ${selectedMeta.name} • ${liveState.phase} • ${liveState.animElapsedMs}/${isCheckmate ? 6000 : 4500} ms • zoom ${liveState.zoom}× • ${liveState.quality}`
                : `Select any animation and any A → V squares (${attackerSquare} → ${targetSquare}).`}
            </p>
          </div>
        </div>

        <div className="time-control-group">
          <button
            type="button"
            id="preview-force-full-btn"
            className={`tc-btn ${forceFull ? 'is-active' : ''}`}
            aria-pressed={forceFull}
            onClick={() => setForceFull((prev) => !prev)}
          >
            Force Full: {forceFull ? 'ON' : 'OFF'}
          </button>
          <label className="tc-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <span>Detail:</span>
            <select
              id="preview-quality-select"
              aria-label="Detail level"
              value={detailOverride}
              onChange={(e) => setDetailOverride(e.target.value as DetailLevelSetting)}
              style={{ background: 'transparent', color: 'inherit', border: 'none', fontWeight: 600 }}
            >
              <option value="auto" style={{ color: '#111' }}>
                Auto ({resolvedQuality})
              </option>
              <option value="high" style={{ color: '#111' }}>
                High (300p / 512px)
              </option>
              <option value="medium" style={{ color: '#111' }}>
                Medium (150p / 256px)
              </option>
              <option value="low" style={{ color: '#111' }}>
                Low (60p / no sheets)
              </option>
            </select>
          </label>
          <button
            type="button"
            id="preview-flip-btn"
            className="tc-btn"
            onClick={() => setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))}
          >
            Flip ({orientation === 'w' ? 'White' : 'Black'})
          </button>
          <button
            type="button"
            className="tc-btn"
            onClick={() => setAttackerColor((prev) => (prev === 'w' ? 'b' : 'w'))}
          >
            Attacker: {attackerColor === 'w' ? 'White' : 'Black'}
          </button>
        </div>
      </div>

      <div className="game-layout">
        <div className="board-column">
          <div className="board-stage-wrap">
            <ChessBoard
              board={board}
              boardTheme={settings.boardTheme}
              turn={attackerColor}
              orientation={orientation}
              disabled={isPresenting}
              selectedSquare={clickTarget === 'A' ? attackerSquare : targetSquare}
              legalDestinations={[]}
              lastMove={null}
              checkedKingSquare={null}
              pendingPromotion={null}
              reducedMotion={effectiveReducedMotion}
              cameraStageRef={cameraStageRef}
              pixiHostRef={pixiHostRef}
              activePresentation={activePresentation}
              onSkipPresentation={skipPresentation}
              onSelectSquare={(sq) => {
                if (isPresenting) return;
                if (clickTarget === 'A') {
                  if (sq !== targetSquare) setAttackerSquare(sq);
                  setClickTarget('V');
                } else {
                  if (sq !== attackerSquare) setTargetSquare(sq);
                  setEnPassantLanding(null);
                  setClickTarget('A');
                }
              }}
              onAttemptMove={() => {}}
              onChoosePromotion={() => {}}
              onCancelPromotion={() => {}}
            />
          </div>
        </div>

        <aside className="game-sidebar">
          <div className="controls-panel">
            <h2 className="sidebar-heading">Capture Sandbox (Any 2 Squares)</h2>

            <div className="controls-grid" style={{ marginBottom: '0.65rem' }}>
              <label className="preview-field">
                <span>Attacker (A)</span>
                <select
                  aria-label="Attacker square A"
                  value={attackerSquare}
                  disabled={isPresenting}
                  onChange={(e) => {
                    const sq = e.target.value as Square;
                    if (sq !== targetSquare) setAttackerSquare(sq);
                  }}
                >
                  {ALL_SQUARES.map((sq) => (
                    <option key={sq} value={sq}>
                      {sq}
                    </option>
                  ))}
                </select>
              </label>

              <label className="preview-field">
                <span>Victim (V)</span>
                <select
                  aria-label="Victim square V"
                  value={targetSquare}
                  disabled={isPresenting}
                  onChange={(e) => {
                    const sq = e.target.value as Square;
                    if (sq !== attackerSquare) {
                      setTargetSquare(sq);
                      setEnPassantLanding(null);
                    }
                  }}
                >
                  {ALL_SQUARES.map((sq) => (
                    <option key={sq} value={sq}>
                      {sq}
                    </option>
                  ))}
                </select>
              </label>

              <label className="preview-field">
                <span>Victim Piece</span>
                <select
                  aria-label="Victim piece type"
                  value={victimType}
                  disabled={isPresenting}
                  onChange={(e) => setVictimType(e.target.value as PieceType)}
                >
                  <option value="p">Pawn</option>
                  <option value="n">Knight</option>
                  <option value="b">Bishop</option>
                  <option value="r">Rook</option>
                  <option value="q">Queen</option>
                </select>
              </label>

              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={isPresenting}
                onClick={() => setClickTarget((prev) => (prev === 'A' ? 'V' : 'A'))}
              >
                Board Click Sets: {clickTarget === 'A' ? 'Attacker (A)' : 'Victim (V)'}
              </button>
            </div>

            <div className="setup-pills" style={{ marginBottom: '0.65rem' }}>
              <button type="button" className="tc-btn" onClick={() => applyPreset('e4', 'd5')}>
                e4 → d5
              </button>
              <button type="button" className="tc-btn" onClick={() => applyPreset('b7', 'a8')}>
                Corner b7 → a8
              </button>
              <button type="button" className="tc-btn" onClick={() => applyPreset('g2', 'h1')}>
                Corner g2 → h1
              </button>
              <button
                type="button"
                className="tc-btn"
                onClick={() => applyPreset('e5', 'd5', 'd6')}
              >
                En Passant e5×d5→d6
              </button>
            </div>

            <button
              type="button"
              id="play-spear-thrust-btn"
              className="back-btn"
              style={{ width: '100%', marginBottom: '0.65rem' }}
              disabled={attackerSquare === targetSquare || !isAnimationImplemented(selectedId)}
              onClick={() => playById(selectedId)}
            >
              ▶ Play {selectedMeta.name} ({attackerSquare} → {targetSquare}
              {landingSquare !== targetSquare ? ` / D=${landingSquare}` : ''})
            </button>

            <div
              className="preview-diag-box"
              data-testid="preview-mode-status"
              data-pixi-stats={JSON.stringify(pixiStats)}
            >
              <div>
                <strong>Active Mode:</strong> {effectiveModeLabel}
              </div>
              <div>
                <strong>Motion Setting:</strong> {settings.motionMode} •{' '}
                <strong>OS prefers-reduced-motion:</strong> {osReduced ? 'reduce' : 'no-preference'}
              </div>
              <div>
                <strong>PixiJS:</strong>{' '}
                {pixiStats.failed ? 'Failed' : pixiStats.initialized ? 'Ready' : 'Lazy (on play)'} •{' '}
                <strong>Detail:</strong> {(liveState?.quality ?? resolvedQuality).toUpperCase()} (
                {detailProfile.maxParticles}p, {detailProfile.shardCount} shards
                {benchmarkFps !== null ? `, init ${benchmarkFps}fps` : ''})
              </div>
              <div>
                <strong>Sprite Sheets:</strong>{' '}
                {sheetFootprint.frameSizePx > 0
                  ? `${sheetFootprint.frameSizePx}px (${sheetFootprint.atlasDimensions}) • ${Math.round(sheetFootprint.downloadBytes / 1024)} KB DL / ${sheetFootprint.vramMB} MB VRAM`
                  : 'None (Low uses code shapes, 0 KB / 0 MB)'}
              </div>
              {liveState && (
                <div className="preview-diag-code" data-testid="preview-live-timeline">
                  t={liveState.animElapsedMs}ms / {isCheckmate ? 6000 : 4500}ms • phase=
                  {liveState.phase} • zoom={liveState.zoom}x
                </div>
              )}
              {lastDiagnostic && (
                <div className="preview-diag-code" data-testid="preview-last-diag">
                  [CaptureAnim] path={lastDiagnostic.path} anim={lastDiagnostic.animationId}
                  {lastDiagnostic.error ? ` err=${lastDiagnostic.error}` : ''}
                </div>
              )}
              {soundLog.length > 0 && (
                <div className="preview-diag-code" data-testid="preview-sound-log">
                  Sounds:{' '}
                  {soundLog
                    .map(
                      (s) =>
                        `${s.name}@${s.timeMs}[pan=${s.pan.toFixed(2)},${s.layers.join('+')}]`
                    )
                    .join(', ')}
                </div>
              )}
              {!settings.animationsEnabled && onUpdateSettings && (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => onUpdateSettings({ ...settings, animationsEnabled: true })}
                >
                  Enable Capture Animations
                </button>
              )}
            </div>

            <h2 className="sidebar-heading" style={{ marginTop: '0.85rem' }}>
              All 25 Animations
            </h2>
            <div className="preview-anim-grid">
              {CAPTURE_ANIMATIONS.map((meta, idx) => {
                const ready = isAnimationImplemented(meta.id);
                return (
                  <button
                    key={meta.id}
                    type="button"
                    data-anim-id={meta.id}
                    disabled={!ready}
                    className={`btn-secondary btn-sm preview-anim-btn ${selectedId === meta.id ? 'is-active-anim' : ''}`}
                    onClick={() => playById(meta.id)}
                  >
                    <span>
                      {idx + 1}. {meta.name}
                    </span>
                    <span className="preview-piece-tag">
                      {meta.piece.toUpperCase()} • {ready ? 'READY' : 'WIP'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
