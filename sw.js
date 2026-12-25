/* ==========================================================================
   MCQ Selection Studio — Service Worker (sw.js)
   100% Local, Offline-First PWA Support (Hindi Devanagari + English)
   ========================================================================== */

'use strict';

const APP_VERSION = '1.1.0';
const STATIC_CACHE = `mcq-studio-static-v${APP_VERSION}`;
const FONT_CACHE = `mcq-studio-fonts-v${APP_VERSION}`;

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg'
];

/* Install: Pre-cache core application shell */
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        APP_SHELL_ASSETS.map(async (url) => {
          try {
            const req = new Request(url, { cache: 'reload' });
            const res = await fetch(req);
            if (res && res.ok) {
              await cache.put(url, res);
            }
          } catch (_) {
            // Ignore individual fetch error (e.g., directory root on certain static hosts)
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

/* Activate: Purge old caches & immediately claim open clients */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const validCaches = new Set([STATIC_CACHE, FONT_CACHE]);
      const keys = await caches.keys();
      await Promise.all(
        keys.map((key) => {
          if (!validCaches.has(key)) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
      await self.clients.claim();
    })()
  );
});

/* Helper: Fetch with timeout for fast fallback on flaky mobile connections */
function fetchWithTimeout(request, timeoutMs = 2500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Network timeout')), timeoutMs);
    fetch(request)
      .then((response) => {
        clearTimeout(timer);
        resolve(response);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/* Fetch: Offline-ready routing without interfering with Blob/File exports */
self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle standard HTTP/HTTPS GET requests; leave blob:, data:, etc. untouched
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. Devanagari & UI Web Fonts (Google Fonts CSS & WOFF2 binaries): Cache for offline typography
  if (url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const networkRes = await fetch(request);
          if (networkRes && (networkRes.ok || networkRes.type === 'opaque')) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        } catch (_) {
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  if (url.hostname === 'fonts.googleapis.com') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(FONT_CACHE);
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);
        return cached || (await networkPromise) || new Response('', { status: 504 });
      })()
    );
    return;
  }

  // Only intercept same-origin requests beyond font CDNs
  if (url.origin !== self.location.origin) return;

  // 2. HTML Document Navigations: Fast Network-First with guaranteed offline fallback to index.html
  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        try {
          const fresh = await fetchWithTimeout(request, 2500);
          if (fresh && fresh.ok) {
            cache.put('./index.html', fresh.clone());
            return fresh;
          }
        } catch (_) {
          // Offline or slow connection: serve cached shell immediately
        }
        return (
          (await cache.match(request, { ignoreSearch: true })) ||
          (await cache.match('./index.html')) ||
          (await cache.match('./'))
        );
      })()
    );
    return;
  }

  // 3. Same-Origin Static Assets (manifest.json, icon.svg, local scripts/styles): Stale-While-Revalidate
  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(request, { ignoreSearch: true });

      const updatePromise = fetch(request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok) {
            cache.put(request, networkRes.clone());
          }
          return networkRes;
        })
        .catch(() => null);

      return cached || (await updatePromise) || new Response('Offline', { status: 503 });
    })()
  );
});

/* Message channel for seamless client updates */
self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: APP_VERSION });
  }
});
