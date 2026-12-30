const SHELL_CACHE = 'chess-shell-v1';
const RUNTIME_CACHE = 'chess-runtime-v1';

async function loadPrecacheList() {
  try {
    const res = await fetch('/pwa-precache.json', { cache: 'no-store' });
    if (!res.ok) return { coreShell: ['/'], onDemandLarge: [] };
    return await res.json();
  } catch {
    return { coreShell: ['/'], onDemandLarge: [] };
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const manifest = await loadPrecacheList();
      const cache = await caches.open(SHELL_CACHE);
      const urls = Array.isArray(manifest.coreShell) ? manifest.coreShell : ['/'];
      await Promise.allSettled(
        urls.map(async (url) => {
          try {
            const res = await fetch(url, { cache: 'no-cache' });
            if (!res.ok) return;
            // Re-wrap redirected responses (e.g. /index.html -> / on edge hosts) so
            // offline navigation never receives a response with redirected=true.
            const cleanRes = res.redirected
              ? new Response(await res.arrayBuffer(), {
                  status: res.status,
                  statusText: res.statusText,
                  headers: res.headers,
                })
              : res;
            await cache.put(url, cleanRes);
          } catch {
            // Skip individual optional entry on flaky connection
          }
        })
      );
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== SHELL_CACHE && k !== RUNTIME_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

function isOnDemandCacheablePath(pathname) {
  return (
    pathname.startsWith('/stockfish/') ||
    pathname.startsWith('/assets/audio/') ||
    pathname.startsWith('/assets/sheets/') ||
    pathname.startsWith('/assets/bots/thumbs/') ||
    pathname.startsWith('/assets/avatars/thumbs/')
  );
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'PREFETCH_OFFLINE_ASSETS') {
    const replyPort = event.ports && event.ports[0];
    event.waitUntil(
      (async () => {
        try {
          const manifest = await loadPrecacheList();
          const list = Array.isArray(manifest.onDemandLarge) ? manifest.onDemandLarge : [];
          const cache = await caches.open(RUNTIME_CACHE);
          let cached = 0;
          await Promise.all(
            list.map(async (url) => {
              const existing = await cache.match(url, { ignoreVary: true });
              if (existing) {
                cached += 1;
                return;
              }
              const res = await fetch(url);
              if (res.ok) {
                await cache.put(url, res);
                cached += 1;
              }
            })
          );
          replyPort?.postMessage({ ok: true, count: cached, total: list.length });
        } catch (err) {
          replyPort?.postMessage({ ok: false, error: String(err) });
        }
      })()
    );
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API calls, WebSockets, or precache control JSON
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws/') ||
    url.pathname === '/pwa-precache.json' ||
    request.headers.get('Upgrade') === 'websocket'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkRes = await fetch(request);
          return networkRes;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const matched =
            (await cache.match('/', { ignoreVary: true })) ||
            (await cache.match('/index.html', { ignoreVary: true }));
          if (matched) {
            return matched.redirected
              ? new Response(await matched.arrayBuffer(), {
                  status: matched.status,
                  statusText: matched.statusText,
                  headers: matched.headers,
                })
              : matched;
          }
          return new Response(
            'Offline — open the Chess homepage once while online to enable offline play.',
            {
              status: 503,
              headers: { 'Content-Type': 'text/plain' },
            }
          );
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const shellMatch = await caches.match(request, { ignoreSearch: false, ignoreVary: true });
      if (shellMatch) return shellMatch;

      const networkRes = await fetch(request);
      if (
        networkRes.ok &&
        (url.pathname.startsWith('/assets/') || isOnDemandCacheablePath(url.pathname)) &&
        !url.pathname.endsWith('.png')
      ) {
        // Cache static assets and lazy-loaded Stockfish/audio/sheets when first used.
        // Note: large 512x512 original PNGs in /avatars/ and /bots/ are not used at runtime,
        // while /stockfish/*.wasm & icon PNGs cache cleanly below.
        const runtime = await caches.open(RUNTIME_CACHE);
        void runtime.put(request, networkRes.clone());
      } else if (
        networkRes.ok &&
        (url.pathname.startsWith('/stockfish/') || url.pathname === '/assets/icon-192.png' || url.pathname === '/assets/icon-512.png')
      ) {
        const runtime = await caches.open(RUNTIME_CACHE);
        void runtime.put(request, networkRes.clone());
      }
      return networkRes;
    })()
  );
});

