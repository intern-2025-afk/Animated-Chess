# Security Policy

## Reporting a Vulnerability

Please report security issues privately through GitHub's private vulnerability reporting form rather than opening a public issue:

- **Private Advisory URL:** https://github.com/intern-2025-afk/Animated-Chess/security/advisories/new

Include steps to reproduce the issue, affected files or endpoints, and potential impact. We aim to acknowledge reports within 7 days and coordinate a fix before public disclosure.

## Supported Versions

Only the latest `1.x` release and `main` branch receive security fixes:

| Version | Supported |
| --- | --- |
| `1.0.x` | Yes |

## Security Design

- **No Persistent User Data:** There are no accounts, passwords, databases, or stored match logs. Local offline recovery expires after 5 minutes, and online rooms expire automatically.
- **Server Authority:** Online matches validate all moves and clocks inside `ChessRoomDO` (`worker/ChessRoomDO.ts`, `worker/roomLogic.ts`) using `chess.js`.
- **Bounded Inputs & Rate Limiting:** HTTP JSON bodies are capped at `4096` bytes, WebSocket frames at `2048` bytes, WebSocket traffic at `18` messages per `3000 ms`, and player profiles are sanitized against static asset allowlists.
- **Transport & Static Headers:** Production static responses enforce `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and strict `Permissions-Policy`.
- **Development Pages Excluded:** Development test views (`AnimationPreviewPage`, `SoundTestPage`) are gated behind `import.meta.env.DEV` and excluded from production builds.

