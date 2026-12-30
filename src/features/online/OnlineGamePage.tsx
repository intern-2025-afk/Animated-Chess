import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';

const AfterGameReview = lazy(() => import('../review/AfterGameReview.tsx'));
import { ChessBoard, type PendingPromotion } from '../../components/ChessBoard.tsx';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { GameIcon } from '../../components/GameIcons.tsx';
import { PlayerCard } from '../../components/PlayerCard.tsx';
import { useCaptureSequence } from '../animations/useCaptureSequence.ts';
import { playGameplaySound, playMoveAudio, stopAllAudio } from '../audio/soundEngine.ts';
import { TIME_CONTROLS } from '../chess/clock.ts';
import { ChessGameEngine, PIECE_VALUES } from '../chess/engine.ts';
import type {
  BoardPiece,
  GameSnapshot,
  MoveHistoryEntry,
  PieceColor,
  PromotionPiece,
  TimeControlId,
} from '../chess/types.ts';
import { getOrCreateSessionProfile } from '../profiles/session.ts';
import type { AppSettings } from '../settings/types.ts';
import {
  clearRoomToken,
  loadRoomToken,
  parseRoomInput,
  saveRoomToken,
} from './onlineSession.ts';
import {
  isValidRoomCode,
  type ClientWsMessage,
  type ColorPreference,
  type PublicRoomState,
  type RoomSeat,
  type ServerWsMessage,
} from './protocol.ts';
import { createOnlineRoom, joinOnlineRoom, resolveRoomWsUrl } from './roomClient.ts';

interface OnlineGamePageProps {
  settings: AppSettings;
  initialTimeControl?: TimeControlId;
  initialRoomCode?: string | null;
  onBack: () => void;
}

const TIME_CONTROL_OPTIONS: readonly TimeControlId[] = ['blitz_3_2', 'rapid_10_0', 'untimed'];
const COLOR_CHOICE_OPTIONS: readonly { id: ColorPreference; label: string }[] = [
  { id: 'random', label: 'Random' },
  { id: 'w', label: 'White' },
  { id: 'b', label: 'Black' },
];

type SocketStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'closed';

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

function updateUrlRoomParam(roomCode: string | null): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (roomCode) {
    url.searchParams.set('mode', 'online');
    url.searchParams.set('room', roomCode);
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState(null, '', url);
}

export default function OnlineGamePage({
  settings,
  initialTimeControl = 'blitz_3_2',
  initialRoomCode = null,
  onBack,
}: OnlineGamePageProps) {
  const pageRef = useRef<HTMLElement>(null);
  const [mirrorEngine] = useState(() => new ChessGameEngine(initialTimeControl));
  const [myProfile] = useState(() => getOrCreateSessionProfile());

  // Lobby options
  const [timeControlId, setTimeControlId] = useState<TimeControlId>(initialTimeControl);
  const [colorChoice, setColorChoice] = useState<ColorPreference>('random');
  const [joinInput, setJoinInput] = useState(() => initialRoomCode ?? '');
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'creating' | 'joining' | null>(() =>
    initialRoomCode && isValidRoomCode(parseRoomInput(initialRoomCode)) ? 'joining' : null
  );

  // Active room session
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [mySeat, setMySeat] = useState<RoomSeat | null>(null);
  const [playerToken, setPlayerToken] = useState<string | null>(null);
  const [roomState, setRoomState] = useState<PublicRoomState | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot>(() => mirrorEngine.getSnapshot());
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('idle');
  const [roomNotice, setRoomNotice] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string>('');

  // Board UI state
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);
  const [confirmAction, setConfirmAction] = useState<'leave' | 'exit' | 'resign' | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inspectingEndedBoard, setInspectingEndedBoard] = useState(false);
  const [mobileMovesOpen, setMobileMovesOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  // Clock / deadline rendering state synced to server timestamps
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const mySeatRef = useRef<RoomSeat | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const lastAnimatedPlyRef = useRef<number>(0);
  const lastLowTimeSecRef = useRef<number | null>(null);
  const prevPhaseRef = useRef<PublicRoomState['phase'] | null>(null);
  const intentionalCloseRef = useRef(false);

  const {
    cameraStageRef,
    pixiHostRef,
    activePresentation,
    isPresenting,
    effectiveReducedMotion,
    triggerSyncedPresentation,
    skipPresentation,
    resetPresentation,
  } = useCaptureSequence({
    settings,
    orientation,
    gameId: roomCode ?? 'online-room',
  });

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

  const syncMirrorFromServer = useCallback(
    (nextRoom: PublicRoomState, isInitialOrReconnect: boolean) => {
      setServerClockOffsetMs(nextRoom.serverNow - Date.now());
      mirrorEngine.restore({
        movesSan: nextRoom.movesSan,
        timeControlId: nextRoom.timeControlId,
        clock: nextRoom.clock,
        drawOfferBy: nextRoom.drawOfferBy,
      });
      if (nextRoom.phase === 'playing') {
        mirrorEngine.resume();
      }
      setSnapshot(mirrorEngine.getSnapshot());
      setRoomState(nextRoom);
      setNowTick(Date.now());

      if (isInitialOrReconnect) {
        // Reconnect jumps cleanly straight to final position (never replays old captures).
        lastAnimatedPlyRef.current = nextRoom.movesSan.length;
        resetPresentation(nextRoom.roomCode);
      }

      if (nextRoom.phase === 'playing' && prevPhaseRef.current !== 'playing') {
        playGameplaySound('game_start');
      }
      prevPhaseRef.current = nextRoom.phase;
    },
    [mirrorEngine, resetPresentation]
  );

  const wsHandlersRef = useRef<{
    syncMirror: (nextRoom: PublicRoomState, isInitialOrReconnect: boolean) => void;
    triggerSynced: typeof triggerSyncedPresentation;
  } | null>(null);

  useEffect(() => {
    wsHandlersRef.current = {
      syncMirror: syncMirrorFromServer,
      triggerSynced: triggerSyncedPresentation,
    };
  }, [syncMirrorFromServer, triggerSyncedPresentation]);

  const enterRoomSession = useCallback(
    (opts: {
      code: string;
      seat: RoomSeat;
      color: PieceColor;
      token: string;
      state: PublicRoomState;
    }) => {
      saveRoomToken(opts.code, opts.token);
      updateUrlRoomParam(opts.code);
      setLobbyError(null);
      setRoomNotice(null);
      setSelectedSquare(null);
      setPendingPromotion(null);
      setInspectingEndedBoard(false);
      setRoomCode(opts.code);
      mySeatRef.current = opts.seat;
      setMySeat(opts.seat);
      setPlayerToken(opts.token);
      setOrientation(opts.color);
      syncMirrorFromServer(opts.state, true);
    },
    [syncMirrorFromServer]
  );

  const handleJoinCode = useCallback(
    async (rawInput: string) => {
      const code = parseRoomInput(rawInput);
      if (!isValidRoomCode(code)) {
        setLobbyError('Enter a valid 8–12 character room code or invite link.');
        return;
      }
      setBusyAction('joining');
      setLobbyError(null);
      const savedToken = loadRoomToken(code);
      const res = await joinOnlineRoom(code, {
        profile: myProfile,
        ...(savedToken ? { token: savedToken } : {}),
      });
      setBusyAction(null);
      if (!res.ok) {
        setLobbyError(res.error.message);
        return;
      }
      enterRoomSession({
        code: res.data.roomCode,
        seat: res.data.seat,
        color: res.data.color,
        token: res.data.token,
        state: res.data.state,
      });
    },
    [enterRoomSession, myProfile]
  );

  const handleCreateRoom = async () => {
    setBusyAction('creating');
    setLobbyError(null);
    const res = await createOnlineRoom({
      timeControlId,
      colorChoice,
      profile: myProfile,
    });
    setBusyAction(null);
    if (!res.ok) {
      setLobbyError(res.error.message);
      return;
    }
    enterRoomSession({
      code: res.data.roomCode,
      seat: res.data.seat,
      color: res.data.color,
      token: res.data.token,
      state: res.data.state,
    });
  };

  // Auto-join once when landing on an invite link (?room=CODE), safe across React StrictMode remounts.
  const autoJoinInFlightRef = useRef<{
    code: string;
    promise: ReturnType<typeof joinOnlineRoom>;
  } | null>(null);
  useEffect(() => {
    if (!initialRoomCode || roomCode) return;
    const parsed = parseRoomInput(initialRoomCode);
    if (!isValidRoomCode(parsed)) return;

    if (autoJoinInFlightRef.current?.code !== parsed) {
      const savedToken = loadRoomToken(parsed);
      autoJoinInFlightRef.current = {
        code: parsed,
        promise: joinOnlineRoom(parsed, {
          profile: myProfile,
          ...(savedToken ? { token: savedToken } : {}),
        }),
      };
    }

    let cancelled = false;
    void autoJoinInFlightRef.current.promise.then((res) => {
      if (cancelled) return;
      setBusyAction(null);
      if (!res.ok) {
        setLobbyError(res.error.message);
        return;
      }
      enterRoomSession({
        code: res.data.roomCode,
        seat: res.data.seat,
        color: res.data.color,
        token: res.data.token,
        state: res.data.state,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [enterRoomSession, initialRoomCode, myProfile, roomCode]);

  // WebSocket connection with automatic reconnect across refresh & worker restarts
  useEffect(() => {
    if (!roomCode || !playerToken) return;

    intentionalCloseRef.current = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (intentionalCloseRef.current) return;
      setSocketStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      const ws = new WebSocket(resolveRoomWsUrl(roomCode));
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        attempt = 0;
        const authMsg: ClientWsMessage = { type: 'auth', token: playerToken };
        ws.send(JSON.stringify(authMsg));

        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' } satisfies ClientWsMessage));
          }
        }, 20_000);
      });

      ws.addEventListener('message', (evt) => {
        if (typeof evt.data !== 'string') return;
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(evt.data) as ServerWsMessage;
        } catch {
          return;
        }

        if (msg.type === 'pong') {
          setServerClockOffsetMs(msg.serverNow - Date.now());
          return;
        }

        if (msg.type === 'error') {
          setRoomNotice(msg.message);
          if (msg.code === 'room_expired' || msg.code === 'unauthorized') {
            intentionalCloseRef.current = true;
            setSocketStatus('closed');
            clearRoomToken(roomCode);
          }
          return;
        }

        if (msg.type === 'snapshot') {
          setSocketStatus('connected');
          setRoomNotice(null);
          mySeatRef.current = msg.seat;
          setMySeat(msg.seat);
          const seatColor =
            msg.seat === 'host'
              ? msg.state.players.host.color
              : msg.state.players.guest?.color ?? 'b';
          if (lastAnimatedPlyRef.current === 0) {
            setOrientation(seatColor);
          }
          wsHandlersRef.current?.syncMirror(msg.state, true);
          return;
        }

        if (msg.type === 'state') {
          setSocketStatus('connected');
          setRoomNotice(null);

          if (msg.reason === 'rematch') {
            const seatInfo =
              mySeatRef.current === 'host' ? msg.state.players.host : msg.state.players.guest;
            if (seatInfo) setOrientation(seatInfo.color);
            lastLowTimeSecRef.current = null;
            setInspectingEndedBoard(false);
            wsHandlersRef.current?.syncMirror(msg.state, true);
            return;
          }

          wsHandlersRef.current?.syncMirror(msg.state, false);

          const pres = msg.state.lastPresentation;
          if (
            (msg.reason === 'move' || msg.reason === 'ended') &&
            msg.state.movesSan.length > lastAnimatedPlyRef.current
          ) {
            lastAnimatedPlyRef.current = msg.state.movesSan.length;
            if (pres) {
              const fullStarted = wsHandlersRef.current?.triggerSynced(pres) ?? false;
              playMoveAudio(
                pres.event,
                audioCfgRef.current.orientation,
                fullStarted && audioCfgRef.current.fullAudioActive
              );
            } else {
              const lastMove = msg.state.history.at(-1);
              if (lastMove) {
                playGameplaySound(mirrorEngine.getSnapshot().isCheck ? 'check' : 'move', {
                  square: lastMove.to,
                  orientation: audioCfgRef.current.orientation,
                });
              }
            }
            if (msg.state.result && !pres?.event.isCheckmate) {
              playGameplaySound('game_end');
            }
          } else if (msg.reason === 'ended' && msg.state.result) {
            playGameplaySound('game_end');
          }
        }
      });

      ws.addEventListener('close', (evt) => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (wsRef.current === ws) wsRef.current = null;
        if (intentionalCloseRef.current) return;

        if (evt.code === 4001 || evt.code === 4003 || evt.code === 4004) {
          setSocketStatus('closed');
          if (evt.code === 4004) {
            clearRoomToken(roomCode);
            setRoomNotice('Room expired or was removed.');
          }
          return;
        }

        attempt += 1;
        setSocketStatus('reconnecting');
        const delayMs = Math.min(2000, 350 * Math.pow(1.6, attempt - 1));
        reconnectTimer = window.setTimeout(connect, delayMs);
      });
    };

    connect();

    return () => {
      intentionalCloseRef.current = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      const active = wsRef.current;
      wsRef.current = null;
      if (active && active.readyState <= WebSocket.OPEN) {
        active.close(1000, 'Client left room view');
      }
      stopAllAudio();
    };
  }, [mirrorEngine, playerToken, roomCode]);

  const sendWs = useCallback((msg: ClientWsMessage): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      setRoomNotice('Connection lost — waiting to reconnect before sending.');
      return false;
    }
    ws.send(JSON.stringify(msg));
    return true;
  }, []);

  // Local smooth clock ticker & low-time tick while game active and outside capture hold
  useEffect(() => {
    if (!roomState || (roomState.phase !== 'playing' && roomState.phase !== 'waiting')) {
      return;
    }
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 100);
    return () => window.clearInterval(id);
  }, [roomState]);

  const estServerNow = nowTick + serverClockOffsetMs;
  const captureHoldRemainingMs = roomState
    ? Math.max(0, roomState.captureHoldUntil - estServerNow)
    : 0;

  const displayedClock = useMemo(() => {
    if (!roomState) return snapshot.clock;
    const base = roomState.clock;
    if (
      roomState.phase !== 'playing' ||
      !base.running ||
      !base.activeColor ||
      base.wMs === null ||
      base.bMs === null ||
      roomState.turnStartedAt === null
    ) {
      return base;
    }
    const effectiveStart = Math.max(roomState.turnStartedAt, roomState.captureHoldUntil);
    const elapsed = Math.max(0, estServerNow - effectiveStart);
    return {
      ...base,
      wMs: base.activeColor === 'w' ? Math.max(0, base.wMs - elapsed) : base.wMs,
      bMs: base.activeColor === 'b' ? Math.max(0, base.bMs - elapsed) : base.bMs,
    };
  }, [estServerNow, roomState, snapshot.clock]);

  const mySeatInfo =
    roomState && mySeat
      ? mySeat === 'host'
        ? roomState.players.host
        : roomState.players.guest
      : null;
  const opponentSeatInfo =
    roomState && mySeat
      ? mySeat === 'host'
        ? roomState.players.guest
        : roomState.players.host
      : null;
  const myColor: PieceColor = mySeatInfo?.color ?? 'w';

  useEffect(() => {
    if (!roomState || roomState.phase !== 'playing' || !displayedClock.running) {
      lastLowTimeSecRef.current = null;
      return;
    }
    const myMs = myColor === 'w' ? displayedClock.wMs : displayedClock.bMs;
    if (
      displayedClock.activeColor === myColor &&
      myMs !== null &&
      myMs > 0 &&
      myMs <= 10_000
    ) {
      const sec = Math.ceil(myMs / 1000);
      if (lastLowTimeSecRef.current !== sec) {
        lastLowTimeSecRef.current = sec;
        playGameplaySound('low_time');
      }
    } else {
      lastLowTimeSecRef.current = null;
    }
  }, [displayedClock.activeColor, displayedClock.bMs, displayedClock.running, displayedClock.wMs, myColor, roomState]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const legalDestinations = useMemo(() => {
    if (
      !selectedSquare ||
      !roomState ||
      roomState.phase !== 'playing' ||
      roomState.turn !== myColor ||
      isPresenting
    ) {
      return [];
    }
    return snapshot.legalMovesBySquare[selectedSquare] ?? [];
  }, [isPresenting, myColor, roomState, selectedSquare, snapshot.legalMovesBySquare]);

  const submitMove = useCallback(
    (from: Square, to: Square, promotion?: PromotionPiece) => {
      if (!roomState || roomState.phase !== 'playing' || roomState.turn !== myColor) return;
      setSelectedSquare(null);
      setPendingPromotion(null);
      sendWs({
        type: 'move',
        from,
        to,
        ...(promotion ? { promotion } : {}),
        expectedPly: roomState.movesSan.length,
      });
    },
    [myColor, roomState, sendWs]
  );

  const handleAttemptMove = useCallback(
    (from: Square, to: Square) => {
      if (
        !roomState ||
        roomState.phase !== 'playing' ||
        roomState.turn !== myColor ||
        isPresenting
      ) {
        return;
      }
      const legal = mirrorEngine.getLegalDestinations(from);
      if (!legal.includes(to)) {
        setSelectedSquare(null);
        return;
      }
      if (mirrorEngine.isPromotionMove(from, to)) {
        setPendingPromotion({ from, to, color: myColor });
        return;
      }
      submitMove(from, to);
    },
    [isPresenting, mirrorEngine, myColor, roomState, submitMove]
  );

  const handleSelectSquare = useCallback(
    (square: Square) => {
      if (
        !roomState ||
        roomState.phase !== 'playing' ||
        roomState.turn !== myColor ||
        pendingPromotion ||
        isPresenting
      ) {
        return;
      }

      if (selectedSquare && selectedSquare !== square && legalDestinations.includes(square)) {
        handleAttemptMove(selectedSquare, square);
        return;
      }

      const fileIdx = 'abcdefgh'.indexOf(square[0]);
      const rankIdx = '87654321'.indexOf(square[1]);
      const piece = snapshot.board[rankIdx]?.[fileIdx] ?? null;

      if (piece && piece.color === myColor) {
        setSelectedSquare((prev) => (prev === square ? null : square));
      } else {
        setSelectedSquare(null);
      }
    },
    [
      handleAttemptMove,
      isPresenting,
      legalDestinations,
      myColor,
      pendingPromotion,
      roomState,
      selectedSquare,
      snapshot.board,
    ]
  );

  const leaveRoomToLobby = useCallback(() => {
    stopAllAudio();
    resetPresentation();
    if (roomCode) clearRoomToken(roomCode);
    intentionalCloseRef.current = true;
    wsRef.current?.close(1000, 'Left room');
    wsRef.current = null;
    setRoomCode(null);
    setPlayerToken(null);
    setRoomState(null);
    setMySeat(null);
    setRoomNotice(null);
    setConfirmAction(null);
    updateUrlRoomParam(null);
  }, [resetPresentation, roomCode]);

  const leaveToHome = useCallback(() => {
    leaveRoomToLobby();
    onBack();
  }, [leaveRoomToLobby, onBack]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyFeedback(`${label} copied.`);
    } catch {
      setCopyFeedback(`Copy ${label.toLowerCase()} manually.`);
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
      // Ignore policy rejection
    }
  };

  // --- Lobby View ---
  if (!roomCode || !roomState || !mySeatInfo) {
    return (
      <section className="online-lobby-page" aria-labelledby="online-lobby-title">
        <div className="game-topbar">
          <div className="game-heading-group">
            <button
              type="button"
              className="btn-secondary btn-sm btn-with-icon"
              onClick={() => {
                stopAllAudio();
                updateUrlRoomParam(null);
                onBack();
              }}
            >
              <GameIcon name="back" />
              <span>Back</span>
            </button>
            <div>
              <h1 id="online-lobby-title" className="game-title">
                Play a friend online
              </h1>
              <p className="game-status-line">
                Create a private invite link or join an opponent. No accounts required.
              </p>
            </div>
          </div>
        </div>

        {isOffline && (
          <div className="offline-notice" role="status" aria-live="polite" data-testid="online-offline-banner">
            <span className="offline-dot" aria-hidden="true" />
            <span>
              You are offline. Play a bot and Two players remain available without a connection.
            </span>
          </div>
        )}

        {lobbyError && (
          <div className="engine-error-banner" role="alert" data-testid="online-lobby-error">
            <span>{lobbyError}</span>
          </div>
        )}

        <div className="online-lobby-grid">
          <section className="online-card" aria-labelledby="create-room-heading">
            <h2 id="create-room-heading" className="online-card-title">
              Create room
            </h2>
            <p className="online-card-desc">
              Generates a private room code and invite link.
            </p>

            <div className="online-option-group">
              <span className="online-option-label" id="online-tc-label">
                Time Control
              </span>
              <div className="time-control-group" role="group" aria-labelledby="online-tc-label">
                {TIME_CONTROL_OPTIONS.map((tcId) => (
                  <button
                    key={tcId}
                    type="button"
                    className={`tc-btn ${timeControlId === tcId ? 'is-active' : ''}`}
                    aria-pressed={timeControlId === tcId}
                    onClick={() => setTimeControlId(tcId)}
                  >
                    {TIME_CONTROLS[tcId].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="online-option-group">
              <span className="online-option-label" id="online-color-label">
                Your Colour
              </span>
              <div
                className="time-control-group"
                role="group"
                aria-labelledby="online-color-label"
              >
                {COLOR_CHOICE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`tc-btn ${colorChoice === opt.id ? 'is-active' : ''}`}
                    aria-pressed={colorChoice === opt.id}
                    onClick={() => setColorChoice(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              className="back-btn"
              disabled={busyAction !== null || isOffline}
              onClick={() => void handleCreateRoom()}
              data-testid="create-room-btn"
            >
              {busyAction === 'creating' ? 'Creating Room…' : 'Create Room'}
            </button>
          </section>

          <section className="online-card" aria-labelledby="join-room-heading">
            <h2 id="join-room-heading" className="online-card-title">
              Join by code or link
            </h2>
            <p className="online-card-desc">
              Paste your friend&rsquo;s invite URL or enter their room code. Reconnects seamlessly if
              you already hold a seat token.
            </p>

            <form
              className="online-join-form"
              onSubmit={(e) => {
                e.preventDefault();
                void handleJoinCode(joinInput);
              }}
            >
              <label htmlFor="join-room-input" className="online-option-label">
                Room Code or Link
              </label>
              <input
                id="join-room-input"
                name="roomCode"
                type="text"
                autoComplete="off"
                spellCheck={false}
                placeholder="e.g. K7M9P2X4R8…"
                value={joinInput}
                onChange={(e) => setJoinInput(e.target.value)}
                className="online-text-input"
                data-testid="join-room-input"
              />
              <button
                type="submit"
                className="back-btn"
                disabled={busyAction !== null || isOffline}
                data-testid="join-room-btn"
              >
                {busyAction === 'joining' ? 'Joining Room…' : 'Join Room'}
              </button>
            </form>
          </section>
        </div>
      </section>
    );
  }

  // --- Seated Room / Match View ---
  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?mode=online&room=${roomState.roomCode}`
      : `/?mode=online&room=${roomState.roomCode}`;

  const materialLead = computeMaterialLead(snapshot.board);
  const historyRows = groupHistoryRows(snapshot.history);
  const whiteSeat =
    roomState.players.host.color === 'w' ? roomState.players.host : roomState.players.guest;
  const blackSeat =
    roomState.players.host.color === 'b' ? roomState.players.host : roomState.players.guest;
  const topColor: PieceColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor: PieceColor = orientation;
  const topSeat = topColor === 'w' ? whiteSeat : blackSeat;
  const bottomSeat = bottomColor === 'w' ? whiteSeat : blackSeat;

  const opponentReconnectSec =
    opponentSeatInfo && !opponentSeatInfo.connected && opponentSeatInfo.reconnectDeadlineAt
      ? Math.max(0, Math.ceil((opponentSeatInfo.reconnectDeadlineAt - estServerNow) / 1000))
      : null;

  const lobbyExpiresSec =
    roomState.phase === 'waiting' && roomState.expiresAt
      ? Math.max(0, Math.ceil((roomState.expiresAt - estServerNow) / 1000))
      : null;

  const isBoardLocked =
    roomState.phase !== 'playing' ||
    roomState.turn !== myColor ||
    isPresenting ||
    socketStatus === 'closed';

  const placeholderWaitingProfile = {
    id: 'waiting',
    name: 'Waiting for opponent…',
    avatarUrl: mySeatInfo.profile.avatarUrl,
    elo: 1200,
  };

  return (
    <section ref={pageRef} className="game-page" aria-labelledby="online-game-title">
      {roomNotice && (
        <div className="offline-notice" role="status" aria-live="polite" data-testid="online-notice">
          <span className="offline-dot" aria-hidden="true" />
          <span>{roomNotice}</span>
        </div>
      )}

      <div className="game-topbar">
        <div className="game-heading-group">
          <button
            type="button"
            className="btn-secondary btn-sm btn-with-icon"
            onClick={() => {
              if (roomState.phase === 'playing') setConfirmAction('exit');
              else leaveToHome();
            }}
          >
            <GameIcon name="back" />
            <span>Back</span>
          </button>
          <div>
            <h1 id="online-game-title" className="game-title">
              Room <span className="room-code-inline">{roomState.roomCode}</span>
            </h1>
            <p className="game-status-line" aria-live="polite" data-testid="online-status-line">
              {roomState.phase === 'waiting'
                ? `Waiting for second player (${lobbyExpiresSec ?? 300}s left)`
                : roomState.phase === 'ended' && roomState.result
                  ? `${roomState.result.title}. ${roomState.result.detail}`
                  : captureHoldRemainingMs > 100
                    ? `${roomState.turn === myColor ? 'Your turn' : "Opponent's turn"}`
                    : `${roomState.turn === myColor ? 'Your turn' : "Opponent's turn"} (${
                        roomState.turn === 'w' ? 'White' : 'Black'
                      })${snapshot.isCheck ? ' — Check' : ''}`}
            </p>
          </div>
        </div>

        <div className="online-status-group">
          <span
            className={`conn-status ${socketStatus === 'connected' ? 'is-online' : 'is-warn'}`}
            data-testid="self-conn-status"
          >
            You:{' '}
            {socketStatus === 'connected'
              ? 'Connected'
              : socketStatus === 'reconnecting'
                ? 'Reconnecting…'
                : socketStatus === 'closed'
                  ? 'Disconnected'
                  : 'Connecting…'}
          </span>

          {roomState.players.guest ? (
            <span
              className={`conn-status ${opponentSeatInfo?.connected ? 'is-online' : 'is-warn'}`}
              data-testid="opponent-conn-status"
            >
              Opponent:{' '}
              {opponentSeatInfo?.connected
                ? 'Connected'
                : opponentReconnectSec !== null
                  ? `Offline (${opponentReconnectSec}s)`
                  : 'Disconnected'}
            </span>
          ) : (
            <span className="conn-status">Opponent: Waiting</span>
          )}
        </div>
      </div>

      {roomState.phase === 'waiting' && (
        <div className="invite-banner" role="region" aria-label="Room invite details">
          <div className="invite-meta">
            <span className="invite-label">Share Code or Link</span>
            <strong className="invite-code" data-testid="room-code-display">
              {roomState.roomCode}
            </strong>
            <span className="invite-url" data-testid="room-invite-link">
              {inviteUrl}
            </span>
          </div>
          <div className="invite-actions">
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => void copyText(roomState.roomCode, 'Code')}
            >
              Copy Code
            </button>
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => void copyText(inviteUrl, 'Invite link')}
            >
              Copy Invite Link
            </button>
            {copyFeedback && (
              <span className="copy-feedback" aria-live="polite">
                {copyFeedback}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="game-layout">
        <div className="board-column">
          <PlayerCard
            profile={topSeat?.profile ?? placeholderWaitingProfile}
            color={topColor}
            boardTheme={settings.boardTheme}
            isTurn={roomState.phase === 'playing' && roomState.turn === topColor}
            isCheck={
              roomState.phase === 'playing' && snapshot.isCheck && roomState.turn === topColor
            }
            gameResult={
              roomState.result
                ? {
                    winner: roomState.result.winner,
                    reason:
                      roomState.result.reason === 'disconnect_forfeit' ||
                      roomState.result.reason === 'abandoned'
                        ? 'resignation'
                        : roomState.result.reason,
                    title: roomState.result.title,
                    detail: roomState.result.detail,
                  }
                : null
            }
            clockMs={topColor === 'w' ? displayedClock.wMs : displayedClock.bMs}
            clockRunning={
              roomState.phase === 'playing' &&
              displayedClock.running &&
              displayedClock.activeColor === topColor &&
              captureHoldRemainingMs <= 0
            }
            capturedPieces={topColor === 'w' ? snapshot.capturedByWhite : snapshot.capturedByBlack}
            materialLead={topColor === 'w' ? materialLead.w : materialLead.b}
          />

          <div className="board-stage-wrap">
            <ChessBoard
              board={snapshot.board}
              boardTheme={settings.boardTheme}
              turn={roomState.turn}
              orientation={orientation}
              disabled={isBoardLocked}
              selectedSquare={selectedSquare}
              legalDestinations={legalDestinations}
              lastMove={roomState.lastMove}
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
                submitMove(pendingPromotion.from, pendingPromotion.to, piece);
              }}
              onCancelPromotion={() => {
                setPendingPromotion(null);
                setSelectedSquare(null);
              }}
            />

            {!isPresenting && roomState.phase === 'ended' && roomState.result && (
              inspectingEndedBoard ? (
                <div
                  className="board-overlay"
                  role="dialog"
                  aria-modal="false"
                  aria-labelledby="online-gameover-title"
                >
                  <div className="overlay-card" data-testid="online-gameover-card">
                    <span className="overlay-kicker">Match ended</span>
                    <h2 id="online-gameover-title" className="overlay-title">
                      {roomState.result.title}
                    </h2>
                    <p className="overlay-desc">{roomState.result.detail}</p>
                    <div className="overlay-actions">
                      <button
                        type="button"
                        className="back-btn"
                        onClick={() => setInspectingEndedBoard(false)}
                      >
                        Review &amp; PGN
                      </button>
                      {roomState.players.guest && socketStatus === 'connected' && (
                        <button
                          type="button"
                          className="btn-secondary"
                          disabled={mySeatInfo.rematchRequested}
                          onClick={() => sendWs({ type: 'rematch_request' })}
                          data-testid="online-rematch-btn"
                        >
                          {mySeatInfo.rematchRequested
                            ? 'Rematch Requested…'
                            : opponentSeatInfo?.rematchRequested
                              ? 'Accept Rematch'
                              : 'Request Rematch'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => leaveToHome()}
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
                    movesSan={roomState.movesSan}
                    result={roomState.result}
                    whiteProfile={whiteSeat?.profile ?? placeholderWaitingProfile}
                    blackProfile={blackSeat?.profile ?? placeholderWaitingProfile}
                    timeControl={TIME_CONTROLS[roomState.timeControlId]}
                    modeLabel="Online Room"
                    defaultOrientation={orientation}
                    settings={settings}
                    rematchLabel={
                      mySeatInfo.rematchRequested
                        ? 'Rematch Requested…'
                        : opponentSeatInfo?.rematchRequested
                          ? 'Accept Rematch'
                          : 'Request Rematch'
                    }
                    rematchDisabled={
                      !roomState.players.guest ||
                      socketStatus !== 'connected' ||
                      mySeatInfo.rematchRequested
                    }
                    onRematch={
                      roomState.players.guest && socketStatus === 'connected'
                        ? () => sendWs({ type: 'rematch_request' })
                        : undefined
                    }
                    onHome={() => leaveToHome()}
                    onBackToBoard={() => setInspectingEndedBoard(true)}
                  />
                </Suspense>
              )
            )}
          </div>

          <PlayerCard
            profile={bottomSeat?.profile ?? placeholderWaitingProfile}
            color={bottomColor}
            boardTheme={settings.boardTheme}
            isTurn={roomState.phase === 'playing' && roomState.turn === bottomColor}
            isCheck={
              roomState.phase === 'playing' && snapshot.isCheck && roomState.turn === bottomColor
            }
            gameResult={
              roomState.result
                ? {
                    winner: roomState.result.winner,
                    reason:
                      roomState.result.reason === 'disconnect_forfeit' ||
                      roomState.result.reason === 'abandoned'
                        ? 'resignation'
                        : roomState.result.reason,
                    title: roomState.result.title,
                    detail: roomState.result.detail,
                  }
                : null
            }
            clockMs={bottomColor === 'w' ? displayedClock.wMs : displayedClock.bMs}
            clockRunning={
              roomState.phase === 'playing' &&
              displayedClock.running &&
              displayedClock.activeColor === bottomColor &&
              captureHoldRemainingMs <= 0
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
            <span className="panel-header-meta">
              {TIME_CONTROLS[roomState.timeControlId].label} · {myColor === 'w' ? 'White' : 'Black'}
            </span>
          </div>

          {roomState.drawOfferBy &&
            roomState.drawOfferBy !== myColor &&
            roomState.phase === 'playing' && (
              <div className="draw-banner" role="region" aria-live="polite" aria-label="Draw offer">
                <p className="draw-banner-text">
                  {opponentSeatInfo?.profile.name ?? 'Opponent'} offered a draw.
                </p>
                <div className="draw-banner-actions">
                  <button
                    type="button"
                    className="btn-primary-green btn-sm"
                    onClick={() => sendWs({ type: 'draw_respond', accept: true })}
                    data-testid="accept-draw-btn"
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => sendWs({ type: 'draw_respond', accept: false })}
                  >
                    Decline
                  </button>
                </div>
              </div>
            )}

          <div className="panel-scroll-area">
            {historyRows.length === 0 ? (
              <p className="history-empty">
                {roomState.phase === 'waiting'
                  ? 'Waiting for opponent to join…'
                  : 'White opens the game.'}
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
                onClick={() => setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))}
              >
                <GameIcon name="flip" />
                <span>Flip</span>
              </button>

              {roomState.phase === 'playing' && (
                <button
                  type="button"
                  className="btn-secondary btn-sm btn-with-icon"
                  disabled={roomState.drawOfferBy === myColor}
                  onClick={() => sendWs({ type: 'draw_offer' })}
                  data-testid="offer-draw-btn"
                >
                  <GameIcon name="draw" />
                  <span>{roomState.drawOfferBy === myColor ? 'Offered' : 'Draw'}</span>
                </button>
              )}

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={toggleFullscreen}
              >
                <GameIcon name="fullscreen" />
                <span>{isFullscreen ? 'Exit full' : 'Full screen'}</span>
              </button>

              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  if (roomState.phase === 'playing') setConfirmAction('leave');
                  else leaveRoomToLobby();
                }}
              >
                <GameIcon name="back" />
                <span>Leave room</span>
              </button>
            </div>

            {roomState.phase === 'playing' && (
              <div className="resign-row">
                <button
                  type="button"
                  className="btn-resign-outline btn-sm btn-with-icon"
                  onClick={() => setConfirmAction('resign')}
                  data-testid="online-resign-btn"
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
          onClick={() => setOrientation((prev) => (prev === 'w' ? 'b' : 'w'))}
        >
          <GameIcon name="flip" />
          <span>Flip</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn"
          disabled={roomState.phase !== 'playing' || roomState.drawOfferBy === myColor}
          onClick={() => sendWs({ type: 'draw_offer' })}
        >
          <GameIcon name="draw" />
          <span>Draw</span>
        </button>
        <button
          type="button"
          className="mobile-bar-btn is-resign-btn"
          disabled={roomState.phase !== 'playing'}
          onClick={() => setConfirmAction('resign')}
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
                  void toggleFullscreen();
                }}
              >
                <GameIcon name="fullscreen" />
                <span>{isFullscreen ? 'Exit full screen' : 'Full screen'}</span>
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm btn-with-icon"
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (roomState.phase === 'playing') setConfirmAction('leave');
                  else leaveRoomToLobby();
                }}
              >
                <GameIcon name="back" />
                <span>Leave room</span>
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
        open={confirmAction !== null}
        confirmDanger={confirmAction === 'resign'}
        title={confirmAction === 'resign' ? 'Resign this match?' : 'Leave active match?'}
        message={
          confirmAction === 'resign'
            ? 'Your opponent will win the match.'
            : 'You have 60 seconds to reconnect before forfeiting.'
        }
        confirmLabel={
          confirmAction === 'resign'
            ? 'Resign'
            : confirmAction === 'exit'
              ? 'Back to home'
              : 'Leave room'
        }
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (confirmAction === 'resign') {
            setConfirmAction(null);
            sendWs({ type: 'resign' });
          } else if (confirmAction === 'exit') {
            leaveToHome();
          } else {
            leaveRoomToLobby();
          }
        }}
      />
    </section>
  );
}
