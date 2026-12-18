// Orizzonte della parete (montagne intorno) e sole che ne tiene conto
process.env.TZ = 'Europe/Rome';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  utm, gridConvergence, demUrl, parseDem, demHeight, horizonProfile, horizonAt, horizonOf, horizonData,
  isProfile, profileText, parseProfile, asProfile, fetchHorizon, metres, highestAhead, HZ_N,
} from '../../src/lib/horizon.js';
import { sunOnWall } from '../../src/lib/sun.js';
import { wallIrradiance } from '../../src/lib/rock-conditions.js';
import { buildRouteData } from '../../src/admin/lib/route-data.js';
import { demTiff } from '../dem-tiff.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≠ ${b} (±${eps})`);
const LAT = 42.61266, LNG = 12.5852; // La Terza Via

const flat = Array(HZ_N).fill(0);

test('coordinate UTM e convergenza della griglia', () => {
  const p = utm(LAT, LNG);
  near(p.e, 794068.86, 0.05, 'est'); near(p.n, 4724036.14, 0.05, 'nord');
  near(gridConvergence(LAT, LNG), 2.429, 0.002);
  assert.equal(gridConvergence(45, 9), 0); // sul meridiano centrale del fuso
});

test('indirizzo delle quote TINITALY', () => {
  const u = demUrl(794068.86, 4724036.14, 2000);
  assert.match(u, /^https:\/\/tinitaly\.pi\.ingv\.it\/TINItaly_1_1\/wcs\?/);
  assert.match(u, /subset=E\(792069,796069\)&subset=N\(4722036,4726036\)$/);
  assert.match(demUrl(794068.86, 4724036.14, 15000, 0.1), /&scalefactor=0\.1$/);
});

test('lettura del GeoTIFF: a piastrelle e a strisce, nei due ordini dei byte', () => {
  const z = (e, n) => (e - 1000) / 10 + (n - 5000) / 100;
  for (const opt of [{}, { le: true }, { strips: true }, { strips: true, le: true }]) {
    const dem = parseDem(demTiff({ e0: 1000, n0: 5400, w: 30, h: 40, cell: 10, z, ...opt }));
    assert.deepEqual([dem.w, dem.h, dem.e0, dem.n0, dem.dx, dem.dy, dem.nodata], [30, 40, 1000, 5400, 10, 10, -9999]);
    near(dem.data[0], z(1005, 5395), 1e-4);
    // fra i centri delle celle la quota è la media pesata
    near(demHeight(dem, 1100, 5200), z(1100, 5200), 1e-3);
    assert.ok(Number.isNaN(demHeight(dem, 999, 5200)), 'fuori dal riquadro');
  }
  assert.throws(() => parseDem(new ArrayBuffer(16)), /TIFF/);
  // una cella senza dato (mare) rende senza quota i punti lì intorno
  const sea = parseDem(demTiff({ e0: 0, n0: 100, w: 10, h: 10, cell: 10, z: (e, n) => (e > 50 ? -9999 : 3) }));
  assert.equal(demHeight(sea, 20, 50), 3);
  assert.ok(Number.isNaN(demHeight(sea, 60, 50)));
});

test('profilo dell\'orizzonte: un costone a est, visto dal basso e dall\'alto', () => {
  const { e, n } = utm(LAT, LNG);
  // piano a 500 m; a est, oltre 100 m di distanza, un altopiano a 600 m
  const dem = parseDem(demTiff({ e0: e - 1000, n0: n + 1000, w: 200, h: 200, cell: 10, z: x => (x - e > 100 ? 600 : 500) }));
  const base = horizonProfile({ near: dem, lat: LAT, lng: LNG, zObs: 502 });
  assert.ok(isProfile(base));
  near(base[18], 43, 2.5, 'verso est'); // quasi 45°: 98 m più in alto a poco più di 100 m
  assert.equal(base[54], 0, 'verso ovest è libero');
  assert.equal(base[0], 0, 'verso nord è libero (il costone è solo a est)');
  const top = horizonProfile({ near: dem, lat: LAT, lng: LNG, zObs: 600 });
  assert.equal(top[18], 0, 'dall\'uscita, alla stessa quota del costone, non copre più');
  // il riquadro largo e rado aggiunge le montagne lontane
  const far = parseDem(demTiff({ e0: e - 15000, n0: n + 15000, w: 300, h: 300, cell: 100, z: x => (x - e < -8000 ? 1500 : 500) }));
  const both = horizonProfile({ near: dem, far, lat: LAT, lng: LNG, zObs: 502 });
  near(both[54], 7, 0.6, 'a ovest una catena lontana 8 km e alta 1000 m in più');
  assert.equal(both[18], base[18]);
});

test('altezza dell\'orizzonte in una direzione, correzione a mano, forme del dato', () => {
  const p = flat.slice(); p[18] = 40; p[19] = 20;
  assert.equal(horizonAt(p, 90), 40);
  assert.equal(horizonAt(p, 92.5), 30);
  assert.equal(horizonAt(p, 90 + 360), 40);
  assert.equal(horizonAt(p, -270), 40);
  assert.equal(horizonAt(p, 90, 50), 20);
  assert.equal(horizonAt(null, 90), 0);
  assert.equal(horizonAt([1, 2, 3], 90), 0);
  assert.deepEqual(parseProfile(profileText(p)), p);
  assert.equal(parseProfile('1,2,3'), null);
  assert.equal(asProfile('x'), null);
  assert.deepEqual(asProfile(profileText(p)), p);

  assert.equal(horizonOf(null), null);
  assert.equal(horizonOf({ base: [1, 2] }), null);
  assert.deepEqual(horizonOf({ base: profileText(p) }), { base: p, top: null });
  assert.equal(horizonOf({ base: p, top: p }).top, null, 'uscita uguale all\'attacco: un profilo solo');
  assert.equal(horizonOf({ base: p, scale: 50 }).base[18], 20);
  assert.equal(horizonOf({ base: p, scale: 150 }).base[18], 60);
  assert.equal(horizonOf({ base: p, scale: 900 }).base[18], 60, 'correzione fra 50 e 150');

  assert.deepEqual(highestAhead(p, 90), { deg: 40, dir: 'est' });
  assert.equal(highestAhead(p, 270), null);
  assert.equal(metres('110 m'), 110);
  assert.equal(metres('circa 180m'), 180);
  assert.equal(metres(''), null);
});

test('dato da salvare nella scheda', () => {
  const p = flat.slice(); p[18] = 40;
  assert.equal(horizonData(null), null);
  assert.deepEqual(horizonData({ base: p, scale: 100, quota: 531, lat: 1, lng: 2 }), { base: profileText(p), quota: 531, lat: 1, lng: 2 });
  assert.deepEqual(horizonData({ base: p, top: flat, rise: 99.6, scale: 80 }), { base: profileText(p), top: profileText(flat), rise: 100, scale: 80 });
  assert.equal(horizonData({ base: p, top: flat }).top, undefined, 'uscita solo con il dislivello');
  // nel file della scheda: dopo le coordinate, e solo se ci sono
  const d = { ordine: 1, type: 'falesia', sector: 's', sectorLabel: 'S', name: 'N', difficultyLevel: 'facile', protectionCategory: 'sport', cragRoutes: [], horizon: { base: p } };
  assert.equal(buildRouteData(d).horizon, undefined);
  assert.deepEqual(buildRouteData({ ...d, gps: { lat: 42, lng: 12 } }).horizon, { base: profileText(p) });
});

test('sole sulla parete con le montagne: il costone a sud-est ritarda il sole', () => {
  const day = new Date(2026, 11, 21);
  const plain = sunOnWall({ lat: LAT, lng: LNG, azimuth: 180, day });
  const p = flat.slice();
  for (let k = 20; k <= 32; k++) p[k] = 40; // da 100° a 160°: più alto del sole d'inverno
  const hz = sunOnWall({ lat: LAT, lng: LNG, azimuth: 180, day, horizon: p });
  assert.equal(hz.sunrise, plain.sunrise);
  assert.equal(hz.intervals.length, 1);
  assert.ok(hz.intervals[0][0] >= plain.intervals[0][0] + 120, 'almeno due ore dopo');
  assert.equal(hz.intervals[0][1], plain.intervals[0][1], 'la sera non cambia');
  // orizzonte libero: come senza
  assert.deepEqual(sunOnWall({ lat: LAT, lng: LNG, azimuth: 180, day, horizon: flat }), plain);
  // con la correzione a metà le montagne coprono meno
  const half = sunOnWall({ lat: LAT, lng: LNG, azimuth: 180, day, horizon: p, scale: 50 });
  assert.ok(half.intervals[0][0] < hz.intervals[0][0]);
  // montagne più alte del sole tutto il giorno: sempre in ombra
  assert.deepEqual(sunOnWall({ lat: LAT, lng: LNG, azimuth: 180, day, horizon: Array(HZ_N).fill(80) }).intervals, []);
});

test('condizioni della roccia: niente sole diretto dietro le montagne', () => {
  const unix = Date.UTC(2026, 11, 21, 9, 0) / 1000; // le 10 di mattina, sole a sud-est e basso
  const h = { unix, dni: 700, dhi: 60, ghi: 250 };
  const open = wallIrradiance(h, LAT, LNG, 180, 90);
  const shaded = wallIrradiance(h, LAT, LNG, 180, 90, Array(HZ_N).fill(60));
  assert.ok(open > shaded + 300, `${open} contro ${shaded}`);
  near(shaded, wallIrradiance({ ...h, dni: 0 }, LAT, LNG, 180, 90), 1e-9, 'restano diffuso e riflesso');
  assert.equal(wallIrradiance(h, LAT, LNG, 180, 90, flat), open);
});

test('scarico e calcolo: attacco e uscita, errori detti in italiano', async () => {
  const { e, n } = utm(LAT, LNG);
  const z = x => (x - e > 100 ? 600 : 500);
  const urls = [];
  const fetchFn = async url => {
    urls.push(url);
    const farBox = url.includes('scalefactor');
    const buf = farBox ? demTiff({ e0: e - 15000, n0: n + 15000, w: 300, h: 300, cell: 100, z }) : demTiff({ e0: e - 2000, n0: n + 2000, w: 400, h: 400, cell: 10, z });
    return { ok: true, arrayBuffer: async () => buf };
  };
  const res = await fetchHorizon({ lat: LAT, lng: LNG, rise: 100, fetchFn });
  assert.equal(urls.length, 2);
  assert.equal(res.quota, 500);
  assert.equal(res.rise, 100);
  assert.ok(res.base[18] > 35 && res.top[18] === 0);
  const crag = await fetchHorizon({ lat: LAT, lng: LNG, fetchFn });
  assert.equal(crag.top, undefined);
  assert.equal(crag.rise, undefined);
  await assert.rejects(fetchHorizon({ lat: 48.86, lng: 2.35, fetchFn: async () => ({ ok: false }) }), /solo l'Italia/);
  await assert.rejects(fetchHorizon({ lat: LAT, lng: LNG, fetchFn: async () => { throw new Error('rete'); } }), /connessione/);
  await assert.rejects(fetchHorizon({ lat: LAT, lng: LNG, fetchFn: async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('<xml/>').buffer }) }), /solo l'Italia/);
});
