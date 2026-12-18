// Orizzonte della parete: quanto sono alte le montagne intorno, direzione per direzione.
// Serve al sole sulla parete (src/lib/sun.js): il sole conta solo quando sta sopra il profilo.
//
// Il profilo è un elenco di 72 angoli in gradi, uno ogni 5° di azimut (0 = nord, in senso
// orario). Si calcola una volta nell'editor dal modello del terreno TINITALY 1.1 dell'INGV
// (celle di 10 m, licenza CC BY 4.0, https://tinitaly.pi.ingv.it) e si salva nella scheda:
// il sito non scarica nulla. TINITALY copre solo l'Italia.
//
// Tutto qui è puro (niente DOM): si usa nell'editor, nel sito e nei test.

export const HZ_STEP = 5;
export const HZ_N = 360 / HZ_STEP;
export const DEM_CREDIT = 'TINITALY, INGV (CC BY 4.0)';
const WCS = 'https://tinitaly.pi.ingv.it/TINItaly_1_1/wcs';
const COVERAGE = 'TINItaly_1_1__tinitaly_dem';
const NEAR = 2000; // m: riquadro vicino, alla risoluzione piena (10 m)
const FAR = 15000; // m: riquadro lontano, a 100 m
const DMIN = 15; // m: i primi metri sono la parete stessa
const EARTH = 6371000;
const rad = Math.PI / 180;

/** Coordinate UTM (WGS84) di un punto, nel fuso dato (TINITALY è tutto nel fuso 32) */
export function utm(lat, lng, zone = 32) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const phi = lat * rad, dl = (lng - (zone * 6 - 183)) * rad;
  const s = Math.sin(phi), c = Math.cos(phi), t = Math.tan(phi);
  const N = a / Math.sqrt(1 - e2 * s * s), T = t * t, C = ep2 * c * c, A = c * dl;
  const M = a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256) * phi
    - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi)
    + (15 * e2 * e2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi)
    - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
  const e = k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120) + 500000;
  const n = k0 * (M + N * t * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
  return { e, n };
}

/** Angolo (gradi) fra il nord della griglia UTM e il nord vero nel punto */
export function gridConvergence(lat, lng, zone = 32) {
  return Math.atan(Math.tan((lng - (zone * 6 - 183)) * rad) * Math.sin(lat * rad)) / rad;
}

/** Indirizzo del riquadro di quote (GeoTIFF) largo 2·half metri intorno al punto UTM.
 *  scale < 1 riduce la risoluzione (0.1 = celle di 100 m). */
export function demUrl(e, n, half, scale = 1) {
  const r = v => Math.round(v);
  return `${WCS}?service=WCS&version=2.0.1&request=GetCoverage&coverageId=${COVERAGE}&format=image/tiff`
    + `&subset=E(${r(e - half)},${r(e + half)})&subset=N(${r(n - half)},${r(n + half)})${scale < 1 ? `&scalefactor=${scale}` : ''}`;
}

/** Legge un GeoTIFF di quote (un solo canale, numeri con la virgola, non compresso,
 *  a strisce o a piastrelle): { w, h, data, e0, n0, dx, dy, nodata }.
 *  e0/n0 sono l'angolo in alto a sinistra; dx/dy il lato delle celle in metri. */
export function parseDem(buffer) {
  const v = new DataView(buffer);
  const bo = v.getUint16(0);
  if (bo !== 0x4949 && bo !== 0x4d4d) throw new Error('Non è un file TIFF');
  const le = bo === 0x4949;
  if (v.getUint16(2, le) !== 42) throw new Error('TIFF non riconosciuto');
  const ifd = v.getUint32(4, le);
  const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8 };
  const tags = {};
  for (let i = 0, n = v.getUint16(ifd, le); i < n; i++) {
    const p = ifd + 2 + i * 12;
    const tag = v.getUint16(p, le), type = v.getUint16(p + 2, le), count = v.getUint32(p + 4, le);
    const size = SIZE[type];
    if (!size) continue;
    const at = size * count <= 4 ? p + 8 : v.getUint32(p + 8, le);
    const out = [];
    for (let k = 0; k < count; k++) {
      const o = at + k * size;
      out.push(type === 3 ? v.getUint16(o, le) : type === 4 ? v.getUint32(o, le) : type === 12 ? v.getFloat64(o, le) : type === 11 ? v.getFloat32(o, le) : v.getUint8(o));
    }
    tags[tag] = out;
  }
  const w = tags[256]?.[0], h = tags[257]?.[0], bits = tags[258]?.[0];
  if (!w || !h) throw new Error('TIFF senza dimensioni');
  if ((tags[259]?.[0] ?? 1) !== 1) throw new Error('TIFF compresso: non lo so leggere');
  if ((tags[277]?.[0] ?? 1) !== 1 || tags[339]?.[0] !== 3 || (bits !== 32 && bits !== 64)) throw new Error('Il TIFF non contiene quote');
  const bytes = bits / 8;
  const read = bits === 32 ? o => v.getFloat32(o, le) : o => v.getFloat64(o, le);
  const data = new Float32Array(w * h);
  const tiled = !!tags[322];
  const bw = tiled ? tags[322][0] : w, bh = tiled ? tags[323][0] : (tags[278]?.[0] ?? h);
  const offsets = tiled ? tags[324] : tags[273];
  if (!offsets) throw new Error('TIFF senza dati');
  const across = Math.ceil(w / bw);
  offsets.forEach((off, b) => {
    const x0 = (b % across) * bw, y0 = Math.floor(b / across) * bh;
    // nelle strisce l'ultima è più corta; le piastrelle sono sempre intere
    for (let y = 0; y < bh && y0 + y < h; y++) {
      const row = off + y * bw * bytes;
      for (let x = 0; x < bw && x0 + x < w; x++) data[(y0 + y) * w + x0 + x] = read(row + x * bytes);
    }
  });
  // posizione: scala + punto d'appoggio, oppure matrice (così la manda TINITALY)
  const sc = tags[33550], tp = tags[33922], mt = tags[34264];
  let e0, n0, dx, dy;
  if (mt?.length >= 8 && !mt[1] && !mt[4]) { dx = mt[0]; dy = -mt[5]; e0 = mt[3]; n0 = mt[7]; }
  else if (sc && tp) { dx = sc[0]; dy = sc[1]; e0 = tp[3] - tp[0] * dx; n0 = tp[4] + tp[1] * dy; }
  else throw new Error('TIFF senza posizione');
  if (!(dx > 0 && dy > 0)) throw new Error('TIFF senza posizione');
  const nd = tags[42113] ? Number(String.fromCharCode(...tags[42113].filter(Boolean))) : -9999;
  return { w, h, data, e0, n0, dx, dy, nodata: Number.isFinite(nd) ? nd : -9999 };
}

/** Quota nel punto UTM (media pesata delle 4 celle intorno); NaN fuori dal riquadro o senza dato */
export function demHeight(dem, e, n) {
  const c = (e - dem.e0) / dem.dx - 0.5, r = (dem.n0 - n) / dem.dy - 0.5;
  if (!(c >= 0 && r >= 0 && c <= dem.w - 1 && r <= dem.h - 1)) return NaN;
  const c0 = Math.min(Math.floor(c), dem.w - 2), r0 = Math.min(Math.floor(r), dem.h - 2);
  const fc = c - c0, fr = r - r0, i = r0 * dem.w + c0;
  const a = dem.data[i], b = dem.data[i + 1], d = dem.data[i + dem.w], g = dem.data[i + dem.w + 1];
  const bad = dem.nodata + 1; // mare e bordi: -9999
  if (a < bad || b < bad || d < bad || g < bad) return NaN;
  return a * (1 - fc) * (1 - fr) + b * fc * (1 - fr) + d * (1 - fc) * fr + g * fc * fr;
}

/** Profilo dell'orizzonte visto da zObs metri di quota sopra il punto.
 *  near: riquadro fitto intorno al punto; far (facoltativo): riquadro largo e rado.
 *  Torna 72 angoli in gradi (mezzo grado di precisione, mai sotto zero). */
export function horizonProfile({ near, far = null, lat, lng, zObs, zone = 32 }) {
  const { e, n } = utm(lat, lng, zone);
  const conv = gridConvergence(lat, lng, zone);
  const nearMax = Math.min(near.w * near.dx, near.h * near.dy) / 2 - near.dx;
  const farMax = far ? Math.min(far.w * far.dx, far.h * far.dy) / 2 - far.dx : 0;
  const out = [];
  for (let k = 0; k < HZ_N; k++) {
    const g = (k * HZ_STEP - conv) * rad, sx = Math.sin(g), cy = Math.cos(g);
    let best = 0;
    const look = (dem, d) => {
      const z = demHeight(dem, e + d * sx, n + d * cy);
      if (Number.isNaN(z)) return;
      // la Terra è curva e l'aria piega un po' la luce: da lontano le cime sembrano più basse
      const t = (z - (d * d) / (2 * EARTH) * 0.87 - zObs) / d;
      if (t > best) best = t;
    };
    for (let d = DMIN; d < nearMax; d += near.dx / 2) look(near, d);
    if (far) for (let d = Math.max(nearMax, far.dx); d < farMax; d += far.dx / 2) look(far, d);
    out.push(Math.round(Math.atan(best) / rad * 2) / 2);
  }
  return out;
}

/** Vero se l'elenco è un profilo valido (72 numeri fra 0 e 90) */
export const isProfile = p => Array.isArray(p) && p.length === HZ_N && p.every(v => Number.isFinite(v) && v >= 0 && v <= 90);

/** Altezza dell'orizzonte (gradi) nella direzione az. scale è la correzione a mano in
 *  percento (100 = com'è). Senza profilo valido: 0. */
export function horizonAt(profile, az, scale = 100) {
  if (!isProfile(profile)) return 0;
  const i = (((az % 360) + 360) % 360) / HZ_STEP, k = Math.floor(i);
  const a = profile[k % HZ_N], b = profile[(k + 1) % HZ_N];
  return Math.min(90, (a + (b - a) * (i - k)) * (Number.isFinite(scale) ? scale : 100) / 100);
}

/** Dato «horizon» di una scheda pronto per i calcoli: { base, top } oppure null, con la
 *  correzione a mano (scale, in percento) già applicata. top c'è solo nelle vie lunghe,
 *  quando in uscita l'orizzonte è diverso da quello dell'attacco. */
export function horizonOf(h) {
  if (!h) return null;
  h = { ...h, base: asProfile(h.base), top: asProfile(h.top) };
  if (!h.base) return null;
  const scale = Number.isFinite(h.scale) ? Math.min(150, Math.max(50, h.scale)) : 100;
  const fit = p => p.map(v => Math.min(90, Math.round(v * scale / 100 * 2) / 2));
  const base = fit(h.base);
  const top = h.top ? fit(h.top) : null;
  return { base, top: top && top.some((v, i) => v !== base[i]) ? top : null };
}

/** Profilo scritto in un attributo della pagina («12,12.5,…») e riletto */
export const profileText = p => (isProfile(p) ? p.join(',') : '');
export function parseProfile(text) {
  if (!text) return null;
  const p = String(text).split(',').map(Number);
  return isProfile(p) ? p : null;
}
/** Profilo comunque sia scritto (elenco o testo), oppure null */
export const asProfile = v => (isProfile(v) ? v : typeof v === 'string' ? parseProfile(v) : null);

/** Dato «horizon» come si scrive nel file della scheda (profili su una riga), o null */
export function horizonData(h) {
  const base = asProfile(h?.base);
  if (!base) return null;
  const out = { base: profileText(base) };
  const top = asProfile(h.top);
  if (Number(h.rise) > 0) {
    if (top) out.top = profileText(top);
    out.rise = Math.round(Number(h.rise));
  }
  const scale = Math.round(Number(h.scale));
  if (scale >= 50 && scale <= 150 && scale !== 100) out.scale = scale;
  for (const k of ['quota', 'lat', 'lng']) if (Number.isFinite(h[k])) out[k] = h[k];
  return out;
}

/** Metri scritti in un testo («110 m», «circa 180m»): il primo numero, o null */
export function metres(text) {
  const m = String(text ?? '').match(/(\d+(?:[.,]\d+)?)/);
  const v = m ? Number(m[1].replace(',', '.')) : NaN;
  return v > 0 ? v : null;
}

const ROSE8 = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'];
/** La montagna più alta davanti alla parete (entro 85° dall'esposizione az):
 *  { deg, dir: 'sud-est' } oppure null se davanti è tutto libero */
export function highestAhead(profile, az) {
  if (!isProfile(profile) || !Number.isFinite(az)) return null;
  let best = null;
  profile.forEach((deg, k) => {
    const a = k * HZ_STEP, diff = Math.abs(((a - az) % 360 + 540) % 360 - 180);
    if (diff < 85 && deg > (best?.deg ?? 0)) best = { deg, az: a };
  });
  return best ? { deg: best.deg, dir: ROSE8[Math.round(best.az / 45) % 8] } : null;
}

/** Scarica le quote TINITALY e calcola il profilo all'attacco e, con rise > 0 (metri di
 *  dislivello della via), anche in uscita. Torna { base, top?, rise?, quota }.
 *  Fuori dall'Italia (o in mare) lancia un errore con messaggio in italiano. */
export async function fetchHorizon({ lat, lng, rise = 0, fetchFn = fetch }) {
  const { e, n } = utm(lat, lng);
  const get = async (half, scale) => {
    let res;
    try { res = await fetchFn(demUrl(e, n, half, scale)); } catch { throw new Error('Non riesco a scaricare le quote: controlla la connessione e riprova.'); }
    if (!res.ok) throw new Error('Qui le quote TINITALY non ci sono: il modello copre solo l\'Italia.');
    try { return parseDem(await res.arrayBuffer()); } catch { throw new Error('Qui le quote TINITALY non ci sono: il modello copre solo l\'Italia.'); }
  };
  const [near, far] = await Promise.all([get(NEAR, 1), get(FAR, 0.1)]);
  const quota = demHeight(near, e, n);
  if (Number.isNaN(quota)) throw new Error('Qui le quote TINITALY non ci sono: il modello copre solo l\'Italia.');
  const base = horizonProfile({ near, far, lat, lng, zObs: quota + 2 });
  const out = { base, quota: Math.round(quota) };
  if (rise > 0) {
    out.rise = Math.round(rise);
    const top = horizonProfile({ near, far, lat, lng, zObs: quota + rise });
    if (top.some((v, i) => v !== base[i])) out.top = top;
  }
  return out;
}
