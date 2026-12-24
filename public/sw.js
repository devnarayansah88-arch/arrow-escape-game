/* Arrow Escape – Mind Challenge Service Worker */
const BUILD_VERSION = '__BUILD_VERSION__';
const STATIC_CACHE = `arrow-escape-static-${BUILD_VERSION}`;
const RUNTIME_CACHE = `arrow-escape-runtime-${BUILD_VERSION}`;
const MAX_RUNTIME_ENTRIES = 80;

// All core precache URLs resolve directly with HTTP 200 (no redirects) on Cloudflare Pages.
const CORE_PRECACHE = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/maskable-icon-192x192.png',
  '/icons/maskable-icon-512x512.png',
  '/icons/apple-touch-icon.png',
];

// Vite injects exact hashed /assets/*.js and /assets/*.css paths during `npm run build`.
// Keeping a valid array literal here ensures public/sw.js is valid JS even before build.
const BUILD_ASSETS = /* __PRECACHE_ASSETS__ */ [];

const PRECACHE_URLS = Array.from(new Set([...CORE_PRECACHE, ...BUILD_ASSETS]));

const OFFLINE_FALLBACK_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#EEF2F7" />
    <title>Offline – Arrow Escape</title>
    <style>
      body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#EEF2F7;color:#132033;font-family:system-ui,-apple-system,sans-serif;text-align:center}
      .card{max-width:340px;width:100%;background:#fff;border:1px solid #D4DCE7;border-radius:24px;padding:32px 24px}
      h1{margin:0 0 8px;font-size:22px}
      p{margin:0 0 20px;font-size:14px;line-height:1.5;color:#5B6B82}
      button{width:100%;height:46px;border:0;border-radius:14px;background:#1D4ED8;color:#fff;font-size:15px;font-weight:700;cursor:pointer}
    </style>
  </head>
  <body>
    <main class="card">
      <h1>You are offline</h1>
      <p>Reconnect to the internet and tap below to return to Arrow Escape.</p>
      <button type="button" onclick="window.location.href='/'">Try Again</button>
    </main>
  </body>
</html>`;

function isCacheableResponse(response) {
  if (!response || response.status !== 200) return false;
  return response.type === 'basic';
}

async function normalizeResponse(response) {
  if (!response.redirected) return response;
  const body = await response.clone().arrayBuffer();
  const headers = new Headers(response.headers);
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const removeCount = keys.length - maxEntries;
  for (let i = 0; i < removeCount; i++) {
    await cache.delete(keys[i]);
  }
}

async function precacheOne(cache, url) {
  try {
    const req = new Request(url, { cache: 'reload', redirect: 'follow' });
    const res = await fetch(req);
    if (isCacheableResponse(res)) {
      const clean = await normalizeResponse(res);
      await cache.put(url, clean);
    }
  } catch {
    // Allow install to finish even if a single non-critical request fails temporarily
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.all(PRECACHE_URLS.map((url) => precacheOne(cache, url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([STATIC_CACHE, RUNTIME_CACHE]);
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !validCaches.has(key)).map((key) => caches.delete(key))
      );
      await trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES);
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

  // Skip all cross-origin requests (never cache third-party or opaque responses)
  if (url.origin !== self.location.origin) return;

  // Never intercept the Service Worker script or TWA verification files
  if (url.pathname === '/sw.js' || url.pathname.startsWith('/.well-known/')) {
    return;
  }

  // HTML navigation requests: Network First -> cached app shell '/' -> inline offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const networkResponse = await fetch(request, { redirect: 'follow' });
          if (isCacheableResponse(networkResponse)) {
            const clean = await normalizeResponse(networkResponse);
            const cache = await caches.open(STATIC_CACHE);
            await cache.put('/', clean.clone());
            return clean;
          }
          return networkResponse;
        } catch {
          const staticCache = await caches.open(STATIC_CACHE);
          const cachedShell = await staticCache.match('/');
          if (cachedShell) return cachedShell;
          return new Response(OFFLINE_FALLBACK_HTML, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  // Web App Manifest: Stale-While-Revalidate
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      (async () => {
        const staticCache = await caches.open(STATIC_CACHE);
        const cached = await staticCache.match(request);
        const networkPromise = fetch(request)
          .then(async (res) => {
            if (isCacheableResponse(res)) {
              const clean = await normalizeResponse(res);
              await staticCache.put(request, clean.clone());
              return clean;
            }
            return res;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        return (await networkPromise) || new Response('', { status: 503, statusText: 'Offline' });
      })()
    );
    return;
  }

  // Hashed Vite bundles (/assets/*) and static icons: Cache First
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/icon.svg'
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isCacheableResponse(response)) {
            const clean = await normalizeResponse(response);
            const isCorePrecached = PRECACHE_URLS.includes(url.pathname);
            const targetCache = isCorePrecached ? STATIC_CACHE : RUNTIME_CACHE;
            const cache = await caches.open(targetCache);
            await cache.put(request, clean.clone());
            if (targetCache === RUNTIME_CACHE) {
              trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES).catch(() => {});
            }
            return clean;
          }
          return response;
        } catch {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })()
    );
  }
});
