// Pioggia del radar della Protezione Civile (Radar-DPC, CC BY-SA 4.0) sopra le pareti e sopra le
// stazioni meteo, ora per ora. La lancia il workflow «Stazioni meteo» dopo la raccolta delle misure:
//   node tools/radar-pareti.mjs <cartella dei dati>
// Il server tiene la pioggia oraria solo per circa una settimana e il telefono non può chiederla
// (niente CORS): qui la si registra, per confrontarla con le stazioni e poi usarla nel calcolo
// delle condizioni della roccia. Punti: i settori della guida (src/content/punti, kind: settore)
// e le stazioni di recenti.json. Un file per mese in radar/AAAA-MM.jsonl, una riga per punto e
// ora: { h (UTC, ora che finisce), s (nome), la, lo, r (mm, null = nessun dato) }.
// Se il radar non risponde salta il giro: niente si rompe.
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import { parseRows, mergeRows } from '../src/lib/stations.js';
import { RADAR_DIR, RADAR_EMPTY_AFTER_H, radarPointUrl, radarPointValue, radarHoursToFetch, radarHourKey } from '../src/lib/radar.js';

const dir = process.argv[2];
if (!dir) {
  console.error('Uso: node tools/radar-pareti.mjs <cartella dei dati>');
  process.exit(2);
}
const info = parse(await readFile(new URL('../src/content/guida/info.yaml', import.meta.url), 'utf8'));
if (!String(info.stationNetwork || '').trim()) process.exit(0); // il radar copre solo l'Italia

// 1. Punti: settori della guida e stazioni
const points = [];
const puntiDir = new URL('../src/content/punti/', import.meta.url);
for (const name of (await readdir(puntiDir)).filter(n => n.endsWith('.yaml')).sort()) {
  const p = parse(await readFile(new URL(name, puntiDir), 'utf8'));
  if (p?.kind === 'settore' && Number.isFinite(p.lat) && Number.isFinite(p.lng)) points.push({ s: String(p.title || name), la: p.lat, lo: p.lng });
}
try {
  const recent = JSON.parse(await readFile(join(dir, 'recenti.json'), 'utf8'));
  for (const st of recent.stations || []) if (Number.isFinite(st.la) && Number.isFinite(st.lo)) points.push({ s: st.name, la: st.la, lo: st.lo });
} catch { /* niente stazioni ancora */ }
if (!points.length) {
  console.log('Radar: nessun punto (settori o stazioni) da registrare.');
  process.exit(0);
}

// 2. Ore già salvate
const out = join(dir, RADAR_DIR);
await mkdir(out, { recursive: true });
const names = (await readdir(out)).filter(n => /^\d{4}-\d{2}\.jsonl$/.test(n));
const existing = (await Promise.all(names.map(n => readFile(join(out, n), 'utf8')))).flatMap(parseRows);
const savedOf = new Map();
for (const r of existing) {
  const k = `${r.s}|${r.la}|${r.lo}`;
  if (!savedOf.has(k)) savedOf.set(k, new Set());
  savedOf.get(k).add(r.h);
}

// 3. Richieste (4 alla volta, con qualche tentativo)
const now = Date.now();
const jobs = points.flatMap(p => radarHoursToFetch(savedOf.get(`${p.s}|${p.la}|${p.lo}`) || new Set(), now).map(t => ({ p, t })));
const wait = ms => new Promise(r => setTimeout(r, ms));
async function ask(url) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i >= 3) throw e;
      await wait(2000 * i);
    }
  }
}
// al massimo 12 minuti per giro: quello che manca si chiede al giro dopo
const deadline = now + 12 * 60_000;
const fresh = [];
let failed = 0, next = 0;
async function worker() {
  while (next < jobs.length && Date.now() < deadline) {
    const { p, t } = jobs[next++];
    try {
      const r = radarPointValue(await ask(radarPointUrl(p.la, p.lo, t)));
      // un'ora vuota si riprova ai giri dopo, finché non è abbastanza vecchia
      if (r !== null || now - t > RADAR_EMPTY_AFTER_H * 3600_000) fresh.push({ h: radarHourKey(t), s: p.s, la: p.la, lo: p.lo, r });
    } catch {
      failed += 1;
    }
    if (process.env.RADAR_LOG && next % 100 === 0) console.log(`… ${next}/${jobs.length}`);
  }
}
await Promise.all([1, 2, 3, 4].map(worker));

// 4. Salvataggio
const files = mergeRows(existing, fresh);
for (const [name, text] of files) await writeFile(join(out, name), text);
await writeFile(join(out, 'LEGGIMI.md'), `# Pioggia del radar sopra pareti e stazioni

Registrata dal workflow «Stazioni meteo» (tools/radar-pareti.mjs) con il servizio WMS della
Protezione Civile: prodotto SRT1, pioggia caduta in un'ora stimata dal radar, dettaglio 1 km.
Dati: «Radar-DPC – Protezione Civile» (CC BY-SA 4.0). Il server la tiene circa una settimana,
per questo si salva qui.

Un file per mese (\`AAAA-MM.jsonl\`), una riga per punto e ora:

| campo | significato |
| --- | --- |
| h | ora UTC («2026-12-19T09» = dalle 08 alle 09, come le stazioni) |
| s, la, lo | punto: nome del settore o della stazione, latitudine, longitudine |
| r | pioggia dell'ora in mm stimata dal radar (null = il radar non ha il dato) |
`);
const got = fresh.filter(r => r.r !== null).length;
console.log(`Radar: ${points.length} punti, ${next} ore chieste su ${jobs.length}, ${got} valori salvati, ${fresh.length - got} vuote, ${failed} non riuscite.`);
