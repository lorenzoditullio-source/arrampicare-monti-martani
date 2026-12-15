// Raccolta delle misure delle stazioni meteo vicine e confronto con il modello della guida.
// La lancia il workflow «Stazioni meteo» (.github/workflows/stazioni-meteo.yml) due volte a
// settimana; si può lanciare anche a mano:   node tools/stazioni-meteo.mjs <cartella dei dati>
//
// Legge da src/content/guida/info.yaml il centro della mappa e la rete di stazioni
// (stationNetwork, es. «dpcn-umbria»: vuota = niente da fare). Scarica gli ultimi giorni da
// MeteoHub e il modello da Open-Meteo, aggiorna i file dei mesi (AAAA-MM.jsonl) e riepilogo.json
// nella cartella indicata (nel workflow: il ramo «stazioni-meteo»). Calcoli in src/lib/stations.js.
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import {
  FETCH_DAYS, STATIONS_SUMMARY, meteoHubUrl, modelUrl, parseMeteoHub, parseModel, joinRows,
  parseRows, mergeRows, summarizeStations,
} from '../src/lib/stations.js';

const dir = process.argv[2];
if (!dir) {
  console.error('Uso: node tools/stazioni-meteo.mjs <cartella dei dati>');
  process.exit(2);
}

const info = parse(await readFile(new URL('../src/content/guida/info.yaml', import.meta.url), 'utf8'));
const network = String(info.stationNetwork || '').trim();
if (!network) {
  console.log('Nessuna rete di stazioni nella guida (stationNetwork): niente da fare.');
  process.exit(0);
}
const center = info.mapCenter;

const wait = ms => new Promise(r => setTimeout(r, ms));
async function getJson(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(180_000), headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw e;
      await wait(5000 * i);
    }
  }
}

// 1. Misure: blocchi di 12 ore dagli ultimi FETCH_DAYS giorni a ora
const now = new Date();
const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - FETCH_DAYS));
const responses = [];
let failed = 0;
for (let t = first; t < now; t = new Date(t.getTime() + 12 * 3600_000)) {
  try {
    responses.push(await getJson(meteoHubUrl(network, center, t)));
  } catch (e) {
    failed += 1;
    console.warn(`MeteoHub ${t.toISOString().slice(0, 13)}: ${e.message}`);
  }
}
const stations = parseMeteoHub(responses);
console.log(`MeteoHub: ${responses.length} blocchi scaricati, ${failed} non riusciti, ${stations.size} stazioni.`);
if (!stations.size) {
  console.error('Nessuna misura scaricata: riprovo alla prossima raccolta.');
  process.exit(failed ? 1 : 0);
}

// 2. Modello per gli stessi punti e giorni
const points = [...stations.values()];
const startDay = first.toISOString().slice(0, 10);
const endDay = now.toISOString().slice(0, 10);
let model = new Map();
try {
  model = parseModel(await getJson(modelUrl(points, startDay, endDay)), points);
} catch (e) {
  console.warn(`Open-Meteo: ${e.message} (salvo solo le misure)`);
}
const fresh = joinRows(stations, model);

// 3. Unione con i dati già salvati e riepilogo
await mkdir(dir, { recursive: true });
const names = (await readdir(dir)).filter(n => /^\d{4}-\d{2}\.jsonl$/.test(n));
const existing = (await Promise.all(names.map(n => readFile(join(dir, n), 'utf8')))).flatMap(parseRows);
const files = mergeRows(existing, fresh);
for (const [name, text] of files) await writeFile(join(dir, name), text);
const all = [...files.values()].flatMap(parseRows);
const exclude = Array.isArray(info.stationExclude) ? info.stationExclude.map(String) : [];
const summary = { network, ...summarizeStations(all, now, undefined, exclude) };
await writeFile(join(dir, STATIONS_SUMMARY), `${JSON.stringify(summary, null, 2)}\n`);
await writeFile(join(dir, 'LEGGIMI.md'), `# Stazioni meteo a confronto con il modello

Dati raccolti dal workflow «Stazioni meteo» (tools/stazioni-meteo.mjs) e mostrati nell'editor,
in Personalizza la guida → Zona e mappa → Correzione della pioggia.

- Misure: MeteoHub, Agenzia ItaliaMeteo (dati aperti CC BY), rete \`${network}\`.
- Modello: Open-Meteo (archivio delle previsioni, lo stesso modello usato dalla guida).

Un file per mese (\`AAAA-MM.jsonl\`), una riga per stazione e ora (UTC, ora che finisce):

| campo | significato |
| --- | --- |
| h | ora UTC («2026-12-14T09» = dalle 08 alle 09) |
| s, la, lo | stazione: nome, latitudine, longitudine |
| po, pm | pioggia dell'ora in mm: misurata, modello |
| to, tm | temperatura in °C alle ore esatte: misurata, modello |
| uo, um | umidità relativa in %: misurata, modello |

\`riepilogo.json\`: confronto degli ultimi ${summary.days} giorni e correzione della pioggia suggerita.
`);
const t = summary.total;
console.log(`Salvate ${fresh.length} righe nuove o aggiornate. Ultimi ${summary.days} giorni: pioggia misurata ${t.obs} mm, modello ${t.mod} mm, correzione suggerita: ${summary.suggested ?? 'ancora nessuna'}.`);
