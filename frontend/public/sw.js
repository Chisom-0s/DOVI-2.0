const SW_VERSION = '1.1.0';
const CACHE_NAME = 'dovi-pwa-cache-v7';
const ASSETS_TO_CACHE = [
  '/',
  '/manifest.json',
  '/logo.jpg?v=2',
  '/logo-192.png',
  '/logo-512.png',
  '/favicon.svg',
];

const OFFLINE_FALLBACK_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Dovi — Offline</title></head><body style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;background:#ffffff;color:#111827"><div><h1 style="margin:0 0 8px;font-size:20px">You are offline</h1><p style="margin:0;color:#4b5563;font-size:14px">Please reconnect to the internet and refresh Dovi.</p></div></body></html>';

/**
 * Controlled install lifecycle:
 * - Pre-caches core shell & PWA icons safely in the background.
 * - Does NOT call self.skipWaiting() unconditionally, so returning customers
 *   on active tabs (e.g. checkout/payment) are never hijacked mid-session.
 * - First-time visitors activate automatically (no previous controller exists).
 * - Returning visitors transition cleanly when the app posts { type: 'SKIP_WAITING' }.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        ASSETS_TO_CACHE.map((url) =>
          cache.add(url).catch((err) => {
            console.warn(`Failed to cache PWA asset on install: ${url}`, err);
          })
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'GET_SW_VERSION') {
    const reply = {
      type: 'SW_VERSION',
      version: SW_VERSION,
      cacheName: CACHE_NAME,
    };
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage(reply);
    } else if (event.source && typeof event.source.postMessage === 'function') {
      event.source.postMessage(reply);
    }
  }
});

// Fetch event handler: Network-First for HTML & static assets, NEVER cache APIs or /version.json
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith('http')) return;

  const reqUrl = new URL(event.request.url);

  // Never intercept API requests, version manifests, health checks, or live chat
  if (
    reqUrl.pathname === '/version.json' ||
    event.request.url.includes('/api/') ||
    event.request.url.includes('/health/') ||
    event.request.url.includes('smartsupp')
  ) {
    return;
  }

  // Navigation requests (HTML documents): NETWORK-FIRST with guaranteed valid offline fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(event.request).then((matched) => {
            if (matched) return matched;
            return caches.match('/').then(
              (rootCached) =>
                rootCached ||
                new Response(OFFLINE_FALLBACK_HTML, {
                  status: 503,
                  headers: { 'Content-Type': 'text/html; charset=utf-8' },
                })
            );
          })
        )
    );
    return;
  }

  // Immutable proxied product & CMS media (/r2-media/...): Cache-First for instant repeat loads
  if (reqUrl.origin === self.location.origin && reqUrl.pathname.startsWith('/r2-media/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          const ct = (response.headers.get('content-type') || '').toLowerCase();
          if (response.status === 200 && ct.startsWith('image/')) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Static assets (hashed JS, CSS, images, manifest): Network first, falling back to cache
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const isAsset = reqUrl.pathname.match(/\.(png|jpg|jpeg|svg|css|js|woff2?|json)$/i);
          if (isAsset) {
            const responseToCache = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, responseToCache);
            });
          }
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then(
          (cached) => cached || new Response('', { status: 503, statusText: 'Offline' })
        )
      )
  );
});
