// Radar della pioggia della Protezione Civile (piattaforma Radar-DPC, licenza CC BY-SA 4.0,
// citare «Radar-DPC»): tessere della mappa servite da GeoWebCache, con il parametro TIME
// per scegliere l'ora. Un'immagine ogni 5 minuti, circa 10 giorni di storico, dettaglio 1 km.
// Qui solo i calcoli (ore, indirizzi, scritte); il disegno sulla mappa è in src/scripts/radar.js.

export const RADAR_BASE = 'https://radar-geowebcache.protezionecivile.it/gwc/service/wmts/rest';
export const RADAR_CREDIT = 'Radar-DPC – Protezione Civile (CC BY-SA)';
export const RADAR_LINK = 'https://radar.protezionecivile.it/';
/** Minuti tra una immagine e l'altra nel cursore e nell'animazione */
export const RADAR_STEP = 10;
/** Quanti giorni indietro si può andare (la Protezione Civile ne tiene circa 10) */
export const RADAR_DAYS = 9;
/** Le immagini escono con qualche minuto di ritardo: si parte da 15 minuti fa */
const DELAY = 15 * 60 * 1000;
const MIN = 60 * 1000;
const TZ = 'Europe/Rome';

/** Totali di pioggia caduta disponibili (ore) */
export const RAIN_SUMS = [1, 3, 6, 12, 24];

/** Indirizzo delle tessere: radar istantaneo (sri) o pioggia caduta in N ore (srtN).
 *  time: istante in ms (radar) o nulla (ultimo totale disponibile). */
export function radarUrl(kind, time = null) {
  const layer = kind === 'sri' ? 'sri' : `srt${kind}`;
  const style = kind === 'sri' ? 'sri' : 'srt';
  const t = time === null ? '' : `&TIME=${new Date(time).toISOString().replace('.000Z', 'Z')}`;
  return `${RADAR_BASE}/radar:${layer}/${style}/EPSG:900913/EPSG:900913:{z}/{y}/{x}?format=image/png${t}`;
}

/** Ultima immagine del radar che dovrebbe già esserci (multiplo di 5 minuti) */
export function latestFrame(now = Date.now()) {
  const t = now - DELAY;
  return t - (t % (5 * MIN));
}

// Ore e minuti di un istante nel fuso italiano
function romeParts(ms) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms));
  const g = k => Number(p.find(x => x.type === k).value);
  return { y: g('year'), m: g('month'), d: g('day'), h: g('hour'), min: g('minute') };
}

/** Mezzanotte italiana del giorno di `ms` (in ms) */
export function romeMidnight(ms) {
  const { h, min } = romeParts(ms);
  const guess = ms - (h * 60 + min) * MIN;
  return guess - (guess % MIN);
}

/** Le immagini del cursore per il giorno scelto.
 *  day 0: le ultime 24 ore fino a adesso; day k: il giorno italiano di k giorni fa, dalle 0 alle 24.
 *  Restituisce { frames: [ms…], from, to } con un'immagine ogni RADAR_STEP minuti. */
export function dayFrames(day = 0, now = Date.now()) {
  const last = latestFrame(now);
  let from, to;
  if (day === 0) {
    to = last;
    from = to - 24 * 60 * MIN;
  } else {
    const midnight = romeMidnight(now);
    from = romeMidnight(midnight - (day - 1) * 24 * 60 * MIN - 12 * 60 * MIN);
    to = Math.min(romeMidnight(from + 36 * 60 * MIN) - RADAR_STEP * MIN, last);
  }
  const frames = [];
  for (let t = to; t >= from; t -= RADAR_STEP * MIN) frames.unshift(t);
  return { frames, from, to };
}

/** Le immagini dell'animazione: le 2 ore che finiscono all'istante scelto */
export function playFrames(end, frames) {
  return frames.filter(t => t <= end && t > end - 2 * 60 * MIN);
}

export const clock = ms => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const dayName = ms => new Date(ms).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ });

/** Scritta sopra il cursore: «Radar delle 15:10 · adesso», «… · 40 min fa», «… di sabato 19 dicembre» */
export function frameLabel(t, now = Date.now()) {
  const last = latestFrame(now);
  if (romeMidnight(t) !== romeMidnight(now)) return `Radar delle ${clock(t)} di ${dayName(t)}`;
  const ago = Math.round((last - t) / MIN);
  if (ago <= 0) return `Radar delle ${clock(t)} · adesso`;
  const h = Math.floor(ago / 60), m = ago % 60;
  return `Radar delle ${clock(t)} · ${h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`} fa`;
}

/** Nome del bottone del giorno: oggi, ieri, poi «mer 16» */
export function dayChip(day, now = Date.now()) {
  if (day === 0) return 'oggi';
  if (day === 1) return 'ieri';
  const t = romeMidnight(now) - (day - 1) * 24 * 60 * MIN - 12 * 60 * MIN;
  return new Date(t).toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', timeZone: TZ }).replace('.', '');
}

/** Scritte agli estremi del cursore */
export const rangeEnds = day => (day === 0 ? ['24 ore fa', 'adesso'] : ['0:00', '24:00']);

/** Titolo della pioggia caduta */
export const sumLabel = h => `Pioggia caduta nell${h === 1 ? "'ultima ora" : `e ultime ${h} ore`}`;
