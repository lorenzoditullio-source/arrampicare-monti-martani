// Avvicinamento di una via: sentiero dal parcheggio all'attacco.
// Funzioni condivise da sito ed editor: distanza, semplificazione, GPX, link di navigazione.

const R = 6371000; // raggio terrestre in metri
const rad = d => (d * Math.PI) / 180;

/** Distanza in metri tra due punti [lat, lng] */
export function haversine(a, b) {
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Lunghezza in metri di una linea [[lat, lng], …] */
export function pathLength(points) {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += haversine(points[i - 1], points[i]);
  return m;
}

/** "650 m", "1,2 km" */
export function formatDistance(m) {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}

const round5 = n => Math.round(n * 1e5) / 1e5;

/**
 * Linea completa dell'avvicinamento: parcheggio → punti del sentiero → attacco.
 * Gli estremi mancanti si saltano.
 */
export function approachLine({ parking, track = [], attacco }) {
  const line = [];
  if (parking) line.push(parking);
  line.push(...track);
  if (attacco) line.push(attacco);
  return line;
}

/**
 * Semplifica una traccia (Ramer–Douglas–Peucker) con tolleranza in metri.
 * Serve per le tracce GPX registrate, che hanno centinaia di punti.
 */
export function simplifyTrack(points, tolerance = 8) {
  if (points.length < 3) return points.slice();
  // Proiezione locale in metri (equirettangolare, precisa su pochi km)
  const lat0 = rad(points[0][0]);
  const xy = points.map(p => [rad(p[1]) * R * Math.cos(lat0), rad(p[0]) * R]);
  const keep = new Array(points.length).fill(false);
  keep[0] = keep[points.length - 1] = true;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const [ax, ay] = xy[i], [bx, by] = xy[j];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1;
    let best = -1, bestD = 0;
    for (let k = i + 1; k < j; k++) {
      const t = Math.max(0, Math.min(1, ((xy[k][0] - ax) * dx + (xy[k][1] - ay) * dy) / len2));
      const d = Math.hypot(xy[k][0] - (ax + t * dx), xy[k][1] - (ay + t * dy));
      if (d > bestD) { bestD = d; best = k; }
    }
    if (best !== -1 && bestD > tolerance) { keep[best] = true; stack.push([i, best], [best, j]); }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Legge i punti di un file GPX (tracce trkpt, percorsi rtept o waypoint wpt).
 * Funziona senza DOM (anche nei test). Restituisce [[lat, lng], …].
 */
export function parseGpx(text) {
  const pick = tag => {
    const out = [];
    const re = new RegExp(`<(?:\\w+:)?${tag}\\b([^>]*)>`, 'g');
    for (const [, attrs] of String(text).matchAll(re)) {
      const lat = /\blat\s*=\s*["']([-\d.]+)["']/.exec(attrs);
      const lon = /\blon\s*=\s*["']([-\d.]+)["']/.exec(attrs);
      if (lat && lon) out.push([Number(lat[1]), Number(lon[1])]);
    }
    return out.filter(([la, lo]) => Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180);
  };
  for (const tag of ['trkpt', 'rtept', 'wpt']) {
    const pts = pick(tag);
    if (pts.length >= 2) return pts;
  }
  throw new Error('Il file non contiene una traccia GPX');
}

const xml = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

/**
 * File GPX della via: il sentiero di accesso (parcheggio → attacco) e, se disegnato, il
 * sentiero di discesa come seconda traccia; i punti Parcheggio / Attacco come waypoint.
 */
export function buildGpx({ name, parking, parkingName = 'Parcheggio', track = [], attacco, descent = [], creator = 'Guida di arrampicata' }) {
  const line = approachLine({ parking, track, attacco });
  const withApproach = track.length > 0 || descent.length < 2;
  const wpt = (p, n) => `  <wpt lat="${round5(p[0])}" lon="${round5(p[1])}"><name>${xml(n)}</name></wpt>`;
  const trk = (title, pts) => [
    `  <trk><name>${xml(title)}</name><trkseg>`,
    ...pts.map(p => `    <trkpt lat="${round5(p[0])}" lon="${round5(p[1])}"></trkpt>`),
    '  </trkseg></trk>',
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx version="1.1" creator="${xml(creator)}" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata><name>${xml(`${withApproach ? 'Avvicinamento' : 'Discesa'} — ${name}`)}</name></metadata>`,
    ...(parking ? [wpt(parking, parkingName)] : []),
    ...(attacco ? [wpt(attacco, `Attacco — ${name}`)] : []),
    ...(withApproach ? trk(`Avvicinamento — ${name}`, line) : []),
    ...(descent.length > 1 ? trk(`Discesa — ${name}`, descent) : []),
    '</gpx>',
    '',
  ].join('\n');
}

/**
 * Link a Mapy.com che importa e mostra un file GPX pubblicato (la traccia esatta, punto per punto).
 * Documentazione: developer.mapy.com → Mapy.cz URL → /gpx. Serve l'accesso con un account Mapy.com.
 */
export function mapyGpxUrl(gpxUrl) {
  return `https://mapy.com/fnc/v1/gpx?url=${encodeURIComponent(gpxUrl)}`;
}

/**
 * Link a Mapy.com: percorso a piedi calcolato da Mapy.com dal parcheggio all'attacco, passando
 * per i punti del sentiero (max 15). Segue i sentieri di Mapy.com, non la linea disegnata.
 * Con navigate=true l'app avvia subito la navigazione (app dal 2024 in poi).
 */
export function mapyRouteUrl({ start, end, track = [], navigate = false }) {
  const ll = p => `${round5(p[1])},${round5(p[0])}`; // Mapy.com vuole longitudine,latitudine
  const step = Math.ceil(track.length / 15) || 1;
  const waypoints = track.filter((_, i) => i % step === 0).slice(0, 15);
  const q = new URLSearchParams({ mapset: 'outdoor', routeType: 'foot_hiking', start: ll(start), end: ll(end) });
  if (waypoints.length) q.set('waypoints', waypoints.map(ll).join(';'));
  if (navigate) q.set('navigate', 'true');
  return `https://mapy.com/fnc/v1/route?${q.toString().replace(/%2C/g, ',').replace(/%3B/g, ';')}`;
}

/**
 * Cosa mostrare nella mappa dell'avvicinamento di una scheda.
 * - L'attacco è "preciso" solo se le coordinate gps non coincidono (entro 25 m) con un
 *   punto della mappa generale: molte schede hanno ancora il segnaposto del settore o
 *   le coordinate del parcheggio, che non vanno spacciate per l'attacco.
 * - La distanza si mostra solo con il sentiero disegnato.
 * @param {{ gps?: {lat?: number, lng?: number}, parking?: {lat, lng, code, title} | null,
 *           track?: [number, number][], points?: {lat: number, lng: number}[], descent?: [number, number][] }} input
 */
export function approachInfo({ gps = {}, parking = null, track = [], points = [], descent = [] }) {
  const attacco = typeof gps.lat === 'number' && typeof gps.lng === 'number' ? [gps.lat, gps.lng] : null;
  const park = parking ? [parking.lat, parking.lng] : null;
  const precise = !!attacco && !points.some(p => haversine(attacco, [p.lat, p.lng]) < 25);
  const hasTrack = track.length > 0;
  const line = hasTrack ? approachLine({ parking: park, track, attacco: precise ? attacco : null }) : [];
  const hasDescent = descent.length > 1;
  return {
    show: !!(attacco || park || hasDescent),
    attacco,
    precise,
    parking: park ? { at: park, code: parking.code, title: parking.title } : null,
    track,
    line,
    distance: hasTrack ? pathLength(line) : null,
    // Sentiero di discesa (vie lunghe): dall'uscita della via in giù
    descent: hasDescent ? descent : [],
    descentDistance: hasDescent ? pathLength(descent) : null,
    // Mapy.com, percorso calcolato: serve sapere da dove partire e dove arrivare davvero
    mapyUrl: park && precise ? mapyRouteUrl({ start: park, end: attacco, track, navigate: true }) : null,
  };
}

// --- Tracce GPX da ricalcare (editor) -------------------------------------------------
// Una traccia registrata (es. un giro intero) resta in viola sotto il disegno: con due tocchi
// se ne prende il tratto che serve, e i punti disegnati a mano si agganciano alla linea.

const XML_ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unxml = s => String(s)
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return XML_ENTITIES[e.toLowerCase()] ?? m;
  });

/**
 * Nome e data di un file GPX: il nome dei metadati o della traccia (altrimenti quello del
 * file, senza «.gpx») e l'orario del primo punto registrato (ISO), se c'è.
 */
export function gpxInfo(text, fileName = '') {
  const s = String(text);
  const tag = t => `<(?:\\w+:)?${t}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${t}>`;
  const nameIn = block => {
    const m = new RegExp(tag('name')).exec(block);
    return m ? unxml(m[1]).replace(/\s+/g, ' ').trim() : '';
  };
  // Nei metadati il nome dell'autore (<author><name>) non è il nome della traccia
  const meta = (new RegExp(tag('metadata')).exec(s)?.[1] || '').replace(new RegExp(tag('author'), 'g'), '');
  const trk = new RegExp(`<(?:\\w+:)?(trk|rte)\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?\\1>`).exec(s)?.[2] || '';
  const trkHead = trk.split(/<(?:\w+:)?(?:trkseg|rtept)\b/)[0];
  const fromFile = String(fileName).replace(/^.*[\\/]/, '').replace(/\.gpx$/i, '').replace(/_+/g, ' ').trim();
  const name = (nameIn(meta) || nameIn(trkHead) || fromFile || 'Traccia GPX').slice(0, 80);
  const time = new RegExp(tag('time')).exec(trk) || new RegExp(tag('time')).exec(s);
  const t = time ? Date.parse(unxml(time[1]).trim()) : NaN;
  return { name, recordedAt: Number.isFinite(t) ? new Date(t).toISOString() : null };
}

/** Metri progressivi di ogni punto della traccia: [0, d1, d1 + d2, …] */
export function trackMeters(track) {
  const cum = [0];
  for (let i = 1; i < track.length; i++) cum.push(cum[i - 1] + haversine(track[i - 1], track[i]));
  return cum;
}

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/** Punto della traccia a `m` metri dall'inizio */
export function pointAtMeters(track, m, cum = trackMeters(track)) {
  if (!track.length) return null;
  if (m <= 0 || track.length === 1) return track[0];
  if (m >= cum[cum.length - 1]) return track[track.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= m) lo = mid; else hi = mid;
  }
  const seg = cum[hi] - cum[lo];
  return lerp(track[lo], track[hi], seg ? (m - cum[lo]) / seg : 0);
}

/**
 * Dove la traccia passa vicino a `p` (entro maxM metri): un risultato per ogni passaggio,
 * perché un giro ad anello o un andata e ritorno passa più volte dallo stesso posto.
 * Ogni risultato: { at: [lat, lng] sulla traccia, m: metri dall'inizio, d: distanza da p },
 * dal più vicino.
 */
export function nearbyOnTrack(track, p, maxM = Infinity, cum = trackMeters(track)) {
  if (!track.length || !p) return [];
  // Proiezione locale in metri attorno a p (equirettangolare, precisa su pochi km)
  const k = Math.cos(rad(p[0]));
  const xy = track.map(q => [rad(q[1] - p[1]) * R * k, rad(q[0] - p[0]) * R]);
  const segs = track.length === 1
    ? [{ i: 0, t: 0, d: Math.hypot(...xy[0]) }]
    : xy.slice(0, -1).map(([ax, ay], i) => {
      const [bx, by] = xy[i + 1];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, (-ax * dx - ay * dy) / len2)) : 0;
      return { i, t, d: Math.hypot(ax + t * dx, ay + t * dy) };
    });
  // Passaggi: tratti consecutivi entro maxM; di ognuno si tiene il punto più vicino
  const out = [];
  let best = null;
  for (const s of segs) {
    if (s.d > maxM) { if (best) out.push(best); best = null; continue; }
    if (!best || s.d < best.d) best = s;
  }
  if (best) out.push(best);
  return out
    .map(({ i, t, d }) => {
      const j = Math.min(i + 1, track.length - 1);
      return { at: lerp(track[i], track[j], t), m: cum[i] + (cum[j] - cum[i]) * t, d };
    })
    .sort((a, b) => a.d - b.d);
}

/** Il punto della traccia più vicino a p: { at, m, d } (o null con la traccia vuota) */
export function nearestOnTrack(track, p, cum) {
  return nearbyOnTrack(track, p, Infinity, cum)[0] || null;
}

/** Distanza in metri tra un punto e la traccia (Infinity con la traccia vuota) */
export function distanceToTrack(track, p) {
  return nearestOnTrack(track, p)?.d ?? Infinity;
}

/**
 * Tratto della traccia tra due posizioni (metri dall'inizio), nel verso dal primo
 * al secondo: se il secondo viene prima nella registrazione, il tratto si gira.
 */
export function trackSlice(track, fromM, toM, cum = trackMeters(track)) {
  if (!track.length) return [];
  const a = Math.min(fromM, toM), b = Math.max(fromM, toM);
  const out = [pointAtMeters(track, a, cum)];
  for (let i = 0; i < track.length; i++) if (cum[i] > a && cum[i] < b) out.push(track[i]);
  out.push(pointAtMeters(track, b, cum));
  const clean = out.filter((q, i) => i === 0 || haversine(out[i - 1], q) > 0.5);
  return fromM <= toM ? clean : clean.reverse();
}

const sample = (pts, n) => {
  if (pts.length <= n) return pts;
  const step = (pts.length - 1) / (n - 1);
  return Array.from({ length: n }, (_, i) => pts[Math.round(i * step)]);
};

/** La linea `big` passa (entro tol metri) per tutti i punti, a campione, della linea `small` */
export function coversPath(big, small, tol = 25) {
  return sample(small, 24).every(q => distanceToTrack(big, q) <= tol);
}

/**
 * I tratti possibili tra il primo e il secondo tocco: uno per ogni coppia di passaggi
 * (vedi nearbyOnTrack), dal più corto. Il più corto è di solito il sentiero giusto; gli
 * altri servono per «Prendi l'altra strada» sui giri ad anello. Si scartano i doppioni
 * e i giri inutili: un tratto più lungo che ripassa tutto su uno già tenuto (andata e
 * ritorno sullo stesso sentiero) non è un'altra strada.
 * Ogni tratto: { from, to, meters, points }.
 */
export function sliceOptions(track, starts, ends, cum = trackMeters(track), max = 3) {
  const pairs = [];
  for (const s of starts) for (const e of ends) {
    if (Math.abs(e.m - s.m) >= 1) pairs.push({ from: s.m, to: e.m, meters: Math.abs(e.m - s.m) });
  }
  pairs.sort((x, y) => x.meters - y.meters);
  const kept = [];
  for (const o of pairs) {
    const points = trackSlice(track, o.from, o.to, cum);
    if (points.length < 2 || kept.some(k => coversPath(points, k.points))) continue;
    kept.push({ ...o, points });
    if (kept.length >= max) break;
  }
  return kept;
}
