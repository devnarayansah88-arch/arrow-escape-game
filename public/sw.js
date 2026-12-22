/* Arrow Escape – Mind Challenge Service Worker */
const BUILD_VERSION = '__BUILD_VERSION__';
const STATIC_CACHE = `arrow-escape-static-${BUILD_VERSION}`;
const RUNTIME_CACHE = `arrow-escape-runtime-${BUILD_VERSION}`;
const FONT_CACHE = 'arrow-escape-fonts-v1';

const MAX_RUNTIME_ENTRIES = 60;
const MAX_FONT_ENTRIES = 20;

const CORE_PRECACHE = [
  '/',
  '/offline.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/maskable-icon-192x192.png',
  '/icons/maskable-icon-512x512.png',
  '/icons/apple-touch-icon.png',
];

// Vite injects exact hashed /assets/*.js and /assets/*.css paths at build time.
const BUILD_ASSETS = __PRECACHE_ASSETS__;

const PRECACHE_URLS = Array.from(
  new Set([...CORE_PRECACHE, ...(Array.isArray(BUILD_ASSETS) ? BUILD_ASSETS : [])])
);

function isCacheableResponse(response, allowCors = false) {
  if (!response || response.status !== 200) return false;
  if (response.type === 'opaque' || response.type === 'error') return false;
  if (allowCors) {
    return response.type === 'basic' || response.type === 'cors';
  }
  return response.type === 'basic';
}

/**
 * Strips the `redirected` flag so Cloudflare Pages responses (e.g. clean URL
 * redirects) never trigger Chromium's Service Worker navigation redirect error.
 */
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
    // Allow install to succeed even if one non-critical asset is temporarily unreachable
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.all(PRECACHE_URLS.map((url) => precacheOne(cache, url)));
      // Activate smoothly when no older worker controls pages, or let client trigger SKIP_WAITING
      if (!self.registration.active) {
        await self.skipWaiting();
      }
    })()
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([STATIC_CACHE, RUNTIME_CACHE, FONT_CACHE]);
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => !validCaches.has(key)).map((key) => caches.delete(key))
      );
      await trimCache(RUNTIME_CACHE, MAX_RUNTIME_ENTRIES);
      await trimCache(FONT_CACHE, MAX_FONT_ENTRIES);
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

  // Only handle http(s) requests
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;

  // Never intercept service worker script itself or .well-known TWA verification files
  if (
    url.origin === self.location.origin &&
    (url.pathname === '/sw.js' || url.pathname.startsWith('/.well-known/'))
  ) {
    return;
  }

  // Google Fonts: Cache First with strict non-opaque check and bounded cache
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isCacheableResponse(response, true)) {
            const cache = await caches.open(FONT_CACHE);
            await cache.put(request, response.clone());
            trimCache(FONT_CACHE, MAX_FONT_ENTRIES).catch(() => {});
          }
          return response;
        } catch {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // Ignore other cross-origin requests
  if (url.origin !== self.location.origin) return;

  // HTML Navigation: Network First -> cached app shell '/' -> branded '/offline.html'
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
          const offlineFallback = await staticCache.match('/offline.html');
          if (offlineFallback) return offlineFallback;
          return new Response('You are offline. Please reconnect to play Arrow Escape.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  // Manifest: Stale-While-Revalidate so updates propagate without breaking offline installability
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      (async () => {
        const staticCache = await caches.open(STATIC_CACHE);
        const cached = await staticCache.match(request);
        const fetchPromise = fetch(request)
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
          event.waitUntil(fetchPromise);
          return cached;
        }
        return (await fetchPromise) || new Response('', { status: 503, statusText: 'Offline' });
      })()
    );
    return;
  }

  // Static versioned bundles (/assets/*) and icons: Cache First
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/icon.svg' ||
    url.pathname === '/offline.html'
  ) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (isCacheableResponse(response)) {
            const clean = await normalizeResponse(response);
            const targetCache = url.pathname.startsWith('/assets/')
              ? STATIC_CACHE
              : RUNTIME_CACHE;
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
    return;
  }
});
