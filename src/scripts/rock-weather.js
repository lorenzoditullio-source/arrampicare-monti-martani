// Meteo ora per ora per le condizioni della roccia (src/lib/rock-conditions.js): tre
// settimane prima e quattro giorni dopo, da Open-Meteo. Resta sul telefono come il meteo
// dei riquadri (src/scripts/weather.js): per un'ora non si riscarica; senza rete si usa
// l'ultimo salvato (fino a 3 giorni).
import { loadStored, storeJSON } from './app.js';
import { rockWeatherUrl, parseRockWeather } from '../lib/rock-conditions.js';
import { storeKey } from '../lib/store.js';

const FRESH = 60 * 60 * 1000;
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const keyOf = (lat, lng) => storeKey(`meteo_ore_${lat.toFixed(2)}_${lng.toFixed(2)}`);

// Solo i campi che servono, per occupare poco spazio sul telefono
const keep = json => ({
  latitude: json.latitude, longitude: json.longitude, elevation: json.elevation,
  hourly: json.hourly, daily: { sunrise: json.daily?.sunrise, sunset: json.daily?.sunset },
});

// Richieste in corso: Home e altri riquadri dello stesso punto aspettano la stessa risposta
const pending = new Map();

/** { at, weather (vedi parseRockWeather), stale? } oppure null. rainFactor: correzione della
 *  pioggia scelta in Personalizza la guida */
export function getRockWeather(lat, lng, rainFactor = 1) {
  const key = `${keyOf(lat, lng)}_${rainFactor}`;
  if (!pending.has(key)) pending.set(key, loadRockWeather(lat, lng, rainFactor).finally(() => pending.delete(key)));
  return pending.get(key);
}

async function loadRockWeather(lat, lng, rainFactor) {
  const key = keyOf(lat, lng);
  const cached = loadStored(key, null);
  const read = c => (c?.json ? parseRockWeather(c.json, 'Europe/Rome', { rainFactor }) : null);
  if (cached && Date.now() - cached.at < FRESH) {
    const weather = read(cached);
    if (weather) return { at: cached.at, weather };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    const res = await fetch(rockWeatherUrl(lat, lng), { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(String(res.status));
    const json = keep(await res.json());
    const weather = parseRockWeather(json, 'Europe/Rome', { rainFactor });
    if (!weather) throw new Error('risposta vuota');
    const at = Date.now();
    storeJSON(key, { at, json });
    return { at, weather };
  } catch {
    const weather = cached && Date.now() - cached.at < MAX_AGE ? read(cached) : null;
    return weather ? { at: cached.at, weather, stale: true } : null;
  }
}
