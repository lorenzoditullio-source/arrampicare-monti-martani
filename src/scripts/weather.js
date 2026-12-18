// Meteo dei prossimi 3 giorni nei riquadri [data-weather] (home e scheda).
// La previsione si scarica da Open-Meteo e resta sul telefono: per un'ora non si
// riscarica; senza rete si vede l'ultima salvata (fino a 3 giorni), con la sua ora.
import { loadStored, storeJSON } from './app.js';
import { localDay } from '../lib/alerts.js';
import { weatherUrl, parseWeather, weatherElevation, weatherKind, weatherAdvice, dayLabel, windFrom, WEATHER_DAYS, WEATHER_SOURCE } from '../lib/weather.js';
import { storeKey } from '../lib/store.js';

const FRESH = 60 * 60 * 1000;
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const keyOf = (lat, lng) => storeKey(`meteo_${lat.toFixed(2)}_${lng.toFixed(2)}`);

const ICONS = {
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  partly: '<circle cx="8" cy="8" r="3"/><path d="M8 2.5v1M2.5 8h1M4 4l.7.7M12 4l-.7.7"/><path d="M9 20h8a4 4 0 0 0 0-8 5 5 0 0 0-9.4 1.6A3.2 3.2 0 0 0 9 20z"/>',
  cloud: '<path d="M7 19h10a4.5 4.5 0 0 0 0-9 6 6 0 0 0-11.4 2A3.5 3.5 0 0 0 7 19z"/>',
  fog: '<path d="M7 13h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.4 2A3 3 0 0 0 7 13z"/><path d="M4 17h16M6 21h12"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.4 2A3 3 0 0 0 7 15z"/><path d="M9 18l-1 3M13 18l-1 3M17 18l-1 3"/>',
  snow: '<path d="M7 14h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.4 2A3 3 0 0 0 7 14z"/><path d="M8 18v.01M12 20v.01M16 18v.01M10 22v.01M14 22v.01"/>',
  storm: '<path d="M7 14h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.4 2A3 3 0 0 0 7 14z"/><path d="M12 14l-2 4h3l-2 4"/>',
};
const COLORS = { sun: 'text-orange-600', partly: 'text-orange-500', cloud: 'text-stone-500', fog: 'text-stone-500', rain: 'text-blue-600', snow: 'text-sky-500', storm: 'text-violet-600' };
const icon = kind => `<svg class="w-8 h-8 ${COLORS[kind] || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind] || ICONS.cloud}</svg>`;
const round = v => (v === null ? '–' : Math.round(v));
const time = ms => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const dayMonth = ms => new Date(ms).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });

// Richieste in corso: due riquadri dello stesso punto (il meteo e «Dove vado oggi?» nella
// Home) aspettano la stessa risposta invece di chiederla due volte
const pending = new Map();

/** Previsione per un punto: dal telefono se recente, altrimenti dalla rete.
 *  { at, days, elevation, stale? } (elevation: quota del punto della previsione, se nota) */
export function getForecast(lat, lng) {
  const key = keyOf(lat, lng);
  if (!pending.has(key)) pending.set(key, loadForecast(lat, lng, key).finally(() => pending.delete(key)));
  return pending.get(key);
}

async function loadForecast(lat, lng, key) {
  const cached = loadStored(key, null);
  if (cached && Array.isArray(cached.days) && Date.now() - cached.at < FRESH) return cached;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(weatherUrl(lat, lng, WEATHER_DAYS), { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(String(res.status));
    const json = await res.json();
    const days = parseWeather(json);
    if (!days.length) throw new Error('risposta vuota');
    const fresh = { at: Date.now(), days, elevation: weatherElevation(json) };
    storeJSON(key, fresh);
    return fresh;
  } catch {
    if (cached && Array.isArray(cached.days) && Date.now() - cached.at < MAX_AGE) return { ...cached, stale: true };
    return null;
  }
}

// Vento previsto: «vento 28 km/h SE» e, sotto, «raffiche 45»
function windLine(d) {
  if (d.wind === null || d.wind === undefined) return '';
  const dir = windFrom(d.windDir);
  const gust = Number.isFinite(d.gust) && round(d.gust) > round(d.wind) ? `<span data-weather-gust class="text-[10px] text-stone-500">raffiche ${round(d.gust)}</span>` : '';
  return `<span data-weather-wind class="text-[11px] text-stone-600">vento ${round(d.wind)} km/h${dir ? ` ${dir}` : ''}</span>${gust}`;
}

function render(box, data) {
  const body = box.querySelector('[data-weather-body]') || box;
  const today = localDay();
  const days = data ? data.days.filter(d => d.date >= today).slice(0, WEATHER_DAYS) : [];
  if (!days.length) {
    body.innerHTML = `<p class="text-xs text-stone-500">${navigator.onLine === false ? 'Senza rete il meteo non è disponibile: si aggiorna appena torna il campo.' : 'Meteo non disponibile in questo momento.'}</p>`;
    box.dataset.weatherState = 'empty';
    return;
  }
  const cards = days.map((d, i) => {
    const k = weatherKind(d.code);
    const first = i === 0 && d.date === today;
    return `<div class="weather-day rounded-2xl border ${first ? 'border-orange-300 bg-orange-50' : 'border-stone-200 bg-white'} px-2 py-2.5 flex flex-col items-center gap-0.5 text-center" title="${k.label}">
      <span class="text-[11px] font-extrabold ${first ? 'text-orange-800' : 'text-stone-600'}">${dayLabel(d.date, today)}</span>
      ${icon(k.icon)}<span class="sr-only">${k.label}</span>
      <span class="text-sm font-extrabold text-stone-900">${round(d.tmax)}° <span class="font-semibold text-stone-500">/ ${round(d.tmin)}°</span></span>
      <span class="text-[11px] text-stone-600">pioggia ${d.rain === null ? '–' : `${d.rain}%`}</span>
      ${windLine(d)}
    </div>`;
  }).join('');
  const advice = days[0].date === today ? weatherAdvice(days[0]) : '';
  const when = data.stale
    ? `Senza rete: previsione delle ${time(data.at)} del ${dayMonth(data.at)}`
    : `Previsioni ${WEATHER_SOURCE} · aggiornate alle ${time(data.at)}`;
  body.innerHTML = `<div class="grid grid-cols-3 gap-2">${cards}</div>
    ${advice ? `<p data-weather-advice class="mt-2.5 text-xs sm:text-sm text-stone-700 leading-relaxed">${advice}</p>` : ''}
    <p class="mt-1.5 text-[11px] text-stone-500">${when}</p>`;
  box.dataset.weatherState = data.stale ? 'stale' : 'ok';
}

export function initWeather() {
  for (const box of document.querySelectorAll('[data-weather]')) {
    const lat = Number(box.dataset.lat), lng = Number(box.dataset.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    getForecast(lat, lng).then(data => {
      render(box, data);
      // La Home ne fa un bottone sulla mappa (src/scripts/home.js)
      box.dispatchEvent(new CustomEvent('weather-ready', { bubbles: true, detail: data }));
    });
  }
}
