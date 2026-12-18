// Sole sulla parete: posizione del sole (formule semplificate NOAA, errore di pochi minuti)
// e ore in cui batte su una parete esposta in una certa direzione. È una stima: non
// tiene conto di alberi né della pendenza della parete; delle montagne vicine solo se la
// scheda ha il profilo dell'orizzonte (src/lib/horizon.js). Usato dalla
// scheda (barra «Sole sulla parete»), dall'elenco («al sole adesso») e dai test.

import { horizonAt } from './horizon.js';

const RAD = Math.PI / 180;

/** Posizione del sole: azimut in gradi da nord in senso orario, altezza sull'orizzonte */
export function sunPosition(date, lat, lng) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const eps = (23.439 - 0.0000004 * n) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24 + 24) % 24;
  const H = (gmst * 15 + lng) * RAD - ra;
  const phi = lat * RAD;
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(H));
  return { azimuth: ((az / RAD) % 360 + 360) % 360, elevation: el / RAD };
}

// Rosa dei venti a 16 punte (O = ovest; si accetta anche W)
const ROSE = { n: 0, nne: 22.5, ne: 45, ene: 67.5, e: 90, ese: 112.5, se: 135, sse: 157.5, s: 180, sso: 202.5, so: 225, oso: 247.5, o: 270, ono: 292.5, no: 315, nno: 337.5 };

/**
 * Direzione verso cui guarda la parete, in gradi, dal testo dell'esposizione
 * («Sud-Est», «SE», «Ovest», «sud e ovest» → la prima indicata). null se non si capisce.
 */
export function exposureAzimuth(text) {
  const L = { nord: 'n', sud: 's', est: 'e', ovest: 'o' };
  const t = String(text || '').toLowerCase()
    // parole intere: «questa» non è «est»; «sudovest», «nord-est» sono una direzione sola
    .replace(/\b(nord|sud)\s*-?\s*(est|ovest)\b/g, (_, a, b) => L[a] + L[b])
    .replace(/\b(nord|sud|est|ovest)\b/g, w => L[w])
    .replace(/\bw\b|\bw(?=[ns])|(?<=[ns])w\b/g, 'o')
    .replace(/\b([nseo])\s*-\s*(?=[nseo]{1,2}\b)/g, '$1');
  for (const tok of t.split(/[^a-z]+/)) {
    if (tok in ROSE) return ROSE[tok];
  }
  return null;
}

const angleDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

/**
 * Ore di sole su una parete nel giorno `day` (mezzanotte locale del dispositivo).
 * Restituisce alba, tramonto e intervalli al sole in minuti dalla mezzanotte.
 * Con horizon (profilo di src/lib/horizon.js) il sole conta solo sopra le montagne.
 */
export function sunOnWall({ lat, lng, azimuth, day, step = 5, horizon = null, scale = 100 }) {
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  let sunrise = null, sunset = null, open = null;
  const intervals = [];
  for (let m = 0; m <= 1440; m += step) {
    const p = sunPosition(new Date(start + m * 60000), lat, lng);
    if (p.elevation > 0) { if (sunrise === null) sunrise = m; sunset = m; }
    const on = m < 1440 && p.elevation > 2 && angleDiff(p.azimuth, azimuth) < 85
      && (!horizon || p.elevation > horizonAt(horizon, p.azimuth, scale));
    if (on && open === null) open = m;
    if (!on && open !== null) { intervals.push([open, m]); open = null; }
  }
  return { sunrise, sunset, intervals };
}

/** «13», «9:30»: arrotondato al quarto d'ora */
export function clock(min) {
  const q = Math.round(min / 15) * 15;
  const h = Math.floor(q / 60) % 24, m = q % 60;
  return m ? `${h}:${String(m).padStart(2, '0')}` : String(h);
}

/** Frase breve: «dalle 13 al tramonto», «fino alle 11», «tutto il giorno», «in ombra tutto il giorno» */
export function sunText(info) {
  if (!info || !info.intervals.length) return 'in ombra tutto il giorno';
  const near = (a, b) => b !== null && Math.abs(a - b) <= 30;
  return info.intervals.map(([s, e]) => {
    const fromDawn = near(s, info.sunrise), toDusk = near(e, info.sunset);
    if (fromDawn && toDusk) return 'tutto il giorno';
    if (fromDawn) return `fino alle ${clock(e)}`;
    if (toDusk) return `dalle ${clock(s)} al tramonto`;
    return `dalle ${clock(s)} alle ${clock(e)}`;
  }).join(' e ');
}

/** Al sole in questo minuto del giorno? */
export const inSun = (info, min) => !!info && info.intervals.some(([s, e]) => min >= s && min < e);

/** Minuti di sole che restano da `min` a fine giornata */
export const sunLeft = (info, min) => (info ? info.intervals.reduce((t, [s, e]) => t + Math.max(0, e - Math.max(s, min)), 0) : 0);

/** Giorni di confronto per la barra: oggi, il giorno più lungo e il più corto dell'anno */
export function sunDays(now = new Date()) {
  return {
    oggi: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    estate: new Date(now.getFullYear(), 5, 21),
    inverno: new Date(now.getFullYear(), 11, 21),
  };
}
