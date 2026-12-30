import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BOTS, BOT_LEVELS, getBotsForLevel } from '../src/config/bots.ts';
import {
  BOT_SEARCH_CONFIG,
  selectBotMoveFromCandidates,
} from '../src/features/bot/difficulty.ts';
import {
  BOT_MOVE_DELAY_MAX_MS,
  BOT_MOVE_DELAY_MIN_MS,
  CancelledSearchError,
  StockfishClient,
  sampleBotMoveDelayMs,
  type WorkerLike,
} from '../src/features/bot/stockfishClient.ts';
import {
  BOT_RECOVERY_STORAGE_KEY,
  clearBotRecoveryState,
  loadBotRecoveryState,
  saveBotRecoveryState,
} from '../src/features/bot/botRecovery.ts';
import { ChessGameEngine } from '../src/features/chess/engine.ts';
import { OFFLINE_RECOVERY_TTL_MS } from '../src/features/chess/recovery.ts';

class FakeStockfishWorker implements WorkerLike {
  sent: string[] = [];
  terminated = false;
  failOnUci = false;
  delayBestMoveMs = 20;
  private messageListeners = new Set<(event: { data: unknown }) => void>();
  private errorListeners = new Set<(event: { message?: string }) => void>();
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;

  postMessage(message: string): void {
    this.sent.push(message);
    if (message === 'uci') {
      setTimeout(() => {
        if (this.failOnUci) {
          this.emitError('Mock worker load failure');
        } else {
          this.emitMessage('uciok');
        }
      }, 5);
      return;
    }
    if (message === 'isready') {
      setTimeout(() => this.emitMessage('readyok'), 5);
      return;
    }
    if (message === 'stop') {
      if (this.pendingTimer) {
        clearTimeout(this.pendingTimer);
        this.pendingTimer = null;
      }
      return;
    }
    if (message.startsWith('go ')) {
      this.pendingTimer = setTimeout(() => {
        this.emitMessage('info depth 2 multipv 1 pv e7e5');
        this.emitMessage('info depth 2 multipv 2 pv c7c5');
        this.emitMessage('info depth 2 multipv 3 pv d7d5');
        this.emitMessage('info depth 2 multipv 4 pv g8f6');
        this.emitMessage('bestmove e7e5');
      }, this.delayBestMoveMs);
    }
  }

  terminate(): void {
    this.terminated = true;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
  }

  addEventListener(type: 'message' | 'error', listener: never): void {
    if (type === 'message') this.messageListeners.add(listener);
    else this.errorListeners.add(listener);
  }

  removeEventListener(type: 'message' | 'error', listener: never): void {
    if (type === 'message') this.messageListeners.delete(listener);
    else this.errorListeners.delete(listener);
  }

  emitMessage(line: string): void {
    for (const listener of this.messageListeners) {
      listener({ data: line });
    }
  }

  emitError(message: string): void {
    for (const listener of this.errorListeners) {
      listener({ message });
    }
  }
}

test('bot catalog defines 20 bots (4 per level) with existing PNG logos and WebP thumbnails', () => {
  assert.equal(BOT_LEVELS.length, 5);
  assert.equal(BOTS.length, 20);

  const uniqueNames = new Set(BOTS.map((b) => b.name));
  assert.equal(uniqueNames.size, 20);

  for (const level of BOT_LEVELS) {
    const bots = getBotsForLevel(level.id);
    assert.equal(bots.length, 4);
    for (const bot of bots) {
      assert.equal(bot.elo, level.approximateElo);
      const pngPath = path.resolve('public', bot.logoPath.slice(1));
      const webpPath = path.resolve('public', bot.thumbnailPath.slice(1));
      assert.equal(fs.existsSync(pngPath), true, `Missing ${pngPath}`);
      assert.equal(fs.existsSync(webpPath), true, `Missing ${webpPath}`);
    }
  }
});

test('all difficulty levels select only legal moves and weaken lower tiers with controlled randomness', () => {
  const legalMoves = ['e7e5', 'c7c5', 'd7d5', 'g8f6'];
  const candidates = [
    { rank: 1, moveUci: 'e7e5' },
    { rank: 2, moveUci: 'c7c5' },
    { rank: 3, moveUci: 'd7d5' },
    { rank: 4, moveUci: 'g8f6' },
  ];

  // Beginner varies across top candidates based on rng, never picks illegal moves
  const pickedSet = new Set<string>();
  for (const roll of [0.05, 0.4, 0.7, 0.95]) {
    const move = selectBotMoveFromCandidates(
      candidates,
      'e7e5',
      legalMoves,
      BOT_SEARCH_CONFIG.beginner.candidateWeights,
      () => roll
    );
    assert.ok(move && legalMoves.includes(move));
    pickedSet.add(move);
  }
  assert.ok(pickedSet.size >= 3);

  // Filters out any illegal candidate and falls back to valid legal move
  const safeMove = selectBotMoveFromCandidates(
    [{ rank: 1, moveUci: 'e7e9' }],
    'illegal',
    legalMoves,
    BOT_SEARCH_CONFIG.expert.candidateWeights
  );
  assert.equal(safeMove, 'e7e5');
});

test('StockfishClient supports all levels, cancellation during thinking, and retry after load error', async () => {
  let activeWorker: FakeStockfishWorker | null = null;
  let shouldFailNext = true;

  const client = new StockfishClient({
    createWorker: () => {
      activeWorker = new FakeStockfishWorker();
      activeWorker.failOnUci = shouldFailNext;
      return activeWorker;
    },
  });

  // First init fails -> should reject cleanly
  await assert.rejects(() => client.init(), /Mock worker load failure/);

  // Retry succeeds
  shouldFailNext = false;
  await client.init();

  const engine = new ChessGameEngine('untimed');
  assert.equal(engine.makeMove('e2', 'e4').ok, true);
  const legalUci = engine.getLegalMovesUci();

  // Search works across every level
  for (const level of BOT_LEVELS) {
    const move = await client.findBotMove(engine.getFen(), level.id, legalUci);
    assert.ok(legalUci.includes(move), `Level ${level.id} returned illegal move ${move}`);
  }

  // Cancel during thinking (undo/restart) rejects with CancelledSearchError and sends 'stop'
  activeWorker!.delayBestMoveMs = 80;
  const inFlight = client.findBotMove(engine.getFen(), 'expert', legalUci);
  await new Promise((r) => setTimeout(r, 15));
  client.cancelPending();
  await assert.rejects(inFlight, (err) => err instanceof CancelledSearchError);
  assert.ok(activeWorker!.sent.includes('stop'));

  client.dispose();
  assert.equal(activeWorker!.terminated, true);
});

test('engine undoMoves handles 1-ply undo during thinking, 2-ply undo after reply, and promotion undo', () => {
  const engine = new ChessGameEngine('blitz_3_2');
  const c0 = engine.getClock();
  assert.equal(engine.makeMove('e2', 'e4').ok, true);
  const c1 = engine.getClock();

  // 1-ply undo (player moved, bot was still thinking)
  assert.equal(engine.undoMoves(1, c0), 1);
  assert.equal(engine.getMovesSan().length, 0);
  assert.equal(engine.getTurn(), 'w');
  assert.equal(engine.getClock().running, false);

  // 2-ply undo (player moved, bot replied)
  assert.equal(engine.makeMove('e2', 'e4').ok, true);
  assert.equal(engine.makeMove('e7', 'e5').ok, true);
  assert.equal(engine.undoMoves(2, c0), 2);
  assert.equal(engine.getMovesSan().length, 0);
  assert.equal(engine.getTurn(), 'w');

  // Promotion undo
  const promoEngine = new ChessGameEngine('untimed', '7k/4P3/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(promoEngine.makeMove('e7', 'e8', 'q').ok, true);
  assert.equal(promoEngine.getResult()?.winner, undefined);
  assert.equal(promoEngine.undoMoves(1, c1), 1);
  assert.equal(promoEngine.getSnapshot().board[1][4]?.type, 'p');
});

test('bot 5-minute recovery expires cleanly and restores saved bot match', () => {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };

  const t0 = 1_700_000_000_000;
  saveBotRecoveryState(
    {
      movesSan: ['e4', 'e5'],
      timeControlId: 'rapid_10_0',
      clock: { wMs: 590_000, bMs: 595_000, activeColor: 'w', running: true },
      clockSnapshots: [
        { wMs: 600_000, bMs: 600_000, activeColor: 'w', running: false },
        { wMs: 590_000, bMs: 600_000, activeColor: 'b', running: true },
        { wMs: 590_000, bMs: 595_000, activeColor: 'w', running: true },
      ],
      orientation: 'w',
      level: 'hard',
      botId: 'pyredragon',
      playerColor: 'w',
      sideChoice: 'w',
      humanProfile: {
        id: 'crimsoncastle',
        name: 'CrimsonCastle',
        avatarUrl: '/assets/avatars/thumbs/CrimsonCastle.webp',
        elo: 1150,
      },
    },
    { storage, nowMs: t0 }
  );

  const valid = loadBotRecoveryState({ storage, nowMs: t0 + OFFLINE_RECOVERY_TTL_MS - 1 });
  assert.ok(valid);
  assert.equal(valid.botId, 'pyredragon');

  const expired = loadBotRecoveryState({ storage, nowMs: t0 + OFFLINE_RECOVERY_TTL_MS });
  assert.equal(expired, null);
  assert.equal(storage.getItem(BOT_RECOVERY_STORAGE_KEY), null);

  clearBotRecoveryState({ storage });
});

test('bot move delay samples within 0.8s to 1.8s bounds', () => {
  assert.equal(sampleBotMoveDelayMs(() => 0), BOT_MOVE_DELAY_MIN_MS);
  assert.equal(sampleBotMoveDelayMs(() => 0.5), 1300);
  assert.equal(sampleBotMoveDelayMs(() => 1), BOT_MOVE_DELAY_MAX_MS);
});

