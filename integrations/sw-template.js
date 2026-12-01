// =====================================================================
// Service worker della guida "Arrampicare nei Monti Martani"
// FILE GENERATO a ogni build da integrations/service-worker.mjs
// (il modello è integrations/sw-template.js): non modificarlo in dist/.
//
// Strategie:
//  - Pagine: prima la rete (gli aggiornamenti arrivano subito); se la rete
//    manca o è lenta si usa la copia salvata.
//  - CSS/JS/font/icone: salvati all'installazione.
//  - Foto: copia salvata se presente, altrimenti rete + salvataggio.
//  - Schede in PDF: sempre dalla rete (si rifanno a ogni pubblicazione in cui la
//    scheda cambia); senza rete l'ultima copia scaricata (max MAX_PDF).
//  - Tasselli mappa: quelli scaricati con «Scarica tutto per l'offline» stanno in
//    OFFLINE_TILE_CACHE e non si cancellano; gli altri si salvano man mano che si
//    consultano (max MAX_TILES). Si salvano solo risposte leggibili (CORS): quelle
//    "opache" occuperebbero nella quota circa 100 volte il loro peso.
// =====================================================================
const VERSION = '__VERSION__';
const BASE = __BASE__;
const CORE_CACHE = `martani-core-${VERSION}`;
const IMAGE_CACHE = 'martani-images-v2'; // deve coincidere con src/scripts/app.js
const TILE_CACHE = 'martani-tiles-v2';
const OFFLINE_TILE_CACHE = 'martani-tiles-offline-v1'; // deve coincidere con src/scripts/app.js
const MAX_TILES = 400;
const PDF_CACHE = 'martani-pdf-v1';
const MAX_PDF = 15;
// Con campo scarso: dopo 2 secondi senza risposta si usa la copia salvata
const NETWORK_TIMEOUT_MS = 2000;
const TILE_HOSTS = ['tile.opentopomap.org', 'server.arcgisonline.com'];

const CORE_ASSETS = __CORE_ASSETS__;

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then(cache => cache.addAll(CORE_ASSETS.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Le vecchie cache (es. martani-tiles-v1 con i tasselli opachi) vengono cancellate
    const keep = new Set([CORE_CACHE, IMAGE_CACHE, TILE_CACHE, OFFLINE_TILE_CACHE, PDF_CACHE]);
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('martani-') && !keep.has(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (!url.pathname.startsWith(BASE)) return;
    if (url.pathname.startsWith(BASE + 'admin/')) return; // editor: sempre dalla rete
    if (url.pathname.endsWith('.pdf')) {
      event.respondWith(networkFirstPdf(req));
    } else if (req.mode === 'navigate') {
      event.respondWith(networkFirstPage(req));
    } else if (/\.(webp|avif|jpe?g|png|gif)$/i.test(url.pathname) && !url.pathname.startsWith(BASE + 'icons/')) {
      event.respondWith(cacheFirstImage(req));
    } else if (url.pathname.startsWith(BASE + '_astro/')) {
      event.respondWith(cacheFirst(req, CORE_CACHE)); // file con hash nel nome: non cambiano mai
    } else {
      event.respondWith(staleWhileRevalidate(req, CORE_CACHE));
    }
    return;
  }

  if (TILE_HOSTS.some(h => url.hostname.endsWith(h))) {
    event.respondWith(tileResponse(req));
  }
});

async function cachedPage(cache, url) {
  const u = new URL(url);
  u.search = '';
  u.hash = '';
  const candidates = [u.href];
  if (!u.pathname.endsWith('/') && !/\.[a-z0-9]+$/i.test(u.pathname)) candidates.push(u.href + '/');
  for (const c of candidates) {
    const hit = await cache.match(c, { ignoreVary: true });
    if (hit) return hit;
  }
  return null;
}

async function networkFirstPage(req) {
  const cache = await caches.open(CORE_CACHE);
  // cache: 'no-cache' → il browser chiede sempre al server se la pagina è cambiata
  // (GitHub Pages altrimenti permette di riusare una copia vecchia fino a 10 minuti)
  const network = fetch(req, { cache: 'no-cache' }).then(resp => {
    if (resp.ok && resp.type === 'basic') {
      const u = new URL(req.url);
      u.search = '';
      cache.put(u.href, resp.clone());
    }
    return resp;
  });
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
  } catch (e) { /* rete assente */ }
  const cached = await cachedPage(cache, req.url);
  if (cached) return cached;
  try {
    return await network;
  } catch (e) {
    return (await cache.match(BASE + '404.html', { ignoreVary: true })) || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreSearch: true, ignoreVary: true });
  const network = fetch(req).then(resp => {
    if (resp.ok) cache.put(req, resp.clone());
    return resp;
  }).catch(() => cached);
  return cached || network;
}

// Schede in PDF: la versione aggiornata dalla rete (cache: 'no-cache' → niente copie
// vecchie nella cache del browser); senza rete l'ultima scaricata
async function networkFirstPdf(req) {
  const cache = await caches.open(PDF_CACHE);
  const u = new URL(req.url);
  u.search = '';
  try {
    const resp = await fetch(u.href, { cache: 'no-cache', credentials: 'same-origin' });
    if (resp.ok) cache.put(u.href, resp.clone()).then(() => trimCache(cache, MAX_PDF)).catch(() => {});
    return resp;
  } catch (e) {
    return (await cache.match(u.href, { ignoreVary: true })) || new Response('', { status: 504, statusText: 'Offline' });
  }
}

// ignoreVary: alcuni server rispondono "Vary: Origin" e gli script di modulo e i font
// vengono richiesti con l'intestazione Origin, il precache no: senza ignoreVary la
// copia salvata non verrebbe trovata e la pagina offline resterebbe senza script e font.
async function cacheFirst(req, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req, { ignoreVary: true });
  if (cached) return cached;
  try {
    const resp = await fetch(req);
    if (resp.ok) {
      cache.put(req, resp.clone()).then(() => maxEntries && trimCache(cache, maxEntries)).catch(() => {});
    }
    return resp;
  } catch (e) {
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

// Tasselli: prima quelli scaricati per l'offline, poi quelli visti di recente, poi la rete
async function tileResponse(req) {
  const offline = await caches.open(OFFLINE_TILE_CACHE);
  const hit = await offline.match(req.url, { ignoreVary: true });
  if (hit) return hit;
  // Richieste fatte dal download «Scarica tutto» (fetch, non <img>): le salva già la pagina
  // in OFFLINE_TILE_CACHE, qui passano dritte alla rete per non tenerne due copie
  if (req.destination !== 'image') return fetch(req);
  return cacheFirst(req, TILE_CACHE, MAX_TILES);
}

// Foto: come cacheFirst, ma se offline manca la misura richiesta (srcset) ne usa
// un'altra già salvata della stessa foto. In _astro/ le varianti di una foto hanno
// lo stesso nome fino all'ultimo "_" (es. parete.AbC123_xYz.webp).
async function cacheFirstImage(req) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(req, { ignoreVary: true });
  if (cached) return cached;
  try {
    const resp = await fetch(req);
    if (resp.ok) cache.put(req, resp.clone()).catch(() => {});
    return resp;
  } catch (e) {
    const path = new URL(req.url).pathname;
    const cut = path.lastIndexOf('_');
    if (cut > path.lastIndexOf('/')) {
      const prefix = path.slice(0, cut + 1);
      for (const key of await cache.keys()) {
        if (new URL(key.url).pathname.startsWith(prefix)) return cache.match(key);
      }
    }
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - maxEntries; i++) await cache.delete(keys[i]);
}
