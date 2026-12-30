# Architecture & Repository Guide

Animated Chess is a React + TypeScript single-page application paired with a single Cloudflare Worker (`chess`) that serves both static edge assets and stateful Durable Object multiplayer rooms.

## System Diagram

```mermaid
flowchart LR
  Browser["Browser SPA (React + PixiJS + Howler)"]
  SF["Stockfish Web Worker (Client Offline Bot)"]
  Worker["Cloudflare Worker (worker/index.ts + Edge Assets)"]
  DO["Durable Object (ChessRoomDO per Room)"]

  Browser -- "UCI over Web Worker" --> SF
  Browser -- "HTTPS static assets & /api/rooms" --> Worker
  Browser -- "WSS /ws/room/:code" --> Worker
  Worker -- "ASSETS binding" --> Browser
  Worker -- "Route by room code" --> DO
```

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8
- **Rules & Bot Engine:** `chess.js` 1.4.0, `stockfish.js` 10.0.2 WebAssembly Web Worker (`public/stockfish/`)
- **Graphics & Audio:** PixiJS 8.24.0, Howler.js 2.2.4
- **Backend & Hosting:** Cloudflare Workers, Workers Static Assets, and Durable Objects (`ChessRoomDO` with SQLite storage and WebSocket hibernation)
- **Verification:** Node.js test runner, TypeScript `tsc`, ESLint

## Module Boundaries

- **`src/App.tsx`**: Static shell, navigation chrome (`SidebarNav`), settings drawer state (`SettingsPanel`), PWA banner controller (`usePwaController`), and `React.lazy` boundaries for heavy feature views.
- **`src/features/chess/`**: Framework-free rules and clock state machine (`ChessGameEngine` built on `chess.js`, plus `clock.ts` handling Blitz `3+2`, Rapid `10+0`, and Untimed clocks and timeout-vs-insufficient-material rules).
- **`src/features/local-game/`**: Pass-and-play controller reusing `ChessGameEngine`, session profile assignment, and 5-minute `localStorage` recovery (`recovery.ts`).
- **`src/features/bot/`**: Spawns a single-threaded `Stockfish.js` (`public/stockfish/stockfish.wasm.js`) Web Worker lazily (`stockfishClient.ts`), handles UCI evaluation, search weakening for lower ratings, move delays, hints, and multi-ply undo.
- **`src/features/animations/`**: Lazy-loaded PixiJS v8 presentation layer (`pixiStage.ts`, `useCaptureSequence.ts`) consuming normalized `MoveMadeEvent` payloads and managing camera zoom, sprite sheet loading, and adaptive detail scaling.
- **`src/features/audio/`**: Lazy-loaded Howler.js playback engine (`howlerBackend.ts`) reading normalized CC0 1.0 audio sprites (`public/assets/audio/sfx-sprite.mp3` and `.webm`) with separate Effects and Interface gain controls and square-based stereo panning (`soundEngine.ts`).
- **`src/features/online/` & `worker/`**: Real-time room creation, join tokens, and WebSocket hibernation sync backed by one SQLite-stored `ChessRoomDO` Durable Object per match.
- **`src/features/review/`**: In-memory replay board (`AfterGameReview`) with PGN (`pgn.ts`) and FEN export.
- **`public/sw.js` + `vite.config.ts`**: Generates `dist/pwa-precache.json` and runtime license endpoints (`dist/LICENSE.txt`, `dist/ARTWORK-LICENSE.md`) at build time. The Service Worker precaches the shell, caches heavy assets on first use or manual download, and excludes `/api/`, `/ws/`, and `/pwa-precache.json`.

## Cloudflare Hosting & Rollback

`wrangler.jsonc` configures Cloudflare Workers Static Assets with `"run_worker_first": ["/api/*", "/ws/*"]`:

1. Requests for static HTML, JavaScript, CSS, fonts, images, Stockfish WASM, and audio sprites bypass the Worker script and serve straight from Cloudflare's asset edge (with security headers from `public/_headers`).
2. Requests under `/api/*` and `/ws/*` execute `worker/index.ts`, which validates room parameters and forwards calls into `env.CHESS_ROOMS` (`ChessRoomDO`).

To list recent Worker deployments or roll back:

```bash
npx wrangler deployments list
npx wrangler rollback
```

Active ephemeral Durable Object room records follow `v1` SQLite migrations in `wrangler.jsonc` and are not reverted alongside Worker code rollbacks.

## Scripts & Verification

| Script | Description |
| --- | --- |
| `npm run dev` | Start Vite development server (`127.0.0.1:5173`) with `/api` and `/ws` proxied to `:8787` |
| `npm run dev:worker` | Run local Cloudflare Worker and `ChessRoomDO` on port `8787` |
| `npm run typecheck` | Run `tsc -b --pretty false` across app, node, and worker configs |
| `npm run lint` | Run ESLint across source, tests, scripts, and worker code |
| `npm test` | Run automated unit and integration tests (`tests/*.test.ts`) |
| `npm run build` | Build production assets to `dist/`, generate `pwa-precache.json`, and copy runtime license files |
| `npm run preview` | Preview built static files with Vite |
| `npm run deploy:dry-run` | Run `npm run build` followed by `wrangler deploy --dry-run` |
| `npm run generate:sheets` | Regenerate particle sprite sheets in `public/assets/sheets/` |
| `npm run generate:sounds` | Rebuild CC0 sound sprites in `public/assets/audio/` from `CC0_SFX_DIR` |

## Folder Structure

```text
.
├── .github/                  CI workflow and Dependabot configuration
├── docs/                     Architecture, protocol, animation docs, GIF, and screenshots
├── public/                   Icons, fonts, Stockfish WASM worker, service worker, headers
├── scripts/                  Asset generators for sprite sheets and CC0 audio sprites
├── src/
│   ├── components/           Board, pieces, player strips, navigation, and dialogs
│   ├── config/               App name, themes, bot roster, avatars, and license credits
│   ├── features/             Chess rules, clocks, local/bot/online modes, FX, audio, PWA, settings
│   ├── pages/                Home and About pages
│   └── App.tsx               Application shell and lazy-loaded mode entrypoints
├── tests/                    Node test suites for rules, AI, FX, audio, rooms, PWA, and UI
├── worker/                   Cloudflare Worker entrypoint, room state machine, and ChessRoomDO
└── wrangler.jsonc            Cloudflare Worker, Static Assets, and Durable Object config
```

## Offline Support & Known Limitations

- **Offline Play:** Visiting once caches the application shell via `public/sw.js`. Use **Settings -> Game -> Download for offline play** (or open Bot mode / play a capture once online) to cache Stockfish WASM, audio sprites, and sprite sheets.
- **Online Mode Requires Internet:** Play Friend syncs through Cloudflare Durable Objects and displays an offline notice when disconnected.
- **Ephemeral State Only:** Local match recovery expires after five minutes, after-game review clears when leaving the screen, and disconnected online seats forfeit after 60 seconds.
- **Mobile GPU Scaling:** In `Auto` detail mode, phones and touch tablets cap capture detail at `Medium` by default (`High` stays selectable manually).
