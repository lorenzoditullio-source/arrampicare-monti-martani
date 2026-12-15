// Meteo ora per ora per le condizioni della roccia (src/lib/rock-conditions.js): tre
// settimane prima e quattro giorni dopo, da Open-Meteo. Resta sul telefono come il meteo
// dei riquadri (src/scripts/weather.js): per un'ora non si riscarica; senza rete si usa
// l'ultimo salvato (fino a 3 giorni).
//
// Con la rete di stazioni della guida (stationNetwork) le ore passate usano le misure: il file
// recenti.json del ramo «stazioni-meteo» (ultime 3 settimane, scritto ogni 3 ore dal workflow
// «Stazioni meteo») più le ultime ore in diretta da MeteoHub (src/scripts/stations-live.js),
// portati sul punto del meteo con mixStations (src/lib/stations.js). Con la correzione
// automatica (rainAuto) la pioggia del modello si moltiplica per quella calcolata dal workflow.
import { loadStored, storeJSON } from './app.js';
import { rockWeatherUrl, parseRockWeather } from '../lib/rock-conditions.js';
import { addLive, mixStations, factorFresh, liveHoursMap } from '../lib/stations.js';
import { getLiveStations } from './stations-live.js';
import { storeKey } from '../lib/store.js';

const FRESH = 60 * 60 * 1000;
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const RECENT_FRESH = 30 * 60 * 1000;
const STATIONS_WAIT = 8000;
const keyOf = (lat, lng) => storeKey(`meteo_ore_${lat.toFixed(2)}_${lng.toFixed(2)}`);
const RECENT_KEY = storeKey('stazioni_recenti');

// Solo i campi che servono, per occupare poco spazio sul telefono
const keep = json => ({
  latitude: json.latitude, longitude: json.longitude, elevation: json.elevation,
  hourly: json.hourly, daily: { sunrise: json.daily?.sunrise, sunset: json.daily?.sunset },
});

// Richieste in corso: Home e altri riquadri dello stesso punto aspettano la stessa risposta
const pending = new Map();

/** { at, weather (vedi parseRockWeather; con measured e rainFactor), stale? } oppure null.
 *  rainFactor: correzione della pioggia scelta in Personalizza la guida */
export function getRockWeather(lat, lng, rainFactor = 1) {
  const key = `${keyOf(lat, lng)}_${rainFactor}`;
  if (!pending.has(key)) pending.set(key, loadRockWeather(lat, lng, rainFactor).finally(() => pending.delete(key)));
  return pending.get(key);
}

/** Stazioni della guida (attributi di <html>, vedi src/layouts/Base.astro) o null */
function stationsConfig() {
  const d = document.documentElement.dataset;
  if (!d.stNetwork || !d.stUrl) return null;
  return { network: d.stNetwork, url: d.stUrl, center: { lat: Number(d.stLat), lng: Number(d.stLng) }, auto: d.rainAuto === '1' };
}

let recentPending = null;
/** recenti.json (resta sul telefono: per mezz'ora non si riscarica, senza rete fino a 3 giorni) */
function getRecent(url) {
  if (!recentPending) {
    recentPending = (async () => {
      const cached = loadStored(RECENT_KEY, null);
      const ok = c => c && c.url === url && c.data?.stations;
      if (ok(cached) && Date.now() - cached.at < RECENT_FRESH) return cached.data;
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), STATIONS_WAIT);
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-cache' });
        clearTimeout(timer);
        if (!res.ok) throw new Error(String(res.status));
        const data = await res.json();
        if (!Array.isArray(data?.stations)) throw new Error('file non valido');
        storeJSON(RECENT_KEY, { url, at: Date.now(), data });
        return data;
      } catch {
        return ok(cached) && Date.now() - cached.at < MAX_AGE ? cached.data : null;
      }
    })().finally(() => { setTimeout(() => { recentPending = null; }, 0); });
  }
  return recentPending;
}

const within = (promise, ms) => Promise.race([promise, new Promise(r => setTimeout(() => r(null), ms))]).catch(() => null);

/** { recent (con le ore in diretta), factor, auto } oppure null */
async function stationsData() {
  const cfg = stationsConfig();
  if (!cfg) return null;
  const recent = await within(getRecent(cfg.url), STATIONS_WAIT + 500);
  if (!recent) return null;
  // le ultime ore in diretta (la stessa lettura del riquadro «Pioggia misurata»)
  const live = Number.isFinite(cfg.center.lat) && Number.isFinite(cfg.center.lng) ? await within(getLiveStations(cfg.network, cfg.center), STATIONS_WAIT) : null;
  return { recent: live?.hours ? addLive(recent, liveHoursMap(live.hours)) : recent, factor: recent.factor, auto: cfg.auto };
}

async function loadRaw(lat, lng) {
  const key = keyOf(lat, lng);
  const cached = loadStored(key, null);
  const usable = c => c?.json?.hourly;
  if (usable(cached) && Date.now() - cached.at < FRESH) return { at: cached.at, json: cached.json };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch(rockWeatherUrl(lat, lng), { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(String(res.status));
    const json = keep(await res.json());
    if (!parseRockWeather(json)) throw new Error('risposta vuota');
    const at = Date.now();
    storeJSON(key, { at, json });
    return { at, json };
  } catch {
    return usable(cached) && Date.now() - cached.at < MAX_AGE ? { at: cached.at, json: cached.json, stale: true } : null;
  }
}

async function loadRockWeather(lat, lng, rainFactor) {
  const raw = await loadRaw(lat, lng);
  if (!raw) return null;
  const st = await stationsData().catch(() => null);
  const auto = !!st?.auto && factorFresh(st.factor);
  const k = auto ? st.factor.value : rainFactor;
  let weather = parseRockWeather(raw.json, 'Europe/Rome', { rainFactor: k });
  if (!weather) return null;
  if (st?.recent) weather = mixStations(weather, st.recent, { lat, lng });
  weather = { ...weather, rainFactor: k, rainAuto: auto };
  return raw.stale ? { at: raw.at, weather, stale: true } : { at: raw.at, weather };
}
