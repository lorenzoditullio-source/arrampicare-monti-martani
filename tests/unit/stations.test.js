import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  meteoHubUrl, modelUrl, parseMeteoHub, parseModel, joinRows, parseRows, mergeRows, monthFile,
  summarizeStations, nearestFactor, stationsText, stationBox, combineStations,
  liveUrl, parseLive, liveSummary, whenText, mmText, distanceKm, mergeTwins, buildRecent, RAIN_GAP_MIN,
} from '../../src/lib/stations.js';

const pad = n => String(n).padStart(2, '0');
// pioggia al minuto fra le 08:00 e le 10:00 UTC: 0,1 mm al minuto dalle 08:01 alle 09:00
// (ora delle 09 completa, 6 mm), dalle 09:01 alle 09:30 per l'ora delle 10 (incompleta)
function minuteRain() {
  const val = [];
  for (let m = 1; m <= 60; m++) {
    const h = 8 + Math.floor(m / 60);
    val.push({ val: 0.1, ref: `2026-12-10T${pad(h)}:${pad(m % 60)}:00` });
  }
  for (let m = 1; m <= 30; m++) val.push({ val: 0.2, ref: `2026-12-10T09:${pad(m)}:00` });
  return val;
}
const station = (name, lat, lon, prod) => ({ stat: { lat, lon, net: 'dpcn-umbria', details: [{ var: 'B01019', val: name }] }, prod });
const HUB = {
  data: [
    station('Terni', 42.55967, 12.65037, [
      { var: 'B13011', trange: '1,0,60', level: '1,0,0,0', val: minuteRain() },
      { var: 'B12101', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 281.15, ref: '2026-12-10T09:00:00' }, { val: 282.15, ref: '2026-12-10T09:10:00' }] },
      { var: 'B13003', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 91, ref: '2026-12-10T09:00:00' }] },
    ]),
    station('Torre Orsina', 42.57185, 12.7401, [{ var: 'B13215', trange: '254,0,0', level: '1,0,0,0', val: [{ val: 1.2, ref: '2026-12-10T09:00:00' }] }]),
    station('S.Gemini', 42.60889, 12.54056, [{ var: 'B12101', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 279.15, ref: '2026-12-10T09:00:00' }] }]),
    station('S.Gemini', 42.6081, 12.5428, [{ var: 'B12101', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 279.65, ref: '2026-12-10T09:00:00' }] }]),
  ],
};

test('indirizzi: MeteoHub a blocchi di 12 ore attorno al centro, Open-Meteo per più punti', () => {
  const u = new URL(meteoHubUrl('dpcn-umbria', { lat: 42.6075, lng: 12.6065 }, new Date('2026-12-10T12:00:00Z')));
  assert.equal(u.hostname, 'meteohub.agenziaitaliameteo.it');
  assert.equal(u.searchParams.get('q'), 'license:CCBY_COMPLIANT;reftime:>=2026-12-10 12:00,<=2026-12-10 23:59');
  assert.equal(u.searchParams.get('networks'), 'dpcn-umbria');
  assert.deepEqual(stationBox({ lat: 42.6075, lng: 12.6065 }), { latmin: 42.488, latmax: 42.728, lonmin: 12.447, lonmax: 12.767 });
  assert.equal(u.searchParams.get('lonmin'), '12.447');
  const m = new URL(modelUrl([{ la: 42.55967, lo: 12.65037 }, { la: 42.6081, lo: 12.5428 }], '2026-12-06', '2026-12-15'));
  assert.equal(m.hostname, 'historical-forecast-api.open-meteo.com');
  assert.equal(m.searchParams.get('latitude'), '42.5597,42.6081');
  assert.equal(m.searchParams.get('timezone'), 'GMT');
  assert.match(m.searchParams.get('hourly'), /wind_speed_10m/);
});

test('vento MeteoHub: media dei 10 minuti dell\'ora che finisce in km/h, raffica dell\'ora, ore con poche misure scartate', () => {
  const tenMin = (from, n, v) => Array.from({ length: n }, (_, i) => ({ val: v, ref: new Date(Date.parse(from) + i * 600_000).toISOString().slice(0, 19) }));
  const st = parseMeteoHub([{ data: [station('Casigliano', 42.70694, 12.50528, [
    { var: 'B12101', trange: '254,0,0', val: [{ val: 283.15, ref: '2026-12-19T01:00:00' }, { val: 283.15, ref: '2026-12-19T02:00:00' }] },
    // 00:10…01:00 → ora delle 01 (6 misure); 01:10…01:30 → ora delle 02, solo 3 misure
    { var: 'B11002', trange: '254,0,0', val: [...tenMin('2026-12-19T00:10:00Z', 6, 10), ...tenMin('2026-12-19T01:10:00Z', 3, 10)] },
    { var: 'B11041', trange: '2,0,3600', val: [{ val: 18.7, ref: '2026-12-19T01:00:00' }, { val: 15, ref: '2026-12-19T02:00:00' }] },
    { var: 'B11001', trange: '254,0,0', val: [{ val: 160, ref: '2026-12-19T01:00:00' }] },
  ])] }]);
  const h = st.get('Casigliano|42.70694|12.50528').hours;
  assert.deepEqual(h.get('2026-12-19T01'), { to: 10, vo: 36, go: 67.3 });
  assert.deepEqual(h.get('2026-12-19T02'), { to: 10 });
  const om = [{ elevation: 240, hourly: { time: ['2026-12-19T01:00'], precipitation: [0], temperature_2m: [9], relative_humidity_2m: [80], wind_speed_10m: [24.04] } }];
  const rows = joinRows(st, parseModel(om, [...st.values()]));
  const r1 = rows.find(r => r.h === '2026-12-19T01');
  assert.equal(r1.vo, 36);
  assert.equal(r1.go, 67.3);
  assert.equal(r1.wm, 24);
  assert.equal('vo' in rows.find(r => r.h === '2026-12-19T02'), false);
});

test('misure MeteoHub: ore che finiscono, solo ore di pioggia complete, gradi e stazioni omonime', () => {
  const st = parseMeteoHub([HUB, { error: 'x' }]);
  assert.deepEqual([...st.keys()], ['Terni|42.55967|12.65037', 'S.Gemini|42.60889|12.54056', 'S.Gemini|42.6081|12.5428']);
  const terni = st.get('Terni|42.55967|12.65037');
  // 08:01…09:00 → ora delle 09 (6 mm); 09:01…09:30 → ora delle 10, incompleta: niente pioggia
  assert.deepEqual(terni.hours.get('2026-12-10T09'), { to: 8, uo: 91, po: 6 });
  assert.equal(terni.hours.has('2026-12-10T10'), false);
  assert.deepEqual(st.get('S.Gemini|42.6081|12.5428').hours.get('2026-12-10T09'), { to: 6.5 });
});

test('modello, unione delle righe per mese senza perdere dati e righe rovinate', () => {
  const st = parseMeteoHub([HUB]);
  const points = [...st.values()];
  const om = points.map((_, i) => ({ elevation: 130.4 + i, hourly: { time: ['2026-12-10T09:00'], precipitation: [2.5], temperature_2m: [7.44 + i], relative_humidity_2m: [85.4] } }));
  const model = parseModel(om, points);
  const rows = joinRows(st, model);
  const terni = rows.find(r => r.s === 'Terni');
  assert.deepEqual(terni, { h: '2026-12-10T09', s: 'Terni', la: 42.55967, lo: 12.65037, z: 130, po: 6, pm: 2.5, to: 8, tm: 7.4, uo: 91, um: 85 });
  assert.equal(monthFile('2026-12-10T09'), '2026-12.jsonl');

  const older = [{ ...terni, h: '2026-11-30T23' }, { ...terni, tm: 9, uo: 70 }];
  const files = mergeRows(older, [{ ...terni, uo: null }]);
  assert.deepEqual([...files.keys()], ['2026-11.jsonl', '2026-12.jsonl']);
  const dec = parseRows(`${files.get('2026-12.jsonl')}{rotta\n`);
  assert.equal(dec.length, 1);
  assert.equal(dec[0].tm, 7.4); // il dato nuovo vince…
  assert.equal(dec[0].uo, 70); // …ma un dato mancante non cancella quello salvato
});

test('riepilogo: pioggia vera contro modello, ore prese, differenze e correzione suggerita', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  const rows = [];
  for (let i = 0; i < 20; i++) {
    const h = `2026-12-${pad(10 + Math.floor(i / 24))}T${pad(i % 24)}`;
    rows.push({ h, s: 'Terni', la: 1, lo: 2, po: 1, pm: i < 10 ? 1 : 0, to: 8, tm: 9, uo: 90, um: 86 });
    rows.push({ h, s: 'Narni', la: 3, lo: 4, po: i < 2 ? 0.5 : 0, pm: 0, to: null, tm: 5, uo: null, um: null });
  }
  rows.push({ h: '2026-09-01T10', s: 'Terni', la: 1, lo: 2, po: 50, pm: 0, to: 8, tm: 9, uo: 90, um: 86 }); // fuori dai 60 giorni
  const sum = summarizeStations(rows, now);
  assert.equal(sum.from, '2026-12-10T00');
  assert.equal(sum.to, '2026-12-10T19');
  assert.deepEqual(sum.total, { hours: 40, obs: 21, mod: 10, ratio: 2.1, rainyObs: 22, rainyMod: 10, hits: 10, tBias: 1, uBias: -4, tHours: 20, uHours: 20 });
  assert.deepEqual(sum.stations.map(s => [s.la, s.lo]), [[3, 4], [1, 2]]);
  assert.deepEqual(sum.exclude, []);
  assert.deepEqual(sum.stations.map(s => s.name), ['Narni', 'Terni']);
  assert.equal(sum.suggested, 2);
  // poca pioggia: niente suggerimento
  assert.equal(summarizeStations(rows.filter(r => r.s === 'Narni'), now).suggested, null);
  // la correzione più vicina fra quelle della guida (in proporzione)
  assert.equal(nearestFactor(0.7), 1);
  assert.equal(nearestFactor(1.4), 1.3);
  assert.equal(nearestFactor(1.5), 1.6);
  assert.equal(nearestFactor(1.8), 2);
  assert.equal(nearestFactor(5), 2);
  assert.equal(nearestFactor(NaN), null);

  const text = stationsText(sum, 1.6);
  assert.equal(text.period, 'Dal 10/12/2026 al 10/12/2026, 2 stazioni.');
  assert.equal(text.rain, 'Pioggia misurata 21 mm, il modello ne stimava 10 mm (misurata = 2,1 × modello).');
  assert.equal(text.hours, 'Ore di pioggia: 22 misurate, il modello ne ha prese 10 e ne ha segnate 0 in più.');
  assert.equal(text.temp, 'Rispetto alle stazioni: temperatura del modello +1 °C, umidità -4 punti.');
  assert.equal(text.advice, 'Le stazioni suggeriscono «Doppia» (ora è «+60%»).');
  assert.equal(stationsText(sum, 2).advice, 'La correzione scelta («Doppia») va bene.');
  assert.match(stationsText({ ...sum, suggested: null }, 1).advice, /È piovuto ancora poco/);
  assert.equal(stationsText({}, 1), null);
});

test('stazioni lasciate fuori: totali, suggerimento e testi senza di loro', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  const rows = [];
  for (let i = 0; i < 20; i++) {
    const h = `2026-12-10T${pad(i)}`;
    rows.push({ h, s: 'Terni', la: 1, lo: 2, po: 1, pm: 0.5, to: 8, tm: 9, uo: null, um: null });
    rows.push({ h, s: 'Guasta', la: 3, lo: 4, po: 0, pm: 0.5, to: 8, tm: 7, uo: null, um: null });
  }
  const all = summarizeStations(rows, now);
  assert.equal(all.total.ratio, 1);
  assert.equal(all.suggested, 1);
  const sum = summarizeStations(rows, now, undefined, ['Guasta', 'Sparita']);
  assert.deepEqual(sum.exclude, ['Guasta']);
  assert.equal(sum.total.obs, 20);
  assert.equal(sum.total.mod, 10);
  assert.equal(sum.suggested, 2);
  // l'editor ricalcola dalle singole stazioni
  const c = combineStations(all.stations, ['Guasta']);
  assert.equal(c.used, 1);
  assert.equal(c.total.tBias, 1);
  assert.equal(c.suggested, 2);
  assert.equal(combineStations(all.stations, []).total.tBias, 0);
  const text = stationsText(all, 1, ['Guasta']);
  assert.equal(text.period, 'Dal 10/12/2026 al 10/12/2026, 1 stazione.');
  assert.equal(text.rain, 'Pioggia misurata 20 mm, il modello ne stimava 10 mm (misurata = 2 × modello).');
  assert.equal(text.advice, 'Le stazioni suggeriscono «Doppia» (ora è «Nessuna»).');
});

// misure in diretta: risposta MeteoHub degli ultimi 3 giorni
const NOW = new Date('2026-12-15T10:20:00Z');
const C = { lat: 42.6075, lng: 12.6065 };
const rainAt = (refs) => ({ var: 'B13011', trange: '1,0,60', level: '1,0,0,0', val: refs.map(([ref, val]) => ({ ref, val })) });
const LIVE = {
  data: [
    station('Terni', 42.55967, 12.65037, [
      rainAt([['2026-12-12T08:30:00', 5], ['2026-12-14T12:10:00', 0.4], ['2026-12-14T12:20:00', 0.2], ['2026-12-15T10:00:00', 0]]),
      { var: 'B12101', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 280.15, ref: '2026-12-15T09:00:00' }, { val: 281.35, ref: '2026-12-15T10:10:00' }] },
      { var: 'B13003', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 80, ref: '2026-12-15T10:10:00' }] },
    ]),
    station('S.Gemini', 42.60889, 12.54056, [rainAt([['2026-12-13T12:00:00', 1]])]),
    // stessa stazione registrata due volte, a 200 m: se ne tiene una
    station('S.Gemini', 42.6081, 12.5428, [{ var: 'B12101', trange: '254,0,0', level: '103,2000,0,0', val: [{ val: 279.15, ref: '2026-12-15T10:00:00' }] }]),
    station('Lontana', 42.9, 12.6, [rainAt([['2026-12-15T09:00:00', 9]])]),
    station('Solo fiume', 42.57, 12.74, [{ var: 'B13215', trange: '254,0,0', level: '1,0,0,0', val: [{ val: 1.2, ref: '2026-12-15T09:00:00' }] }]),
  ],
};

test('misure in diretta: indirizzo, stazioni vicine, somme di 24 ore e 3 giorni, ultima pioggia', () => {
  const u = new URL(liveUrl('dpcn-umbria', C, NOW));
  assert.equal(u.searchParams.get('q'), 'license:CCBY_COMPLIANT;reftime:>=2026-12-12 08:20,<=2026-12-15 10:20;product:B13011 or B12101 or B13003 or B11002 or B11001 or B11041');
  assert.equal(u.searchParams.get('networks'), 'dpcn-umbria');
  const list = parseLive(LIVE, C, NOW);
  assert.deepEqual(list.map(s => s.name), ['S. Gemini', 'Terni']);
  const [g, t] = list;
  assert.equal(g.r72, 1);
  assert.equal(g.r24, 0);
  assert.equal(g.t, 6); // presa dal doppione
  assert.equal(t.r72, 0.6); // la pioggia del 12 alle 8:30 è oltre le 72 ore
  assert.equal(t.r24, 0.6);
  assert.equal(t.t, 8.2);
  assert.equal(t.u, 80);
  assert.equal(t.lastRain, Date.parse('2026-12-14T13:00:00Z'));
  assert.equal(t.at, Date.parse('2026-12-15T10:10:00Z'));
  assert.ok(Math.abs(t.km - distanceKm(C, { lat: 42.55967, lng: 12.65037 })) < 0.06);
  assert.deepEqual(parseLive({}, C, NOW), []);
});

test('misure in diretta: vento delle ultime 24 ore (media, raffica, direzione)', () => {
  // ogni 10 minuti per 2 ore: 5 m/s da 150° e 3 m/s da 170°; più vecchie di 24 ore non contano
  const refs = Array.from({ length: 12 }, (_, i) => new Date(NOW.getTime() - (i + 1) * 600_000).toISOString().slice(0, 19));
  const data = { data: [
    station('Ventosa', 42.6, 12.6, [
      { var: 'B11002', trange: '254,0,0', val: [...refs.map((ref, i) => ({ ref, val: i % 2 ? 3 : 5 })), { ref: '2026-12-14T09:00:00', val: 40 }] },
      { var: 'B11001', trange: '254,0,0', val: refs.map((ref, i) => ({ ref, val: i % 2 ? 170 : 150 })) },
      { var: 'B11041', trange: '2,0,3600', val: [{ ref: '2026-12-15T10:00:00', val: 12.5 }, { ref: '2026-12-14T08:00:00', val: 30 }] },
    ]),
    station('Calma', 42.61, 12.61, [{ var: 'B11002', trange: '254,0,0', val: refs.map(ref => ({ ref, val: 0.1 })) }]),
    station('Poche misure', 42.62, 12.62, [{ var: 'B11002', trange: '254,0,0', val: refs.slice(0, 3).map(ref => ({ ref, val: 9 })) }]),
  ] };
  const list = parseLive(data, C, NOW);
  assert.deepEqual(list.map(s => s.name).sort(), ['Calma', 'Ventosa']);
  const v = list.find(s => s.name === 'Ventosa');
  assert.equal(v.w24, 14); // 4 m/s di media
  assert.equal(v.g24, 45); // 12,5 m/s
  assert.ok(v.wd > 150 && v.wd < 160); // più vicina a 150°, dove soffiava più forte
  assert.equal(v.r72, null);
  const calm = list.find(s => s.name === 'Calma');
  assert.equal(calm.w24, 0);
  assert.equal(calm.wd, null);
  // le stazioni della pioggia senza vento restano senza
  assert.equal(parseLive(LIVE, C, NOW)[0].w24, null);
});

test('misure in diretta: frasi in italiano', () => {
  assert.equal(whenText(Date.parse('2026-12-15T08:00:00Z'), NOW), 'oggi alle 9:00');
  assert.equal(whenText(Date.parse('2026-12-14T09:00:00Z'), NOW), 'ieri alle 10:00');
  assert.equal(whenText(Date.parse('2026-12-12T22:00:00Z'), NOW), 'sabato alle 23:00');
  assert.equal(mmText(1.6), '1,6 mm');
  assert.equal(mmText(null), '–');
  const list = parseLive(LIVE, C, NOW);
  assert.deepEqual(liveSummary(list, NOW), {
    headline: 'Ha piovuto ieri alle 14:00',
    sub: 'Nelle ultime 24 ore fino a 0,6 mm (Terni).',
  });
  const dry = list.map(s => ({ ...s, lastRain: s.lastRain && Date.parse('2026-12-13T09:00:00Z') }));
  assert.equal(liveSummary(dry, NOW).headline, 'Asciutto da 2 giorni');
  assert.equal(liveSummary(list.map(s => ({ ...s, lastRain: null })), NOW).headline, 'Asciutto da almeno 3 giorni');
  assert.equal(liveSummary(list.map(s => ({ ...s, lastRain: Date.parse('2026-12-15T10:00:00Z') })), NOW).headline, 'Sta piovendo');
  assert.equal(liveSummary([], NOW), null);
});

// --- Correzioni di dicembre 2026: buco nelle misure e stazione registrata due volte --------

test('pioggia: un buco breve nelle misure al minuto è coperto dal valore che lo chiude', () => {
  // come a San Gemini l'11/12/2026: mancano i minuti dalle 06:51 alle 06:59, alle 07:00 0,6 mm
  const val = [];
  for (let m = 1; m <= 50; m++) val.push({ val: m % 2 ? 0.2 : 0, ref: `2026-12-11T06:${pad(m)}:00` });
  val.push({ val: 0.6, ref: '2026-12-11T07:00:00' });
  // un'ora dopo un buco di 20 minuti (07:31…07:50): troppo lungo, l'ora resta senza pioggia
  for (let m = 1; m <= 60; m++) if (m <= 30 || m > 50) val.push({ val: 0, ref: m === 60 ? '2026-12-11T08:00:00' : `2026-12-11T07:${pad(m)}:00` });
  const st = parseMeteoHub([{ data: [station('S.Gemini', 42.6081, 12.5428, [{ var: 'B13011', trange: '1,0,60', val }])] }]);
  const hours = st.get('S.Gemini|42.6081|12.5428').hours;
  assert.equal(hours.get('2026-12-11T07').po, 5.6);
  assert.equal(hours.has('2026-12-11T08'), false);
  assert.equal(RAIN_GAP_MIN, 10);
});

test('stazione registrata due volte (stesso nome a meno di 1 km): una sola nel riepilogo e nel calcolo', () => {
  const now = new Date('2026-12-12T00:00:00Z');
  const rows = [];
  for (let i = 0; i < 12; i++) {
    const h = `2026-12-11T${pad(i)}`;
    rows.push({ h, s: 'S.Gemini', la: 42.60889, lo: 12.54056, z: 300, po: i === 7 ? null : 1, pm: 0.5, to: 9, tm: 9, uo: null, um: 90 });
    rows.push({ h, s: 'S.Gemini', la: 42.6081, lo: 12.5428, z: 291, po: i === 7 ? 4.6 : 1, pm: 0.5, to: 9, tm: 9, uo: null, um: 90 });
    rows.push({ h, s: 'Terni', la: 42.55967, lo: 12.65037, z: 124, po: 0.5, pm: 0.5, to: 10, tm: 10, uo: 80, um: 85 });
  }
  const merged = mergeTwins(rows);
  assert.equal(merged.length, 24);
  const gemini = merged.filter(r => r.s === 'S.Gemini');
  assert.ok(gemini.every(r => r.la === 42.6081 && r.lo === 12.5428 && r.z === 291));
  assert.equal(gemini.find(r => r.h === '2026-12-11T07').po, 4.6);
  const sum = summarizeStations(rows, now);
  assert.deepEqual(sum.stations.map(s => s.name), ['S.Gemini', 'Terni']);
  assert.equal(sum.stations[0].obs, 15.6);
  const rec = buildRecent(rows, now, 1);
  assert.deepEqual(rec.stations.map(s => s.name), ['S.Gemini', 'Terni']);
  // due stazioni con lo stesso nome lontane fra loro restano due
  const far = rows.map(r => (r.la === 42.60889 ? { ...r, la: 42.7, lo: 12.6 } : r));
  assert.deepEqual(summarizeStations(far, now).stations.map(s => s.name), ['S.Gemini (42.608)', 'S.Gemini (42.700)', 'Terni']);
});
