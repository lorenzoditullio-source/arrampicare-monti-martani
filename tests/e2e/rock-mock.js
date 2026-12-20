// Meteo finto per le prove sulle condizioni della roccia: tanta pioggia il 10 dicembre 2026
// (tre giorni prima del giorno delle prove), poi sereno. Lo usano condizioni-roccia.spec.js e
// roccia-osservata.spec.js.
import { storageId } from '../../site-config.mjs';

export const DAY = '2026-12-12';
export const at = hhmm => new Date(`${DAY}T${hhmm}:00+01:00`);
export const shift = n => new Date(Date.parse(`${DAY}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const midnight = d => Date.parse(`${d}T00:00:00+01:00`) / 1000;

// Meteo dei giorni (riquadro «Oggi» e «Dove vado oggi?»)
export const FORECAST = {
  elevation: 600,
  daily: {
    time: [-2, -1, 0, 1, 2].map(shift),
    weather_code: [63, 1, 0, 0, 2],
    temperature_2m_max: [9, 11, 12, 12, 11],
    temperature_2m_min: [4, 2, 3, 3, 2],
    precipitation_probability_max: [90, 5, 0, 0, 10],
    wind_speed_10m_max: [15, 10, 8, 8, 12],
    precipitation_sum: [30, 0, 0, 0, 0],
  },
};

// Meteo ora per ora: tre settimane prima e quattro giorni; il 10 dicembre 30 mm in 10 ore
function hourly() {
  const start = midnight(shift(-21));
  const n = 25 * 24;
  const h = { time: [], temperature_2m: [], relative_humidity_2m: [], dew_point_2m: [], precipitation: [], precipitation_probability: [], snowfall: [], snow_depth: [], wind_speed_10m: [], wind_gusts_10m: [], wind_direction_10m: [], cloud_cover: [], shortwave_radiation: [], direct_normal_irradiance: [], diffuse_radiation: [], freezing_level_height: [] };
  for (let i = 0; i < n; i++) {
    const unix = start + i * 3600;
    const hour = i % 24;
    const rain = Math.floor(i / 24) === 19 && hour < 10 ? 3 : 0; // DAY - 2
    const day = hour >= 8 && hour <= 16 && !rain;
    const T = 6 + (hour >= 10 && hour <= 16 ? 6 : 0);
    h.time.push(unix);
    h.temperature_2m.push(T);
    h.relative_humidity_2m.push(rain ? 98 : 55);
    h.dew_point_2m.push(rain ? T - 0.3 : T - 8);
    h.precipitation.push(rain);
    h.precipitation_probability.push(rain ? 90 : 0);
    h.snowfall.push(0); h.snow_depth.push(0);
    h.wind_speed_10m.push(8); h.wind_gusts_10m.push(15); h.wind_direction_10m.push(0);
    h.cloud_cover.push(rain ? 100 : 0);
    h.shortwave_radiation.push(day ? 400 : 0);
    h.direct_normal_irradiance.push(day ? 600 : 0);
    h.diffuse_radiation.push(day ? 80 : 0);
    h.freezing_level_height.push(2500);
  }
  const days = Array.from({ length: 25 }, (_, d) => midnight(shift(d - 21)));
  return { latitude: 42.6, longitude: 12.6, elevation: 600, hourly: h, daily: { time: days, sunrise: days.map(t => t + 7.4 * 3600), sunset: days.map(t => t + 16.75 * 3600) } };
}
export const HOURLY = hourly();


/** Niente statistiche, mappe, stazioni o segnalazioni vere; il meteo è quello qui sopra; novità già viste */
export async function mockRockWeather(context, page) {
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|workers\.dev|meteohub\.agenziaitaliameteo\.it/, r => r.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  await context.route(/api\.open-meteo\.com/, r => r.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(/hourly=temperature_2m/.test(r.request().url()) ? HOURLY : FORECAST),
  }));
  page.on('pageerror', e => { throw e; });
  await page.addInitScript(k => {
    new MutationObserver(() => {
      const news = document.getElementById('news-dialog')?.dataset.news;
      if (news && localStorage.getItem(k) !== news) localStorage.setItem(k, news);
    }).observe(document, { childList: true, subtree: true });
  }, `${storageId}_news_seen`);
}
