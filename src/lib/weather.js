// Meteo dei prossimi giorni da Open-Meteo (gratuito, senza chiave né registrazione):
// indirizzo della richiesta, lettura della risposta, descrizione e consiglio del giorno.
// La risposta comprende anche i due giorni prima (pioggia caduta: la roccia può essere
// ancora bagnata, vedi «Dove vado oggi?» in src/lib/where-today.js).
// La parte che scarica e salva sul telefono è in src/scripts/weather.js.

export const WEATHER_DAYS = 3;
export const WEATHER_PAST_DAYS = 2;
export const WEATHER_SOURCE = 'Open-Meteo';

export function weatherUrl(lat, lng, days = WEATHER_DAYS) {
  const p = new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lng.toFixed(3),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,precipitation_sum',
    timezone: 'Europe/Rome',
    forecast_days: String(days),
    past_days: String(WEATHER_PAST_DAYS),
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

/** Giorni della risposta: [{date: 'AAAA-MM-GG', code, tmax, tmin, rain, wind, gust, windDir, precip}]
 *  rain: probabilità di pioggia (%); wind e gust: vento e raffiche massimi (km/h); windDir: da
 *  dove soffia di più (gradi); precip: pioggia caduta o prevista nel giorno (mm) */
export function parseWeather(json) {
  const d = json?.daily;
  if (!d || !Array.isArray(d.time)) return [];
  const num = (arr, i) => (Array.isArray(arr) && Number.isFinite(arr[i]) ? arr[i] : null);
  return d.time.map((date, i) => ({
    date,
    code: num(d.weather_code, i),
    tmax: num(d.temperature_2m_max, i),
    tmin: num(d.temperature_2m_min, i),
    rain: num(d.precipitation_probability_max, i),
    wind: num(d.wind_speed_10m_max, i),
    gust: num(d.wind_gusts_10m_max, i),
    windDir: num(d.wind_direction_10m_dominant, i),
    precip: num(d.precipitation_sum, i),
  }));
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const POINT_NAMES = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'];
const point = deg => (Number.isFinite(deg) ? Math.round((((deg % 360) + 360) % 360) / 45) % 8 : -1);
/** Da dove soffia il vento, in breve: 155 → «SE» ('' se non si sa) */
export const windFrom = deg => POINTS[point(deg)] || '';
/** Da dove soffia il vento, per esteso: 155 → «sud-est» ('' se non si sa) */
export const windFromName = deg => POINT_NAMES[point(deg)] || '';

/** Quota del punto della previsione (metri), se la risposta la indica */
export const weatherElevation = json => (Number.isFinite(json?.elevation) ? json.elevation : null);

// Giorno AAAA-MM-GG spostato di n giorni (a mezzogiorno UTC: niente sorprese con l'ora legale)
const shiftDay = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/**
 * Pioggia nei giorni prima di `date` (di solito 2): { mm, last } con last = l'ultimo giorno con
 * almeno 1 mm (o null). null se la previsione salvata non ha quei giorni.
 */
export function rainBefore(days, date, n = WEATHER_PAST_DAYS) {
  let mm = 0, last = null;
  for (let k = 1; k <= n; k++) {
    const iso = shiftDay(date, -k);
    const d = (days || []).find(x => x.date === iso);
    if (!d || d.precip === null || d.precip === undefined) return null;
    mm += d.precip;
    if (last === null && d.precip >= 1) last = iso;
  }
  return { mm: Math.round(mm * 10) / 10, last };
}

/** Tipo di tempo dal codice meteo internazionale (WMO) */
export function weatherKind(code) {
  if (code === null || code === undefined) return { icon: 'cloud', label: 'non disponibile' };
  if (code === 0) return { icon: 'sun', label: 'sereno' };
  if (code <= 2) return { icon: 'partly', label: 'poco nuvoloso' };
  if (code === 3) return { icon: 'cloud', label: 'coperto' };
  if (code === 45 || code === 48) return { icon: 'fog', label: 'nebbia' };
  if (code >= 51 && code <= 57) return { icon: 'rain', label: 'pioviggine' };
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return { icon: 'rain', label: 'pioggia' };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: 'snow', label: 'neve' };
  if (code >= 95) return { icon: 'storm', label: 'temporale' };
  return { icon: 'cloud', label: 'variabile' };
}

/** Consiglio per arrampicare in quel giorno (una frase) */
export function weatherAdvice(day) {
  if (!day) return '';
  const kind = weatherKind(day.code).icon;
  if (kind === 'storm' || (day.rain ?? 0) >= 60 || kind === 'snow') return 'Probabili pioggia o temporali: controlla di nuovo prima di partire.';
  if ((day.wind ?? 0) >= 40) return 'Vento forte: attenzione sulle creste e sulle vie esposte.';
  if (day.tmax !== null && day.tmax <= 10) return 'Fa freddo: meglio le pareti al sole (sud, ovest al pomeriggio).';
  if (day.tmax !== null && day.tmax >= 26) return 'Fa caldo: meglio le pareti in ombra (est al pomeriggio, nord) o le prime ore del mattino.';
  if ((day.rain ?? 0) >= 30) return 'Qualche rovescio possibile: la roccia potrebbe essere bagnata.';
  return 'Buone condizioni per arrampicare.';
}

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
/** «Oggi», «Domani», poi il giorno della settimana; today = AAAA-MM-GG */
export function dayLabel(date, today) {
  if (date === today) return 'Oggi';
  const t = new Date(`${today}T12:00:00Z`).getTime();
  const d = new Date(`${date}T12:00:00Z`);
  if (Math.round((d.getTime() - t) / 86400000) === 1) return 'Domani';
  return DAY_NAMES[d.getUTCDay()];
}
