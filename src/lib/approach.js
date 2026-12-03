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
