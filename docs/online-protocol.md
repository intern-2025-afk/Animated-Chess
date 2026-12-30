# Online Multiplayer Protocol

Online rooms run on Cloudflare Workers (`worker/index.ts`) and Durable Objects (`worker/ChessRoomDO.ts`, `worker/roomLogic.ts`) using WebSocket hibernation. All protocol types and constants live in `src/features/online/protocol.ts`.

## Constants & Limits

| Constant | Value | Purpose |
| --- | --- | --- |
| `ROOM_CODE_REGEX` | `/^[A-Z2-9]{8,12}$/` | Crockford-style base32 room codes (`generateRoomCode(10)`) |
| `MAX_HTTP_BODY_BYTES` | `4096` bytes | Bounded JSON body read on REST room endpoints |
| `ONLINE_MAX_WS_MESSAGE_BYTES` | `2048` bytes | WebSocket frame size cap (`1009` close on breach) |
| `ONLINE_RATE_LIMIT_MAX_MESSAGES` | `18` per `3000 ms` | Sliding-window WebSocket rate limiter (`4008` close on sustained abuse) |
| `ONLINE_CAPTURE_HOLD_MS` | `5150 ms` | Server clock hold window while capture animation plays on clients |
| `ONLINE_RECONNECT_WINDOW_MS` | `60000 ms` | Disconnect grace timer before forfeit (`disconnect_forfeit`) |
| `ONLINE_ABANDONED_ROOM_EXPIRY_MS` | `300000 ms` | Idle waiting room deletion via DO alarm |
| `ONLINE_ENDED_CLEANUP_MS` | `60000 ms` | Room deletion after match end (`ONLINE_POST_GAME_IDLE_MS = 300000 ms`) |

## HTTP Endpoints

1. **`GET /api/health`**
   - Returns `200 OK` `{ "ok": true, "service": "chess-online-worker" }`.
2. **`POST /api/rooms`**
   - Body: `{ timeControlId, colorChoice, profile }`.
   - Allocates a 10-character room code, initializes `ChessRoomDO`, returns `{ roomCode, seat: "host", color, token, state }`.
3. **`GET /api/rooms/:code`**
   - Returns `{ state }` for an active room or `404` `{ error: "room_not_found" }`.
4. **`POST /api/rooms/:code/join`**
   - Body: `{ profile, token? }`.
   - Reconnects an existing seat if `token` matches in constant time (`timingSafeEqualStrings`), assigns `guest` seat with unique sanitized avatar/name if waiting, or rejects a 3rd player politely.
5. **`GET /ws/room/:code`**
   - Expects `Upgrade: websocket`; accepts and hibernates socket in `ChessRoomDO`.

## WebSocket Messages

### Client -> Server (`ClientWsMessage`)

- `{ type: "auth", token }` — Required first authenticated handshake; supersedes older sockets on the same seat and replies with `{ type: "snapshot", seat, state, isReconnect }`.
- `{ type: "move", from, to, promotion?, expectedPly? }` — Server validates move legality with `chess.js`, updates clocks (accounting for `captureHoldUntil`), computes deterministic presentation seed & `AnimationId` when capturing or mating, persists to DO SQLite (`room_state`), updates DO alarm, and broadcasts `state`.
- `{ type: "draw_offer" }` — Records active draw offer for the sender's color.
- `{ type: "draw_respond", accept }` — Accepts draw (ends match) or clears draw offer.
- `{ type: "resign" }` — Ends match immediately in opponent's favor.
- `{ type: "rematch_request" }` — Records rematch vote; starts reversed-color game when both seats agree.
- `{ type: "ping" }` — Returns `{ type: "pong", serverNow }`.

### Server -> Client (`ServerWsMessage`)

- `{ type: "snapshot", seat, state, isReconnect }`
- `{ type: "state", state, reason }` (`"move" | "presence" | "draw" | "ended" | "rematch"`)
- `{ type: "pong", serverNow }`
- `{ type: "error", code, message }`

