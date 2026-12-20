// Prova del punto di partenza inventato (§8.10 e appendice D): quanto contano l'acqua e le
// temperature con cui parte il calcolo, 21 giorni prima. Usa la replica (uguale all'app).
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./replica.cjs');

const DIR = __dirname;
const NOW = Date.parse('2026-12-16T10:00:00Z');
const CENTER = { lat: 42.6075, lng: 12.6065 };
const ALT = 600, K = 1.7;
const storico = JSON.parse(fs.readFileSync(path.join(DIR, 'dati/storico.json'), 'utf8'));
const recent = JSON.parse(fs.readFileSync(path.join(DIR, 'dati/recenti.json'), 'utf8'));
const W = R.mix(R.readWeather(storico, K), recent, CENTER, NOW);
const hours = R.atAltitude(W.hours, ALT - W.elevation);
const dates = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'];
const out = {};
for (const [name, az] of Object.entries({ sud: 180, nord: 0 })) {
  const wall = { ...CENTER, az, elevation: ALT, rock: 'calcare' };
  const run = start => R.simulate({ ...W, hours }, wall, NOW, null, start);
  const base = run({});
  const res = {};
  for (const [lab, start] of Object.entries({ asciutta: { store: 0 }, piena: { store: 1 }, piu5: { dT: 5 }, meno5: { dT: -5 } })) {
    const v = run(start);
    // prima ora da cui tutto resta uguale (acqua, temperatura, giudizio) fino alla fine
    let same = v.length;
    for (let i = v.length - 1; i >= 0; i--) {
      const a = base[i], b = v[i];
      if (Math.abs(a.wet - b.wet) > 1e-9 || Math.abs(a.rockT - b.rockT) > 1e-9 || a.verdict !== b.verdict) break;
      same = i;
    }
    const inCase = v.map((h, i) => [h, base[i]]).filter(([h]) => dates.includes(h.date));
    const dRock = Math.max(...inCase.map(([h, b]) => Math.abs(h.rockT - b.rockT)));
    const dWet = Math.max(...inCase.map(([h, b]) => Math.abs(h.wet - b.wet)));
    const hourVerdicts = inCase.filter(([h, b]) => h.verdict !== b.verdict).length;
    const dayDiff = dates.filter(d => JSON.stringify(R.day(v, d)) !== JSON.stringify(R.day(base, d))).length;
    const pairs = dates.map(d => [R.day(v, d), R.day(base, d)]);
    const verdictWindow = pairs.filter(([x, y]) => x.verdict !== y.verdict || JSON.stringify(x.window) !== JSON.stringify(y.window)).length;
    const scoreDiff = Math.max(0, ...pairs.map(([x, y]) => Math.abs((x.score ?? 0) - (y.score ?? 0))));
    const gripDiff = Math.max(0, ...pairs.map(([x, y]) => Math.abs(x.grip.value - y.grip.value)));
    // fra quanti giorni la temperatura della roccia resta entro 0,05 °C
    let within = v.length;
    for (let i = v.length - 1; i >= 0; i--) { if (Math.abs(v[i].rockT - base[i].rockT) > 0.05) break; within = i; }
    res[lab] = {
      uguale_da_ora: same, uguale_dopo_giorni: same < v.length ? +(same / 24).toFixed(2) : null, uguale_dal: same < v.length ? `${v[same].date} ${v[same].hour}` : null,
      caso_max_diff_roccia: +dRock.toFixed(4), caso_max_diff_acqua: +dWet.toFixed(5), caso_ore_diverse: hourVerdicts, caso_giorni_diversi: dayDiff,
      caso_giudizio_o_finestra_diversi: verdictWindow, caso_punteggio_giorno_max_diff: scoreDiff, caso_aderenza_max_diff: gripDiff,
      roccia_entro_005_dopo_giorni: +(within / 24).toFixed(2),
      caso_giorni_cambiati: pairs.map(([x, y], k) => ({ date: dates[k], prima: { verdict: y.verdict, window: y.window, score: y.score ?? null }, dopo: { verdict: x.verdict, window: x.window, score: x.score ?? null } })).filter(c => c.prima.verdict !== c.dopo.verdict || JSON.stringify(c.prima.window) !== JSON.stringify(c.dopo.window)),
    };
  }
  out[name] = { ore: base.length, partenza: `${base[0].date} ${base[0].hour}`, ...res };
}
fs.writeFileSync(path.join(DIR, 'dati/partenza.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
