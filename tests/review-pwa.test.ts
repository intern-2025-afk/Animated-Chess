import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import { TIME_CONTROLS } from '../src/features/chess/clock.ts';
import { buildMatchPgn } from '../src/features/review/pgn.ts';

test('buildMatchPgn outputs valid headers and imports cleanly back into chess.js', () => {
  const movesSan = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6', 'dxc6'];
  const { pgn, finalFen } = buildMatchPgn({
    movesSan,
    timeControl: TIME_CONTROLS.blitz_3_2,
    whiteName: 'LoneBishop',
    blackName: 'FrostGrizzly',
    whiteElo: 1420,
    blackElo: 1200,
    result: {
      winner: 'w',
      reason: 'resignation',
      detail: 'Black resigned.',
    },
    eventName: 'Play with Bot Match',
    date: new Date(2026, 11, 30),
  });

  assert.ok(pgn.includes('[Event "Play with Bot Match"]'));
  assert.ok(pgn.includes('[Site "Chess Web App"]'));
  assert.ok(pgn.includes('[Date "2026.12.30"]'));
  assert.ok(pgn.includes('[White "LoneBishop"]'));
  assert.ok(pgn.includes('[Black "FrostGrizzly"]'));
  assert.ok(pgn.includes('[WhiteElo "1420"]'));
  assert.ok(pgn.includes('[BlackElo "1200"]'));
  assert.ok(pgn.includes('[TimeControl "180+2"]'));
  assert.ok(pgn.includes('[Result "1-0"]'));
  assert.ok(pgn.includes('[Termination "normal"]'));

  const reimported = new Chess();
  reimported.loadPgn(pgn);
  assert.deepEqual(reimported.history(), movesSan);
  assert.equal(reimported.fen(), finalFen);
  assert.equal(reimported.getHeaders().White, 'LoneBishop');
  assert.equal(reimported.getHeaders().TimeControl, '180+2');
});

test('PWA manifest and Service Worker avoid API/WS caching and do not hardcode heavy install assets', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'Chess');
  assert.equal(manifest.display, 'standalone');
  assert.ok(
    manifest.icons.some((icon: { sizes: string; src: string }) => icon.sizes === '192x192' && fs.existsSync(path.join('public', icon.src)))
  );
  assert.ok(
    manifest.icons.some((icon: { sizes: string; src: string }) => icon.sizes === '512x512' && fs.existsSync(path.join('public', icon.src)))
  );

  const swText = fs.readFileSync(path.resolve('public/sw.js'), 'utf8');
  assert.ok(swText.includes("url.pathname.startsWith('/api/')"));
  assert.ok(swText.includes("url.pathname.startsWith('/ws/')"));
  assert.ok(swText.includes("SKIP_WAITING"));
  assert.ok(swText.includes("PREFETCH_OFFLINE_ASSETS"));
});

