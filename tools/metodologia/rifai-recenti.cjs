// Rifà dati/recenti.json e dati/riepilogo.json come li avrebbe scritti il workflow «Stazioni
// meteo» il 16/12/2026 alle 10:04 UTC (commit f291b56 del ramo stazioni-meteo) con il codice
// corretto: stazioni gemelle unite (San Gemini una volta sola) e la pioggia di un'ora con pochi
// minuti mancanti non più persa (San Gemini, 11/12/2026, 07–08 ora italiana).
//
// Usa: l'archivio del ramo a quel commit (misure e modello), i blocchi grezzi di MeteoHub
// scaricati il 16/12 (cartella grezzi/, non salvata in git: dati CC BY) rielaborati con la nuova parseMeteoHub,
// e la correzione del giro prima (commit 334e292, 07:17 UTC).
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const REPO = path.resolve(DIR, '..', '..'); // la cartella del repository
const RAW = process.argv[2] || path.join(DIR, 'grezzi'); // i blocchi di MeteoHub, un file per blocco di 12 ore
if (!fs.existsSync(RAW)) {
  console.error(`Mancano i blocchi grezzi di MeteoHub in ${RAW} (vedi il README). dati/recenti.json è già quello rifatto.`);
  process.exit(1);
}
const SNAP = 'f291b56';
const PREV = '334e292';
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8', maxBuffer: 64 << 20 });

(async () => {
  const st = await import(`${REPO}/src/lib/stations.js`);
  const old = JSON.parse(git('show', `${SNAP}:recenti.json`));
  const now = new Date(old.updated);
  const last = st.hourKey(new Date(now.getTime() - 3600_000)); // l'ultima ora intera prima della lettura
  const existing = st.parseRows(git('show', `${SNAP}:2026-12.jsonl`));

  // Blocchi di 12 ore cominciati prima della lettura; righe fino all'ora prima della lettura
  const blocks = fs.readdirSync(RAW).filter(n => /^\d{4}-\d{2}-\d{2}T\d{2}\.json$/.test(n) && `${n.slice(0, 13)}` < st.hourKey(now))
    .sort().map(n => JSON.parse(fs.readFileSync(path.join(RAW, n), 'utf8')));
  const stations = st.parseMeteoHub(blocks);
  const fresh = st.joinRows(stations, new Map()).filter(r => r.h <= last);
  const files = st.mergeRows(existing, fresh);
  const all = [...files.values()].flatMap(st.parseRows);

  const exclude = Array.isArray(old.exclude) ? old.exclude : [];
  const summary = { network: old.network, ...st.summarizeStations(all, now, undefined, exclude) };
  const prev = JSON.parse(git('show', `${PREV}:recenti.json`)).factor;
  const factor = st.updateFactor(prev, st.combineStations(summary.stations, exclude).total, old.factor.base, now);
  const recent = { updated: now.toISOString(), network: old.network, exclude, ...st.buildRecent(all, now, undefined, exclude), factor };

  // Cosa è cambiato rispetto al file vero di quell'ora
  const t0 = Date.parse(`${recent.from}:00:00Z`);
  const idx = h => Math.round((Date.parse(`${h}:00:00Z`) - t0) / 3600_000);
  const sg = recent.stations.find(s => s.name.startsWith('S.Gemini'));
  const te = recent.stations.find(s => s.name === 'Terni');
  console.log('stazioni prima:', old.stations.map(s => s.name).join(', '));
  console.log('stazioni ora:  ', recent.stations.map(s => `${s.name} (${s.la}, ${s.lo}, z ${s.z})`).join(', '));
  console.log('S.Gemini 11/12 07 UTC:', sg.po[idx('2026-12-11T07')], ' Terni 11/12 03 UTC:', te.po[idx('2026-12-11T03')]);
  const oldSg = old.stations.filter(s => s.name.startsWith('S.Gemini')).map(s => s.po[idx('2026-12-11T07')]);
  console.log('prima S.Gemini 11/12 07 UTC:', oldSg);
  console.log('correzione:', JSON.stringify({ ...factor, history: factor.history.slice(-3) }));
  console.log('riepilogo:', JSON.stringify({ total: summary.total, suggested: summary.suggested, days: summary.days, stations: summary.stations.map(s => [s.name, s.obs, s.mod]) }));
  // differenze ora per ora fra il vecchio e il nuovo, per le stazioni con lo stesso nome
  for (const s of recent.stations) {
    const o = old.stations.find(x => x.name === s.name);
    if (!o) continue;
    const diff = [];
    for (let i = 0; i < recent.hours; i++) for (const k of ['po', 'to', 'uo']) if (o[k][i] !== s[k][i]) diff.push(`${k}@${i}:${o[k][i]}→${s[k][i]}`);
    console.log(`diff ${s.name}: ${diff.length ? diff.slice(0, 12).join(' ') + (diff.length > 12 ? ` … (${diff.length})` : '') : 'nessuna'}`);
  }

  fs.writeFileSync(path.join(DIR, 'dati/recenti.json'), JSON.stringify(recent));
  fs.writeFileSync(path.join(DIR, 'dati/riepilogo.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log('scritti dati/recenti.json e dati/riepilogo.json');
})().catch(e => { console.error(e); process.exit(1); });
