import {
  isValidColorChoice,
  isValidRoomCode,
  isValidTimeControlId,
  normalizeRoomCode,
  type CreateRoomRequestBody,
  type JoinRoomRequestBody,
} from '../src/features/online/protocol.ts';
import { ChessRoomDO, type Env } from './ChessRoomDO.ts';
import { generateRoomCode } from './roomLogic.ts';

export { ChessRoomDO };

const MAX_HTTP_BODY_BYTES = 4096;

function securityHeaders(): Record<string, string> {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  };
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...securityHeaders(),
      ...corsHeaders(),
    },
  });
}

async function readBoundedJson<T>(request: Request): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const lenHeader = request.headers.get('Content-Length');
  if (lenHeader && Number(lenHeader) > MAX_HTTP_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'body_too_large', message: 'Request body too large.' }, 413),
    };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_HTTP_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: 'body_too_large', message: 'Request body too large.' }, 413),
    };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: 'invalid_json', message: 'Invalid JSON request.' }, 400),
    };
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, service: 'chess-online-worker' });
    }

    // POST /api/rooms — create a new private room DO
    if (pathname === '/api/rooms' && request.method === 'POST') {
      const bodyRes = await readBoundedJson<Partial<CreateRoomRequestBody>>(request);
      if (!bodyRes.ok) return bodyRes.response;

      const body = bodyRes.data;
      if (
        !isValidTimeControlId(body.timeControlId) ||
        !isValidColorChoice(body.colorChoice)
      ) {
        return jsonResponse(
          { error: 'invalid_options', message: 'Choose a valid time control and colour.' },
          400
        );
      }

      // Collision-safe room creation
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const roomCode = generateRoomCode(10);
        const stub = env.CHESS_ROOMS.getByName(roomCode);
        const res = await stub.initRoom(roomCode, {
          timeControlId: body.timeControlId,
          colorChoice: body.colorChoice,
          profile: body.profile ?? { id: 'host', name: 'Player', avatarUrl: '', elo: 1200 },
        });
        if (res.ok) {
          return jsonResponse({
            roomCode,
            seat: res.seat,
            color: res.color,
            token: res.token,
            state: res.state,
          });
        }
      }

      return jsonResponse(
        { error: 'room_init_failed', message: 'Unable to allocate room code. Please try again.' },
        500
      );
    }

    // Match /api/rooms/:code or /api/rooms/:code/join
    const apiMatch = /^\/api\/rooms\/([A-Za-z0-9]+)(\/join)?$/.exec(pathname);
    if (apiMatch) {
      const normalizedCode = normalizeRoomCode(apiMatch[1]);
      if (!isValidRoomCode(normalizedCode)) {
        return jsonResponse(
          { error: 'invalid_room_code', message: 'Invalid room code format.' },
          400
        );
      }

      const stub = env.CHESS_ROOMS.getByName(normalizedCode);

      if (!apiMatch[2] && request.method === 'GET') {
        const state = await stub.getPublicRoom();
        if (!state) {
          return jsonResponse(
            { error: 'room_not_found', message: 'Room not found or expired.' },
            404
          );
        }
        return jsonResponse({ state });
      }

      if (apiMatch[2] === '/join' && request.method === 'POST') {
        const bodyRes = await readBoundedJson<Partial<JoinRoomRequestBody>>(request);
        if (!bodyRes.ok) return bodyRes.response;

        const joinRes = await stub.joinRoom({
          profile: bodyRes.data.profile ?? { id: 'guest', name: 'Opponent', avatarUrl: '', elo: 1200 },
          token: bodyRes.data.token,
        });
        if (!joinRes.ok) {
          return jsonResponse(
            { error: joinRes.error, message: joinRes.message },
            joinRes.status
          );
        }
        return jsonResponse({
          roomCode: joinRes.roomCode,
          seat: joinRes.seat,
          color: joinRes.color,
          token: joinRes.token,
          state: joinRes.state,
        });
      }
    }

    // WebSocket upgrade: /ws/room/:code
    const wsMatch = /^\/ws\/room\/([A-Za-z0-9]+)$/.exec(pathname);
    if (wsMatch) {
      const normalizedCode = normalizeRoomCode(wsMatch[1]);
      if (!isValidRoomCode(normalizedCode)) {
        return new Response('Invalid room code.', { status: 400 });
      }
      const stub = env.CHESS_ROOMS.getByName(normalizedCode);
      return stub.fetch(request);
    }

    if (pathname.startsWith('/api/') || pathname.startsWith('/ws/')) {
      return jsonResponse({ error: 'not_found', message: 'Route not found.' }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: 'not_found', message: 'Route not found.' }, 404);
  },
};

