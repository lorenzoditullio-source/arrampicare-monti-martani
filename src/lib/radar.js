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

// ---------------------------------------------------------------------------------------------
// Pioggia del radar in un punto, per il workflow «Stazioni meteo» (tools/radar-pareti.mjs): il
// servizio WMS della Protezione Civile dà il valore di un punto (GetFeatureInfo) ma solo a chi
// non è un browser (niente CORS), quindi il telefono non può chiederlo: lo registra il workflow.

export const RADAR_WMS = 'https://radar-geowebcache.protezionecivile.it/service/wms';
/** Giorni indietro da chiedere (la pioggia oraria SRT1 resta sul server circa una settimana) */
export const RADAR_POINT_DAYS = 6;
/** Cartella dei dati nel ramo «stazioni-meteo» */
export const RADAR_DIR = 'radar';
/** Un'ora senza valore si segna come vuota (e non si richiede più) solo dopo tante ore */
export const RADAR_EMPTY_AFTER_H = 6;
const HOUR = 60 * MIN;
const pad2 = n => String(n).padStart(2, '0');
/** «2026-12-19T03» dell'istante (UTC) */
export const radarHourKey = ms => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}`;
};

/** Indirizzo della pioggia caduta nell'ora che finisce a `hour` (ms, ora esatta) nel punto:
 *  SRT1 delle 09:00 = pioggia fra le 08 e le 09 (come le stazioni: ora che finisce) */
export function radarPointUrl(lat, lng, hour) {
  const d = 0.01;
  const p = new URLSearchParams({
    SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetFeatureInfo',
    LAYERS: 'radar:srt1', QUERY_LAYERS: 'radar:srt1', SRS: 'EPSG:4326',
    BBOX: [lng - d, lat - d, lng + d, lat + d].map(v => v.toFixed(4)).join(','),
    WIDTH: '21', HEIGHT: '21', X: '10', Y: '10', INFO_FORMAT: 'application/json',
    TIME: new Date(hour).toISOString().replace('.000Z', 'Z'),
  });
  return `${RADAR_WMS}?${p}`;
}

/** Risposta GetFeatureInfo → mm (arrotondati al decimo di decimo) oppure null se non c'è il dato */
export function radarPointValue(json) {
  const props = json?.features?.[0]?.properties;
  if (!props) return null;
  const v = Number(Object.values(props)[0]);
  return Number.isFinite(v) && v >= 0 && v < 500 ? Math.round(v * 100) / 100 : null;
}

/** Ore da chiedere per un punto: dagli ultimi `days` giorni fino all'ultima ora già uscita
 *  (20 minuti dopo l'ora esatta), tranne quelle in `saved` (Set di «AAAA-MM-GGTHH») */
export function radarHoursToFetch(saved, now = Date.now(), days = RADAR_POINT_DAYS) {
  const last = Math.floor((now - 20 * MIN) / HOUR) * HOUR;
  const out = [];
  for (let t = last - (days * 24 - 1) * HOUR; t <= last; t += HOUR) if (!saved.has(radarHourKey(t))) out.push(t);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Home: «piove sulle pareti adesso?». Il telefono chiede al servizio della guida (lo stesso delle
// segnalazioni, worker/segnalazioni) la pioggia del radar sopra le pareti: /radar?p=lat,lng;…

/** Punti al massimo per richiesta (lo stesso limite del servizio) */
export const RADAR_SERVICE_MAX = 12;
/** Da quanti mm all'ora si dice che piove su una parete (sotto è rumore del radar) */
export const RADAR_WET_MM = 0.2;

/** Indirizzo del servizio per i punti, oppure null se il servizio non c'è o non ci sono punti */
export function radarServiceUrl(base, points) {
  if (!base || !points?.length) return null;
  const p = points.slice(0, RADAR_SERVICE_MAX).map(({ lat, lng }) => `${lat.toFixed(4)},${lng.toFixed(4)}`).join(';');
  return `${String(base).replace(/\/+$/, '')}/radar?p=${p}`;
}

/** Risposta del servizio → { t (ms dell'immagine), wet (pareti dove piove), total (pareti con il dato) }
 *  oppure null se la risposta non va bene */
export function radarRainCount(data, wetMm = RADAR_WET_MM) {
  const t = Date.parse(data?.t);
  if (!Number.isFinite(t) || !Array.isArray(data?.mm)) return null;
  const known = data.mm.filter(v => typeof v === 'number' && Number.isFinite(v));
  if (!known.length) return null;
  return { t, wet: known.filter(v => v >= wetMm).length, total: known.length };
}

/** Scritta sopra la mappa: «Piove su 3 pareti su 4», «Piove su tutte le pareti», «Piove sulla parete» */
export function rainPillText(wet, total) {
  if (total === 1) return 'Piove sulla parete';
  if (wet >= total) return total === 2 ? 'Piove su tutte e due le pareti' : 'Piove su tutte le pareti';
  return `Piove su ${wet} ${wet === 1 ? 'parete' : 'pareti'} su ${total}`;
}
