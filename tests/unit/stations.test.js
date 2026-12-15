import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  meteoHubUrl, modelUrl, parseMeteoHub, parseModel, joinRows, parseRows, mergeRows, monthFile,
  summarizeStations, nearestFactor, stationsText, stationBox,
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
  const om = points.map((_, i) => ({ hourly: { time: ['2026-12-10T09:00'], precipitation: [2.5], temperature_2m: [7.44 + i], relative_humidity_2m: [85.4] } }));
  const model = parseModel(om, points);
  const rows = joinRows(st, model);
  const terni = rows.find(r => r.s === 'Terni');
  assert.deepEqual(terni, { h: '2026-12-10T09', s: 'Terni', la: 42.55967, lo: 12.65037, po: 6, pm: 2.5, to: 8, tm: 7.4, uo: 91, um: 85 });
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
  assert.deepEqual(sum.total, { hours: 40, obs: 21, mod: 10, ratio: 2.1, rainyObs: 22, rainyMod: 10, hits: 10, tBias: 1, uBias: -4 });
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
