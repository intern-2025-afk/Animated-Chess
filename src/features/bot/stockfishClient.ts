import type { BotLevelId } from '../../config/bots.ts';
import {
  BOT_SEARCH_CONFIG,
  selectBotMoveFromCandidates,
  type MultiPvCandidate,
} from './difficulty.ts';

export interface WorkerLike {
  postMessage(message: string): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'error', listener: (event: { message?: string }) => void): void;
  removeEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  removeEventListener(type: 'error', listener: (event: { message?: string }) => void): void;
}

export const STOCKFISH_WORKER_PATH = '/stockfish/stockfish.wasm.js';
export const BOT_MOVE_DELAY_MIN_MS = 800;
export const BOT_MOVE_DELAY_MAX_MS = 1800;

export function sampleBotMoveDelayMs(rng: () => number = Math.random): number {
  const clamped = Math.min(1, Math.max(0, rng()));
  return Math.round(
    BOT_MOVE_DELAY_MIN_MS + clamped * (BOT_MOVE_DELAY_MAX_MS - BOT_MOVE_DELAY_MIN_MS)
  );
}

export class CancelledSearchError extends Error {
  constructor() {
    super('Engine search cancelled');
    this.name = 'CancelledSearchError';
  }
}

interface PendingSearch {
  id: number;
  multiPvMap: Map<number, string>;
  legalMovesUci: readonly string[];
  weights: readonly number[];
  resolve: (moveUci: string) => void;
  reject: (error: Error) => void;
  timerId: ReturnType<typeof setTimeout> | null;
}

function parseMultiPvLine(line: string): MultiPvCandidate | null {
  if (!line.startsWith('info ')) return null;
  const pvMatch = /\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)/.exec(line);
  if (!pvMatch) return null;
  const multiMatch = /\bmultipv\s+(\d+)/.exec(line);
  const rank = multiMatch ? Number(multiMatch[1]) : 1;
  return { rank, moveUci: pvMatch[1] };
}

function parseBestMoveLine(line: string): string | null {
  if (!line.startsWith('bestmove ')) return null;
  const match = /^bestmove\s+([a-h][1-8][a-h][1-8][qrbn]?)/.exec(line);
  return match ? match[1] : null;
}

export class StockfishClient {
  private worker: WorkerLike | null = null;
  private initPromise: Promise<void> | null = null;
  private requestCounter = 0;
  private activeSearch: PendingSearch | null = null;
  private createWorker: () => WorkerLike;
  private initTimeoutMs: number;
  private searchTimeoutMs: number;

  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: Error) => void) | null = null;
  private uciOk = false;

  constructor(options?: {
    createWorker?: () => WorkerLike;
    initTimeoutMs?: number;
    searchTimeoutMs?: number;
  }) {
    this.createWorker =
      options?.createWorker ??
      (() => {
        if (typeof Worker === 'undefined') {
          throw new Error('Web Workers are not supported in this browser.');
        }
        return new Worker(STOCKFISH_WORKER_PATH) as unknown as WorkerLike;
      });
    this.initTimeoutMs = options?.initTimeoutMs ?? 12_000;
    this.searchTimeoutMs = options?.searchTimeoutMs ?? 10_000;
  }

  private handleMessage = (event: { data: unknown }) => {
    const line = typeof event.data === 'string' ? event.data.trim() : '';
    if (!line) return;

    if (!this.uciOk) {
      if (line === 'uciok') {
        this.uciOk = true;
        this.worker?.postMessage('isready');
      }
      return;
    }

    if (line === 'readyok' && this.readyResolve) {
      const res = this.readyResolve;
      this.readyResolve = null;
      this.readyReject = null;
      res();
      return;
    }

    const search = this.activeSearch;
    if (!search) return;

    const pv = parseMultiPvLine(line);
    if (pv) {
      search.multiPvMap.set(pv.rank, pv.moveUci);
      return;
    }

    if (line.startsWith('bestmove ')) {
      if (search.timerId !== null) clearTimeout(search.timerId);
      this.activeSearch = null;

      const bestMoveUci = parseBestMoveLine(line);
      const candidates: MultiPvCandidate[] = [...search.multiPvMap.entries()].map(
        ([rank, moveUci]) => ({ rank, moveUci })
      );
      const picked = selectBotMoveFromCandidates(
        candidates,
        bestMoveUci,
        search.legalMovesUci,
        search.weights
      );
      if (picked) {
        search.resolve(picked);
      } else {
        search.reject(new Error('No legal move returned by Stockfish.'));
      }
    }
  };

  private handleError = (event: { message?: string }) => {
    const err = new Error(event.message || 'Failed to load Stockfish Web Worker.');
    if (this.readyReject) {
      const rej = this.readyReject;
      this.readyResolve = null;
      this.readyReject = null;
      rej(err);
    }
    if (this.activeSearch) {
      const search = this.activeSearch;
      if (search.timerId !== null) clearTimeout(search.timerId);
      this.activeSearch = null;
      search.reject(err);
    }
    this.dispose();
  };

  async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        this.worker = this.createWorker();
      } catch (err) {
        this.initPromise = null;
        reject(err instanceof Error ? err : new Error('Could not start Stockfish worker.'));
        return;
      }

      this.uciOk = false;
      this.readyResolve = () => {
        if (timer !== null) clearTimeout(timer);
        resolve();
      };
      this.readyReject = (err) => {
        if (timer !== null) clearTimeout(timer);
        this.initPromise = null;
        reject(err);
      };

      timer = setTimeout(() => {
        if (this.readyReject) {
          this.readyReject(new Error('Stockfish engine timed out while loading.'));
          this.dispose();
        }
      }, this.initTimeoutMs);

      this.worker.addEventListener('message', this.handleMessage);
      this.worker.addEventListener('error', this.handleError);
      this.worker.postMessage('uci');
    });

    return this.initPromise;
  }

  cancelPending(): void {
    this.requestCounter += 1;
    if (this.activeSearch) {
      const search = this.activeSearch;
      if (search.timerId !== null) clearTimeout(search.timerId);
      this.activeSearch = null;
      try {
        this.worker?.postMessage('stop');
      } catch {
        // Ignore stopped worker
      }
      search.reject(new CancelledSearchError());
    }
  }

  async findBotMove(
    fen: string,
    level: BotLevelId,
    legalMovesUci: readonly string[]
  ): Promise<string> {
    const cfg = BOT_SEARCH_CONFIG[level];
    return this.runSearch({
      fen,
      skillLevel: cfg.skillLevel,
      multiPv: cfg.multiPv,
      depth: cfg.depth,
      movetimeMs: cfg.movetimeMs,
      legalMovesUci,
      weights: cfg.candidateWeights,
    });
  }

  async findHintMove(fen: string, legalMovesUci: readonly string[]): Promise<string> {
    return this.runSearch({
      fen,
      skillLevel: 20,
      multiPv: 1,
      depth: 10,
      movetimeMs: 450,
      legalMovesUci,
      weights: [1],
    });
  }

  private async runSearch(params: {
    fen: string;
    skillLevel: number;
    multiPv: number;
    depth: number;
    movetimeMs: number;
    legalMovesUci: readonly string[];
    weights: readonly number[];
  }): Promise<string> {
    this.cancelPending();
    const searchId = ++this.requestCounter;
    await this.init();

    // If cancelled while init() was resolving, abort before starting search.
    if (searchId !== this.requestCounter) {
      throw new CancelledSearchError();
    }
    if (!this.worker) {
      throw new Error('Stockfish worker is unavailable.');
    }

    return new Promise<string>((resolve, reject) => {
      const timerId = setTimeout(() => {
        if (this.activeSearch?.id === searchId) {
          this.activeSearch = null;
          try {
            this.worker?.postMessage('stop');
          } catch {
            // Ignore
          }
          reject(new Error('Stockfish search timed out.'));
        }
      }, this.searchTimeoutMs);

      this.activeSearch = {
        id: searchId,
        multiPvMap: new Map(),
        legalMovesUci: params.legalMovesUci,
        weights: params.weights,
        resolve,
        reject,
        timerId,
      };

      this.worker!.postMessage(`setoption name Skill Level value ${params.skillLevel}`);
      this.worker!.postMessage(`setoption name MultiPV value ${params.multiPv}`);
      this.worker!.postMessage(`position fen ${params.fen}`);
      this.worker!.postMessage(
        `go depth ${params.depth} movetime ${params.movetimeMs}`
      );
    });
  }

  dispose(): void {
    this.cancelPending();
    if (this.worker) {
      this.worker.removeEventListener('message', this.handleMessage);
      this.worker.removeEventListener('error', this.handleError);
      try {
        this.worker.terminate();
      } catch {
        // Ignore terminate error
      }
      this.worker = null;
    }
    this.initPromise = null;
    this.uciOk = false;
  }
}

