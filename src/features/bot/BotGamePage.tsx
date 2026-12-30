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
import {
  BOTS,
  BOT_LEVELS,
  getBotById,
  getBotsForLevel,
  type BotLevelId,
  type BotProfile,
} from '../../config/bots.ts';
import { TIME_CONTROLS, createClock } from '../chess/clock.ts';
import { ChessGameEngine, PIECE_VALUES } from '../chess/engine.ts';
import { emitMoveMade } from '../chess/events.ts';
import type {
  BoardPiece,
  ClockState,
  GameSnapshot,
  MoveHistoryEntry,
  MoveMadeEvent,
  PieceColor,
  PromotionPiece,
  TimeControlId,
} from '../chess/types.ts';
import { getOrCreateSessionProfile } from '../profiles/session.ts';
import type { PlayerProfile } from '../profiles/types.ts';
import type { AppSettings } from '../settings/types.ts';
import {
  clearBotRecoveryState,
  loadBotRecoveryState,
  saveBotRecoveryState,
  type SavedBotGameState,
  type SideChoice,
} from './botRecovery.ts';
import {
  CancelledSearchError,
  StockfishClient,
  sampleBotMoveDelayMs,
} from './stockfishClient.ts';

interface BotGamePageProps {
  settings: AppSettings;
  initialTimeControl?: TimeControlId;
  onBack: () => void;
  onMoveMade?: (event: MoveMadeEvent) => void;
}

type PendingConfirm =
  | { kind: 'exit' }
  | { kind: 'restart' }
  | { kind: 'resign' }
  | { kind: 'setup'; nextLevel?: BotLevelId; nextBotId?: string; nextSide?: SideChoice; nextTc?: TimeControlId }
  | null;

const TIME_CONTROL_OPTIONS: readonly TimeControlId[] = ['blitz_3_2', 'rapid_10_0', 'untimed'];

function resolveSide(choice: SideChoice): PieceColor {
  if (choice === 'w' || choice === 'b') return choice;
  return Math.random() < 0.5 ? 'w' : 'b';
}

function toPlayerProfile(bot: BotProfile): PlayerProfile {
  return {
    id: bot.id,
    name: bot.name,
    avatarUrl: bot.thumbnailPath,
    elo: bot.elo,
  };
}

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

export default function BotGamePage({
  settings,
  initialTimeControl = 'blitz_3_2',
  onBack,
  onMoveMade,
}: BotGamePageProps) {
  const [engine] = useState(() => new ChessGameEngine(initialTimeControl));
  const [stockfish] = useState(() => new StockfishClient());
  const pageRef = useRef<HTMLElement>(null);
  const searchTokenRef = useRef(0);
  const hintTokenRef = useRef(0);
  const botDelayTimerRef = useRef<number | null>(null);
  const lastLowTimeSecRef = useRef<number | null>(null);
  const startSoundFiredRef = useRef(false);

  const [humanProfile, setHumanProfile] = useState<PlayerProfile>(() =>
    getOrCreateSessionProfile()
  );
  const [pendingRecovery, setPendingRecovery] = useState<SavedBotGameState | null>(() =>
    loadBotRecoveryState()
  );

  const [level, setLevel] = useState<BotLevelId>('easy');
  const [botId, setBotId] = useState<string>(() => getBotsForLevel('easy')[0].id);
  const [sideChoice, setSideChoice] = useState<SideChoice>('w');
  const [playerColor, setPlayerColor] = useState<PieceColor>('w');
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [matchStarted, setMatchStarted] = useState(false);

  const [snapshot, setSnapshot] = useState<GameSnapshot>(() => engine.getSnapshot());
  const [clockSnapshots, setClockSnapshots] = useState<ClockState[]>(() => [
    createClock(TIME_CONTROLS[initialTimeControl]),
  ]);
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);

  const [isBotThinking, setIsBotThinking] = useState(false);
  const [isHintLoading, setIsHintLoading] = useState(false);
  const [hintMove, setHintMove] = useState<{ from: Square; to: Square; san: string } | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineRetryNonce, setEngineRetryNonce] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inspectingEndedBoard, setInspectingEndedBoard] = useState(false);
  const [mobileMovesOpen, setMobileMovesOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const activeBot = useMemo(() => getBotById(botId) ?? BOTS[0], [botId]);
  const botProfile = useMemo(() => toPlayerProfile(activeBot), [activeBot]);
  const botColor: PieceColor = playerColor === 'w' ? 'b' : 'w';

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

  const audioCfgRef = useRef({
    orientation,
    fullAudioActive: settings.animationsEnabled && !effectiveReducedMotion,
  });
  useEffect(() => {
    audioCfgRef.current = {
      orientation,
      fullAudioActive: settings.animationsEnabled && !effectiveReducedMotion,
    };
  }, [orientation, settings.animationsEnabled, effectiveReducedMotion]);

  const cancelEngineWork = useCallback(() => {
    searchTokenRef.current += 1;
    hintTokenRef.current += 1;
    if (botDelayTimerRef.current !== null) {
      window.clearTimeout(botDelayTimerRef.current);
      botDelayTimerRef.current = null;
    }
    stockfish.cancelPending();
    setIsBotThinking(false);
    setIsHintLoading(false);
  }, [stockfish]);

  // Dispose Stockfish Worker cleanly when exiting Bot Mode.
  useEffect(() => {
    return () => {
      if (botDelayTimerRef.current !== null) {
        window.clearTimeout(botDelayTimerRef.current);
        botDelayTimerRef.current = null;
      }
      stockfish.dispose();
    };
  }, [stockfish]);

  // Initialize Stockfish Worker (and re-run on Retry).
  useEffect(() => {
    let active = true;
    stockfish
      .init()
      .then(() => {
        if (!active) return;
        setEngineReady(true);
        setEngineError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setEngineReady(false);
        setEngineError(
          err instanceof Error ? err.message : 'Unable to start the chess engine.'
        );
      });

    return () => {
      active = false;
    };
  }, [stockfish, engineRetryNonce]);

  const persistRecovery = useCallback(
    (overrides?: {
      orientation?: PieceColor;
      clockSnapshots?: ClockState[];
      level?: BotLevelId;
      botId?: string;
      playerColor?: PieceColor;
      sideChoice?: SideChoice;
      humanProfile?: PlayerProfile;
    }) => {
      if (pendingRecovery) return;
      const movesSan = engine.getMovesSan();
      const status = engine.getStatus();
      if (status === 'ended' || movesSan.length === 0) {
        clearBotRecoveryState();
        return;
      }
      const snap = engine.getSnapshot();
      saveBotRecoveryState({
        movesSan,
        timeControlId: snap.timeControl.id,
        clock: snap.clock,
        clockSnapshots: overrides?.clockSnapshots ?? clockSnapshots,
        orientation: overrides?.orientation ?? orientation,
        level: overrides?.level ?? level,
        botId: overrides?.botId ?? botId,
        playerColor: overrides?.playerColor ?? playerColor,
        sideChoice: overrides?.sideChoice ?? sideChoice,
        humanProfile: overrides?.humanProfile ?? humanProfile,
      });
    },
    [
      botId,
      clockSnapshots,
      engine,
      humanProfile,
      level,
      orientation,
      pendingRecovery,
      playerColor,
      sideChoice,
    ]
  );

  const syncSnapshot = useCallback(() => {
    const next = engine.getSnapshot();
    setSnapshot(next);
    if (next.status === 'ended') {
      clearBotRecoveryState();
    }
    return next;
  }, [engine]);

  // Trigger bot reply automatically after capture animations complete (only when match started).
  useEffect(() => {
    if (
      !matchStarted ||
      pendingRecovery ||
      isPresenting ||
      snapshot.status !== 'playing' ||
      snapshot.turn !== botColor
    ) {
      return;
    }
    if (engineError) return;

    const myToken = ++searchTokenRef.current;
    const legalMovesUci = engine.getLegalMovesUci();
    if (legalMovesUci.length === 0) return;

    let cancelled = false;
    const targetDelayMs = sampleBotMoveDelayMs();
    const delayStartMs = performance.now();

    const thinkingTimer = window.setTimeout(() => {
      if (!cancelled && searchTokenRef.current === myToken) {
        setIsBotThinking(true);
      }
    }, 0);

    const commitBotMove = (moveUci: string) => {
      if (cancelled || searchTokenRef.current !== myToken) return;
      if (engine.getStatus() !== 'playing' || engine.getTurn() !== botColor) return;

      let outcome = engine.makeUciMove(moveUci);
      if (!outcome.ok && legalMovesUci[0]) {
        outcome = engine.makeUciMove(legalMovesUci[0]);
      }
      setIsBotThinking(false);
      if (!outcome.ok) return;

      const nextClock = engine.getClock();
      const nextHistoryClocks = [...clockSnapshots, nextClock];
      setClockSnapshots(nextHistoryClocks);
      setSelectedSquare(null);
      setHintMove(null);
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
        audioCfgRef.current.orientation,
        fullAnimStarted && audioCfgRef.current.fullAudioActive
      );
      if (nextSnap.status === 'ended') {
        clearBotRecoveryState();
        if (!outcome.event.isCheckmate) {
          playGameplaySound('game_end');
        }
      } else {
        persistRecovery({ clockSnapshots: nextHistoryClocks });
      }
    };

    stockfish
      .findBotMove(snapshot.fen, level, legalMovesUci)
      .then((moveUci) => {
        if (cancelled || searchTokenRef.current !== myToken) return;
        const remainingMs = Math.max(0, targetDelayMs - (performance.now() - delayStartMs));
        if (remainingMs <= 16) {
          commitBotMove(moveUci);
          return;
        }
        botDelayTimerRef.current = window.setTimeout(() => {
          botDelayTimerRef.current = null;
          commitBotMove(moveUci);
        }, remainingMs);
      })
      .catch((err: unknown) => {
        if (cancelled || searchTokenRef.current !== myToken) return;
        setIsBotThinking(false);
        if (err instanceof CancelledSearchError) return;
        setEngineError(
          err instanceof Error ? err.message : 'Opponent encountered an error while thinking.'
        );
      });

    return () => {
      cancelled = true;
      window.clearTimeout(thinkingTimer);
      if (botDelayTimerRef.current !== null) {
        window.clearTimeout(botDelayTimerRef.current);
        botDelayTimerRef.current = null;
      }
      stockfish.cancelPending();
    };
  }, [
    botColor,
    clockSnapshots,
    engine,
    engineError,
    engineRetryNonce,
    isPresenting,
    level,
    matchStarted,
    onMoveMade,
    pendingRecovery,
    persistRecovery,
    snapshot.fen,
    snapshot.status,
    snapshot.turn,
    stockfish,
    syncSnapshot,
    triggerMovePresentation,
  ]);

  // Live clock loop (pauses during capture animations or before match starts).
  useEffect(() => {
    if (
      matchStarted &&
      !pendingRecovery &&
      snapshot.status === 'playing' &&
      !startSoundFiredRef.current
    ) {
      startSoundFiredRef.current = true;
      playGameplaySound('game_start');
    }
  }, [matchStarted, pendingRecovery, snapshot.status]);

  useEffect(() => {
    if (
      !matchStarted ||
      snapshot.status !== 'playing' ||
      !snapshot.clock.running ||
      pendingRecovery ||
      isPresenting
    ) {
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
        cancelEngineWork();
        clearBotRecoveryState();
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
    cancelEngineWork,
    engine,
    isPresenting,
    matchStarted,
    pendingRecovery,
    snapshot.status,
    snapshot.clock.running,
    snapshot.clock.activeColor,
  ]);

  // Persist on hide/close.
  useEffect(() => {
    const onHide = () => persistRecovery();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') persistRecovery();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [persistRecovery]);

  // Track offline state.
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const legalDestinations = useMemo(() => {
    if (
      !selectedSquare ||
      snapshot.status !== 'playing' ||
      pendingRecovery ||
      isPresenting ||
      snapshot.turn !== playerColor
    ) {
      return [];
    }
    return snapshot.legalMovesBySquare[selectedSquare] ?? [];
  }, [
    isPresenting,
    pendingRecovery,
    playerColor,
    selectedSquare,
    snapshot.status,
    snapshot.turn,
    snapshot.legalMovesBySquare,
  ]);

  const materialLead = useMemo(() => computeMaterialLead(snapshot.board), [snapshot.board]);
  const historyRows = useMemo(() => groupHistoryRows(snapshot.history), [snapshot.history]);

  const commitHumanMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      if (engine.getTurn() !== playerColor || engine.getStatus() !== 'playing') return false;
      const outcome = engine.makeMove(from, to, promotion);
      if (!outcome.ok) return false;

      hintTokenRef.current += 1;
      setIsHintLoading(false);
      setHintMove(null);
      setSelectedSquare(null);
      setPendingPromotion(null);

      const nextHistoryClocks = [...clockSnapshots, engine.getClock()];
      setClockSnapshots(nextHistoryClocks);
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
        audioCfgRef.current.orientation,
        fullAnimStarted && audioCfgRef.current.fullAudioActive
      );
      if (nextSnap.status === 'ended') {
        clearBotRecoveryState();
        if (!outcome.event.isCheckmate) {
          playGameplaySound('game_end');
        }
      } else {
        persistRecovery({ clockSnapshots: nextHistoryClocks });
      }
      return true;
    },
    [
      clockSnapshots,
      engine,
      onMoveMade,
      persistRecovery,
      playerColor,
      syncSnapshot,
      triggerMovePresentation,
    ]
  );

  const handleAttemptMove = useCallback(
    (from: Square, to: Square) => {
      if (
        snapshot.status !== 'playing' ||
        snapshot.turn !== playerColor ||
        pendingRecovery ||
        isPresenting
      ) {
        return;
      }
      const legal = engine.getLegalDestinations(from);
      if (!legal.includes(to)) {
        setSelectedSquare(null);
        return;
      }
      if (engine.isPromotionMove(from, to)) {
        setPendingPromotion({ from, to, color: playerColor });
        return;
      }
      commitHumanMove(from, to);
    },
    [commitHumanMove, engine, isPresenting, pendingRecovery, playerColor, snapshot.status, snapshot.turn]
  );

  const handleSelectSquare = useCallback(
    (square: Square) => {
      if (
        snapshot.status !== 'playing' ||
        snapshot.turn !== playerColor ||
        pendingPromotion ||
        pendingRecovery ||
        isPresenting
      ) {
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

      if (piece && piece.color === playerColor) {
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
      playerColor,
      selectedSquare,
      snapshot.board,
      snapshot.status,
      snapshot.turn,
    ]
  );

  const startFreshMatch = useCallback(
    (opts?: {
      nextLevel?: BotLevelId;
      nextBotId?: string;
      nextSide?: SideChoice;
      nextTc?: TimeControlId;
    }) => {
      resetPresentation();
      cancelEngineWork();
      clearBotRecoveryState();
      setPendingRecovery(null);
      setPendingConfirm(null);

      const resolvedLevel = opts?.nextLevel ?? level;
      const resolvedBotId = opts?.nextBotId ?? botId;
      const resolvedSideChoice = opts?.nextSide ?? sideChoice;
      const resolvedTc = opts?.nextTc ?? snapshot.timeControl.id;
      const resolvedPlayerColor = resolveSide(resolvedSideChoice);

      setLevel(resolvedLevel);
      setBotId(resolvedBotId);
      setSideChoice(resolvedSideChoice);
      setPlayerColor(resolvedPlayerColor);
      setOrientation(resolvedPlayerColor);

      stopAllAudio();
      lastLowTimeSecRef.current = null;
      engine.reset(resolvedTc);
      const initClock = engine.getClock();
      setClockSnapshots([initClock]);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setHintMove(null);
      setInspectingEndedBoard(false);
      syncSnapshot();
      playGameplaySound('game_start');
    },
    [
      botId,
      cancelEngineWork,
      engine,
      level,
      resetPresentation,
      sideChoice,
      snapshot.timeControl.id,
      syncSnapshot,
    ]
  );

  const hasActiveProgress = snapshot.history.length > 0 && snapshot.status !== 'ended';

  const canUndo =
    !pendingRecovery &&
    snapshot.status === 'playing' &&
    (snapshot.turn === botColor
      ? snapshot.history.length >= (playerColor === 'w' ? 1 : 2)
      : snapshot.history.length >= (playerColor === 'w' ? 2 : 3));

  const handleUndo = () => {
    if (!canUndo) return;
    const undoCount = snapshot.turn === botColor ? 1 : 2;
    stopAllAudio();
    skipPresentation();
    cancelEngineWork();

    const targetIndex = Math.max(0, clockSnapshots.length - 1 - undoCount);
    const restoredClock = clockSnapshots[targetIndex] ?? createClock(snapshot.timeControl);
    const undone = engine.undoMoves(undoCount, restoredClock);
    if (undone <= 0) return;

    const nextClocks = clockSnapshots.slice(0, targetIndex + 1);
    setClockSnapshots(nextClocks);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setHintMove(null);
    const nextSnap = syncSnapshot();
    if (nextSnap.history.length === 0) {
      clearBotRecoveryState();
    } else {
      persistRecovery({ clockSnapshots: nextClocks });
    }
  };

  const handleRequestHint = async () => {
    if (
      pendingRecovery ||
      snapshot.status !== 'playing' ||
      snapshot.turn !== playerColor ||
      isBotThinking ||
      isHintLoading
    ) {
      return;
    }

    const legalMovesUci = engine.getLegalMovesUci();
    if (legalMovesUci.length === 0) return;

    const myHintToken = ++hintTokenRef.current;
    setIsHintLoading(true);
    try {
      const uci = await stockfish.findHintMove(snapshot.fen, legalMovesUci);
      if (hintTokenRef.current !== myHintToken) return;
      if (engine.getStatus() !== 'playing' || engine.getTurn() !== playerColor) return;
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      setHintMove({ from, to, san: `${from} → ${to}` });
      setEngineError(null);
    } catch (err: unknown) {
      if (hintTokenRef.current !== myHintToken) return;
      if (err instanceof CancelledSearchError) return;
      setEngineError(err instanceof Error ? err.message : 'Unable to compute hint.');
    } finally {
      if (hintTokenRef.current === myHintToken) {
        setIsHintLoading(false);
      }
    }
  };

  const handleRetryEngine = () => {
    cancelEngineWork();
    stockfish.dispose();
    setEngineError(null);
    setEngineReady(false);
    setEngineRetryNonce((n) => n + 1);
  };

  const handleResumeRecovered = () => {
    if (!pendingRecovery) return;
    resetPresentation();
    cancelEngineWork();
    const restored = engine.restore({
      movesSan: pendingRecovery.movesSan,
      timeControlId: pendingRecovery.timeControlId,
      clock: pendingRecovery.clock,
      drawOfferBy: null,
    });
    if (!restored) {
      clearBotRecoveryState();
      setPendingRecovery(null);
      startFreshMatch();
      return;
    }
    setLevel(pendingRecovery.level);
    setBotId(pendingRecovery.botId);
    setPlayerColor(pendingRecovery.playerColor);
    setSideChoice(pendingRecovery.sideChoice);
    setOrientation(pendingRecovery.orientation);
    setHumanProfile(pendingRecovery.humanProfile);
    setClockSnapshots(
      pendingRecovery.clockSnapshots.length > 0
        ? pendingRecovery.clockSnapshots
        : [pendingRecovery.clock]
    );
    setPendingRecovery(null);
    setSelectedSquare(null);
    setPendingPromotion(null);
    setHintMove(null);
    setMatchStarted(true);
    syncSnapshot();
  };

  const handleDiscardRecovered = () => {
    clearBotRecoveryState();
    setPendingRecovery(null);
  };

  const activeLevelMeta = BOT_LEVELS.find((l) => l.id === level) ?? BOT_LEVELS[0];

  if (!matchStarted) {
    return (
      <section ref={pageRef} className="bot-setup-screen" aria-labelledby="bot-setup-title">
        {isOffline && (
          <div className="offline-notice" role="status" aria-live="polite">
            <span className="offline-dot" aria-hidden="true" />
            <span>Offline mode: bot matches stay available on this device.</span>
          </div>
        )}

        {pendingRecovery && (
          <div className="bot-recovery-banner" role="region" aria-label="Resume unfinished match">
            <div>
              <strong>Unfinished bot game found</strong>
              <p className="bot-recovery-meta">
                Against {getBotById(pendingRecovery.botId)?.name ?? 'Bot'},{' '}
                {pendingRecovery.movesSan.length} half-moves,{' '}
                {TIME_CONTROLS[pendingRecovery.timeControlId].label}.
              </p>
            </div>
            <div className="overlay-actions">
              <button type="button" className="btn-primary-green btn-sm" onClick={handleResumeRecovered}>
                Resume
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={handleDiscardRecovered}>
                Discard
              </button>
            </div>
          </div>
        )}

        <div className="bot-setup-grid">
          <div className="bot-groups-panel">
            <div className="bot-setup-header">
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  stopAllAudio();
                  cancelEngineWork();
                  onBack();
                }}
              >
                <GameIcon name="back" />
                <span>Back</span>
              </button>
              <h1 id="bot-setup-title" className="game-title">
                Play Bot
              </h1>
            </div>

            <div className="bot-levels-list">
              {BOT_LEVELS.map((lvl) => {
                const groupBots = getBotsForLevel(lvl.id);
                return (
                  <section key={lvl.id} className="bot-level-group" aria-label={lvl.label}>
                    <div className="bot-level-head">
                      <h2 className="bot-level-title">{lvl.label}</h2>
                      <span className="bot-level-elo">~{lvl.approximateElo}</span>
                    </div>
                    <div className="bot-avatar-row">
                      {groupBots.map((bot) => {
                        const isSelected = bot.id === activeBot.id;
                        return (
                          <button
                            key={bot.id}
                            type="button"
                            className={`bot-tile${isSelected ? ' is-selected' : ''}`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setLevel(bot.level);
                              setBotId(bot.id);
                            }}
                          >
                            <img
                              src={bot.thumbnailPath}
                              alt=""
                              width={52}
                              height={52}
                              className="bot-tile-img"
                            />
                            <span className="bot-tile-name" translate="no">
                              {bot.name}
                            </span>
                            <span className="bot-tile-elo">~{bot.elo}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>

          <aside className="bot-spotlight-panel" aria-label="Selected opponent and options">
            <div className="bot-spotlight-hero">
              <img
                src={activeBot.logoPath}
                alt={`${activeBot.name} portrait`}
                width={96}
                height={96}
                className="bot-spotlight-img"
              />
              <div className="bot-spotlight-meta">
                <span className="bot-spotlight-tier">
                  {activeLevelMeta.label} (~{activeBot.elo})
                </span>
                <h2 className="bot-spotlight-name" translate="no">
                  {activeBot.name}
                </h2>
                <p className="bot-spotlight-style">{activeBot.style}</p>
              </div>
            </div>

            <div className="bot-spotlight-fields">
              <div className="bot-spotlight-field">
                <span className="setup-label" id="bot-side-label">
                  I play as
                </span>
                <div className="setup-pills" role="group" aria-labelledby="bot-side-label">
                  {(
                    [
                      { id: 'w', label: 'White' },
                      { id: 'b', label: 'Black' },
                      { id: 'random', label: 'Random' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`tc-btn ${sideChoice === opt.id ? 'is-active' : ''}`}
                      aria-pressed={sideChoice === opt.id}
                      onClick={() => setSideChoice(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bot-spotlight-field">
                <span className="setup-label" id="bot-tc-label">
                  Time control
                </span>
                <div className="setup-pills" role="group" aria-labelledby="bot-tc-label">
                  {TIME_CONTROL_OPTIONS.map((tcId) => {
                    const cfg = TIME_CONTROLS[tcId];
                    const isSelected = snapshot.timeControl.id === tcId;
                    return (
                      <button
                        key={tcId}
                        type="button"
                        className={`tc-btn ${isSelected ? 'is-active' : ''}`}
                        aria-pressed={isSelected}
                        onClick={() => {
                          engine.reset(tcId);
                          setClockSnapshots([engine.getClock()]);
                          syncSnapshot();
                        }}
                      >
                        {cfg.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary-green bot-play-btn"
              onClick={() => {
                startFreshMatch({
                  nextLevel: level,
                  nextBotId: botId,
                  nextSide: sideChoice,
                  nextTc: snapshot.timeControl.id,
                });
                setMatchStarted(true);
              }}
              data-testid="bot-play-btn"
            >
              Play
            </button>
          </aside>
        </div>
      </section>
    );
  }

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await (pageRef.current ?? document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore policy block
    }
  };

  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const topProfile = topColor === playerColor ? humanProfile : botProfile;
  const bottomProfile = bottomColor === playerColor ? humanProfile : botProfile;

  const isBoardLocked =
    snapshot.status !== 'playing' ||
    snapshot.turn !== playerColor ||
    pendingRecovery !== null ||
    isPresenting;

  return (
    <section ref={pageRef} className="game-page" aria-labelledby="bot-game-title">
      {isOffline && (
        <div className="offline-notice" role="status" aria-live="polite">
          <span className="offline-dot" aria-hidden="true" />
          <span>Offline mode: bot matches stay available on this device.</span>
        </div>
      )}

      {engineError && (
        <div className="engine-error-banner" role="alert">
          <div>
            <strong>Chess engine error:</strong> {engineError}
          </div>
          <button type="button" className="btn-primary-sm" onClick={handleRetryEngine}>
            Retry
          </button>
        </div>
      )}

      <div className="game-topbar">
        <div className="game-heading-group">
          <button
            type="button"
            className="btn-secondary btn-sm btn-with-icon"
            onClick={() => {
              if (hasActiveProgress) setPendingConfirm({ kind: 'exit' });
              else {
                stopAllAudio();
                cancelEngineWork();
                onBack();
              }
            }}
          >
            <GameIcon name="back" />
            <span>Back</span>
          </button>
          <div>
            <h1 id="bot-game-title" className="game-title">
              Play Bot
            </h1>
            <p className="game-status-line" aria-live="polite">
              {snapshot.status === 'ended' && snapshot.result
                ? `${snapshot.result.title}. ${snapshot.result.detail}`
                : snapshot.status === 'paused'
                  ? 'Game paused'
                  : isBotThinking
                    ? `${activeBot.name} is thinking…`
                    : !engineReady && !engineError
                      ? 'Starting opponent…'
                      : hintMove
                        ? `Hint: ${hintMove.san}`
                        : snapshot.turn === playerColor
                          ? `Your turn (${playerColor === 'w' ? 'White' : 'Black'})${snapshot.isCheck ? ' — Check' : ''}`
                          : `${activeBot.name} to move`}
            </p>
          </div>
        </div>

        <button
          type="button"
          className="btn-secondary btn-sm btn-with-icon"
          onClick={() => {
            if (hasActiveProgress) {
              setPendingConfirm({ kind: 'setup' });
            } else {
              cancelEngineWork();
              setMatchStarted(false);
            }
          }}
        >
          <GameIcon name="sliders" />
          <span>Change bot</span>
        </button>
      </div>

      <div className="game-layout">
        <div className="board-column">
          <PlayerCard
            profile={topProfile}
            color={topColor}
            boardTheme={settings.boardTheme}
            isTurn={!pendingRecovery && snapshot.status === 'playing' && snapshot.turn === topColor}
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
              disabled={isBoardLocked}
              selectedSquare={selectedSquare}
              legalDestinations={legalDestinations}
              lastMove={snapshot.lastMove}
              hintMove={hintMove}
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
                commitHumanMove(pendingPromotion.from, pendingPromotion.to, piece);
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
                aria-labelledby="bot-recovery-title"
              >
                <div className="overlay-card">
                  <span className="overlay-kicker">Saved match</span>
                  <h2 id="bot-recovery-title" className="overlay-title">
                    Resume unfinished game?
                  </h2>
                  <p className="overlay-desc">
                    Against {getBotById(pendingRecovery.botId)?.name ?? 'Bot'},{' '}
                    {pendingRecovery.movesSan.length} half-moves,{' '}
                    {TIME_CONTROLS[pendingRecovery.timeControlId].label}. Resumes paused.
                  </p>
                  <div className="overlay-actions">
                    <button type="button" className="back-btn" onClick={handleResumeRecovered}>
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
                  <p className="overlay-desc">Clocks and bot search are paused.</p>
                  <button
                    type="button"
                    className="back-btn"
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
                  aria-labelledby="bot-gameover-title"
                >
                  <div className="overlay-card">
                    <span className="overlay-kicker">Match ended</span>
                    <h2 id="bot-gameover-title" className="overlay-title">
                      {snapshot.result.title}
                    </h2>
                    <p className="overlay-desc">{snapshot.result.detail}</p>
                    <div className="overlay-actions">
                      <button
                        type="button"
                        className="back-btn"
                        onClick={() => setInspectingEndedBoard(false)}
                      >
                        Review &amp; PGN
                      </button>
                      <button type="button" className="btn-secondary" onClick={() => startFreshMatch()}>
                        Rematch
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          stopAllAudio();
                          cancelEngineWork();
                          onBack();
                        }}
                      >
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
                    whiteProfile={playerColor === 'w' ? humanProfile : botProfile}
                    blackProfile={playerColor === 'b' ? humanProfile : botProfile}
                    timeControl={snapshot.timeControl}
                    modeLabel="Play a bot"
                    defaultOrientation={orientation}
                    settings={settings}
                    onRematch={() => startFreshMatch()}
                    onHome={() => {
                      stopAllAudio();
                      cancelEngineWork();
                      onBack();
                    }}
                    onBackToBoard={() => setInspectingEndedBoard(true)}
                  />
                </Suspense>
              )
            )}
          </div>

          <PlayerCard
            profile={bottomProfile}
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

          {isBotThinking && (
            <div className="thinking-banner" role="status" aria-live="polite">
              <span className="thinking-pulse" aria-hidden="true" />
              <span>{activeBot.name} is thinking…</span>
            </div>
          )}

          <div className="panel-scroll-area">
            {historyRows.length === 0 ? (
              <p className="history-empty">
                {playerColor === 'w'
                  ? 'Make your opening move to start.'
                  : `${activeBot.name} opens as White…`}
              </p>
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
                disabled={
                  pendingRecovery !== null ||
                  isPresenting ||
                  snapshot.status !== 'playing' ||
                  snapshot.turn !== playerColor ||
                  isBotThinking ||
                  isHintLoading ||
                  Boolean(engineError)
                }
                onClick={handleRequestHint}
              >
                <GameIcon name="hint" />
                <span>{isHintLoading ? 'Thinking…' : 'Hint'}</span>
              </button>

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                disabled={!canUndo}
                onClick={handleUndo}
              >
                <GameIcon name="undo" />
                <span>Undo</span>
              </button>

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  const nextOrientation: PieceColor = orientation === 'w' ? 'b' : 'w';
                  setOrientation(nextOrientation);
                  persistRecovery({ orientation: nextOrientation });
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
                      cancelEngineWork();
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

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  if (hasActiveProgress) setPendingConfirm({ kind: 'restart' });
                  else startFreshMatch();
                }}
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
                  onClick={() => setPendingConfirm({ kind: 'resign' })}
                >
                  <GameIcon name="resign" />
                  <span>Resign</span>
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
            persistRecovery({ orientation: nextOrientation });
          }}
        >
          <GameIcon name="flip" />
          <span>Flip</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          disabled={!canUndo}
          onClick={handleUndo}
        >
          <GameIcon name="undo" />
          <span>Undo</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          disabled={snapshot.status === 'ended' || pendingRecovery !== null}
          onClick={() => {
            if (snapshot.status === 'paused') engine.resume();
            else {
              skipPresentation();
              cancelEngineWork();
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
          onClick={() => setPendingConfirm({ kind: 'resign' })}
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
                disabled={
                  pendingRecovery !== null ||
                  isPresenting ||
                  snapshot.status !== 'playing' ||
                  snapshot.turn !== playerColor ||
                  isBotThinking ||
                  isHintLoading ||
                  Boolean(engineError)
                }
                onClick={() => {
                  setMobileMenuOpen(false);
                  void handleRequestHint();
                }}
              >
                <GameIcon name="hint" />
                <span>{isHintLoading ? 'Thinking…' : 'Hint'}</span>
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (hasActiveProgress) setPendingConfirm({ kind: 'restart' });
                  else startFreshMatch();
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
                  if (hasActiveProgress) setPendingConfirm({ kind: 'setup' });
                  else {
                    cancelEngineWork();
                    setMatchStarted(false);
                  }
                }}
              >
                <GameIcon name="sliders" />
                <span>Change bot</span>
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
              ? 'Resign this match?'
              : pendingConfirm?.kind === 'setup'
                ? 'Change opponent?'
                : 'Restart match?'
        }
        message={
          pendingConfirm?.kind === 'resign'
            ? `${activeBot.name} will win the game.`
            : 'Your current match in progress will end.'
        }
        confirmLabel={
          pendingConfirm?.kind === 'exit'
            ? 'Leave match'
            : pendingConfirm?.kind === 'resign'
              ? 'Resign'
              : pendingConfirm?.kind === 'setup'
                ? 'Change bot'
                : 'Restart'
        }
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (pendingConfirm?.kind === 'exit') {
            stopAllAudio();
            resetPresentation();
            cancelEngineWork();
            clearBotRecoveryState();
            setPendingConfirm(null);
            onBack();
          } else if (pendingConfirm?.kind === 'resign') {
            cancelEngineWork();
            engine.resign(playerColor);
            setSelectedSquare(null);
            setHintMove(null);
            setPendingConfirm(null);
            syncSnapshot();
            playGameplaySound('game_end');
          } else if (pendingConfirm?.kind === 'setup') {
            setPendingConfirm(null);
            cancelEngineWork();
            clearBotRecoveryState();
            if (pendingConfirm.nextBotId || pendingConfirm.nextLevel || pendingConfirm.nextSide || pendingConfirm.nextTc) {
              startFreshMatch(pendingConfirm);
            } else {
              setMatchStarted(false);
            }
          } else {
            startFreshMatch();
          }
        }}
      />
    </section>
  );
}

