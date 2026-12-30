import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getBoardTheme } from '../src/config/themes.ts';
import { loadSettings } from '../src/features/settings/storage.ts';
import { DEFAULT_SETTINGS } from '../src/features/settings/types.ts';

test('Home preview boards and live game board grids enforce 8x8 equal tracks (prevents empty-rank collapse)', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');

  for (const selector of ['.preview-board-grid', '.chess-grid']) {
    const idx = css.indexOf(`${selector} {`);
    assert.ok(idx !== -1, `Expected CSS rule for ${selector}`);
    const blockEnd = css.indexOf('}', idx);
    const block = css.slice(idx, blockEnd);
    assert.match(
      block,
      /grid-template-columns:\s*repeat\(8,\s*minmax\(0,\s*1fr\)\)/,
      `${selector} must declare 8 equal column tracks`
    );
    assert.match(
      block,
      /grid-template-rows:\s*repeat\(8,\s*minmax\(0,\s*1fr\)\)/,
      `${selector} must declare 8 equal row tracks so empty ranks never collapse`
    );
  }
});

test('Default board skin is Green & Cream, Neon has clear light/dark square contrast, and defaultTimeControl persists cleanly', () => {
  const greenCream = getBoardTheme(DEFAULT_SETTINGS.boardTheme);
  assert.equal(greenCream.id, 'classic');
  assert.equal(greenCream.name, 'Green & Cream');
  assert.equal(greenCream.lightSquare.toLowerCase(), '#eeeed2');
  assert.equal(greenCream.darkSquare.toLowerCase(), '#769656');

  const neon = getBoardTheme('neon');
  assert.notEqual(neon.lightSquare, neon.darkSquare);
  assert.equal(DEFAULT_SETTINGS.defaultTimeControl, 'blitz_3_2');

  const g = globalThis as unknown as { window?: unknown };
  const prevWindow = g.window;
  const store = new Map<string, string>();
  store.set(
    'chess:settings:v2',
    JSON.stringify({
      defaultTimeControl: 'rapid_10_0',
      uiVolume: 0.4,
    })
  );
  g.window = {
    matchMedia: () => ({ matches: false }),
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  };
  try {
    const loaded = loadSettings();
    assert.equal(loaded.defaultTimeControl, 'rapid_10_0');
    assert.equal(loaded.uiVolume, 0.4);
  } finally {
    g.window = prevWindow;
  }
});

test('Home hides preview board on phones, Bot Setup fills 4 columns and docks sticky, Game removes Options tab', () => {
  const css = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.match(css, /@media \(max-width: 859px\)\s*\{\s*\.home-previews-col\s*\{\s*display:\s*none;/);
  assert.match(css, /@media \(min-width: 560px\)\s*\{\s*\.bot-avatar-row\s*\{\s*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(css, /@media \(max-width: 859px\)\s*\{\s*\.bot-spotlight-panel\s*\{\s*position:\s*sticky;/);

  const homeTsx = fs.readFileSync(path.resolve('src/pages/HomePage.tsx'), 'utf8');
  assert.match(homeTsx, /bot:\s*'Play Bot'/);
  assert.match(homeTsx, /local:\s*'Play 2 Players'/);
  assert.match(homeTsx, /online:\s*'Create Room'/);

  for (const relPath of [
    'src/features/local-game/LocalGamePage.tsx',
    'src/features/bot/BotGamePage.tsx',
    'src/features/online/OnlineGamePage.tsx',
  ]) {
    const tsx = fs.readFileSync(path.resolve(relPath), 'utf8');
    assert.equal(tsx.includes('panel-tab-btn'), false, `${relPath} must not render Options/panel tabs`);
    assert.equal(tsx.includes('>Options<'), false, `${relPath} must not render Options tab`);
  }
});

