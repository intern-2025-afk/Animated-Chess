<p align="center">
  <img src="public/assets/logo.svg" alt="Animated Chess logo" width="64" height="64" />
</p>

<h1 align="center">Animated Chess</h1>

<p align="center">
  Browser-based chess with pass-and-play, offline Stockfish bots, private online rooms on Cloudflare Durable Objects, 25 capture animations, and CC0 audio.
</p>

<p align="center">
  <a href="https://chess-online-rooms.ccrk007.workers.dev">Live Site</a>
</p>

<p align="center">
  <a href="https://github.com/intern-2025-afk/Animated-Chess/actions/workflows/ci.yml">
    <img src="https://github.com/intern-2025-afk/Animated-Chess/actions/workflows/ci.yml/badge.svg" alt="CI status" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-GPLv3-blue.svg" alt="License: GNU GPL v3" />
  </a>
</p>

## Preview

<p align="center">
  <img src="docs/screenshots/capture-demo.gif" alt="Pawn capture animation preview" width="420" />
</p>

| Home | Bot Setup |
| --- | --- |
| ![Home screen](docs/screenshots/home.png) | ![Bot setup](docs/screenshots/bot-setup.png) |

| Active Match | After-Game Review |
| --- | --- |
| ![Match view](docs/screenshots/game.png) | ![After-game review](docs/screenshots/review.png) |

## Features

- **Play Bot:** Twenty fictional bot opponents across five approximate levels (`400` to `2000` Elo) running single-threaded `Stockfish.js` in a lazy-loaded Web Worker with hints, move undo, paced replies, and five-minute local recovery.
- **Two Players:** Pass-and-play on one device with complete FIDE rules (`chess.js`), Blitz `3+2`, Rapid `10+0`, or Untimed clocks, click or drag moves, promotion chooser, board flip, pause/resume, draw offers, and resign confirmation.
- **Play Friend:** Private 10-character room links backed by one Cloudflare Durable Object per match using WebSocket hibernation, server-authoritative move and clock validation, private seat reconnect tokens (60-second reconnect window), draw offers, resign, and rematch.
- **Capture Animations:** Lazy-loaded PixiJS v8 engine with all 25 piece-specific capture sequences plus Checkmate Finisher, adaptive detail scaling (`High`, `Medium`, `Low`), `System` / `Full` / `Reduced` motion options, and quick capture playback (`1.5x`).
- **Audio & Skins:** Normalized CC0 1.0 audio sprite played through lazy-loaded Howler.js with stereo panning and separate Effects and Interface volume sliders, four board skins (`Green & Cream`, `Wood`, `Marble`, `Neon`), three backgrounds, and custom logo upload.
- **After-Game Review & PWA:** In-memory move replay, PGN copy/download, FEN copy, and service worker offline caching for local and bot play.

No accounts, logins, persistent databases, or permanent match history exist.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8
- **Rules & Bot Engine:** `chess.js` 1.4.0, `stockfish.js` 10.0.2 (WebAssembly Web Worker)
- **Graphics & Audio:** PixiJS 8.24.0, Howler.js 2.2.4
- **Backend & Hosting:** Cloudflare Workers, Workers Static Assets, and Durable Objects (`ChessRoomDO` with SQLite storage and WebSocket hibernation)
- **Verification:** Node.js test runner, TypeScript `tsc`, ESLint, Playwright

## Architecture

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

Further technical references:

- [Architecture overview](docs/architecture.md)
- [Online WebSocket protocol](docs/online-protocol.md)
- [Capture animations and LOD](docs/animations.md)

## Quick Start

Prerequisites: Node.js 22 (see `.nvmrc`) and npm.

```bash
git clone https://github.com/intern-2025-afk/Animated-Chess.git
cd Animated-Chess
npm install
```

Run the Vite development server:

```bash
npm run dev
```

To test online multiplayer rooms locally, run the Cloudflare Worker runtime in a second terminal:

```bash
npm run dev:worker
```

To serve the compiled production bundle through the single Worker locally:

```bash
npm run build
npx wrangler dev --local --port 8787
```

## Scripts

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

## Project Structure

```text
.
├── .github/                  CI workflow, Dependabot config, issue forms, and PR template
├── docs/                     Architecture, protocol, animation docs, GIF, and screenshots
├── public/                   Icons, fonts, Stockfish WASM worker, service worker, headers
├── scripts/                  Generators for sprite sheets and CC0 audio sprites
├── src/
│   ├── components/           Board, pieces, player strips, navigation, and dialogs
│   ├── config/               App name, themes, bot roster, avatars, and license credits
│   ├── features/             Chess rules, clocks, local/bot/online modes, FX, audio, PWA, settings
│   ├── pages/                Home and About pages
│   └── App.tsx               Application shell and lazy-loaded mode entrypoints
├── tests/                    Node test suites for rules, AI, FX, audio, rooms, PWA, and UI
├── worker/                   Cloudflare Worker entrypoint, room state machine, and ChessRoomDO
├── ARTWORK-LICENSE.md        All rights reserved artwork notice
├── CHANGELOG.md              Release history
├── CODE_OF_CONDUCT.md        Community guidelines
├── CONTRIBUTING.md           Development workflow and review requirements
├── LICENSE                   GNU GPL v3.0 full text
├── SECURITY.md               Vulnerability reporting process
├── THIRD_PARTY_LICENSES.md   Dependency, font, and CC0 audio attribution
└── wrangler.jsonc            Cloudflare Worker, Static Assets, and Durable Object config
```

## Testing

Run the full verification suite locally:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Playwright (`devDependencies` only, never bundled in production) is installed for headless browser checks.

## Deployment & Rollback

The static web application and online room Durable Objects deploy together as one Cloudflare Worker (`chess-online-rooms`) on the Workers Free Plan.

```bash
npx wrangler login
npm run deploy:dry-run
npx wrangler deploy
```

To inspect deployments and roll back to an earlier version:

```bash
npx wrangler deployments list
npx wrangler rollback
```

Note that active ephemeral Durable Object room records follow `v1` SQLite migrations in `wrangler.jsonc` and are not rolled back alongside Worker code.

## Offline Support & Known Limitations

- **Offline Play:** Visiting the site once caches the application shell via `public/sw.js`. Use **Settings -> Game -> Download for offline play** (or open Bot mode / play a capture once online) to cache Stockfish WASM, audio sprites, and sprite sheets for offline play.
- **Online Mode Requires Internet:** Play Friend creates and syncs live rooms through Cloudflare Durable Objects and displays an offline message when disconnected.
- **Ephemeral State Only:** Local match recovery expires automatically after five minutes; after-game review history clears when leaving the screen; disconnected online seats forfeit after 60 seconds.
- **Mobile GPU Scaling:** In `Auto` detail mode, phones and touch tablets cap capture detail at `Medium` by default (`High` remains selectable manually in Settings).

## Credits & Licenses

- **Application Source Code:** GNU General Public License v3.0 ([LICENSE](LICENSE))
- **Original Visual Artwork & Sprite Sheets:** Copyright (c) 2026 Mainak. All rights reserved ([ARTWORK-LICENSE.md](ARTWORK-LICENSE.md))
- **Third-Party Libraries, Stockfish, Fonts & CC0 Audio:** [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
