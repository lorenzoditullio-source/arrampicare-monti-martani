// Condizioni della roccia ora per ora: asciutta o bagnata, condensa, temperatura della
// roccia, vento, gelo, neve, pioggia → punteggio, verdetto (Perfetto / Accettabile / No)
// e Grip index («quanto tiene»).
//
// Il metodo è quello di Grip Conditions (https://www.gripconditions.com/progetto, di
// Giorgio Pesenti), riscritto qui seguendo la sua spiegazione formula per formula:
// sole sulla parete (Spencer/NOAA), temperatura della superficie con il metodo
// «force-restore» (Deardorff 1978), bilancio dell'acqua con evaporazione e condensa
// (Dalton con la funzione del vento di Penman, FAO 56), colate dopo la pioggia, sette
// fattori, punteggio e verdetto, finestra delle 3 ore migliori, Grip index.
// I dati sono quelli orari di Open-Meteo (src/scripts/rock-weather.js li scarica).
// Soglie e proprietà delle rocce sono stime, non ancora tarate su uscite reali.
// Usato con il permesso dell'autore, con la citazione «Calcolo delle condizioni con il
// metodo di Grip Conditions» e il link alla pagina, e solo senza scopo di lucro.
//
// Aggiunte della guida, che non fanno parte del metodo:
// - la correzione della pioggia (rainFactor, in Personalizza la guida). Nei Monti Martani il
//   modello meteo, confrontato con le stazioni della Regione Umbria (dicembre 2026), stimava
//   circa metà della pioggia vera;
// - le misure delle stazioni meteo al posto del modello nelle ore passate (stations.js);
// - la roccia umida non si arrampica: il metodo blocca solo la roccia bagnata, ma un'ora
//   «umida» colorata di verde confondeva (dicembre 2026).

import { horizonAt } from './horizon.js';

export const GRIP_CREDIT = 'Calcolo delle condizioni con il metodo di Grip Conditions';
export const GRIP_URL = 'https://www.gripconditions.com/progetto';

const RAD = Math.PI / 180;

export const ROCK_HOURLY = [
  'temperature_2m', 'relative_humidity_2m', 'dew_point_2m', 'precipitation', 'precipitation_probability',
  'snowfall', 'snow_depth', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m', 'cloud_cover',
  'shortwave_radiation', 'direct_normal_irradiance', 'diffuse_radiation', 'freezing_level_height',
];
export const ROCK_PAST_DAYS = 21; // tre settimane per avviare il conto dell'acqua
export const ROCK_FORECAST_DAYS = 4; // oggi e i tre giorni dopo

/** Le rocce: inerzia termica (J m⁻² K⁻¹ s⁻½), sole assorbito, velo d'acqua e acqua nei pori
 *  (mm), soglie di roccia asciutta e bagnata (mm) */
export const ROCKS = {
  granito: { label: 'Granito', inertia: 2460, absorb: 0.7, film: 0.3, pores: 0, dryAt: 0.03, wetAt: 0.12 },
  gneiss: { label: 'Gneiss', inertia: 2420, absorb: 0.7, film: 0.3, pores: 0, dryAt: 0.03, wetAt: 0.12 },
  calcare: { label: 'Calcare', inertia: 2290, absorb: 0.6, film: 0.3, pores: 0.2, dryAt: 0.04, wetAt: 0.15 },
  conglomerato: { label: 'Conglomerato', inertia: 2080, absorb: 0.65, film: 0.3, pores: 0.5, dryAt: 0.06, wetAt: 0.25 },
  arenaria: { label: 'Arenaria', inertia: 1930, absorb: 0.65, film: 0.3, pores: 1.2, dryAt: 0.1, wetAt: 0.4 },
};
export const ROCK_TYPES = Object.keys(ROCKS);

/** Tipo di roccia scritto nella scheda («Calcare compatto», «granito»…), o null */
export function rockTypeOf(text) {
  const t = String(text ?? '').toLowerCase();
  return ROCK_TYPES.find(k => t.includes(k)) || (/calcar/.test(t) ? 'calcare' : null);
}

/** Inclinazione: placca 65°, verticale 90°, strapiombo 110° (dall'orizzontale) */
export const TILTS = { placca: 65, verticale: 90, strapiombo: 110 };
export const TILT_LABELS = { placca: 'Placca', verticale: 'Verticale', strapiombo: 'Strapiombo' };
/** Inclinazione scritta nella scheda (campo «Inclinazione») → gradi, o null se non c'è
 *  (il calcolo allora usa la parete verticale) */
export const tiltOf = v => (typeof v === 'string' && Object.hasOwn(TILTS, v) ? TILTS[v] : null);

// Costanti fisiche e soglie
const SIGMA = 5.670374e-8; // Stefan-Boltzmann
const EMISSIVITY = 0.95;
const LAMBDA = 2.45e6; // calore di evaporazione (J/kg)
const DAY = 86400;
const STEPS = 6; // passi della temperatura in un'ora
const ALBEDO = 0.2; // riflessione del terreno
const DEEP_HOURS = 3 * 24; // la temperatura profonda segue la superficie in circa 3 giorni
const START_STORE = 0.5; // all'inizio la roccia è a metà capienza
const SEEP_CAP = 6, SEEP_TAU = 20, SEEP_SHARE = 0.4; // colate: riserva (mm), tempo (ore), quota
const WDR = 0.222, WDR_EXP = 0.88; // pioggia portata dal vento (strapiombi)
const SNOW_DENSITY = 250; // kg/m³: neve che si scioglie → mm d'acqua per metro
const SNOW_MIN = 0.03; // m di neve al suolo
export const RAIN_GATE = 0.2; // mm nell'ora
export const RAIN_PROB_CAP = 40; // % di probabilità: le ore future non vanno oltre Accettabile
const GUST_GATE = 60, ROCK_T_GATE = -3, SNOW_GATE = 0.1, FREEZE_MARGIN = 150;
export const PERFECT = 82;
export const OK = 58;
export const WINDOW = 3; // ore di fila per il giudizio del giorno

const TEMP_CURVE = [[-4, 0.1], [0, 0.4], [4, 0.9], [6, 1], [14, 1], [22, 0.75], [30, 0.35], [38, 0.1]];
const RH_CURVE = [[75, 1], [100, 0.45]];
const WIND_CURVE = [[0, 1], [30, 1], [50, 0.4]];
const GUST_CURVE = [[0, 1], [40, 1], [70, 0.2]];
const GRIP_TEMP = [[-5, 0.55], [0, 0.85], [4, 1], [12, 1], [18, 0.8], [24, 0.55], [30, 0.3], [38, 0.1]];
const GRIP_EVAP = [[0, 0.35], [0.02, 0.5], [0.06, 0.75], [0.12, 0.95], [0.2, 1]];
const GRIP_W_TEMP = 0.6;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Valore su una spezzata [[x, y], …] (in mezzo lineare, ai lati costante) */
export function curve(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    if (x <= x1) {
      const [x0, y0] = pts[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
}

/** Pressione di vapore saturo (kPa) alla temperatura T (°C) */
export const satVapour = T => 0.6108 * Math.exp((17.27 * T) / (T + 237.3));

/** Evaporazione (mm/h) con la funzione del vento di Penman: vento a 10 m in km/h, deficit in kPa */
export const evaporation = (wind10, deficit) => ((2.626 + 1.381 * (wind10 / 3.6) * 0.748) * deficit) / 24;

// --- Dati ------------------------------------------------------------------------------

/** Indirizzo della richiesta a Open-Meteo per un punto (ore in secondi, giorni nell'ora di Roma) */
export function rockWeatherUrl(lat, lng, elevation = null) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lng.toFixed(3),
    timezone: 'Europe/Rome',
    timeformat: 'unixtime',
    past_days: String(ROCK_PAST_DAYS),
    forecast_days: String(ROCK_FORECAST_DAYS),
    hourly: ROCK_HOURLY.join(','),
    daily: 'sunrise,sunset',
  });
  if (Number.isFinite(elevation)) p.set('elevation', String(Math.round(elevation)));
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

// Giorno e ora locali di un istante (secondi), nel fuso della guida
const fmtCache = new Map();
function localParts(unix, tz) {
  if (!fmtCache.has(tz)) {
    fmtCache.set(tz, new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  }
  const s = fmtCache.get(tz).format(new Date(unix * 1000)); // «2026-12-13 09:00»
  return { date: s.slice(0, 10), hour: Number(s.slice(11, 13)) + Number(s.slice(14, 16)) / 60 };
}

/**
 * Risposta di Open-Meteo → { lat, lng, elevation, hours: [{ unix, date, hour, T, RH, Td, precip,
 * pp, snowDepth, wind, gust, windDir, cloud, ghi, dni, dhi, fl }], sun: { 'AAAA-MM-GG': { rise, set } } }
 * (rise e set in ore decimali). null se la risposta non va. rainFactor moltiplica la pioggia
 * del modello (1 = com'è).
 * Ogni riga di Open-Meteo è alla fine della sua ora: quella delle 8 porta la pioggia e il sole
 * caduti fra le 7 e le 8 (e l'aria alle 8). date e hour sono quindi quelli dell'inizio dell'ora
 * (7): la riga va nel quadretto «7–8» della striscia, e la roccia calcolata è com'è alle 8.
 */
export function parseRockWeather(json, tz = 'Europe/Rome', { rainFactor = 1 } = {}) {
  const h = json?.hourly;
  const k = Number.isFinite(rainFactor) && rainFactor > 0 ? rainFactor : 1;
  if (!h || !Array.isArray(h.time) || !h.time.length) return null;
  const at = (key, i, d) => (Array.isArray(h[key]) && Number.isFinite(h[key][i]) ? h[key][i] : d);
  const hours = h.time.map((unix, i) => {
    const { date, hour } = localParts(unix - 3600, tz);
    return {
      unix, date, hour: Math.floor(hour),
      T: at('temperature_2m', i, 5), RH: at('relative_humidity_2m', i, 80), Td: at('dew_point_2m', i, 3),
      precip: at('precipitation', i, 0) * k, pp: at('precipitation_probability', i, null),
      snowDepth: at('snow_depth', i, 0), wind: at('wind_speed_10m', i, 0), gust: at('wind_gusts_10m', i, 0),
      windDir: at('wind_direction_10m', i, 0), cloud: at('cloud_cover', i, 0),
      ghi: at('shortwave_radiation', i, 0), dni: at('direct_normal_irradiance', i, 0), dhi: at('diffuse_radiation', i, 0),
      fl: at('freezing_level_height', i, 9000),
    };
  });
  const sun = {};
  const d = json.daily || {};
  (d.sunrise || []).forEach((rise, i) => {
    const set = d.sunset?.[i];
    if (!Number.isFinite(rise) || !Number.isFinite(set)) return;
    const r = localParts(rise, tz);
    sun[r.date] = { rise: r.hour, set: localParts(set, tz).hour };
  });
  return {
    lat: Number.isFinite(json.latitude) ? json.latitude : null,
    lng: Number.isFinite(json.longitude) ? json.longitude : null,
    elevation: Number.isFinite(json.elevation) ? json.elevation : null,
    hours, sun,
  };
}

/**
 * Le stesse ore portate a un'altra quota: la temperatura cala di 0,65° ogni 100 m, il vapore
 * nell'aria resta lo stesso (punto di rugiada uguale, umidità ricalcolata)
 */
export function hoursAtAltitude(hours, dz) {
  if (!Number.isFinite(dz) || Math.abs(dz) < 1) return hours;
  const d = Math.max(-1500, Math.min(1500, dz)) * 0.0065;
  return hours.map(h => {
    const T = h.T - d;
    const Td = Math.min(h.Td, T);
    return { ...h, T, Td, RH: clamp((100 * satVapour(Td)) / satVapour(T), 1, 100) };
  });
}

// --- Sole sulla parete -------------------------------------------------------------------

/** Posizione del sole (serie di Fourier di Spencer, forma del NOAA): cos dello zenit e
 *  azimut in radianti (da nord, in senso orario) */
export function sunPosition(unix, lat, lng) {
  const d = new Date(unix * 1000);
  const doy = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = ((2 * Math.PI) / 365) * (doy - 1 + (hr - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = ((hr * 60 + eq + 4 * lng) / 4 - 180) * RAD;
  const phi = lat * RAD;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) + Math.PI;
  return { cosZ, az };
}

/** Sole sull'ora che finisce a h.unix (W/m² sul piano della parete): diretto, diffuso, riflesso.
 *  Senza esposizione nota (az null) solo diffuso e riflesso. Con hz (profilo dell'orizzonte,
 *  src/lib/horizon.js) il sole diretto arriva solo quando sta sopra le montagne. */
export function wallIrradiance(h, lat, lng, az, tilt, hz = null) {
  const b = tilt * RAD;
  let beam = 0;
  if (Number.isFinite(az) && h.dni > 0) {
    const s = sunPosition(h.unix - 1800, lat, lng); // a metà dell'ora
    if (s.cosZ > 0 && !(hz && Math.asin(Math.min(1, s.cosZ)) / RAD <= horizonAt(hz, s.az / RAD))) {
      const sinZ = Math.sqrt(Math.max(0, 1 - s.cosZ * s.cosZ));
      beam = h.dni * Math.max(0, s.cosZ * Math.cos(b) + sinZ * Math.sin(b) * Math.cos(s.az - az * RAD));
    }
  }
  return beam + (h.dhi * (1 + Math.cos(b))) / 2 + (h.ghi * ALBEDO * (1 - Math.cos(b))) / 2;
}

/** Pioggia che arriva sulla parete (mm): tutta su placca e verticale; sullo strapiombo solo
 *  quella portata dal vento verso la parete */
export function rainOnWall(h, az, tilt) {
  if (h.precip <= 0) return 0;
  if (tilt <= 90) return h.precip;
  const b = tilt * RAD;
  const toward = Number.isFinite(az) ? Math.max(0, Math.cos((h.windDir - az) * RAD)) : 0.5;
  const driven = WDR * (h.wind / 3.6) * h.precip ** WDR_EXP * toward;
  return Math.max(0, h.precip * Math.cos(b) + driven * Math.sin(b));
}

// --- Il calcolo ora per ora --------------------------------------------------------------

/**
 * Tutte le ore per una parete: { lat, lng, az (esposizione in gradi, o null), tilt (gradi),
 * elevation (quota, m), rock (chiave di ROCKS), hz (profilo dell'orizzonte, facoltativo) }. now (ms): da quest'ora in poi conta anche la
 * probabilità di pioggia. Ogni ora: { …meteo, rockT, wet (mm), wetState, factors, limiting,
 * score, verdict ('perfect'|'ok'|'no'), grip, evap, cond, daylight }
 */
export function simulateWall(weather, wall, now = Date.now()) {
  const rock = ROCKS[wall.rock] || ROCKS.calcare;
  const tilt = Number.isFinite(wall.tilt) ? wall.tilt : TILTS.verticale;
  const lat = wall.lat ?? weather.lat, lng = wall.lng ?? weather.lng;
  const elev = Number.isFinite(wall.elevation) ? wall.elevation : weather.elevation ?? 0;
  const hours = weather.hours;
  const cap = rock.film + rock.pores;
  const gamma = 0.000665 * 101.3 * ((293 - 0.0065 * elev) / 293) ** 5.26; // costante psicrometrica
  const c1 = (2 * Math.sqrt(Math.PI)) / (rock.inertia * Math.sqrt(DAY));
  const c2 = (2 * Math.PI) / DAY;
  const dt = 3600 / STEPS;
  const skyView = (1 + Math.cos(tilt * RAD)) / 2;
  const sheltered = tilt > 90;
  const seepK = 1 - Math.exp(-1 / SEEP_TAU);

  const first = hours.slice(0, 24);
  let deep = first.length ? first.reduce((a, h) => a + h.T, 0) / first.length : 5;
  let Ts = hours.length ? hours[0].T : 5;
  let store = cap * START_STORE;
  let seep = 0;
  let prevSnow = hours.length ? hours[0].snowDepth : 0;
  const out = [];

  for (const h of hours) {
    const ea = satVapour(h.T) * (h.RH / 100);
    const fu = 2.626 + 1.381 * (h.wind / 3.6) * 0.748;
    const TK = h.T + 273.15;
    // scambio con l'aria (convezione con il vento + irraggiamento linearizzato)
    const hT = (LAMBDA * gamma * fu) / DAY + 4 * EMISSIVITY * SIGMA * TK ** 3;
    const sunIn = rock.absorb * wallIrradiance(h, lat, lng, wall.az, tilt, wall.hz);
    const skyLoss = EMISSIVITY * skyView * SIGMA * TK ** 4 * Math.max(0, 0.34 - 0.14 * Math.sqrt(ea)) * (1 - h.cloud / 100);
    // force-restore, passi impliciti nell'ora; latent = calore portato via dall'evaporazione (W/m²)
    const surface = latent => {
      const q = c1 * (sunIn - skyLoss - latent + hT * h.T) + c2 * deep;
      const den = 1 + dt * (c1 * hT + c2);
      let t = Ts;
      for (let k = 0; k < STEPS; k++) t = (t + dt * q) / den;
      return t;
    };

    let T1 = surface(0);
    let pot = (fu * (satVapour(T1) - ea)) / 24; // evaporazione possibile (mm/h); < 0 = condensa
    let evap = 0, cond = 0;
    const drip = seep * seepK;
    seep -= drip;
    const avail = store + drip;
    if (pot > 0 && avail > 0) {
      // nelle rocce porose, finito il velo, l'acqua risale dai pori sempre più piano
      const k = rock.pores > 0 && avail <= rock.pores ? avail / rock.pores : 1;
      evap = Math.min(pot * k, avail);
      T1 = surface((LAMBDA * evap) / 3600);
      pot = (fu * (satVapour(T1) - ea)) / 24;
      evap = Math.min(Math.max(0, pot) * k, avail);
    } else if (pot < 0) {
      cond = -pot;
    }
    Ts = T1;
    deep += (Ts - deep) / DEEP_HOURS;

    const rainIn = rainOnWall(h, wall.az, tilt);
    const melt = sheltered ? 0 : (Math.max(0, prevSnow - h.snowDepth) * SNOW_DENSITY);
    seep = Math.min(SEEP_CAP, seep + SEEP_SHARE * Math.max(0, store + rainIn + melt - evap - cap));
    store = clamp(store + rainIn + melt + drip - evap, 0, cap);
    if (cond > 0 && store < rock.film) store = Math.min(rock.film, store + cond);
    if (!sheltered && h.snowDepth >= SNOW_MIN) store = Math.max(store, (rock.dryAt + rock.wetAt) / 2);
    prevSnow = h.snowDepth;

    // I sette fattori (1 = nessun problema)
    const f = {
      wet: curve(store, [[rock.dryAt, 1], [rock.wetAt, 0.5], [Math.max(cap, rock.wetAt * 2), 0]]),
      cond: Math.min(clamp((Ts - h.Td - 0.5) / 3.5, 0.15, 1), curve(h.RH, RH_CURVE)),
      temp: curve(Ts, TEMP_CURVE),
      wind: Math.min(curve(h.wind, WIND_CURVE), curve(h.gust, GUST_CURVE)),
      frost: Ts < 0 && store > rock.dryAt ? 0.2 : h.fl < elev + FREEZE_MARGIN && h.T < 3 ? 0.5 : 1,
      snow: h.snowDepth >= SNOW_MIN ? curve(h.snowDepth, [[SNOW_MIN, 0.5], [0.2, 0.1]]) : 1,
      rain: curve(h.precip, [[0, 1], [RAIN_GATE, 0.3]]),
    };
    let limiting = 'wet', sum = 0;
    for (const k in f) { if (f[k] < f[limiting]) limiting = k; sum += f[k]; }
    const raw = Math.round(100 * (0.65 * f[limiting] + 0.35 * (sum / 7)));
    let score = raw;
    // ore non ancora finite (la riga è alla fine della sua ora): conta la probabilità di pioggia
    const rainRisk = h.pp !== null && h.pp >= RAIN_PROB_CAP && h.unix * 1000 > now;
    if (rainRisk && score >= PERFECT) { score = PERFECT - 1; limiting = 'rainp'; }
    // roccia umida o bagnata: No (il metodo blocca solo la bagnata, la guida anche l'umida)
    const damp = store >= rock.dryAt;
    const blocked = h.precip >= RAIN_GATE || damp || h.gust >= GUST_GATE || Ts < ROCK_T_GATE || h.snowDepth >= SNOW_GATE;
    const verdict = blocked ? 'no' : score >= PERFECT ? 'perfect' : score >= OK ? 'ok' : 'no';

    // Grip index: quanto tiene (sperimentale, non entra nel verdetto)
    const airEvap = evaporation(h.wind, satVapour(h.T) - ea);
    const grip = Math.round(100 * f.wet * f.rain * curve(Ts, GRIP_TEMP) ** GRIP_W_TEMP * curve(airEvap, GRIP_EVAP) ** (1 - GRIP_W_TEMP));

    const s = weather.sun?.[h.date];
    const mid = h.hour + 0.5;
    const daylight = s ? mid >= s.rise && mid <= s.set : h.hour >= 7 && h.hour <= 18;
    out.push({
      ...h, rockT: Ts, wet: store, wetState: store < rock.dryAt ? 'asciutta' : store < rock.wetAt ? 'umida' : 'bagnata',
      factors: f, limiting, score, raw, rainRisk, verdict, grip, evap: airEvap, cond, daylight,
    });
  }
  return out;
}

export const VERDICTS = { perfect: 'Perfetto', ok: 'Accettabile', no: 'No' };
export const GRIP_BANDS = [[80, 'ottimo'], [60, 'buono'], [40, 'discreto'], [20, 'scarso'], [0, 'nullo']];
export const gripBand = v => GRIP_BANDS.find(([min]) => v >= min)?.[1] || 'nullo';

/**
 * Il giorno: le 3 ore di luce di fila migliori senza nessun «No» (media dei punteggi) →
 * { date, verdict, score, window: { from, to } | null, limiting (fattore più basso nella
 * finestra, se sotto il 95%), hours (di luce), dryFrom / wetUntil (ore), grip: { value, hour },
 * rainProb (la più alta nelle ore di luce) }
 */
export function dayConditions(sim, date) {
  const all = sim.filter(h => h.date === date);
  const light = all.filter(h => h.daylight);
  if (!light.length) return null;
  let best = null;
  for (let i = 0; i + WINDOW <= light.length; i++) {
    const win = light.slice(i, i + WINDOW);
    if (win.some(h => h.verdict === 'no')) continue;
    const raw = win.reduce((a, h) => a + h.score, 0) / WINDOW;
    const risk = win.some(h => h.rainRisk);
    const avg = risk ? Math.min(raw, PERFECT - 1) : raw;
    if (!best || avg > best.avg || (avg === best.avg && raw > best.raw)) best = { avg, raw, risk, win };
  }
  const meanLow = list => {
    const sums = {};
    for (const h of list) for (const k in h.factors) sums[k] = (sums[k] || 0) + h.factors[k];
    let key = null;
    for (const k in sums) if (key === null || sums[k] < sums[key]) key = k;
    return { key, value: key ? sums[key] / list.length : 1 };
  };
  let verdict = 'no', score = null, limiting = null, window = null;
  if (best) {
    score = Math.round(best.avg);
    verdict = score >= PERFECT ? 'perfect' : score >= OK ? 'ok' : 'no';
    const m = meanLow(best.win);
    limiting = m.value < 0.95 ? m.key : null;
    if (best.risk && verdict === 'ok' && !limiting) limiting = 'rainp';
    window = { from: best.win[0].hour, to: best.win[WINDOW - 1].hour + 1 };
  } else {
    limiting = meanLow(light).key;
  }
  // Roccia asciutta da che ora, o fino a che ora
  const dry = light.map(h => h.wetState === 'asciutta');
  let dryFrom = null, wetUntil = null, dryUntil = null;
  if (!dry[0] && dry.some(Boolean)) dryFrom = light[dry.indexOf(true)].hour;
  if (dry[0] && !dry.every(Boolean)) dryUntil = light[dry.indexOf(false)].hour;
  if (!dry.some(Boolean)) wetUntil = null;
  const top = light.reduce((a, h) => (h.grip > a.grip ? h : a), light[0]);
  const probs = light.map(h => h.pp).filter(v => v !== null);
  return {
    date, verdict, score, window, limiting, hours: light,
    dryFrom, dryUntil, allDry: dry.every(Boolean), allWet: !dry.some(Boolean),
    wetState: light.some(h => h.wetState === 'bagnata') && !dry.some(Boolean) ? 'bagnata' : !dry.some(Boolean) ? 'umida' : null,
    grip: { value: top.grip, hour: top.hour },
    rainProb: probs.length ? Math.max(...probs) : null,
    rain: all.reduce((a, h) => a + h.precip, 0),
  };
}

/** Pioggia caduta nei giorni prima di date (mm, dalle ore) e l'ora dell'ultima (unix) */
export function rainSince(sim, date, days = 3) {
  const from = new Date(Date.parse(`${date}T12:00:00Z`) - days * 86400000).toISOString().slice(0, 10);
  let mm = 0, last = null;
  for (const h of sim) {
    if (h.date < from || h.date >= date) continue;
    mm += h.precip;
    if (h.precip >= RAIN_GATE) last = h;
  }
  return { mm: Math.round(mm * 10) / 10, last };
}

/** Le correzioni della pioggia fra cui scegliere in Personalizza la guida */
export const RAIN_FACTORS = [
  { value: 1, label: 'Nessuna' },
  { value: 1.3, label: '+30%' },
  { value: 1.6, label: '+60%' },
  { value: 2, label: 'Doppia' },
];

/** Com'è un'ora, per la striscia colorata: top (perfetta), ok (accettabile), hum (umida),
 *  wet (bagnata o piove), hot (roccia troppo calda), cold (fredda o gelo), wind (troppo vento) */
export function hourKind(h) {
  if (h.verdict === 'perfect') return 'top';
  if (h.verdict === 'ok') return 'ok';
  if (h.precip >= RAIN_GATE || h.wetState === 'bagnata' || h.snowDepth >= SNOW_GATE) return 'wet';
  if (h.wetState === 'umida' || ['cond', 'rain', 'rainp', 'wet'].includes(h.limiting)) return 'hum';
  if (h.limiting === 'temp') return h.rockT >= 20 ? 'hot' : 'cold';
  if (h.limiting === 'frost' || h.limiting === 'snow') return 'cold';
  if (h.limiting === 'wind') return 'wind';
  return 'hum';
}
export const HOUR_KINDS = {
  top: 'perfetta', ok: 'accettabile', hum: 'umida', wet: 'bagnata', hot: 'troppo calda', cold: 'troppo fredda', wind: 'troppo vento',
};

/** Rocce che dopo tanta pioggia gocciolano da colate e buchi per giorni */
export const SEEP_ROCKS = ['calcare', 'conglomerato'];
export const SEEP_MM = 25; // mm in 3 giorni
export const SEEP_MM_WEEK = 50; // mm in 7 giorni

/**
 * Avviso delle colate: sul calcare, se nei giorni prima di date è piovuto molto, l'acqua esce
 * dalla parete anche quando il calcolo la dà asciutta (il metodo non la vede).
 * → { mm, days } oppure null
 */
export function seepWarning(hours, date, rock = 'calcare') {
  if (!SEEP_ROCKS.includes(rock) || !hours?.length) return null;
  const three = rainSince(hours, date, 3);
  if (three.mm >= SEEP_MM) return { mm: three.mm, days: 3 };
  const week = rainSince(hours, date, 7);
  if (week.mm >= SEEP_MM_WEEK) return { mm: week.mm, days: 7 };
  return null;
}
