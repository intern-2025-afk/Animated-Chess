import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';

const AfterGameReview = lazy(() => import('../review/AfterGameReview.tsx'));
import { ChessBoard, type PendingPromotion } from '../../components/ChessBoard.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { GameIcon } from '../../components/GameIcons.tsx';
import { PlayerCard } from '../../components/PlayerCard.tsx';
import { collectWinningPieces, findOpponentKingSquare } from '../animations/catalog.ts';
import { useCaptureSequence } from '../animations/useCaptureSequence.ts';
import { playGameplaySound, playMoveAudio, stopAllAudio } from '../audio/soundEngine.ts';
import { TIME_CONTROLS } from '../chess/clock.ts';
import { ChessGameEngine, PIECE_VALUES } from '../chess/engine.ts';
import { emitMoveMade } from '../chess/events.ts';
import {
  clearRecoveryState,
  loadRecoveryState,
  saveRecoveryState,
  type SavedGameState,
} from '../chess/recovery.ts';
import type {
  BoardPiece,
  GameSnapshot,
  MoveHistoryEntry,
  MoveMadeEvent,
  PieceColor,
  PromotionPiece,
  TimeControlId,
} from '../chess/types.ts';
import { getOrCreateLocalMatchProfiles } from '../profiles/session.ts';
import type { LocalMatchProfiles } from '../profiles/types.ts';
import type { AppSettings } from '../settings/types.ts';

interface LocalGamePageProps {
  settings: AppSettings;
  initialTimeControl?: TimeControlId;
  onBack: () => void;
  onMoveMade?: (event: MoveMadeEvent) => void;
}

type PendingConfirm =
  | { kind: 'exit' }
  | { kind: 'restart' }
  | { kind: 'resign'; color: PieceColor }
  | null;

function computeMaterialLead(board: BoardPiece[][]): { w: number; b: number } {
  let wTotal = 0;
  let bTotal = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let f = 0; f < 8; f += 1) {
      const piece = board[r][f];
      if (!piece) continue;
      if (piece.color === 'w') wTotal += PIECE_VALUES[piece.type];
      else bTotal += PIECE_VALUES[piece.type];
    }
  }
  return {
    w: Math.max(0, wTotal - bTotal),
    b: Math.max(0, bTotal - wTotal),
  };
}

function groupHistoryRows(history: MoveHistoryEntry[]) {
  const rows: { moveNumber: number; white?: MoveHistoryEntry; black?: MoveHistoryEntry }[] = [];
  for (const entry of history) {
    let row = rows.at(-1);
    if (!row || row.moveNumber !== entry.moveNumber) {
      row = { moveNumber: entry.moveNumber };
      rows.push(row);
    }
    if (entry.color === 'w') row.white = entry;
    else row.black = entry;
  }
  return rows;
}

export default function LocalGamePage({
  settings,
  initialTimeControl = 'blitz_3_2',
  onBack,
  onMoveMade,
}: LocalGamePageProps) {
  const [engine] = useState(() => new ChessGameEngine(initialTimeControl));
  const pageRef = useRef<HTMLElement>(null);

  const [profiles, setProfiles] = useState<LocalMatchProfiles>(() =>
    getOrCreateLocalMatchProfiles()
  );
  const [pendingRecovery, setPendingRecovery] = useState<SavedGameState | null>(() =>
    loadRecoveryState()
  );
  const [snapshot, setSnapshot] = useState<GameSnapshot>(() => engine.getSnapshot());
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inspectingEndedBoard, setInspectingEndedBoard] = useState(false);
  const [mobileMovesOpen, setMobileMovesOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const lastLowTimeSecRef = useRef<number | null>(null);
  const startSoundFiredRef = useRef(false);

  const {
    cameraStageRef,
    pixiHostRef,
    activePresentation,
    isPresenting,
    effectiveReducedMotion,
    triggerMovePresentation,
    skipPresentation,
    resetPresentation,
  } = useCaptureSequence({ settings, orientation });

  const persistRecovery = useCallback(
    (currentOrientation: PieceColor = orientation, currentProfiles: LocalMatchProfiles = profiles) => {
      if (pendingRecovery) return;
      const movesSan = engine.getMovesSan();
      const status = engine.getStatus();
      if (status === 'ended' || movesSan.length === 0) {
        clearRecoveryState();
        return;
      }
      const snap = engine.getSnapshot();
      saveRecoveryState({
        movesSan,
        timeControlId: snap.timeControl.id,
        clock: snap.clock,
        orientation: currentOrientation,
        players: currentProfiles,
        drawOfferBy: snap.drawOfferBy,
      });
    },
    [engine, orientation, pendingRecovery, profiles]
  );

  const syncSnapshot = useCallback(() => {
    const next = engine.getSnapshot();
    setSnapshot(next);
    if (next.status === 'ended') {
      clearRecoveryState();
    }
    return next;
  }, [engine]);

  useEffect(() => {
    if (!pendingRecovery && snapshot.status === 'playing' && !startSoundFiredRef.current) {
      startSoundFiredRef.current = true;
      playGameplaySound('game_start');
    }
  }, [pendingRecovery, snapshot.status]);

  // Live clock loop (pauses during capture animation sequences).
  useEffect(() => {
    if (snapshot.status !== 'playing' || !snapshot.clock.running || pendingRecovery || isPresenting) {
      return;
    }
    let lastTick = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - lastTick;
      lastTick = now;
      const timeoutRes = engine.tick(elapsed);
      const next = engine.getSnapshot();
      setSnapshot(next);
      if (timeoutRes || next.status === 'ended') {
        lastLowTimeSecRef.current = null;
        clearRecoveryState();
        playGameplaySound('game_end');
        return;
      }
      const activeMs =
        next.clock.activeColor === 'w' ? next.clock.wMs : next.clock.bMs;
      if (activeMs !== null && activeMs > 0 && activeMs <= 10_000) {
        const sec = Math.ceil(activeMs / 1000);
        if (lastLowTimeSecRef.current !== sec) {
          lastLowTimeSecRef.current = sec;
          playGameplaySound('low_time');
        }
      } else {
        lastLowTimeSecRef.current = null;
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [
    engine,
    isPresenting,
    pendingRecovery,
    snapshot.status,
    snapshot.clock.running,
    snapshot.clock.activeColor,
  ]);

  // Save on hide/close for 5-minute offline recovery.
  useEffect(() => {
    const handleHideOrClose = () => {
      persistRecovery();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        persistRecovery();
      }
    };

    window.addEventListener('pagehide', handleHideOrClose);
    window.addEventListener('beforeunload', handleHideOrClose);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', handleHideOrClose);
      window.removeEventListener('beforeunload', handleHideOrClose);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [persistRecovery]);

  // Track browser online/offline state for small connection notice.
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const legalDestinations = useMemo(() => {
    if (!selectedSquare || snapshot.status !== 'playing' || pendingRecovery || isPresenting) {
      return [];
    }
    return snapshot.legalMovesBySquare[selectedSquare] ?? [];
  }, [isPresenting, pendingRecovery, selectedSquare, snapshot.status, snapshot.legalMovesBySquare]);

  const materialLead = useMemo(() => computeMaterialLead(snapshot.board), [snapshot.board]);
  const historyRows = useMemo(() => groupHistoryRows(snapshot.history), [snapshot.history]);

  const commitMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      const outcome = engine.makeMove(from, to, promotion);
      if (!outcome.ok) return false;
      setSelectedSquare(null);
      setPendingPromotion(null);
      emitMoveMade(outcome.event);
      onMoveMade?.(outcome.event);
      const nextSnap = syncSnapshot();
      const opponentKingSq = findOpponentKingSquare(nextSnap.board, outcome.event.color);
      const winningSquares = outcome.event.isCheckmate
        ? collectWinningPieces(nextSnap.board, outcome.event.color)
        : undefined;
      const fullAnimStarted = triggerMovePresentation(
        outcome.event,
        opponentKingSq,
        winningSquares
      );
      playMoveAudio(
        outcome.event,
        orientation,
        fullAnimStarted && settings.animationsEnabled && !effectiveReducedMotion
      );
      if (outcome.result) {
        clearRecoveryState();
        if (!outcome.event.isCheckmate) {
          playGameplaySound('game_end');
        }
      } else {
        persistRecovery();
      }
      return true;
    },
    [
      effectiveReducedMotion,
      engine,
      onMoveMade,
      orientation,
      persistRecovery,
      settings.animationsEnabled,
      syncSnapshot,
      triggerMovePresentation,
    ]
  );

  const handleAttemptMove = useCallback(
    (from: Square, to: Square) => {
      if (snapshot.status !== 'playing' || pendingRecovery || isPresenting) return;
      const legal = engine.getLegalDestinations(from);
      if (!legal.includes(to)) {
        setSelectedSquare(null);
        return;
      }
      if (engine.isPromotionMove(from, to)) {
        setPendingPromotion({ from, to, color: snapshot.turn });
        return;
      }
      commitMove(from, to);
    },
    [commitMove, engine, isPresenting, pendingRecovery, snapshot.status, snapshot.turn]
  );

  const handleSelectSquare = useCallback(
    (square: Square) => {
      if (snapshot.status !== 'playing' || pendingPromotion || pendingRecovery || isPresenting) {
        return;
      }

      if (selectedSquare && selectedSquare !== square) {
        if (legalDestinations.includes(square)) {
          handleAttemptMove(selectedSquare, square);
          return;
        }
      }

      const fileIdx = 'abcdefgh'.indexOf(square[0]);
      const rankIdx = '87654321'.indexOf(square[1]);
      const piece = snapshot.board[rankIdx]?.[fileIdx] ?? null;

      if (piece && piece.color === snapshot.turn) {
        setSelectedSquare((prev) => (prev === square ? null : square));
      } else {
        setSelectedSquare(null);
      }
    },
    [
      handleAttemptMove,
      isPresenting,
      legalDestinations,
      pendingPromotion,
      pendingRecovery,
      selectedSquare,
      snapshot.board,
      snapshot.status,
      snapshot.turn,
    ]
  );

  const resetGame = useCallback(
    (nextTimeControl?: TimeControlId) => {
      stopAllAudio();
      resetPresentation();
      clearRecoveryState();
      setPendingRecovery(null);
      engine.reset(nextTimeControl ?? snapshot.timeControl.id);
      lastLowTimeSecRef.current = null;
      setSelectedSquare(null);
      setPendingPromotion(null);
      setPendingConfirm(null);
      setInspectingEndedBoard(false);
      syncSnapshot();
      playGameplaySound('game_start');
    },
    [engine, resetPresentation, snapshot.timeControl.id, syncSnapshot]
  );

  const handleResumeRecovered = () => {
    if (!pendingRecovery) return;
    resetPresentation();
    const restored = engine.restore({
      movesSan: pendingRecovery.movesSan,
      timeControlId: pendingRecovery.timeControlId,
      clock: pendingRecovery.clock,
      drawOfferBy: pendingRecovery.drawOfferBy,
    });
    if (!restored) {
      clearRecoveryState();
      setPendingRecovery(null);
      engine.reset();
      syncSnapshot();
      return;
    }
    setProfiles(pendingRecovery.players);
    setOrientation(pendingRecovery.orientation);
    setPendingRecovery(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    syncSnapshot();
  };

  const handleDiscardRecovered = () => {
    clearRecoveryState();
    setPendingRecovery(null);
  };

  const hasActiveProgress = snapshot.history.length > 0 && snapshot.status !== 'ended';

  const requestRestart = () => {
    if (hasActiveProgress) setPendingConfirm({ kind: 'restart' });
    else resetGame();
  };

  const requestExit = () => {
    if (hasActiveProgress) setPendingConfirm({ kind: 'exit' });
    else {
      stopAllAudio();
      onBack();
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await (pageRef.current ?? document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const activeProfile = snapshot.turn === 'w' ? profiles.white : profiles.black;
  const activeColorName = snapshot.turn === 'w' ? 'White' : 'Black';
  const opponentColor: PieceColor = snapshot.turn === 'w' ? 'b' : 'w';

  return (
    <section ref={pageRef} className="game-page" aria-labelledby="local-game-title">
      {isOffline && (
        <div className="offline-notice" role="status" aria-live="polite">
          <span className="offline-dot" aria-hidden="true" />
          <span>Offline mode: two-player matches stay available on this device.</span>
        </div>
      )}

      <div className="game-topbar">
        <div className="game-heading-group">
          <button type="button" className="btn-secondary btn-sm btn-with-icon" onClick={requestExit}>
            <GameIcon name="back" />
            <span>Back</span>
          </button>
          <div>
            <h1 id="local-game-title" className="game-title">
              Two players
            </h1>
            <p className="game-status-line" aria-live="polite">
              {pendingRecovery
                ? 'Saved match found'
                : snapshot.status === 'ended' && snapshot.result
                  ? `${snapshot.result.title}. ${snapshot.result.detail}`
                  : snapshot.status === 'paused'
                    ? 'Game paused'
                    : `${activeProfile.name} (${activeColorName}) to move${snapshot.isCheck ? ' — Check' : ''}`}
            </p>
          </div>
        </div>
      </div>

      <div className="game-layout">
        <div className="board-column">
          <PlayerCard
            profile={topColor === 'w' ? profiles.white : profiles.black}
            color={topColor}
            boardTheme={settings.boardTheme}
            isTurn={
              !pendingRecovery && snapshot.status === 'playing' && snapshot.turn === topColor
            }
            isCheck={
              !pendingRecovery &&
              snapshot.status === 'playing' &&
              snapshot.isCheck &&
              snapshot.turn === topColor
            }
            gameResult={snapshot.result}
            clockMs={topColor === 'w' ? snapshot.clock.wMs : snapshot.clock.bMs}
            clockRunning={
              !pendingRecovery &&
              !isPresenting &&
              snapshot.clock.running &&
              snapshot.clock.activeColor === topColor
            }
            capturedPieces={topColor === 'w' ? snapshot.capturedByWhite : snapshot.capturedByBlack}
            materialLead={topColor === 'w' ? materialLead.w : materialLead.b}
          />

          <div className="board-stage-wrap">
            <ChessBoard
              board={snapshot.board}
              boardTheme={settings.boardTheme}
              turn={snapshot.turn}
              orientation={orientation}
              disabled={snapshot.status !== 'playing' || pendingRecovery !== null || isPresenting}
              selectedSquare={selectedSquare}
              legalDestinations={legalDestinations}
              lastMove={snapshot.lastMove}
              checkedKingSquare={snapshot.checkedKingSquare}
              pendingPromotion={pendingPromotion}
              reducedMotion={effectiveReducedMotion}
              cameraStageRef={cameraStageRef}
              pixiHostRef={pixiHostRef}
              activePresentation={activePresentation}
              onSkipPresentation={skipPresentation}
              onSelectSquare={handleSelectSquare}
              onAttemptMove={handleAttemptMove}
              onChoosePromotion={(piece) => {
                if (!pendingPromotion) return;
                commitMove(pendingPromotion.from, pendingPromotion.to, piece);
              }}
              onCancelPromotion={() => {
                setPendingPromotion(null);
                setSelectedSquare(null);
              }}
            />

            {pendingRecovery && (
              <div
                className="board-overlay"
                role="dialog"
                aria-modal="false"
                aria-labelledby="recovery-title"
              >
                <div className="overlay-card">
                  <span className="overlay-kicker">Saved match</span>
                  <h2 id="recovery-title" className="overlay-title">
                    Resume unfinished game?
                  </h2>
                  <p className="overlay-desc">
                    {pendingRecovery.players.white.name} vs {pendingRecovery.players.black.name},{' '}
                    {pendingRecovery.movesSan.length} half-moves,{' '}
                    {TIME_CONTROLS[pendingRecovery.timeControlId].label}. Resumes paused.
                  </p>
                  <div className="overlay-actions">
                    <button type="button" className="btn-primary-green" onClick={handleResumeRecovered}>
                      Resume
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={handleDiscardRecovered}
                    >
                      Discard
                    </button>
                  </div>
                </div>
              </div>
            )}

            {!pendingRecovery && snapshot.status === 'paused' && (
              <div className="board-overlay" role="dialog" aria-modal="false" aria-label="Game paused">
                <div className="overlay-card">
                  <h2 className="overlay-title">Game Paused</h2>
                  <p className="overlay-desc">Clocks are stopped while paused.</p>
                  <button
                    type="button"
                    className="btn-primary-green"
                    onClick={() => {
                      engine.resume();
                      syncSnapshot();
                      persistRecovery();
                    }}
                  >
                    Resume Game
                  </button>
                </div>
              </div>
            )}

            {!pendingRecovery && !isPresenting && snapshot.status === 'ended' && snapshot.result && (
              inspectingEndedBoard ? (
                <div
                  className="board-overlay"
                  role="dialog"
                  aria-modal="false"
                  aria-labelledby="gameover-title"
                >
                  <div className="overlay-card">
                    <span className="overlay-kicker">Match ended</span>
                    <h2 id="gameover-title" className="overlay-title">
                      {snapshot.result.title}
                    </h2>
                    <p className="overlay-desc">{snapshot.result.detail}</p>
                    <div className="overlay-actions">
                      <button
                        type="button"
                        className="btn-primary-green"
                        onClick={() => setInspectingEndedBoard(false)}
                      >
                        Review &amp; PGN
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => resetGame()}
                      >
                        Rematch
                      </button>
                      <button type="button" className="btn-secondary" onClick={onBack}>
                        Home
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <Suspense
                  fallback={
                    <div className="board-overlay" role="status" aria-live="polite">
                      Loading match review…
                    </div>
                  }
                >
                  <AfterGameReview
                    movesSan={snapshot.history.map((m) => m.san)}
                    result={snapshot.result}
                    whiteProfile={profiles.white}
                    blackProfile={profiles.black}
                    timeControl={snapshot.timeControl}
                    modeLabel="Two Players"
                    defaultOrientation={orientation}
                    settings={settings}
                    onRematch={() => resetGame()}
                    onHome={() => {
                      stopAllAudio();
                      onBack();
                    }}
                    onBackToBoard={() => setInspectingEndedBoard(true)}
                  />
                </Suspense>
              )
            )}
          </div>

          <PlayerCard
            profile={bottomColor === 'w' ? profiles.white : profiles.black}
            color={bottomColor}
            boardTheme={settings.boardTheme}
            isTurn={
              !pendingRecovery && snapshot.status === 'playing' && snapshot.turn === bottomColor
            }
            isCheck={
              !pendingRecovery &&
              snapshot.status === 'playing' &&
              snapshot.isCheck &&
              snapshot.turn === bottomColor
            }
            gameResult={snapshot.result}
            clockMs={bottomColor === 'w' ? snapshot.clock.wMs : snapshot.clock.bMs}
            clockRunning={
              !pendingRecovery &&
              !isPresenting &&
              snapshot.clock.running &&
              snapshot.clock.activeColor === bottomColor
            }
            capturedPieces={
              bottomColor === 'w' ? snapshot.capturedByWhite : snapshot.capturedByBlack
            }
            materialLead={bottomColor === 'w' ? materialLead.w : materialLead.b}
          />
        </div>

        <aside className="game-right-panel" aria-label="Moves and match controls">
          <div className="panel-header-bar">
            <span className="panel-header-title">Moves</span>
            <span className="panel-header-meta">{snapshot.timeControl.label}</span>
          </div>

          {snapshot.drawOfferBy && snapshot.status === 'playing' && !pendingRecovery && (
            <div className="draw-banner" role="region" aria-live="polite" aria-label="Draw offer">
              <p className="draw-banner-text">
                {snapshot.drawOfferBy === 'w' ? profiles.white.name : profiles.black.name} offered
                a draw.
              </p>
              <div className="draw-banner-actions">
                <button
                  type="button"
                  className="btn-primary-green btn-sm"
                  onClick={() => {
                    engine.acceptDraw(snapshot.drawOfferBy === 'w' ? 'b' : 'w');
                    syncSnapshot();
                    playGameplaySound('game_end');
                  }}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => {
                    engine.declineDraw();
                    syncSnapshot();
                    persistRecovery();
                  }}
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          <div className="panel-scroll-area">
            {historyRows.length === 0 ? (
              <p className="history-empty">Make a move on the board to begin.</p>
            ) : (
              <ol className="history-list">
                {historyRows.map((row) => (
                  <li key={row.moveNumber} className="history-row">
                    <span className="history-num">{row.moveNumber}.</span>
                    <span className="history-san">{row.white?.san ?? '…'}</span>
                    <span className="history-san">{row.black?.san ?? ''}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="panel-actions-footer">
            <div className="controls-grid">
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  const nextOrientation: PieceColor = orientation === 'w' ? 'b' : 'w';
                  setOrientation(nextOrientation);
                  persistRecovery(nextOrientation, profiles);
                }}
              >
                <GameIcon name="flip" />
                <span>Flip</span>
              </button>

              {snapshot.status !== 'ended' && !pendingRecovery && (
                <button
                  type="button"
                  className="btn-secondary btn-sm btn-with-icon"
                  onClick={() => {
                    if (snapshot.status === 'paused') {
                      engine.resume();
                    } else {
                      skipPresentation();
                      engine.pause();
                    }
                    syncSnapshot();
                    persistRecovery();
                  }}
                >
                  <GameIcon name={snapshot.status === 'paused' ? 'play' : 'pause'} />
                  <span>{snapshot.status === 'paused' ? 'Resume' : 'Pause'}</span>
                </button>
              )}

              {snapshot.status === 'playing' && !pendingRecovery && (
                <button
                  type="button"
                  className="btn-secondary btn-sm btn-with-icon"
                  disabled={snapshot.drawOfferBy === snapshot.turn}
                  onClick={() => {
                    engine.offerDraw(snapshot.turn);
                    syncSnapshot();
                    persistRecovery();
                  }}
                >
                  <GameIcon name="draw" />
                  <span>{snapshot.drawOfferBy === snapshot.turn ? 'Offered' : 'Draw'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={requestRestart}
              >
                <GameIcon name="restart" />
                <span>{snapshot.status === 'ended' ? 'Rematch' : 'Restart'}</span>
              </button>

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={toggleFullscreen}
              >
                <GameIcon name="fullscreen" />
                <span>{isFullscreen ? 'Exit full' : 'Full screen'}</span>
              </button>
            </div>

            {snapshot.status === 'playing' && !pendingRecovery && (
              <div className="resign-row">
                <button
                  type="button"
                  className="btn-resign-outline btn-sm btn-with-icon"
                  onClick={() => setPendingConfirm({ kind: 'resign', color: snapshot.turn })}
                >
                  <GameIcon name="resign" />
                  <span>Resign ({activeColorName})</span>
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>

      <nav className="mobile-action-bar" aria-label="Match actions">
        <button
          type="button"
          className="mobile-bar-btn"
          onClick={() => setMobileMovesOpen(true)}
        >
          <GameIcon name="moves" />
          <span>Moves</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          onClick={() => {
            const nextOrientation: PieceColor = orientation === 'w' ? 'b' : 'w';
            setOrientation(nextOrientation);
            persistRecovery(nextOrientation, profiles);
          }}
        >
          <GameIcon name="flip" />
          <span>Flip</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          disabled={snapshot.status !== 'playing' || pendingRecovery !== null || snapshot.drawOfferBy === snapshot.turn}
          onClick={() => {
            engine.offerDraw(snapshot.turn);
            syncSnapshot();
            persistRecovery();
          }}
        >
          <GameIcon name="draw" />
          <span>Draw</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          disabled={snapshot.status === 'ended' || pendingRecovery !== null}
          onClick={() => {
            if (snapshot.status === 'paused') engine.resume();
            else {
              skipPresentation();
              engine.pause();
            }
            syncSnapshot();
            persistRecovery();
          }}
        >
          <GameIcon name={snapshot.status === 'paused' ? 'play' : 'pause'} />
          <span>{snapshot.status === 'paused' ? 'Resume' : 'Pause'}</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn is-resign-btn"
          disabled={snapshot.status !== 'playing' || pendingRecovery !== null}
          onClick={() => setPendingConfirm({ kind: 'resign', color: snapshot.turn })}
        >
          <GameIcon name="resign" />
          <span>Resign</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="More match actions"
        >
          <GameIcon name="more" />
          <span>Menu</span>
        </button>
      </nav>

      {mobileMenuOpen && (
        <div
          className="mobile-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Match menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="mobile-sheet-panel">
            <div className="mobile-sheet-head">
              <h2 className="sidebar-heading">Match menu</h2>
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => setMobileMenuOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="mobile-menu-actions">
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  setMobileMenuOpen(false);
                  requestRestart();
                }}
              >
                <GameIcon name="restart" />
                <span>{snapshot.status === 'ended' ? 'Rematch' : 'Restart game'}</span>
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void toggleFullscreen();
                }}
              >
                <GameIcon name="fullscreen" />
                <span>{isFullscreen ? 'Exit full screen' : 'Full screen'}</span>
              </button>
              {snapshot.status === 'playing' && !pendingRecovery && (
                <button
                  type="button"
                  className="btn-resign-outline btn-sm btn-with-icon"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPendingConfirm({ kind: 'resign', color: opponentColor });
                  }}
                >
                  <GameIcon name="resign" />
                  <span>Resign ({opponentColor === 'w' ? 'White' : 'Black'})</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {mobileMovesOpen && (
        <div
          className="mobile-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Move list"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMovesOpen(false);
          }}
        >
          <div className="mobile-sheet-panel">
            <div className="mobile-sheet-head">
              <h2 className="sidebar-heading">Moves</h2>
              <button
                type="button"
                className="btn-secondary btn-xs"
                onClick={() => setMobileMovesOpen(false)}
              >
                Close
              </button>
            </div>
            {historyRows.length === 0 ? (
              <p className="history-empty">No moves yet.</p>
            ) : (
              <ol className="history-list mobile-sheet-moves">
                {historyRows.map((row) => (
                  <li key={row.moveNumber} className="history-row">
                    <span className="history-num">{row.moveNumber}.</span>
                    <span className="history-san">{row.white?.san ?? '…'}</span>
                    <span className="history-san">{row.black?.san ?? ''}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingConfirm !== null}
        confirmDanger={pendingConfirm?.kind === 'resign'}
        title={
          pendingConfirm?.kind === 'exit'
            ? 'Leave current match?'
            : pendingConfirm?.kind === 'resign'
              ? `Resign as ${pendingConfirm.color === 'w' ? 'White' : 'Black'}?`
              : 'Restart match?'
        }
        message={
          pendingConfirm?.kind === 'resign'
            ? 'Your opponent will win the game.'
            : 'Your current game in progress will end.'
        }
        confirmLabel={
          pendingConfirm?.kind === 'exit'
            ? 'Leave match'
            : pendingConfirm?.kind === 'resign'
              ? 'Resign'
              : 'Restart'
        }
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm?.kind === 'exit') {
            stopAllAudio();
            resetPresentation();
            clearRecoveryState();
            setPendingConfirm(null);
            onBack();
          } else if (pendingConfirm?.kind === 'resign') {
            engine.resign(pendingConfirm.color);
            setSelectedSquare(null);
            setPendingConfirm(null);
            syncSnapshot();
            playGameplaySound('game_end');
          } else {
            resetGame();
          }
        }}
      />
    </section>
  );
}
