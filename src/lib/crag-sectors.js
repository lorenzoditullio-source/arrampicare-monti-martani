// Settori di una falesia: zone della parete che possono essere in posti diversi.
// Ogni settore ha un nome e, facoltativi, posizione, esposizione, sole, tempo dal
// parcheggio, indicazioni e foto (cragSectors nel file della falesia).
// Le vie dell'elenco (cragRoutes) indicano il loro settore con sectorTag.
// I settori scritti solo nelle vie (senza dati) compaiono lo stesso: così le
// falesie già inserite hanno subito i loro settori. Le vie si numerano dentro
// ogni settore nell'ordine dell'elenco: da sinistra a destra.
// Usato dal sito, dalla scheda da stampare e dall'editor.

/** Chiave per confrontare i nomi: maiuscole, spazi e apostrofi non contano */
export const sectorKey = name => String(name ?? '').trim().replace(/\s+/g, ' ').replace(/[’`]/g, "'").toLowerCase();

const INFO = ['exposure', 'sun', 'approachTime', 'approach'];

/** Vero se il settore ha qualche dato oltre al nome */
export const sectorHasInfo = s => !!(s && (hasGps(s) || s.photo?.src || INFO.some(k => String(s[k] ?? '').trim())));

export const hasGps = s => typeof s?.gps?.lat === 'number' && typeof s?.gps?.lng === 'number';

export const OTHER_ROUTES = 'Altre vie';

/**
 * Settori di una falesia con le loro vie.
 * @param {{cragSectors?: object[], cragRoutes?: object[]}} d dati della falesia
 * @returns {{ name, key, num, saved, other, routes: {route, index, num}[], ...dati }[]}
 *   num: numero del settore (1, 2…; null per «Altre vie»); index: posizione della via in cragRoutes.
 */
export function cragSectorList(d) {
  const routes = d?.cragRoutes || [];
  const list = [];
  const byKey = new Map();
  for (const s of d?.cragSectors || []) {
    const key = sectorKey(s.name);
    if (!key || byKey.has(key)) continue;
    const sector = { ...s, name: String(s.name).trim(), key, saved: true, other: false, routes: [] };
    byKey.set(key, sector);
    list.push(sector);
  }
  // Settori scritti solo nelle vie, nell'ordine in cui compaiono
  for (const r of routes) {
    const key = sectorKey(r.sectorTag);
    if (!key || byKey.has(key)) continue;
    const sector = { name: String(r.sectorTag).trim(), key, saved: false, other: false, routes: [] };
    byKey.set(key, sector);
    list.push(sector);
  }
  let other = null;
  routes.forEach((route, index) => {
    const key = sectorKey(route.sectorTag);
    let sector = key ? byKey.get(key) : null;
    if (!sector) {
      if (!other) other = { name: OTHER_ROUTES, key: '', saved: false, other: true, routes: [] };
      sector = other;
    }
    sector.routes.push({ route, index, num: sector.routes.length + 1 });
  });
  list.forEach((s, i) => { s.num = i + 1; });
  // Le vie senza settore vanno in fondo solo se esistono settori veri
  if (other && list.length) { other.num = null; list.push(other); }
  return list;
}

/**
 * Vero se la scheda deve mostrare i settori: almeno due settori, oppure uno con dei dati.
 */
export function showSectors(list) {
  const named = list.filter(s => !s.other);
  return named.length >= 2 || named.some(sectorHasInfo);
}

/** Numero di ogni via dentro il suo settore, nell'ordine di cragRoutes (null senza settori) */
export function cragRouteNumbers(d) {
  const list = cragSectorList(d);
  const out = (d?.cragRoutes || []).map(() => null);
  if (!list.length) return out;
  for (const s of list) for (const r of s.routes) out[r.index] = r.num;
  return out;
}

/**
 * Settori da salvare nel file, nell'ordine scelto e senza campi vuoti.
 * Se nessun settore ha dati e l'ordine è quello dell'elenco vie non serve scrivere
 * niente (i settori si ricavano dalle vie); altrimenti si salvano tutti, così
 * l'ordine resta quello scelto.
 */
export function serializeSectors(sectors = [], routes = []) {
  const used = new Set(routes.map(r => sectorKey(r.sectorTag)).filter(Boolean));
  const seen = new Set();
  const clean = [];
  for (const s of sectors) {
    const key = sectorKey(s.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const o = { name: String(s.name).trim().replace(/\s+/g, ' ') };
    if (hasGps(s)) o.gps = { lat: Math.round(s.gps.lat * 1e5) / 1e5, lng: Math.round(s.gps.lng * 1e5) / 1e5 };
    for (const k of INFO) { const v = String(s[k] ?? '').trim(); if (v) o[k] = v; }
    if (s.photo?.src) o.photo = { src: s.photo.src, caption: s.photo.caption || '' };
    // Un settore senza dati e senza vie non serve
    if (!sectorHasInfo(o) && !used.has(key)) continue;
    clean.push(o);
  }
  const natural = cragSectorList({ cragRoutes: routes }).filter(s => !s.other).map(s => s.key);
  const sameOrder = clean.length === natural.length && clean.every((s, i) => sectorKey(s.name) === natural[i]);
  if (sameOrder && !clean.some(sectorHasInfo)) return [];
  return clean;
}
