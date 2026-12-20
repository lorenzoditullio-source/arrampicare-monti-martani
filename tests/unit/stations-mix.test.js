import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecent, updateFactor, factorFresh, addLive, mixStations, dewPoint, humidityFrom, liveHours, liveHoursMap,
  factorInfo, distanceKm, windRatio, WIND_RATIO_MAX,
} from '../../src/lib/stations.js';

const NOW = new Date('2026-12-15T12:20:00Z');
const H = 3600_000;
const key = ms => new Date(ms).toISOString().slice(0, 13);

// Righe dell'archivio: due stazioni vicine al punto (42.6, 12.6) e una lontana
function rows() {
  const out = [];
  const end = Date.parse('2026-12-15T12:00:00Z');
  for (let i = 0; i < 48; i++) {
    const h = key(end - i * H);
    out.push({ h, s: 'Vicina', la: 42.61, lo: 12.6, z: 400, po: i === 3 ? 4 : 0, to: 10, uo: 80 });
    out.push({ h, s: 'Media', la: 42.6, lo: 12.66, z: 200, po: i === 3 ? 1 : 0, to: i === 5 ? null : 12, uo: i === 5 ? null : 70 });
    out.push({ h, s: 'Lontana', la: 42.9, lo: 12.9, z: 100, po: 0, to: 15, uo: 60 });
  }
  out.push({ h: key(end), s: 'Rotta', la: 42.62, lo: 12.61, z: 300, po: 999, to: 80, uo: 0 });
  return out;
}

test('ultime settimane: serie per stazione, valori impossibili scartati, buco di un\'ora riempito, stazioni escluse', () => {
  const r = buildRecent(rows(), NOW, 21, ['Lontana']);
  assert.equal(r.hours, 21 * 24);
  assert.equal(r.from, '2026-11-24T13');
  assert.deepEqual(r.stations.map(s => s.name), ['Media', 'Vicina']); // «Rotta» non ha niente di valido
  const media = r.stations.find(s => s.name === 'Media');
  const last = r.hours - 1;
  assert.equal(media.po[last - 3], 1);
  assert.equal(media.to[last - 5], 12); // riempito fra l'ora prima e quella dopo
  assert.equal(media.uo[last - 5], 70);
  assert.equal(media.po[0], null);
  assert.equal(media.z, 200);
});

test('pluviometro sospetto: 0 mm mentre le altre segnano pioggia per 6 ore', () => {
  const list = [];
  const end = Date.parse('2026-12-15T12:00:00Z');
  for (let i = 0; i < 10; i++) {
    const h = key(end - i * H);
    list.push({ h, s: 'A', la: 42.6, lo: 12.6, po: 2 }, { h, s: 'B', la: 42.61, lo: 12.61, po: 1.5 }, { h, s: 'Guasta', la: 42.62, lo: 12.62, po: 0 });
  }
  const r = buildRecent(list, NOW);
  assert.deepEqual(r.stations.filter(s => s.suspect).map(s => s.name), ['Guasta']);
});

test('correzione automatica: vicina alla base con poca pioggia, al massimo 0,1 al giorno, limiti', () => {
  const day1 = new Date('2026-12-15T05:00:00Z');
  const poca = updateFactor(null, { obs: 5, mod: 2, rainyObs: 3 }, 1.6, day1);
  assert.equal(poca.value, 1.6);
  assert.equal(poca.note, 'poca');
  const f1 = updateFactor(null, { obs: 48, mod: 20, rainyObs: 34 }, 1.6, day1);
  assert.equal(f1.est, 2); // (48 + 32) / 40
  assert.equal(f1.value, 1.7);
  assert.deepEqual(f1.history, [['2026-12-15', 1.7, true]]);
  // stesso giorno, 3 ore dopo: non si muove ancora
  const f2 = updateFactor(f1, { obs: 60, mod: 20, rainyObs: 40 }, 1.6, new Date('2026-12-15T08:00:00Z'));
  assert.equal(f2.value, 1.7);
  assert.equal(f2.history.length, 1);
  assert.equal(f2.history[0][2], true);
  // il giorno dopo sì
  const f3 = updateFactor(f2, { obs: 60, mod: 20, rainyObs: 40 }, 1.6, new Date('2026-12-16T02:00:00Z'));
  assert.equal(f3.value, 1.8);
  assert.equal(f3.history.length, 2);
  // stima fuori dai limiti: resta com'era
  const fuori = updateFactor(f3, { obs: 400, mod: 20, rainyObs: 90 }, 1.6, new Date('2026-12-17T02:00:00Z'));
  assert.equal(fuori.note, 'fuori');
  assert.equal(fuori.value, 1.8);
  assert.equal(fuori.history.at(-1)[2], false);
  assert.ok(factorFresh(fuori, Date.parse('2026-12-18T02:00:00Z')));
  assert.ok(!factorFresh(fuori, Date.parse('2026-12-21T02:00:00Z')));
});

test('punto di rugiada e umidità tornano indietro', () => {
  const td = dewPoint(10, 80);
  assert.ok(Math.abs(td - 6.7) < 0.1);
  assert.ok(Math.abs(humidityFrom(10, td) - 80) < 0.01);
});

// Meteo del modello sul punto: 12 ore fino alle 14 UTC (le ultime due nel futuro rispetto a NOW)
function weather() {
  const hours = [];
  for (let i = 11; i >= 0; i--) {
    const unix = (Date.parse('2026-12-15T14:00:00Z') - i * H) / 1000;
    hours.push({ unix, date: '2026-12-15', hour: 0, T: 8, RH: 90, Td: 6.5, precip: 0.5, wind: 10, cloud: 50 });
  }
  return { lat: 42.6, lng: 12.6, elevation: 300, hours, sun: {} };
}

test('misure sul punto: media pesata 1/d², modello come stazione a 8 km, quota, ore future intatte', () => {
  const recent = buildRecent(rows(), NOW, 21, ['Lontana']);
  const w = weather();
  const out = mixStations(w, recent, { lat: 42.6, lng: 12.6, now: NOW.getTime() });
  assert.deepEqual(out.measured, { stations: 2, hours: 10, last: Date.parse('2026-12-15T12:00:00Z') / 1000, wind: 0 });
  const at = iso => out.hours.find(h => h.unix * 1000 === Date.parse(iso));
  // ora delle 09 UTC: 4 mm alla Vicina (~1,1 km), 1 mm alla Media (~4,9 km), modello 0,5
  const dV = distanceKm({ lat: 42.6, lng: 12.6 }, { lat: 42.61, lng: 12.6 });
  const dM = distanceKm({ lat: 42.6, lng: 12.6 }, { lat: 42.6, lng: 12.66 });
  const wV = 1 / dV ** 2, wM = 1 / dM ** 2, wm = 1 / 64;
  const rain = (4 * wV + 1 * wM + 0.5 * wm) / (wV + wM + wm);
  assert.ok(Math.abs(at('2026-12-15T09:00:00Z').precip - rain) < 1e-9);
  // temperatura alla quota del punto (300 m): Vicina 10 °C a 400 m → 10,65; Media 12 a 200 m → 11,35
  const T = (10.65 * wV + 11.35 * wM + 8 * wm) / (wV + wM + wm);
  const h12 = at('2026-12-15T12:00:00Z');
  assert.ok(Math.abs(h12.T - T) < 1e-9);
  assert.ok(h12.Td <= h12.T && h12.RH > 60 && h12.RH < 90);
  assert.equal(h12.wind, 10); // senza stazioni del vento resta del modello
  // le ore future restano del modello
  const h14 = at('2026-12-15T14:00:00Z');
  assert.equal(h14.precip, 0.5);
  assert.equal(h14.T, 8);
  assert.equal(h14.measured, undefined);
});

test('misure sul punto: stazione sotto 1 km da sola, niente stazioni vicine = meteo com\'era', () => {
  const recent = buildRecent(rows(), NOW, 21, ['Lontana']);
  const near = mixStations(weather(), recent, { lat: 42.6095, lng: 12.6, now: NOW.getTime() });
  const h = near.hours.find(x => x.unix * 1000 === Date.parse('2026-12-15T09:00:00Z'));
  assert.equal(h.precip, 4);
  const w = weather();
  assert.equal(mixStations(w, recent, { lat: 43.5, lng: 13.5, now: NOW.getTime() }), w);
  assert.equal(mixStations(w, null), w);
});

test('ore in diretta aggiunte al file: si riconoscono dalla posizione, il file vince', () => {
  const recent = buildRecent(rows(), NOW, 1, ['Lontana']);
  const hub = {
    data: [{
      stat: { lat: 42.61, lon: 12.6, details: [{ var: 'B01019', val: 'Vicina' }] },
      prod: [{ var: 'B12101', trange: '254,0,0', val: [{ val: 284.15, ref: '2026-12-15T12:00:00' }, { val: 285.15, ref: '2026-12-15T13:00:00' }] }],
    }, {
      stat: { lat: 42.605, lon: 12.62, details: [{ var: 'B01019', val: 'Nuova' }] },
      prod: [{ var: 'B12101', trange: '254,0,0', val: [{ val: 283.15, ref: '2026-12-15T13:00:00' }] }],
    }],
  };
  const saved = JSON.parse(JSON.stringify(liveHours(hub)));
  const out = addLive(recent, liveHoursMap(saved));
  assert.equal(out.hours, 25);
  const vicina = out.stations.find(s => s.name === 'Vicina');
  assert.equal(vicina.to[23], 10); // c'era già nel file
  assert.equal(vicina.to[24], 12);
  assert.equal(out.stations.find(s => s.name === 'Nuova').to[24], 10);
  // la gemella (stesso nome a 200 m) finisce nella stessa stazione, non in una nuova
  const twin = { data: [{ stat: { lat: 42.6118, lon: 12.6022, details: [{ var: 'B01019', val: 'Vicina' }] }, prod: [{ var: 'B12101', trange: '254,0,0', val: [{ val: 285.15, ref: '2026-12-15T13:00:00' }] }] }] };
  const both = addLive(recent, liveHoursMap(liveHours(twin)));
  assert.equal(both.stations.filter(s => s.name === 'Vicina').length, 1);
  assert.equal(both.stations.find(s => s.name === 'Vicina').to[24], 12);
});

test('testi dell\'editor per la correzione automatica', () => {
  let f = null;
  for (let d = 0; d < 30; d++) f = updateFactor(f, { obs: d > 10 ? 48 : 5, mod: 20, rainyObs: d > 10 ? 30 : 2 }, 1.6, new Date(Date.UTC(2026, 10, 1 + d, 5)));
  const now = new Date('2026-11-30T09:00:00Z');
  const recent = { stations: [{ name: 'A', suspect: false }, { name: 'B', suspect: true }], factor: f };
  const info = factorInfo(recent, now);
  assert.equal(info.value, '×2');
  assert.match(info.sub, /48 mm misurati in 30 ore di pioggia · 2 stazioni/);
  assert.equal(info.stale, false);
  assert.deepEqual(info.suspect, ['B']);
  assert.equal(info.bars.length, 5);
  // dal 12° giorno sale di 0,1 al giorno fino alla stima (×2), poi resta
  assert.deepEqual(info.bars.map(b => [b.value, b.changed]), [[1.6, false], [1.6, false], [2, true], [2, false], [2, false]]);
  assert.equal(factorInfo({ stations: [] }), null);
});

// Vento: una stazione in valle che lo misura (vo) con il modello nello stesso punto (wm)
function windRows(vo, wm, extra = {}) {
  const out = [];
  const end = Date.parse('2026-12-15T12:00:00Z');
  for (let i = 0; i < 48; i++) {
    const h = key(end - i * H);
    out.push({ h, s: 'Ventosa', la: 42.6, lo: 12.66, z: 200, po: 0, to: 10, uo: 80, vo: typeof vo === 'function' ? vo(i) : vo, go: 30, wm, ...extra });
    out.push({ h, s: 'Senza vento', la: 42.61, lo: 12.6, z: 300, po: 0, to: 10, uo: 80 });
  }
  return out;
}

test('vento nelle ultime settimane: solo le stazioni che lo misurano hanno vo, go e wm', () => {
  const r = buildRecent(windRows(6, 12), NOW, 2);
  const v = r.stations.find(s => s.name === 'Ventosa');
  const n = r.stations.find(s => s.name === 'Senza vento');
  assert.equal(v.vo.at(-1), 6);
  assert.equal(v.go.at(-1), 30);
  assert.equal(v.wm.at(-1), 12);
  assert.equal(n.vo, undefined);
  // valori impossibili scartati
  assert.equal(buildRecent(windRows(999, 12), NOW, 2).stations.find(s => s.name === 'Ventosa').vo, undefined);
});

test('vento: rapporto misurato ÷ modello intorno all\'ora, niente con la calma o pochi dati, limiti', () => {
  const s = { vo: [6, 6, 6, 6, 6, 6, 6], wm: [12, 12, 12, 12, 12, 12, 12] };
  assert.equal(windRatio(s, 3), 0.5);
  assert.equal(windRatio({ vo: [2, 2, 2, 2], wm: [2, 2, 2, 2] }, 1), null); // modello quasi calmo
  assert.equal(windRatio({ vo: [6, null, null, null, null], wm: [12, 12, 12, 12, 12] }, 2), null); // una sola ora
  assert.equal(windRatio({ vo: [90, 90, 90], wm: [10, 10, 10] }, 1), WIND_RATIO_MAX);
});

test('vento sul punto: quello del modello per il rapporto delle stazioni (media pesata con il modello a 8 km), raffica compresa', () => {
  const recent = buildRecent(windRows(6, 12), NOW, 2);
  const w0 = weather();
  const out = mixStations({ ...w0, hours: w0.hours.map(h => ({ ...h, gust: 20 })) }, recent, { lat: 42.6, lng: 12.6, now: NOW.getTime() });
  const d = distanceKm({ lat: 42.6, lng: 12.6 }, { lat: 42.6, lng: 12.66 });
  const w = 1 / d ** 2, wm = 1 / 64;
  const k = (0.5 * w + 1 * wm) / (w + wm);
  const h12 = out.hours.find(h => h.unix * 1000 === Date.parse('2026-12-15T12:00:00Z'));
  assert.ok(Math.abs(h12.wind - 10 * k) < 1e-9);
  assert.ok(Math.abs(h12.gust - 20 * k) < 1e-9);
  assert.equal(out.measured.wind, 1);
  // le ore future restano del modello
  const h14 = out.hours.find(h => h.unix * 1000 === Date.parse('2026-12-15T14:00:00Z'));
  assert.equal(h14.wind, 10);
});

test('misure sul punto: le stazioni di fondovalle danno la pioggia ma non temperatura e umidità', () => {
  const recent = buildRecent(rows(), NOW, 21, ['Lontana']);
  // il punto è a 800 m: Vicina (400 m) e Media (200 m) sono più di 300 m sotto
  const w = { ...weather(), elevation: 800 };
  const out = mixStations(w, recent, { lat: 42.6, lng: 12.6, now: NOW.getTime() });
  const h9 = out.hours.find(h => h.unix * 1000 === Date.parse('2026-12-15T09:00:00Z'));
  assert.ok(h9.precip > 1); // la pioggia delle stazioni conta
  const h12 = out.hours.find(h => h.unix * 1000 === Date.parse('2026-12-15T12:00:00Z'));
  assert.equal(h12.T, 8);
  assert.equal(h12.RH, 90);
  // stazione senza quota: niente temperatura
  const noZ = { ...recent, stations: recent.stations.map(s => ({ ...s, z: null })) };
  const h = mixStations(weather(), noZ, { lat: 42.6, lng: 12.6, now: NOW.getTime() }).hours.find(x => x.unix * 1000 === Date.parse('2026-12-15T12:00:00Z'));
  assert.equal(h.T, 8);
});
