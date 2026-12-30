import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Square } from 'chess.js';
import { requestStopAllSounds } from '../audio/audioStopBus.ts';
import type { MoveMadeEvent, PieceColor, PieceType } from '../chess/types.ts';
import type { OnlinePresentationSync } from '../online/protocol.ts';
import {
  prefersSystemReducedMotion,
  resolveEffectiveReducedMotion,
} from '../settings/storage.ts';
import type { AppSettings, DetailLevelSetting } from '../settings/types.ts';
import {
  computeBoundedCameraTarget,
  getSequenceTiming,
  interpolateCamera,
} from './camera.ts';
import {
  CapturePresentationPlanner,
  getAnimationById,
  getAnimationsForPiece,
} from './catalog.ts';
import { getMaxAutoDetailLevel, runOneSecondFrameBenchmark } from './detailBenchmark.ts';
import {
  recordCaptureDiagnostic,
  type CaptureDiagnosticEntry,
  type CapturePathDecision,
} from './diagnostics.ts';
import { LazyPixiStage } from './pixiStage.ts';
import { isAnimationImplemented } from './registry.ts';
import type { SheetFootprintInfo } from './spriteSheets.ts';
import type {
  AnimationId,
  AnimationPhaseName,
  AnimationQuality,
  PresentationRequest,
  SequenceTiming,
} from './types.ts';

export interface ActivePresentationView {
  id: string;
  animationName: string;
  isCheckmate: boolean;
  consecutiveCaptures: number;
  mode: SequenceTiming['mode'];
  hiddenSquares: readonly Square[];
  victimGhost: { square: Square; type: PieceType; color: PieceColor } | null;
  reducedFadeSquare: Square | null;
  bannerText: string | null;
  bannerAlpha: number;
}

export interface LiveAnimationState {
  id: string;
  phase: AnimationPhaseName;
  animElapsedMs: number;
  totalElapsedMs: number;
  quality: AnimationQuality;
  zoom: number;
}

export function useCaptureSequence(options: {
  settings: AppSettings;
  orientation: PieceColor;
  gameId?: string;
  forceFullMotion?: boolean;
  detailOverride?: DetailLevelSetting;
  disabledIds?: ReadonlySet<AnimationId>;
}) {
  const {
    settings,
    orientation,
    gameId = 'local-game',
    forceFullMotion = false,
    detailOverride,
    disabledIds,
  } = options;
  const effectiveMotionMode = forceFullMotion ? 'full' : settings.motionMode;
  const effectiveReducedMotion = resolveEffectiveReducedMotion(effectiveMotionMode);
  const configuredDetail: DetailLevelSetting = detailOverride ?? settings.detailLevel ?? 'auto';
  const boardTheme = settings.boardTheme ?? 'classic';
  const speedMultiplier = settings.animationSpeed === 'quick' ? 1.5 : 1.0;
  const effectiveDisabledIds = useMemo(
    () =>
      disabledIds ??
      (settings.disabledAnimations?.length ? new Set(settings.disabledAnimations) : undefined),
    [disabledIds, settings.disabledAnimations]
  );

  const [benchmarkedQuality, setBenchmarkedQuality] = useState<AnimationQuality>(() =>
    getMaxAutoDetailLevel()
  );
  const [benchmarkFps, setBenchmarkFps] = useState<number | null>(null);
  const [autoDowngradedQuality, setAutoDowngradedQuality] = useState<AnimationQuality | null>(null);

  const activeAutoQuality: AnimationQuality = autoDowngradedQuality ?? benchmarkedQuality;
  const resolvedQuality: AnimationQuality =
    configuredDetail === 'auto' ? activeAutoQuality : configuredDetail;
  const nextCaptureDowngradeRef = useRef<AnimationQuality | null>(null);

  const [planner] = useState(() => new CapturePresentationPlanner(gameId));
  const pixiStageRef = useRef<LazyPixiStage | null>(null);

  const cameraStageRef = useRef<HTMLDivElement | null>(null);
  const pixiHostNodeRef = useRef<HTMLDivElement | null>(null);
  const [pixiHostMounted, setPixiHostMounted] = useState<HTMLDivElement | null>(null);
  const pixiHostRef = useCallback((node: HTMLDivElement | null) => {
    pixiHostNodeRef.current = node;
    setPixiHostMounted(node);
  }, []);
  const rafRef = useRef<number | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const activeRequestRef = useRef<PresentationRequest | null>(null);
  const orientationRef = useRef<PieceColor>(orientation);
  const [lastDiagnostic, setLastDiagnostic] = useState<CaptureDiagnosticEntry | null>(null);

  useEffect(() => {
    orientationRef.current = orientation;
  }, [orientation]);

  useEffect(() => {
    planner.setGameId(gameId);
  }, [gameId, planner]);

  // 1-second startup frame test when entering game with Auto detail level
  useEffect(() => {
    if (configuredDetail !== 'auto' || !settings.animationsEnabled || effectiveReducedMotion) {
      return;
    }
    const ctrl = new AbortController();
    void runOneSecondFrameBenchmark(ctrl.signal).then(({ avgFps, quality }) => {
      if (ctrl.signal.aborted) return;
      setBenchmarkFps(avgFps);
      setBenchmarkedQuality(quality);
    });
    return () => ctrl.abort();
  }, [configuredDetail, effectiveReducedMotion, settings.animationsEnabled]);

  const [activeView, setActiveView] = useState<ActivePresentationView | null>(null);
  const [liveState, setLiveState] = useState<LiveAnimationState | null>(null);

  const clearCameraTransform = useCallback(() => {
    const el = cameraStageRef.current;
    if (el) {
      el.style.transformOrigin = '0 0';
      el.style.transform = '';
    }
  }, []);

  const stopSequence = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    activeRunIdRef.current = null;
    activeRequestRef.current = null;
    pixiStageRef.current?.finishActiveEffect();
    clearCameraTransform();
    setActiveView(null);
    setLiveState(null);
    if (typeof window !== 'undefined') {
      (window as unknown as { __CHESS_ANIM_STATE__?: LiveAnimationState | null }).__CHESS_ANIM_STATE__ =
        null;
    }
  }, [clearCameraTransform]);

  const logDiag = useCallback(
    (
      path: CapturePathDecision,
      req: PresentationRequest,
      pixiReady: boolean,
      error?: string | null
    ) => {
      const entry = recordCaptureDiagnostic({
        path,
        animationId: req.animation.id,
        motionMode: effectiveMotionMode,
        prefersReducedMotion: prefersSystemReducedMotion(),
        animationsEnabled: settings.animationsEnabled,
        pixiReady,
        error: error ?? undefined,
      });
      setLastDiagnostic(entry);
    },
    [effectiveMotionMode, settings.animationsEnabled]
  );

  const skipPresentation = useCallback(() => {
    const req = activeRequestRef.current;
    if (req) {
      const pixiReady = pixiStageRef.current?.isReady(pixiHostNodeRef.current) ?? false;
      logDiag('skipped', req, pixiReady);
    }
    requestStopAllSounds();
    stopSequence();
  }, [logDiag, stopSequence]);

  useEffect(() => {
    const stage = new LazyPixiStage();
    pixiStageRef.current = stage;

    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && activeRunIdRef.current !== null) {
        stopSequence();
      }
    };
    const onResize = () => {
      stage.resize();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      requestStopAllSounds();
      stopSequence();
      stage.destroy();
      if (pixiStageRef.current === stage) {
        pixiStageRef.current = null;
      }
    };
  }, [stopSequence]);

  useEffect(() => {
    if (!pixiHostMounted || !settings.animationsEnabled || effectiveReducedMotion) return;

    const startPreload = () => {
      pixiStageRef.current?.preload(pixiHostMounted, resolvedQuality, boardTheme);
    };

    if (typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(startPreload, { timeout: 600 });
      return () => window.cancelIdleCallback(idleId);
    }
    const timerId = window.setTimeout(startPreload, 80);
    return () => window.clearTimeout(timerId);
  }, [
    pixiHostMounted,
    settings.animationsEnabled,
    effectiveReducedMotion,
    resolvedQuality,
    boardTheme,
  ]);

  const runRequest = useCallback(
    async (
      req: PresentationRequest,
      runOpts?: {
        allowWaitForInit?: boolean;
        hiddenSquares?: readonly Square[];
        quality?: AnimationQuality;
      }
    ): Promise<boolean> => {
      const implemented = isAnimationImplemented(req.animation.id);
      const timing = getSequenceTiming({
        animationsEnabled: settings.animationsEnabled,
        reducedMotion: effectiveReducedMotion || !implemented,
        isCheckmate: req.isCheckmate,
        fadeOnlyFallback: req.fadeOnlyFallback,
      });

      if (timing.mode === 'instant') {
        logDiag('disabled', req, pixiStageRef.current?.isReady(pixiHostNodeRef.current) ?? false);
        stopSequence();
        return false;
      }

      stopSequence();
      const runId = req.id;
      activeRunIdRef.current = runId;
      activeRequestRef.current = req;

      if (timing.mode === 'reduced-motion' || timing.mode === 'fade-only') {
        logDiag(
          timing.mode === 'fade-only' ? 'fade-only' : 'reduced-motion',
          req,
          pixiStageRef.current?.isReady(pixiHostNodeRef.current) ?? false
        );
        setActiveView({
          id: runId,
          animationName: req.animation.name,
          isCheckmate: req.isCheckmate,
          consecutiveCaptures: req.consecutiveCaptures,
          mode: timing.mode,
          hiddenSquares: [],
          victimGhost: req.victim,
          reducedFadeSquare: req.targetSquare,
          bannerText: null,
          bannerAlpha: 0,
        });

        const startMs = performance.now();
        const stepFade = (now: number) => {
          if (activeRunIdRef.current !== runId) return;
          const elapsed = now - startMs;
          if (timing.mode === 'reduced-motion' && elapsed >= timing.animateMs * 0.45) {
            setActiveView((prev) =>
              prev && prev.id === runId && prev.victimGhost ? { ...prev, victimGhost: null } : prev
            );
          }
          if (elapsed >= timing.totalMs) {
            stopSequence();
            return;
          }
          rafRef.current = requestAnimationFrame(stepFade);
        };
        rafRef.current = requestAnimationFrame(stepFade);
        return true;
      }

      const host = pixiHostNodeRef.current;
      const stage = pixiStageRef.current;
      if (!host || !stage) {
        logDiag('pixi-failed', req, false, 'Missing PixiJS stage or DOM host element');
        stopSequence();
        return false;
      }

      // Apply any FPS downgrade queued from the previous capture ONLY on the next capture (never mid-animation)
      let captureQuality: AnimationQuality = runOpts?.quality ?? resolvedQuality;
      if (configuredDetail === 'auto' && nextCaptureDowngradeRef.current) {
        captureQuality = nextCaptureDowngradeRef.current;
        nextCaptureDowngradeRef.current = null;
        setAutoDowngradedQuality(captureQuality);
      }

      const hiddenSquares =
        runOpts?.hiddenSquares ??
        (req.isCheckmate && req.winningSquares
          ? [
              req.landingSquare,
              req.targetSquare,
              ...req.winningSquares.map((w) => w.square),
            ]
          : [req.landingSquare]);

      if (!stage.isReady(host)) {
        if (!runOpts?.allowWaitForInit) {
          stage.preload(host, captureQuality, boardTheme);
          const stats = stage.getStats();
          logDiag(
            stats.failed ? 'pixi-failed' : 'pixi-not-ready',
            req,
            false,
            stats.failed ? stage.getLastError() : null
          );
          stopSequence();
          return false;
        }
        setActiveView({
          id: runId,
          animationName: req.animation.name,
          isCheckmate: req.isCheckmate,
          consecutiveCaptures: req.consecutiveCaptures,
          mode: 'full',
          hiddenSquares,
          victimGhost: null,
          reducedFadeSquare: null,
          bannerText: null,
          bannerAlpha: 0,
        });
        const pixiOk = await stage.ensureReady(host, captureQuality, boardTheme);
        if (activeRunIdRef.current !== runId) return false;
        if (!pixiOk) {
          logDiag('pixi-failed', req, false, stage.getLastError() ?? 'PixiJS initialization failed');
          stopSequence();
          return false;
        }
      } else {
        await stage.ensureThemeTextures(boardTheme);
        if (activeRunIdRef.current !== runId) return false;
        setActiveView({
          id: runId,
          animationName: req.animation.name,
          isCheckmate: req.isCheckmate,
          consecutiveCaptures: req.consecutiveCaptures,
          mode: 'full',
          hiddenSquares,
          victimGhost: null,
          reducedFadeSquare: null,
          bannerText: null,
          bannerAlpha: 0,
        });
      }

      logDiag('full', req, true);
      stage.startEffect(req, timing, orientationRef.current, captureQuality);
      const camTarget = computeBoundedCameraTarget({
        attackerSquare: req.isCheckmate ? req.targetSquare : req.attackerSquare,
        targetSquare: req.targetSquare,
        orientation: orientationRef.current,
        desiredZoom: timing.targetZoom,
      });

      const startMs = performance.now();
      let prevMs = startMs;
      let lastUiSyncMs = -100;
      let lastBannerKey = '';

      const stepFull = (now: number) => {
        if (activeRunIdRef.current !== runId) return;
        const wallElapsed = now - startMs;
        const wallDt = now - prevMs;
        prevMs = now;
        const elapsed = wallElapsed * speedMultiplier;
        const dt = wallDt * speedMultiplier;

        const cam = interpolateCamera(camTarget, timing, elapsed);
        const stepRes = stage.step(dt, elapsed, wallDt);

        if (configuredDetail === 'auto' && stepRes.downgradeQueued) {
          nextCaptureDowngradeRef.current = stepRes.downgradeQueued;
        }

        const stageEl = cameraStageRef.current;
        if (stageEl) {
          const w = stageEl.clientWidth || 1;
          const h = stageEl.clientHeight || 1;
          const txPx = cam.txNorm * w + stepRes.shakeX;
          const tyPx = cam.tyNorm * h + stepRes.shakeY;
          stageEl.style.transformOrigin = '0 0';
          stageEl.style.transform = `translate3d(${txPx.toFixed(2)}px, ${tyPx.toFixed(2)}px, 0) scale(${cam.zoom.toFixed(4)})`;
        }

        const bannerKey = `${stepRes.bannerText ?? ''}:${stepRes.bannerAlpha.toFixed(2)}`;
        if (bannerKey !== lastBannerKey) {
          lastBannerKey = bannerKey;
          setActiveView((prev) =>
            prev && prev.id === runId
              ? { ...prev, bannerText: stepRes.bannerText, bannerAlpha: stepRes.bannerAlpha }
              : prev
          );
        }

        const snapshotState: LiveAnimationState = {
          id: req.animation.id,
          phase: stepRes.phase,
          animElapsedMs: Math.round(stepRes.animElapsedMs),
          totalElapsedMs: Math.round(elapsed),
          quality: stepRes.quality,
          zoom: Number(cam.zoom.toFixed(3)),
        };

        if (typeof window !== 'undefined') {
          (window as unknown as { __CHESS_ANIM_STATE__?: LiveAnimationState }).__CHESS_ANIM_STATE__ =
            snapshotState;
        }
        if (now - lastUiSyncMs >= 80) {
          lastUiSyncMs = now;
          setLiveState(snapshotState);
        }

        if (elapsed >= timing.totalMs) {
          stopSequence();
          return;
        }
        rafRef.current = requestAnimationFrame(stepFull);
      };

      rafRef.current = requestAnimationFrame(stepFull);
      return true;
    },
    [
      boardTheme,
      configuredDetail,
      effectiveReducedMotion,
      logDiag,
      resolvedQuality,
      settings.animationsEnabled,
      speedMultiplier,
      stopSequence,
    ]
  );

  const triggerMovePresentation = useCallback(
    (
      event: MoveMadeEvent,
      opponentKingSquare: Square | null,
      winningSquares?: readonly { square: Square; type: PieceType; color: PieceColor }[]
    ): boolean => {
      const req = planner.planForMove(event, opponentKingSquare, {
        disabledIds: effectiveDisabledIds,
        winningSquares,
      });
      if (!req) return false;
      const timing = getSequenceTiming({
        animationsEnabled: settings.animationsEnabled,
        reducedMotion: effectiveReducedMotion,
        isCheckmate: req.isCheckmate,
        fadeOnlyFallback: req.fadeOnlyFallback,
      });
      if (timing.mode === 'instant') {
        logDiag('disabled', req, pixiStageRef.current?.isReady(pixiHostNodeRef.current) ?? false);
        return false;
      }
      const stage = pixiStageRef.current;
      const host = pixiHostNodeRef.current;
      if (timing.mode === 'full' && (!stage || !host || !stage.isReady(host))) {
        stage?.preload(host, resolvedQuality, boardTheme);
        const failed = stage?.getStats().failed ?? false;
        logDiag(
          failed ? 'pixi-failed' : 'pixi-not-ready',
          req,
          false,
          failed ? stage?.getLastError() : null
        );
        return false;
      }
      void runRequest(req);
      return true;
    },
    [
      boardTheme,
      effectiveDisabledIds,
      effectiveReducedMotion,
      logDiag,
      planner,
      resolvedQuality,
      runRequest,
      settings.animationsEnabled,
    ]
  );

  const triggerSyncedPresentation = useCallback(
    (sync: OnlinePresentationSync): boolean => {
      const event = sync.event;
      const isCapture = event.capturedPiece !== null && event.capturedSquare !== null;
      if (!isCapture && !event.isCheckmate) return false;

      const anim = getAnimationById(sync.animationId);
      let fadeOnlyFallback = false;
      if (effectiveDisabledIds) {
        if (event.isCheckmate) {
          fadeOnlyFallback = effectiveDisabledIds.has('checkmate-finisher');
        } else {
          const piecePool = getAnimationsForPiece(event.piece);
          fadeOnlyFallback = piecePool.every((a) => effectiveDisabledIds.has(a.id));
        }
      }

      const victim =
        isCapture && event.capturedPiece && event.capturedColor && event.capturedSquare
          ? {
              type: event.capturedPiece,
              color: event.capturedColor,
              square: event.capturedSquare,
            }
          : null;

      let intensity = 1.0;
      if (event.piece === 'q' || event.capturedPiece === 'q') {
        intensity = 1.38;
      }
      if (event.isCheckmate) {
        intensity = Math.max(intensity, 1.65);
      }

      const targetSquare: Square = event.isCheckmate
        ? sync.opponentKingSquare ?? event.to
        : event.capturedSquare ?? sync.opponentKingSquare ?? event.to;

      const req: PresentationRequest = {
        id: `sync-${sync.ply}-${sync.seed}`,
        animation: anim,
        attackerSquare: event.from,
        targetSquare,
        landingSquare: event.to,
        event,
        victim,
        winningSquares: sync.winningSquares,
        seed: sync.seed,
        intensity,
        consecutiveCaptures: 1,
        isCheckmate: event.isCheckmate,
        fadeOnlyFallback,
      };

      const timing = getSequenceTiming({
        animationsEnabled: settings.animationsEnabled,
        reducedMotion: effectiveReducedMotion,
        isCheckmate: req.isCheckmate,
        fadeOnlyFallback: req.fadeOnlyFallback,
      });
      if (timing.mode === 'instant') {
        logDiag('disabled', req, pixiStageRef.current?.isReady(pixiHostNodeRef.current) ?? false);
        return false;
      }
      const stage = pixiStageRef.current;
      const host = pixiHostNodeRef.current;
      if (timing.mode === 'full' && (!stage || !host || !stage.isReady(host))) {
        stage?.preload(host, resolvedQuality, boardTheme);
        const failed = stage?.getStats().failed ?? false;
        logDiag(
          failed ? 'pixi-failed' : 'pixi-not-ready',
          req,
          false,
          failed ? stage?.getLastError() : null
        );
        return false;
      }
      void runRequest(req);
      return true;
    },
    [
      boardTheme,
      effectiveDisabledIds,
      effectiveReducedMotion,
      logDiag,
      resolvedQuality,
      runRequest,
      settings.animationsEnabled,
    ]
  );

  const resetPlanner = useCallback(
    (newGameId?: string) => {
      requestStopAllSounds();
      stopSequence();
      planner.reset(newGameId);
    },
    [planner, stopSequence]
  );

  const getSheetFootprint = useCallback((): SheetFootprintInfo => {
    return (
      pixiStageRef.current?.getSheetFootprint(resolvedQuality) ?? {
        quality: resolvedQuality,
        frameSizePx: resolvedQuality === 'high' ? 512 : resolvedQuality === 'medium' ? 256 : 0,
        atlasDimensions:
          resolvedQuality === 'high'
            ? '3 × 2048×1024'
            : resolvedQuality === 'medium'
              ? '3 × 1024×512'
              : 'none (code shapes)',
        downloadBytes:
          resolvedQuality === 'high' ? 469_075 : resolvedQuality === 'medium' ? 185_208 : 0,
        vramMB: resolvedQuality === 'high' ? 24 : resolvedQuality === 'medium' ? 6 : 0,
        loadedCount: 0,
      }
    );
  }, [resolvedQuality]);

  return {
    cameraStageRef,
    pixiHostRef,
    activePresentation: activeView,
    isPresenting: activeView !== null,
    effectiveReducedMotion,
    resolvedQuality,
    benchmarkFps,
    lastDiagnostic,
    liveState,
    triggerMovePresentation,
    triggerSyncedPresentation,
    runCustomRequest: runRequest,
    skipPresentation,
    resetPresentation: resetPlanner,
    getSheetFootprint,
    getPixiStats: () =>
      pixiStageRef.current?.getStats() ?? {
        activeParticles: 0,
        visiblePieceNodes: 0,
        unpooledPieceNodes: 0,
        visibleSheetSprites: 0,
        hasActiveRun: false,
        initialized: false,
        failed: false,
        quality: resolvedQuality,
      },
  };
}
