// Registro delle previsioni di più modelli meteo, per scegliere con i numeri quale usa la guida.
// Due volte al giorno il workflow «Stazioni meteo» salva nel ramo «stazioni-meteo» le previsioni
// ora per ora dei prossimi 3 giorni di alcuni modelli (previsioni/AAAA-MM-GG-HH.json). Dopo
// qualche settimana si confrontano con le misure delle stazioni, a 1 e 2 giorni di anticipo.
// Lo scrive tools/previsioni-modelli.mjs; il sito non lo usa.

/** Modelli confrontati (nomi di Open-Meteo). best_match è la scelta automatica di oggi. */
export const FORECAST_MODELS = ['best_match', 'icon_eu', 'italia_meteo_arpae_icon_2i', 'meteofrance_arome_france', 'ecmwf_ifs025'];
export const FORECAST_VARS = ['precipitation', 'temperature_2m', 'relative_humidity_2m', 'wind_speed_10m'];
export const FORECAST_DIR = 'previsioni';
/** si registra al primo giro dopo le 0 e dopo le 12 (ora UTC) */
export const snapshotHour = now => (now.getUTCHours() < 3 ? 0 : now.getUTCHours() >= 12 && now.getUTCHours() < 15 ? 12 : null);

export function forecastModelsUrl(center, models = FORECAST_MODELS) {
  const p = new URLSearchParams({
    latitude: Number(center.lat).toFixed(3),
    longitude: Number(center.lng).toFixed(3),
    hourly: FORECAST_VARS.join(','),
    models: models.join(','),
    forecast_days: '3',
    timezone: 'GMT',
  });
  return `https://api.open-meteo.com/v1/forecast?${p}`;
}

/**
 * Risposta di Open-Meteo con più modelli → { v, issued, lat, lng, elevation, time, models }
 * con models[nome][variabile] = valori ora per ora (null se il modello non arriva fin lì).
 * Un modello che non copre il punto ha solo null: si toglie.
 */
export function forecastSnapshot(json, issued, models = FORECAST_MODELS) {
  const h = json?.hourly;
  if (!h || !Array.isArray(h.time)) return null;
  const out = { v: 1, issued: issued.toISOString(), lat: json.latitude, lng: json.longitude, elevation: json.elevation ?? null, time: h.time, models: {} };
  for (const m of models) {
    const vals = {};
    for (const v of FORECAST_VARS) {
      const arr = h[`${v}_${m}`] ?? (models.length === 1 ? h[v] : undefined);
      if (Array.isArray(arr)) vals[v] = arr.map(x => (Number.isFinite(x) ? x : null));
    }
    if (Object.values(vals).some(a => a.some(x => x !== null))) out.models[m] = vals;
  }
  return Object.keys(out.models).length ? out : null;
}

/** Nome del file: previsioni/2026-12-20-12.json */
export const snapshotName = (now, hour) => `${now.toISOString().slice(0, 10)}-${String(hour).padStart(2, '0')}.json`;
