# Third-Party Licenses & Attribution

## Application & Assets Overview

- **Application source code:** GNU General Public License v3.0 (`LICENSE`)
- **Original visual artwork & sprite sheets:** All rights reserved (`ARTWORK-LICENSE.md`)
- **Bundled sound effects sprite (`public/assets/audio/sfx-sprite.*`):** CC0 1.0 Public Domain (listed below)

---

## Stockfish.js (`stockfish.js` v10.0.2)

- **License:** GNU General Public License v3.0 (GPL-3.0)
- **Full License Text:** [Copying.txt](public/stockfish/Copying.txt)
- **Source Code:**
  - `stockfish.js` (JavaScript / WebAssembly port by Niklas Fiekas & nmrugg): https://github.com/niklasf/stockfish.js
  - Multi-variant Stockfish fork (Daniel Dugovic): https://github.com/ddugovic/Stockfish
  - Upstream Stockfish engine (T. Romstad, M. Costalba, J. Kiiski, G. Linscott, and contributors): https://github.com/official-stockfish/Stockfish
- **Usage:** Loaded dynamically in a dedicated single-threaded Web Worker (`/stockfish/stockfish.wasm.js` + `/stockfish/stockfish.wasm`) only when Bot mode is opened, communicating via UCI commands.

---

## Runtime Libraries

| Package | Version | License | Repository |
| --- | --- | --- | --- |
| `chess.js` | 1.4.0 | BSD-2-Clause | https://github.com/jhlywa/chess.js |
| `pixi.js` | 8.24.0 | MIT | https://github.com/pixijs/pixijs |
| `howler` | 2.2.4 | MIT | https://github.com/goldfire/howler.js |
| `react` / `react-dom` | 19.3.1 | MIT | https://github.com/facebook/react |

---

## Typography

- **Plus Jakarta Sans** (`public/fonts/jakarta-*.woff2`) — SIL Open Font License 1.1 — https://github.com/tokotype/PlusJakartaSans

---

## Sound Effects (CC0 1.0 Public Domain)

All sound cues in `public/assets/audio/sfx-sprite.mp3` and `public/assets/audio/sfx-sprite.webm` are built from verified CC0 1.0 public-domain recordings:

- **Wood move placement (take 1):** mh2o (CC0 1.0) — https://freesound.org/people/mh2o/sounds/351518/
- **Wood move placement (take 2):** Kenney, 50 RPG Sound Effects (CC0 1.0) — https://opengameart.org/content/50-rpg-sound-effects
- **Wood move placement (take 3):** rubberduck, 100 CC0 SFX (CC0 1.0) — https://opengameart.org/content/100-cc0-sfx
- **Capture knock (take 1):** alegemaate (CC0 1.0) — https://freesound.org/people/alegemaate/sounds/364699/
- **Capture knock (take 2):** rubberduck, 100 CC0 SFX #2 (CC0 1.0) — https://opengameart.org/content/100-cc0-sfx-2
- **Capture knock (take 3):** rubberduck, 75 CC0 breaking/falling/hit SFX (CC0 1.0) — https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx
- **Soft check cue & clock alert:** OpenGameArt CC0 Bell & UI Notification Packs — https://opengameart.org/content/bell-dingschimes
- **Interface click & start chime:** OpenGameArt UI Sound Effects (CC0 1.0) — https://opengameart.org/content/ui-sound-effects-button-clicks-user-feedback-notifications
- **Match end cadence & victory fanfare:** FlabbyWalls, Win Jingle (CC0 1.0) — https://opengameart.org/content/win-jingle
- **Blades, swings, impacts, thunder, glass & air whooshes:** rubberduck & Kenney, 80 CC0 RPG SFX (CC0 1.0) — https://opengameart.org/content/80-cc0-rpg-sfx
- **Magic shimmer, freeze, ice shatter & electric arc:** OpenGameArt CC0 Magic Spell SFX (CC0 1.0) — https://opengameart.org/content/magic-spell-sfx
- **Horse trot, whinny, horn, cannon, war drums & heartbeat:** tuesdayal & OpenGameArt CC0 contributors — https://freesound.org/people/tuesdayal/sounds/114586/
