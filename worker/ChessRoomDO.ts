import { DurableObject } from 'cloudflare:workers';
import {
  ONLINE_MAX_WS_MESSAGE_BYTES,
  ONLINE_RATE_LIMIT_MAX_MESSAGES,
  ONLINE_RATE_LIMIT_WINDOW_MS,
  isValidColorChoice,
  isValidTimeControlId,
  type ClientWsMessage,
  type CreateRoomRequestBody,
  type JoinRoomRequestBody,
  type RoomSeat,
  type ServerWsMessage,
} from '../src/features/online/protocol.ts';
import {
  applyDrawOffer,
  applyDrawResponse,
  applyPlayerMove,
  applyRematchRequest,
  applyResign,
  authenticateSeatToken,
  computeNextAlarmAt,
  createRoomState,
  joinOrReconnectRoom,
  processRoomAlarm,
  setSeatConnection,
  toPublicRoomState,
  type PersistedRoomState,
} from './roomLogic.ts';

export interface Env {
  CHESS_ROOMS: DurableObjectNamespace<ChessRoomDO>;
  ASSETS?: Fetcher;
}

interface SocketAttachment {
  seat: RoomSeat | null;
  authenticated: boolean;
  rateTimestamps: number[];
}

export class ChessRoomDO extends DurableObject<Env> {
  private room: PersistedRoomState | null = null;
  private textDecoder = new TextDecoder();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          json TEXT NOT NULL
        )
      `);
      const rows = this.ctx.storage.sql
        .exec<{ json: string }>('SELECT json FROM room_state WHERE id = 1')
        .toArray();
      if (rows.length > 0) {
        try {
          this.room = JSON.parse(rows[0].json) as PersistedRoomState;
          this.reconcileLiveConnections();
        } catch {
          this.room = null;
        }
      }
    });
  }

  private persist(): void {
    if (!this.room) return;
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO room_state (id, json) VALUES (1, ?)',
      JSON.stringify(this.room)
    );
  }

  private async syncAlarm(): Promise<void> {
    if (!this.room) {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const nextAt = computeNextAlarmAt(this.room);
    if (nextAt === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(nextAt);
    }
  }

  private reconcileLiveConnections(): void {
    if (!this.room) return;
    const activeSeats = new Set<RoomSeat>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (att?.authenticated && att.seat) {
        activeSeats.add(att.seat);
      }
    }
    this.room.host.connected = activeSeats.has('host');
    if (this.room.guest) {
      this.room.guest.connected = activeSeats.has('guest');
    }
  }

  private broadcastState(
    reason: Extract<ServerWsMessage, { type: 'state' }>['reason'],
    now: number
  ): void {
    if (!this.room) return;
    const payload: ServerWsMessage = {
      type: 'state',
      state: toPublicRoomState(this.room, now),
      reason,
    };
    const encoded = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att?.authenticated) continue;
      try {
        ws.send(encoded);
      } catch {
        // Ignore dead socket during close transition
      }
    }
  }

  private sendTo(ws: WebSocket, msg: ServerWsMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore send error on closing socket
    }
  }

  async initRoom(
    roomCode: string,
    body: CreateRoomRequestBody
  ): Promise<{ ok: true; seat: 'host'; color: 'w' | 'b'; token: string; state: ReturnType<typeof toPublicRoomState> } | { ok: false; error: string }> {
    if (this.room) {
      return { ok: false, error: 'room_exists' };
    }
    if (!isValidTimeControlId(body.timeControlId) || !isValidColorChoice(body.colorChoice)) {
      return { ok: false, error: 'invalid_options' };
    }

    const now = Date.now();
    const { state, hostToken } = createRoomState({
      roomCode,
      timeControlId: body.timeControlId,
      colorChoice: body.colorChoice,
      profile: body.profile,
      now,
    });
    this.room = state;
    this.persist();
    await this.syncAlarm();

    return {
      ok: true,
      seat: 'host',
      color: state.host.color,
      token: hostToken,
      state: toPublicRoomState(state, now),
    };
  }

  async joinRoom(body: JoinRoomRequestBody): Promise<
    | { ok: true; roomCode: string; seat: RoomSeat; color: 'w' | 'b'; token: string; state: ReturnType<typeof toPublicRoomState> }
    | { ok: false; status: number; error: string; message: string }
  > {
    if (!this.room) {
      return {
        ok: false,
        status: 404,
        error: 'room_not_found',
        message: 'Room not found or has expired.',
      };
    }

    const now = Date.now();
    const outcome = joinOrReconnectRoom(this.room, {
      profile: body.profile,
      token: body.token,
      now,
    });

    if (!outcome.ok) {
      return outcome;
    }

    this.persist();
    await this.syncAlarm();
    if (!outcome.isReconnect) {
      this.broadcastState('presence', now);
    }

    return {
      ok: true,
      roomCode: this.room.roomCode,
      seat: outcome.seat,
      color: outcome.color,
      token: outcome.token,
      state: toPublicRoomState(this.room, now),
    };
  }

  async getPublicRoom(): Promise<ReturnType<typeof toPublicRoomState> | null> {
    if (!this.room) return null;
    this.reconcileLiveConnections();
    return toPublicRoomState(this.room, Date.now());
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade.', { status: 426 });
    }
    if (!this.room) {
      return new Response('Room not found or expired.', { status: 404 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const attachment: SocketAttachment = {
      seat: null,
      authenticated: false,
      rateTimestamps: [],
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    const byteLength =
      typeof rawMessage === 'string'
        ? new TextEncoder().encode(rawMessage).byteLength
        : rawMessage.byteLength;

    if (byteLength > ONLINE_MAX_WS_MESSAGE_BYTES) {
      this.sendTo(ws, {
        type: 'error',
        code: 'message_too_large',
        message: 'Message exceeds maximum allowed size.',
      });
      ws.close(1009, 'Message too large');
      return;
    }

    const att = (ws.deserializeAttachment() as SocketAttachment | null) ?? {
      seat: null,
      authenticated: false,
      rateTimestamps: [],
    };

    const now = Date.now();
    const recent = att.rateTimestamps.filter((ts) => now - ts < ONLINE_RATE_LIMIT_WINDOW_MS);
    recent.push(now);
    att.rateTimestamps = recent;

    if (recent.length > ONLINE_RATE_LIMIT_MAX_MESSAGES) {
      ws.serializeAttachment(att);
      this.sendTo(ws, {
        type: 'error',
        code: 'rate_limited',
        message: 'Too many messages. Please slow down.',
      });
      if (recent.length > ONLINE_RATE_LIMIT_MAX_MESSAGES * 2) {
        ws.close(4008, 'Rate limit exceeded');
      }
      return;
    }
    ws.serializeAttachment(att);

    if (!this.room) {
      this.sendTo(ws, {
        type: 'error',
        code: 'room_expired',
        message: 'Room no longer exists.',
      });
      ws.close(4004, 'Room expired');
      return;
    }

    let parsed: ClientWsMessage;
    try {
      const text =
        typeof rawMessage === 'string' ? rawMessage : this.textDecoder.decode(rawMessage);
      const obj = JSON.parse(text) as unknown;
      if (!obj || typeof obj !== 'object' || typeof (obj as { type?: unknown }).type !== 'string') {
        throw new Error('Missing type');
      }
      parsed = obj as ClientWsMessage;
    } catch {
      this.sendTo(ws, {
        type: 'error',
        code: 'invalid_json',
        message: 'Malformed message payload.',
      });
      return;
    }

    if (parsed.type === 'ping') {
      this.sendTo(ws, { type: 'pong', serverNow: now });
      return;
    }

    if (parsed.type === 'auth') {
      const seat = authenticateSeatToken(this.room, parsed.token);
      if (!seat) {
        this.sendTo(ws, {
          type: 'error',
          code: 'unauthorized',
          message: 'Invalid room token or room is full.',
        });
        ws.close(4003, 'Unauthorized');
        return;
      }

      // Close older socket for the same seat cleanly so rapid refreshes don't leave ghost disconnects.
      for (const other of this.ctx.getWebSockets()) {
        if (other === ws) continue;
        const otherAtt = other.deserializeAttachment() as SocketAttachment | null;
        if (otherAtt?.authenticated && otherAtt.seat === seat) {
          otherAtt.authenticated = false;
          other.serializeAttachment(otherAtt);
          try {
            other.close(4001, 'Superseded by newer connection');
          } catch {
            // Ignore already closing socket
          }
        }
      }

      const wasConnected =
        seat === 'host' ? this.room.host.connected : Boolean(this.room.guest?.connected);
      att.seat = seat;
      att.authenticated = true;
      ws.serializeAttachment(att);

      const connRes = setSeatConnection(this.room, seat, true, now);
      this.persist();
      await this.syncAlarm();

      this.sendTo(ws, {
        type: 'snapshot',
        seat,
        state: toPublicRoomState(this.room, now),
        isReconnect: !wasConnected || this.room.movesSan.length > 0,
      });

      if (connRes.stateChanged) {
        this.broadcastState('presence', now);
      }
      return;
    }

    if (!att.authenticated || !att.seat) {
      this.sendTo(ws, {
        type: 'error',
        code: 'unauthenticated',
        message: 'Authenticate with your private room token first.',
      });
      return;
    }

    switch (parsed.type) {
      case 'move': {
        const res = applyPlayerMove(this.room, att.seat, parsed, now);
        if (!res.ok) {
          this.sendTo(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }
        this.persist();
        await this.syncAlarm();
        this.broadcastState(res.kind === 'ended' ? 'ended' : 'move', now);
        return;
      }

      case 'draw_offer': {
        const res = applyDrawOffer(this.room, att.seat);
        if (!res.ok) {
          this.sendTo(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }
        this.persist();
        this.broadcastState('draw', now);
        return;
      }

      case 'draw_respond': {
        if (typeof parsed.accept !== 'boolean') {
          this.sendTo(ws, {
            type: 'error',
            code: 'invalid_payload',
            message: 'Missing boolean accept field.',
          });
          return;
        }
        const res = applyDrawResponse(this.room, att.seat, parsed.accept, now);
        if (!res.ok) {
          this.sendTo(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }
        this.persist();
        await this.syncAlarm();
        this.broadcastState(res.ended ? 'ended' : 'draw', now);
        return;
      }

      case 'resign': {
        const res = applyResign(this.room, att.seat, now);
        if (!res.ok) {
          this.sendTo(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }
        this.persist();
        await this.syncAlarm();
        this.broadcastState('ended', now);
        return;
      }

      case 'rematch_request': {
        const res = applyRematchRequest(this.room, att.seat, now);
        if (!res.ok) {
          this.sendTo(ws, { type: 'error', code: res.code, message: res.message });
          return;
        }
        this.persist();
        await this.syncAlarm();
        this.broadcastState(res.started ? 'rematch' : 'presence', now);
        return;
      }

      default:
        this.sendTo(ws, {
          type: 'error',
          code: 'unknown_message',
          message: 'Unsupported message type.',
        });
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  private async handleSocketDisconnect(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as SocketAttachment | null;
    if (!att?.authenticated || !att.seat || !this.room) return;
    att.authenticated = false;
    ws.serializeAttachment(att);

    // Check if another active socket already replaced this seat (avoid false offline on refresh)
    const hasReplacement = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const otherAtt = other.deserializeAttachment() as SocketAttachment | null;
      return Boolean(otherAtt?.authenticated && otherAtt.seat === att.seat);
    });
    if (hasReplacement) return;

    const now = Date.now();
    const res = setSeatConnection(this.room, att.seat, false, now);
    if (!res.stateChanged) return;

    this.persist();
    await this.syncAlarm();
    this.broadcastState(res.endedNow ? 'ended' : 'presence', now);
  }

  override async alarm(): Promise<void> {
    if (!this.room) {
      await this.ctx.storage.deleteAll();
      return;
    }

    const now = Date.now();
    const res = processRoomAlarm(this.room, now);
    if (res.deleteRoom) {
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(4004, 'Room expired');
        } catch {
          // Ignore close errors
        }
      }
      this.room = null;
      await this.ctx.storage.deleteAll();
      return;
    }

    if (res.changed) {
      this.persist();
      this.broadcastState(this.room.phase === 'ended' ? 'ended' : 'presence', now);
    }
    await this.syncAlarm();
  }
}

