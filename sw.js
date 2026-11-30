// =====================================================================
// Service worker della guida "Arrampicare nei Monti Martani"
//
// Strategie:
//  - Pagina (index.html): prima la rete (così gli aggiornamenti arrivano subito),
//    se la rete manca o è troppo lenta si usa la copia salvata.
//  - CSS/JS/font/icone: copia salvata subito + aggiornamento in background.
//  - Foto (images/): copia salvata se presente, altrimenti rete e salvataggio.
//  - Tasselli mappa: salvati man mano che si consultano (max MAX_TILES).
//
// A ogni rilascio che cambia i file in CORE_ASSETS incrementa VERSION.
// =====================================================================
const VERSION = '2.2.0';
const CORE_CACHE = `martani-core-${VERSION}`;
const IMAGE_CACHE = 'martani-images-v1';   // deve coincidere con PWA_IMAGE_CACHE in assets/js/pwa.js
const TILE_CACHE = 'martani-tiles-v1';
const MAX_TILES = 150;
const NETWORK_TIMEOUT_MS = 3500;

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/app.css',
  './assets/js/pwa.js',
  './assets/vendor/leaflet/leaflet.js',
  './assets/vendor/leaflet/leaflet.css',
  './assets/fonts/inter-latin-wght-normal.woff2',
  './assets/fonts/inter-latin-ext-wght-normal.woff2',
  './assets/fonts/jetbrains-mono-latin-wght-normal.woff2',
  './assets/icons/favicon.svg',
  './assets/icons/favicon-32.png',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
];

const TILE_HOSTS = ['tile.opentopomap.org', 'server.arcgisonline.com'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then(cache => cache.addAll(CORE_ASSETS.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter(k => k.startsWith('martani-core-') && k !== CORE_CACHE).map(k => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (req.mode === 'navigate') {
    event.respondWith(networkFirstPage(req));
    return;
  }

  if (url.origin === self.location.origin) {
    if (url.pathname.includes('/images/')) {
      event.respondWith(cacheFirst(req, IMAGE_CACHE));
    } else {
      event.respondWith(staleWhileRevalidate(req, CORE_CACHE));
    }
    return;
  }

  if (TILE_HOSTS.some(h => url.hostname.endsWith(h))) {
    event.respondWith(cacheFirst(req, TILE_CACHE, MAX_TILES));
  }
});

async function networkFirstPage(req) {
  const cache = await caches.open(CORE_CACHE);
  const path = new URL(req.url).pathname;
  // La guida (./ o ./index.html, con qualsiasi ?parametro) è salvata sempre come ./index.html;
  // le altre pagine (es. edit.html) con il proprio indirizzo.
  const isGuide = path.endsWith('/') || path.endsWith('/index.html');
  const key = isGuide ? './index.html' : req;
  const network = fetch(req).then(resp => {
    if (resp.ok) cache.put(key, resp.clone());
    return resp;
  });
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
  } catch (e) { /* rete assente: si passa alla copia salvata */ }
  const cached = await cache.match(key, { ignoreSearch: true });
  if (cached) return cached;
  return network; // nessuna copia: attende comunque la rete
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req).then(resp => {
    if (resp.ok) cache.put(req, resp.clone());
    return resp;
  }).catch(() => cached);
  return cached || network;
}

async function cacheFirst(req, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const resp = await fetch(req);
    if (resp.ok || resp.type === 'opaque') {
      cache.put(req, resp.clone()).then(() => maxEntries && trimCache(cache, maxEntries)).catch(() => {});
    }
    return resp;
  } catch (e) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - maxEntries; i++) await cache.delete(keys[i]);
}
