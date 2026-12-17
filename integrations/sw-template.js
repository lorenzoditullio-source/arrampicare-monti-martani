// =====================================================================
// Service worker della guida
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
// Identificativo della guida (site-config.mjs): prefisso di tutte le copie salvate
const STORE = __STORE__;
// La copia delle pagine porta anche il percorso della guida, scritto per intero: due guide
// pubblicate dallo stesso account (stesso indirizzo github.io) non si cancellano a vicenda
// le copie, nemmeno con percorsi simili ('/guida/' e '/guida-sud/')
const CORE_PREFIX = `${STORE}-core:${BASE}:`;
const CORE_CACHE = CORE_PREFIX + VERSION;
const isCore = k => k.startsWith(`${STORE}-core`);
// Nome usato dalla versione precedente di questo service worker, per la stessa guida
const OLD_SLUG = BASE.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'root';
const OLD_CORE = new RegExp(`^${STORE}-core-${OLD_SLUG}-[0-9a-f]{12}$`);
const IMAGE_CACHE = `${STORE}-images-v2`; // deve coincidere con src/scripts/app.js
const TILE_CACHE = `${STORE}-tiles-v2`;
const OFFLINE_TILE_CACHE = `${STORE}-tiles-offline-v1`; // deve coincidere con src/scripts/app.js
const MAX_TILES = 400;
const PDF_CACHE = `${STORE}-pdf-v1`;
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

// Cache di versioni precedenti di questo service worker, da togliere: copie delle pagine
// senza percorso della guida e foto/mappe/schede con un nome che non si usa più
const CURRENT = [IMAGE_CACHE, TILE_CACHE, OFFLINE_TILE_CACHE, PDF_CACHE];
const LEGACY = k => new RegExp(`^${STORE}-core-[0-9a-f]{12}$`).test(k)
  || (new RegExp(`^${STORE}-(images|tiles|pdf)-`).test(k) && !CURRENT.includes(k));

self.addEventListener('activate', event => {
  const activated = (async () => {
    // Delle copie delle pagine di questa guida si tiene anche la versione precedente: le
    // pagine già aperte prima dell'aggiornamento continuano a trovare i loro CSS e script
    const keys = await caches.keys();
    const mine = keys.filter(k => k !== CORE_CACHE && (k.startsWith(CORE_PREFIX) || OLD_CORE.test(k)));
    const previous = await previousCore(mine);
    await Promise.all(keys.filter(k => LEGACY(k) || (mine.includes(k) && k !== previous)).map(k => caches.delete(k)));
    await self.clients.claim();
  })();
  event.waitUntil(activated);
  // La pulizia di foto e mappe dopo l'attivazione: le pagine aperte non la aspettano
  // (se il browser la interrompe, si rifà al prossimo aggiornamento)
  activated.then(pruneOfflineCaches, () => {});
});

// La versione precedente è quella attiva fino a ora: l'ultima creata fra le altre
async function previousCore(names) {
  if (names.length <= 1) return names[0] || null;
  const stamp = async n => {
    const r = await (await caches.open(n)).match(BASE + 'offline-images.json', { ignoreVary: true });
    return r ? Date.parse(r.headers.get('date') || '') || 0 : 0;
  };
  const times = await Promise.all(names.map(stamp));
  // A pari data vale l'ultima creata (caches.keys() le elenca in ordine di creazione)
  let best = 0;
  times.forEach((t, i) => { if (t >= times[best]) best = i; });
  return names[best];
}

// Foto e mappe che nessuna pagina usa più (foto cambiate, ricodificate o tolte; riquadri
// fuori dalla nuova lista) lasciano posto: altrimenti lo spazio occupato cresce a ogni
// aggiornamento. Restano le foto in lista e le altre misure delle stesse foto.
// Foto e mappe stanno in cache comuni a tutte le guide dello stesso indirizzo: si tiene
// tutto ciò che è nelle liste di una qualunque guida installata (della nostra solo la
// versione nuova, delle altre ogni copia trovata).
async function pruneOfflineCaches() {
  try {
    const photos = new Set();
    const tiles = new Set();
    const own = new Set(); // liste trovate nella nostra versione nuova
    for (const name of await caches.keys()) {
      if (!isCore(name) || (name !== CORE_CACHE && (name.startsWith(CORE_PREFIX) || OLD_CORE.test(name)))) continue;
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const path = new URL(req.url).pathname;
        const target = path.endsWith('/offline-images.json') ? photos : path.endsWith('/offline-tiles.json') ? tiles : null;
        if (!target) continue;
        const r = await cache.match(req, { ignoreVary: true });
        const list = r ? await r.json() : null;
        if (!Array.isArray(list)) continue;
        list.forEach(u => target.add(target === photos ? new URL(u, self.location.origin).pathname : u));
        if (name === CORE_CACHE) own.add(target);
      }
    }
    // Senza la nostra lista non si cancella niente di quel tipo
    if (own.has(photos)) {
      const prefixes = new Set([...photos].map(photoPrefix).filter(Boolean));
      const images = await caches.open(IMAGE_CACHE);
      for (const req of await images.keys()) {
        const path = new URL(req.url).pathname;
        if (!photos.has(path) && !prefixes.has(photoPrefix(path))) await images.delete(req);
      }
    }
    if (own.has(tiles)) {
      const offline = await caches.open(OFFLINE_TILE_CACHE);
      for (const req of await offline.keys()) if (!tiles.has(req.url)) await offline.delete(req);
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
    if (!(name.startsWith(CORE_PREFIX) || OLD_CORE.test(name)) || name === CORE_CACHE) continue;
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

// Schede in PDF (e documento del metodo): la versione aggiornata dalla rete (cache: 'no-cache'
// → niente copie vecchie nella cache del browser); senza rete l'ultima scaricata
async function networkFirstPdf(req) {
  const cache = await caches.open(PDF_CACHE);
  const u = new URL(req.url);
  u.search = '';
  try {
    const resp = await fetch(u.href, { cache: 'no-cache', credentials: 'same-origin' });
    if (resp.ok) cache.put(u.href, resp.clone()).then(() => trimCache(cache, MAX_PDF)).catch(() => {});
    return resp;
  } catch (e) {
    const hit = await cache.match(u.href, { ignoreVary: true });
    if (hit) return hit;
    // Aperto come pagina (link, nuova finestra): un messaggio invece della pagina bianca.
    // Chi lo scarica dal codice (condivisione della scheda) riceve l'errore e lo gestisce.
    if (req.mode === 'navigate') return offlinePdfPage();
    return new Response('', { status: 504, statusText: 'Offline' });
  }
}

function offlinePdfPage() {
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Senza rete</title>
<style>
body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 16px/1.5 system-ui, -apple-system, sans-serif; background: #fafaf9; color: #1c1917; }
main { max-width: 340px; padding: 24px; }
h1 { margin: 0 0 8px; font-size: 20px; line-height: 1.3; }
p { margin: 0 0 20px; color: #44403c; }
a { display: inline-block; padding: 12px 18px; border-radius: 14px; background: #1c1917; color: #fff; font-weight: 700; text-decoration: none; }
@media (prefers-color-scheme: dark) { body { background: #0c0a09; color: #f5f5f4; } p { color: #d6d3d1; } a { background: #f5f5f4; color: #1c1917; } }
</style></head><body><main>
<h1>Senza rete il documento non si apre</h1>
<p>Riprova quando hai campo.</p>
<a href="${BASE}">Torna alla guida</a>
</main></body></html>`;
  return new Response(html, { status: 503, statusText: 'Offline', headers: { 'Content-Type': 'text/html; charset=utf-8' } });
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
