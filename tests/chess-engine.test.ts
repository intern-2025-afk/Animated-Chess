import test from 'node:test';
import assert from 'node:assert/strict';
import { ChessGameEngine } from '../src/features/chess/engine.ts';
import { TIME_CONTROLS, formatClockMs } from '../src/features/chess/clock.ts';
import { emitMoveMade, subscribeMoveMade } from '../src/features/chess/events.ts';
import type { MoveMadeEvent } from '../src/features/chess/types.ts';

test('rejects illegal moves and enforces legal moves', () => {
  const game = new ChessGameEngine('untimed');
  const bad = game.makeMove('e2', 'e5');
  assert.equal(bad.ok, false);

  const ok = game.makeMove('e2', 'e4');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.event.from, 'e2');
    assert.equal(ok.event.to, 'e4');
    assert.equal(ok.event.capturedPiece, null);
    assert.equal(ok.event.capturedSquare, null);
    assert.equal(ok.event.isCheckmate, false);
  }
});

test('detects check, checkmate, and emits accurate MoveMadeEvent', () => {
  const game = new ChessGameEngine('untimed');
  const emitted: MoveMadeEvent[] = [];
  const unsub = subscribeMoveMade((e) => emitted.push(e));

  const moves: Array<['f2' | 'e7' | 'g2' | 'd8', 'f3' | 'e5' | 'g4' | 'h4']> = [
    ['f2', 'f3'],
    ['e7', 'e5'],
    ['g2', 'g4'],
    ['d8', 'h4'],
  ];

  for (const [from, to] of moves) {
    const res = game.makeMove(from, to);
    assert.equal(res.ok, true);
    if (res.ok) emitMoveMade(res.event);
  }
  unsub();

  assert.equal(game.getStatus(), 'ended');
  const result = game.getResult();
  assert.ok(result);
  assert.equal(result.winner, 'b');
  assert.equal(result.reason, 'checkmate');
  assert.equal(emitted.at(-1)?.isCheckmate, true);
  assert.equal(emitted.at(-1)?.isCheck, true);
});

test('handles kingside and queenside castling', () => {
  const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const game = new ChessGameEngine('untimed', fen);

  const wkCastle = game.makeMove('e1', 'g1');
  assert.equal(wkCastle.ok, true);
  const bqCastle = game.makeMove('e8', 'c8');
  assert.equal(bqCastle.ok, true);

  const snap = game.getSnapshot();
  assert.equal(snap.board[7][6]?.type, 'k');
  assert.equal(snap.board[7][5]?.type, 'r');
  assert.equal(snap.board[0][2]?.type, 'k');
  assert.equal(snap.board[0][3]?.type, 'r');
});

test('handles en passant and reports real captured pawn square', () => {
  const game = new ChessGameEngine('untimed');
  assert.equal(game.makeMove('e2', 'e4').ok, true);
  assert.equal(game.makeMove('a7', 'a6').ok, true);
  assert.equal(game.makeMove('e4', 'e5').ok, true);
  assert.equal(game.makeMove('d7', 'd5').ok, true);

  const ep = game.makeMove('e5', 'd6');
  assert.equal(ep.ok, true);
  if (ep.ok) {
    assert.equal(ep.event.from, 'e5');
    assert.equal(ep.event.to, 'd6');
    assert.equal(ep.event.isEnPassant, true);
    assert.equal(ep.event.capturedPiece, 'p');
    assert.equal(ep.event.capturedColor, 'b');
    assert.equal(ep.event.capturedSquare, 'd5');
  }
});

test('handles pawn promotion to chosen piece', () => {
  const fen = '7k/4P3/8/8/8/8/8/4K3 w - - 0 1';
  const game = new ChessGameEngine('untimed', fen);
  assert.equal(game.isPromotionMove('e7', 'e8'), true);

  const promo = game.makeMove('e7', 'e8', 'n');
  assert.equal(promo.ok, true);
  if (promo.ok) {
    assert.equal(promo.event.isPromotion, true);
    assert.equal(promo.event.promotionPiece, 'n');
  }
  assert.equal(game.getSnapshot().board[0][4]?.type, 'n');
});

test('detects stalemate, threefold repetition, fifty-move rule, and insufficient material', () => {
  // Stalemate: Black to move has no legal move and is not in check (Kh8, white Qe6 -> Qf7, Kf6)
  const stale = new ChessGameEngine('untimed', '7k/8/4QK2/8/8/8/8/8 w - - 0 1');
  assert.equal(stale.makeMove('e6', 'f7').ok, true);
  assert.equal(stale.getResult()?.reason, 'stalemate');
  assert.equal(stale.getResult()?.winner, 'draw');

  // Threefold repetition
  const rep = new ChessGameEngine('untimed');
  for (let i = 0; i < 2; i += 1) {
    assert.equal(rep.makeMove('g1', 'f3').ok, true);
    assert.equal(rep.makeMove('g8', 'f6').ok, true);
    assert.equal(rep.makeMove('f3', 'g1').ok, true);
    assert.equal(rep.makeMove('f6', 'g8').ok, true);
  }
  assert.equal(rep.getResult()?.reason, 'threefold_repetition');
  assert.equal(rep.getResult()?.winner, 'draw');

  // Fifty-move rule (halfmove clock 99 -> 100 after non-pawn/non-capture move)
  const fifty = new ChessGameEngine('untimed', '4k3/8/8/8/8/8/8/4K2R w - - 99 60');
  assert.equal(fifty.makeMove('h1', 'g1').ok, true);
  assert.equal(fifty.getResult()?.reason, 'fifty_move_rule');
  assert.equal(fifty.getResult()?.winner, 'draw');

  // Insufficient material (K+B vs K after capture)
  const insuff = new ChessGameEngine('untimed', '4k3/8/8/8/8/5p2/4B3/4K3 w - - 0 1');
  assert.equal(insuff.makeMove('e2', 'f3').ok, true);
  assert.equal(insuff.getResult()?.reason, 'insufficient_material');
});

test('handles resignation and draw offer/accept/decline', () => {
  const game = new ChessGameEngine('untimed');
  game.offerDraw('w');
  assert.equal(game.getSnapshot().drawOfferBy, 'w');

  // Offering player cannot accept own offer
  assert.equal(game.acceptDraw('w'), null);

  game.declineDraw();
  assert.equal(game.getSnapshot().drawOfferBy, null);

  game.offerDraw('b');
  const drawRes = game.acceptDraw('w');
  assert.equal(drawRes?.reason, 'draw_agreement');
  assert.equal(drawRes?.winner, 'draw');

  const game2 = new ChessGameEngine('untimed');
  const res = game2.resign('w');
  assert.equal(res.winner, 'b');
  assert.equal(res.reason, 'resignation');
});

test('clocks support Blitz 3+2 increment, Rapid 10+0, Untimed, pause, and timeout rules', () => {
  assert.equal(TIME_CONTROLS.blitz_3_2.initialMs, 180_000);
  assert.equal(TIME_CONTROLS.blitz_3_2.incrementMs, 2_000);
  assert.equal(TIME_CONTROLS.rapid_10_0.initialMs, 600_000);
  assert.equal(TIME_CONTROLS.untimed.initialMs, null);
  assert.equal(formatClockMs(180_000), '3:00');
  assert.equal(formatClockMs(9_450), '0:09.5');

  // Blitz 3+2: increment added on move and clock pauses/resumes cleanly
  const blitz = new ChessGameEngine('blitz_3_2');
  assert.equal(blitz.getClock().running, false);
  assert.equal(blitz.makeMove('e2', 'e4').ok, true);
  assert.equal(blitz.getClock().wMs, 182_000);
  assert.equal(blitz.getClock().activeColor, 'b');
  assert.equal(blitz.getClock().running, true);

  blitz.pause();
  assert.equal(blitz.getStatus(), 'paused');
  assert.equal(blitz.tick(5_000), null);
  assert.equal(blitz.getClock().bMs, 180_000);
  blitz.resume();
  assert.equal(blitz.getClock().running, true);

  // Timeout loss when opponent has mating material (K+Q vs K, K flags -> White wins)
  const kqVsK = new ChessGameEngine('rapid_10_0', '4k3/8/8/8/8/8/8/3QK3 w - - 0 1');
  assert.equal(kqVsK.makeMove('d1', 'd2').ok, true);
  const winOnTime = kqVsK.tick(600_000);
  assert.ok(winOnTime);
  assert.equal(winOnTime.winner, 'w');
  assert.equal(winOnTime.reason, 'timeout');

  // Timeout is a DRAW when opponent cannot mate (K+Q vs K, K+Q flags -> Draw)
  const kqFlags = new ChessGameEngine('rapid_10_0', '4k3/8/8/8/8/8/8/3QK3 b - - 0 1');
  assert.equal(kqFlags.makeMove('e8', 'f8').ok, true);
  const drawOnTime = kqFlags.tick(600_000);
  assert.ok(drawOnTime);
  assert.equal(drawOnTime.winner, 'draw');
  assert.equal(drawOnTime.reason, 'timeout_insufficient_material');
});
