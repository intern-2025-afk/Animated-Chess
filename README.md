<p align="center">
  <img src="public/assets/logo.svg" alt="Animated Chess logo" width="64" height="64" />
</p>

<h1 align="center">Animated Chess</h1>

<p align="center">
  Browser-based chess with pass-and-play, offline Stockfish bots, private Cloudflare Durable Object rooms, 25 capture animations, and CC0 audio.
</p>

<p align="center">
  <a href="https://chess.ccrk007.workers.dev">Live Site</a> ·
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

| Home | Bot Setup | Active Match | After-Game Review |
| --- | --- | --- | --- |
| ![Home screen](docs/screenshots/home.png) | ![Bot setup](docs/screenshots/bot-setup.png) | ![Match view](docs/screenshots/game.png) | ![After-game review](docs/screenshots/review.png) |

## Features

- **Play Bot:** Twenty fictional bots across five approximate ratings (`400`–`2000` Elo) running `Stockfish.js` in a lazy-loaded Web Worker with hints, undo, and five-minute recovery.
- **Two Players:** Pass-and-play with full FIDE rules (`chess.js`), Blitz `3+2`, Rapid `10+0`, or Untimed clocks, click/drag moves, promotion picker, board flip, pause, draw offers, and resign.
- **Play Friend:** Private rooms backed by one Cloudflare Durable Object per match using WebSocket hibernation, server-authoritative clocks, and a 60-second reconnect window.
- **Capture Animations & CC0 Audio:** Lazy-loaded PixiJS v8 effects (25 piece captures plus Checkmate Finisher), adaptive detail scaling (`High`/`Medium`/`Low`), motion preferences, and Howler.js playback with stereo panning.
- **Offline PWA & Themes:** Four board skins, three background themes, in-memory PGN/FEN review, and offline caching via `public/sw.js` with no accounts, databases, or permanent history.

## Quick Start

Requires Node.js 22 (see `.nvmrc`) and npm:

```bash
git clone https://github.com/intern-2025-afk/Animated-Chess.git
cd Animated-Chess
npm install
npm run dev
```

For local online multiplayer rooms, run the Worker in a second terminal:

```bash
npm run dev:worker
```

Full module layout, script reference, protocol specs, and limitations live in [docs/architecture.md](docs/architecture.md), [docs/online-protocol.md](docs/online-protocol.md), and [docs/animations.md](docs/animations.md).

## Deploy

Site assets and Durable Object rooms deploy together as one Cloudflare Worker (`chess`):

```bash
npx wrangler login
npm run deploy:dry-run
npx wrangler deploy
```

Rollback and Worker hosting details are documented in [docs/architecture.md](docs/architecture.md).

## Credits & Licenses

- **Source Code:** GNU GPL v3.0 ([LICENSE](LICENSE))
- **Visual Artwork & Sprite Sheets:** Copyright (c) 2026 Mainak. All rights reserved ([ARTWORK-LICENSE.md](ARTWORK-LICENSE.md))
- **Third-Party Libraries, Stockfish, Fonts & CC0 Audio:** [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
- **Security Reporting:** [SECURITY.md](SECURITY.md)
