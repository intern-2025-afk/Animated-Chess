# Capture Animations & Performance

Capture presentation runs in a lazy-loaded PixiJS v8 stage (`src/features/animations/`) overlays on top of the board without blocking initial load or first capture readiness.

## Motion Modes (`MotionMode`)

Resolved in `src/features/settings/storage.ts` and `src/features/animations/camera.ts`:

- **`system` (default):** Mirrors `(prefers-reduced-motion: reduce)`.
- **`full`:** Full camera zoom (`2.0x`), 5-phase timeline (`anticipation` -> `approach` -> `impact` -> `reaction` -> `settle`), particle layers, and sprite sheets.
- **`reduced`:** 300 ms cross-fade with zero camera movement.
- **Disabled / All piece animations off:** Instant capture (`0 ms`), or `400 ms` fade-only fallback if a specific piece has all four animations toggled off (`fadeOnlyFallback`).
- **Quick speed setting:** Plays full capture sequences at `1.5x` playback speed.

## Timelines & Camera (`src/features/animations/camera.ts`)

- **Standard capture:** `350 ms` zoom in + `4500 ms` sequence + `300 ms` zoom out (`5150 ms` total; held server-side on online rooms via `ONLINE_CAPTURE_HOLD_MS`).
- **Checkmate Finisher:** `6000 ms` sequence. Keeps the full `1x` board view until `2800 ms`, zooms (`350 ms`) toward the mated king (never destroying or removing the king piece), and eases out to full board across `4800-6000 ms`.
- **Bounded Framing (`computeBoundedCameraTarget`):** Keeps both attacker and victim squares visible within `[0..8]` board coordinates (including en passant and corners), flipped identically for Black orientation.

## Animation Catalog (`src/features/animations/catalog.ts`)

25 animations chosen by the capturing piece (no immediate repeats per piece, deterministic seeded PRNG `prng.ts`):

- **Pawn:** `spear-thrust`, `dagger-backstab`, `shield-bash`, `pawn-uprising`
- **Knight:** `cavalry-charge`, `horse-stomp`, `tornado-sweep`, `spin-slash`
- **Bishop:** `holy-beam`, `lightning-strike`, `soul-extraction`, `celestial-ascension`
- **Rook:** `tower-crush`, `cannon-blast`, `catapult-strike`, `earthquake-swallow`
- **Queen:** `magic-burst`, `freeze-and-shatter`, `black-hole-vortex`, `meteor-strike`
- **King:** `royal-execution`, `sword-slash`, `hammer-smash`, `trapdoor-drop`
- **Checkmate Special:** `checkmate-finisher` (triggers on checkmate even without a capture)

## Adaptive Detail Scaling (`src/features/animations/detailBenchmark.ts`)

| Profile | Max Particles | Debris Shards | Sprite Sheet Size | FPS Target | Extra FX |
| --- | --- | --- | --- | --- | --- |
| `high` | `300` | `48` | `512px` (`30 fps`) | `>= 50 fps` | Dynamic glow, light, distortion, 6 afterimages |
| `medium` | `150` | `24` | `256px` (`24 fps`) | `>= 50 fps` | Dynamic glow, 3 afterimages |
| `low` | `60` | `8` | Procedural (`0px`) | Baseline | Flat shards, fade-fall physics |

- In `auto` quality mode, a 1-second frame test runs on startup; phones and touch tablets (`isPhoneOrTouchTablet`) cap `auto` at `medium` (users can still override to `high` manually).
- If sustained frame rate drops below `45 fps` for 1 second during a capture, `auto` steps down one tier starting from the next capture.

## Sound Event Bridge (`src/features/animations/soundEvents.ts`)

Named sound events emit with exact cue timestamps, layered roles (`sharp_hit`, `low_thump`, `debris_tail`, `cue`), and stereo pan computed horizontally from the target square in `[-1, +1]`. Calling **Skip**, undo, restart, exit, or switching tabs immediately runs the animation `finish()` cleanup and stops active audio cues.

