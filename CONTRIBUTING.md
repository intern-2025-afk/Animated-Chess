# Contributing to Animated Chess

Thank you for contributing to Animated Chess.

## Development Setup

Prerequisites: Node.js 22+ (`.nvmrc`) and npm.

```bash
npm install
npm run dev
```

For online multiplayer development, run the local Cloudflare Worker in a second terminal:

```bash
npm run dev:worker
```

Vite proxies `/api` and `/ws` requests to `http://127.0.0.1:8787`.

## Architectural Rules

1. **No Permanent Storage or Accounts:** Do not add databases, user accounts, or permanent game history. Online matches live strictly inside ephemeral Durable Object rooms (`ChessRoomDO`), and local match recovery expires automatically after 5 minutes.
2. **Initial Bundle Budget:** Keep the initial bundled JavaScript under **150 KB gzipped**. Keep bots (`Stockfish.js`), audio (`Howler.js`), capture animations (`PixiJS`), multiplayer, and after-game review lazy-loaded.
3. **Licensing & Provenance:** Source contributions are licensed under **GNU GPL-3.0-or-later** (`LICENSE`). Original artwork remains All rights reserved (`ARTWORK-LICENSE.md`), and audio additions must have verifiable **CC0 1.0** provenance documented in `THIRD_PARTY_LICENSES.md`. Do not add copyrighted third-party assets or real-person likenesses.
4. **Dev-Only Pages:** Gate development previews behind `import.meta.env.DEV` so they never ship in `dist/`.
5. **No Secrets:** Never commit `.env*`, API tokens, account identifiers, or local user paths.

## Required Checks Before Opening a PR

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

For UI changes, verify both desktop (`1440px`) and mobile (`390px`) layouts render cleanly without horizontal overflow or unexpected vertical scrolling during active play.
