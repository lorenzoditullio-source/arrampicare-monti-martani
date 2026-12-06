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
// La copia delle pagine porta anche il percorso della guida: due guide pubblicate dallo
// stesso account (stesso indirizzo github.io) non si cancellano a vicenda le copie
const SLUG = BASE.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'root';
const CORE_PREFIX = `martani-core-${SLUG}-`;
const CORE_CACHE = CORE_PREFIX + VERSION;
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

// Cache di versioni precedenti di questo service worker, da togliere
const LEGACY = k => k === 'martani-tiles-v1' || k === 'martani-images-v1' || /^martani-core-[0-9a-f]{12}$/.test(k);

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Delle copie delle pagine di questa guida si tiene anche la versione precedente: le
    // pagine già aperte prima dell'aggiornamento continuano a trovare i loro CSS e script
    const keys = await caches.keys();
    const mine = keys.filter(k => k.startsWith(CORE_PREFIX) && k !== CORE_CACHE);
    const previous = await previousCore(mine);
    await Promise.all(keys.filter(k => LEGACY(k) || (mine.includes(k) && k !== previous)).map(k => caches.delete(k)));
    await self.clients.claim();
    await pruneOfflineCaches();
  })());
});

// La versione precedente è quella attiva fino a ora: l'ultima creata fra le altre
async function previousCore(names) {
  if (names.length <= 1) return names[0] || null;
  const stamp = async n => {
    const r = await (await caches.open(n)).match(BASE + 'offline-images.json', { ignoreVary: true });
    return r ? Date.parse(r.headers.get('date') || '') || 0 : 0;
  };
  const times = await Promise.all(names.map(stamp));
  return names[times.indexOf(Math.max(...times))];
}

// Foto e mappe che nessuna pagina usa più (foto cambiate, ricodificate o tolte; riquadri
// fuori dalla nuova lista) lasciano posto: altrimenti lo spazio occupato cresce a ogni
// aggiornamento. Restano le foto in lista e le altre misure delle stesse foto.
async function pruneOfflineCaches() {
  try {
    const core = await caches.open(CORE_CACHE);
    const list = async name => { const r = await core.match(BASE + name, { ignoreVary: true }); return r ? r.json() : null; };
    const [photos, tiles] = await Promise.all([list('offline-images.json'), list('offline-tiles.json')]);
    if (photos) {
      const exact = new Set(photos.map(u => new URL(u, self.location.origin).pathname));
      const prefixes = new Set([...exact].map(photoPrefix).filter(Boolean));
      const images = await caches.open(IMAGE_CACHE);
      for (const req of await images.keys()) {
        const path = new URL(req.url).pathname;
        if (!path.startsWith(BASE)) continue; // foto di un'altra guida sullo stesso indirizzo
        if (!exact.has(path) && !prefixes.has(photoPrefix(path))) await images.delete(req);
      }
    }
    if (tiles) {
      const wanted = new Set(tiles);
      const offline = await caches.open(OFFLINE_TILE_CACHE);
      // Solo se la lista ha qualche riquadro in comune: i riquadri sono uguali per tutte le
      // guide della zona, e un'altra guida sullo stesso indirizzo potrebbe averne altri
      const keys = await offline.keys();
      if (keys.some(k => wanted.has(k.url))) {
        for (const req of keys) if (!wanted.has(req.url)) await offline.delete(req);
      }
    }
  } catch (e) { /* si riprova al prossimo aggiornamento */ }
}

// Nome di una foto senza la parte che cambia fra le misure (parete.AbC123_xYz.webp → parete.AbC123_)
function photoPrefix(path) {
  const cut = path.lastIndexOf('_');
  return cut > path.lastIndexOf('/') ? path.slice(0, cut + 1) : null;
}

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
      event.respondWith(cacheFirstAstro(req)); // file con hash nel nome: non cambiano mai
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

// Le pagine NON si salvano qui: la copia di ogni pagina sta nella cache della sua versione,
// insieme ai CSS e agli script di quella versione. Salvare qui una pagina arrivata dalla
// rete (magari di una versione nuova non ancora installata) la lascerebbe senza i suoi file.
async function networkFirstPage(req) {
  const cache = await caches.open(CORE_CACHE);
  // cache: 'no-cache' → il browser chiede sempre al server se la pagina è cambiata
  // (GitHub Pages altrimenti permette di riusare una copia vecchia fino a 10 minuti)
  const network = fetch(req, { cache: 'no-cache' });
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS));
  // Un errore del server (500, 502, 503…) vale come rete assente: meglio la copia salvata
  const serverError = r => r && r.status >= 500;
  try {
    const first = await Promise.race([network, timeout]);
    if (first && !serverError(first)) return first;
  } catch (e) { /* rete assente */ }
  const cached = await cachedPage(cache, req.url);
  if (cached) return cached;
  try {
    return await network;
  } catch (e) {
    return (await cache.match(BASE + '404.html', { ignoreVary: true })) || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

// File di _astro/: nella versione attuale o, per le pagine aperte prima di un
// aggiornamento, in quella precedente (stesso nome = stesso contenuto)
async function cacheFirstAstro(req) {
  const own = await caches.match(req, { cacheName: CORE_CACHE, ignoreVary: true });
  if (own) return own;
  for (const name of await caches.keys()) {
    if (!name.startsWith(CORE_PREFIX) || name === CORE_CACHE) continue;
    const hit = await (await caches.open(name)).match(req, { ignoreVary: true });
    if (hit) return hit;
  }
  return cacheFirst(req, CORE_CACHE);
}

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  // Senza ignoreSearch: un file chiesto con ?v=… (aggiornamento) non riceve la copia vecchia
  const cached = await cache.match(req, { ignoreVary: true });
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
// Solo per le immagini mostrate nella pagina: il download «Scarica tutto» (fetch, non
// <img>) deve sapere che quella misura non è arrivata, non salvarne un'altra al suo posto.
async function cacheFirstImage(req) {
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(req, { ignoreVary: true });
  if (cached) return cached;
  try {
    const resp = await fetch(req);
    if (resp.ok) cache.put(req, resp.clone()).catch(() => {});
    return resp;
  } catch (e) {
    const prefix = req.destination === 'image' ? photoPrefix(new URL(req.url).pathname) : null;
    if (prefix) {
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
