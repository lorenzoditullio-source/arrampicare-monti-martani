// Salva le previsioni di più modelli meteo per il centro della mappa (src/lib/forecast-models.js).
// La lancia il workflow «Stazioni meteo» dopo la raccolta delle misure:
//   node tools/previsioni-modelli.mjs <cartella dei dati> [--ora]
// Registra solo al primo giro dopo le 0 e dopo le 12 UTC (con --ora sempre). Se Open-Meteo non
// risponde salta il giro: le misure delle stazioni sono già salvate.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { FORECAST_DIR, forecastModelsUrl, forecastSnapshot, snapshotHour, snapshotName } from '../src/lib/forecast-models.js';

const dir = process.argv[2];
if (!dir) {
  console.error('Uso: node tools/previsioni-modelli.mjs <cartella dei dati> [--ora]');
  process.exit(2);
}
const info = parse(await readFile(new URL('../src/content/guida/info.yaml', import.meta.url), 'utf8'));
if (!String(info.stationNetwork || '').trim()) process.exit(0);

const now = new Date();
const hour = process.argv.includes('--ora') ? now.getUTCHours() : snapshotHour(now);
if (hour === null) {
  console.log('Previsioni dei modelli: si registrano dopo le 0 e dopo le 12 UTC.');
  process.exit(0);
}
const file = join(dir, FORECAST_DIR, snapshotName(now, hour));
try {
  await access(file);
  console.log(`Previsioni dei modelli: ${file} c'è già.`);
  process.exit(0);
} catch { /* da fare */ }

try {
  const res = await fetch(forecastModelsUrl(info.mapCenter), { signal: AbortSignal.timeout(60_000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const snap = forecastSnapshot(await res.json(), now);
  if (!snap) throw new Error('nessun modello nella risposta');
  await mkdir(join(dir, FORECAST_DIR), { recursive: true });
  await writeFile(file, JSON.stringify(snap));
  console.log(`Previsioni dei modelli salvate: ${Object.keys(snap.models).join(', ')}.`);
} catch (e) {
  console.warn(`Previsioni dei modelli non salvate: ${e.message}`);
}
