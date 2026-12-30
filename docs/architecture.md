# Architecture Overview

Animated Chess is a React + TypeScript single-page application paired with a single Cloudflare Worker that serves both static edge assets and stateful Durable Object multiplayer rooms.

## Module Boundaries

- **`src/App.tsx`**: Static shell, navigation chrome (`SidebarNav`), settings drawer state (`SettingsPanel`), PWA banner controller (`usePwaController`), and `React.lazy` boundaries for heavy feature views.
- **`src/features/chess/`**: Framework-free rules and clock state machine (`ChessGameEngine` built on `chess.js`, plus `clock.ts` handling Blitz `3+2`, Rapid `10+0`, and Untimed clocks and timeout-vs-insufficient-material rules).
- **`src/features/local-game/`**: Pass-and-play controller reusing `ChessGameEngine`, session profile assignment, and 5-minute `localStorage` recovery (`recovery.ts`).
- **`src/features/bot/`**: Spawns a single-threaded `Stockfish.js` (`public/stockfish/stockfish.wasm.js`) Web Worker lazily (`stockfishClient.ts`), handles UCI evaluation, search weakening for lower ratings, move delays, hints, and multi-ply undo.
- **`src/features/animations/`**: Lazy-loaded PixiJS v8 presentation layer (`pixiStage.ts`, `useCaptureSequence.ts`) consuming normalized `MoveMadeEvent` payloads and managing camera zoom, sprite sheet loading, and adaptive detail scaling.
- **`src/features/audio/`**: Lazy-loaded Howler.js playback engine (`howlerBackend.ts`) reading normalized CC0 1.0 audio sprites (`public/assets/audio/sfx-sprite.mp3` and `.webm`) with separate Effects and Interface gain controls and square-based stereo panning (`soundEngine.ts`).
- **`src/features/online/` & `worker/`**: Real-time room creation, join tokens, and WebSocket hibernation sync backed by one SQLite-stored `ChessRoomDO` Durable Object per match.
- **`src/features/review/`**: In-memory replay board (`AfterGameReview`) with PGN (`pgn.ts`) and FEN export.
- **`public/sw.js` + `vite.config.ts`**: Generates `dist/pwa-precache.json` and license endpoints (`dist/LICENSE.txt`, `dist/ARTWORK-LICENSE.md`) at build time. The Service Worker precaches the shell, caches heavy assets (Stockfish WASM, audio sprites, sprite sheets) on first use or manual download, and excludes `/api/`, `/ws/`, and `/pwa-precache.json`.

## Cloudflare Hosting Model

`wrangler.jsonc` configures Cloudflare Workers Static Assets with `"run_worker_first": ["/api/*", "/ws/*"]`:

1. Requests for static HTML, JavaScript, CSS, fonts, images, Stockfish WASM, and audio sprites bypass the Worker script and serve straight from Cloudflare's asset edge (with security headers from `public/_headers`).
2. Requests under `/api/*` and `/ws/*` execute `worker/index.ts`, which validates room parameters and forwards calls into `env.CHESS_ROOMS` (`ChessRoomDO`).

## Folder Layout Rationale

`src/features/` groups domains alongside their UI, hooks, and domain logic so heavy modes stay cleanly code-split under React `lazy()` imports without leaking PixiJS, Stockfish, Howler, or WebSocket clients into the initial bundle. Shared presentation components live in `src/components/`, and static metadata/themes live in `src/config/`.

