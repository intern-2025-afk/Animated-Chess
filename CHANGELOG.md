# Changelog

All notable changes to Animated Chess are documented in this file.

## 1.0.0

Initial public release:

- **Gameplay Modes:** Pass-and-play Two Players mode, single-player Bot mode powered by lazy-loaded `Stockfish.js` (20 bots across 5 approximate ratings), and Online Play Friend rooms hosted on Cloudflare Durable Objects with WebSocket hibernation.
- **Rules & Clocks:** Complete FIDE move validation via `chess.js` (castling, en passant, promotion, threefold repetition, fifty-move draw, insufficient material), Blitz `3+2`, Rapid `10+0`, and Untimed presets, pause/resume, draw offers, resign confirmations, hints, and bot undo.
- **Capture Animations & Audio:** Lazy-loaded PixiJS v8 engine with 25 piece-specific capture sequences and a Checkmate Finisher, adaptive quality scaling (`High`, `Medium`, `Low`), `System`/`Full`/`Reduced` motion options, quick capture mode, and Howler.js playback with normalized CC0 1.0 sound sprites and stereo panning.
- **Offline PWA & Review:** Service worker offline caching for static shell and on-demand game assets, 5-minute client-side match recovery, and in-memory after-game move replay with PGN/FEN export.
- **Licensing & Hosting:** Unified single-Worker Cloudflare deployment (`wrangler.jsonc`) with security headers (`public/_headers`), GNU GPL v3.0 code license (`LICENSE`), All rights reserved artwork notice (`ARTWORK-LICENSE.md`), and third-party notices (`THIRD_PARTY_LICENSES.md`).
