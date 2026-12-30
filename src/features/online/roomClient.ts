import type {
  CreateRoomRequestBody,
  JoinRoomRequestBody,
  RoomErrorResponse,
  RoomJoinSuccessResponse,
} from './protocol.ts';

function workerHttpBase(): string {
  const envUrl = import.meta.env.VITE_WORKER_URL as string | undefined;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.replace(/\/+$/, '');
  }
  return '';
}

export function resolveRoomWsUrl(roomCode: string): string {
  const base = workerHttpBase();
  if (base) {
    const wsBase = base.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    return `${wsBase}/ws/room/${encodeURIComponent(roomCode)}`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/room/${encodeURIComponent(roomCode)}`;
}

async function postRoomJson<TReq, TRes>(
  path: string,
  body: TReq
): Promise<{ ok: true; data: TRes } | { ok: false; status: number; error: RoomErrorResponse }> {
  let response: Response;
  try {
    response = await fetch(`${workerHttpBase()}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: {
        error: 'worker_unreachable',
        message:
          'Unable to reach the online room Worker. Make sure local Worker dev is running (`npm run dev:worker`).',
      },
    };
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const err = parsed as Partial<RoomErrorResponse> | null;
    return {
      ok: false,
      status: response.status,
      error: {
        error: err?.error ?? 'request_failed',
        message: err?.message ?? `Server responded with HTTP ${response.status}.`,
      },
    };
  }

  return { ok: true, data: parsed as TRes };
}

export function createOnlineRoom(body: CreateRoomRequestBody) {
  return postRoomJson<CreateRoomRequestBody, RoomJoinSuccessResponse>('/api/rooms', body);
}

export function joinOnlineRoom(roomCode: string, body: JoinRoomRequestBody) {
  return postRoomJson<JoinRoomRequestBody, RoomJoinSuccessResponse>(
    `/api/rooms/${encodeURIComponent(roomCode)}/join`,
    body
  );
}

