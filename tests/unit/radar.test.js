// Radar della Protezione Civile: ore delle immagini, indirizzi e scritte (src/lib/radar.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  radarUrl, latestFrame, dayFrames, playFrames, frameLabel, dayChip, romeMidnight, sumLabel, rangeEnds,
  radarPointUrl, radarPointValue, radarHoursToFetch, radarHourKey,
} from '../../src/lib/radar.js';

// Domenica 20 dicembre 2026, 15:27 in Italia (14:27 UTC)
const NOW = Date.parse('2026-12-20T14:27:30Z');
const MIN = 60000;

test('indirizzi delle tessere: radar con l\'ora e pioggia caduta', () => {
  assert.equal(radarUrl('sri', Date.parse('2026-12-20T14:10:00Z')),
    'https://radar-geowebcache.protezionecivile.it/gwc/service/wmts/rest/radar:sri/sri/EPSG:900913/EPSG:900913:{z}/{y}/{x}?format=image/png&TIME=2026-12-20T14:10:00Z');
  assert.match(radarUrl(24), /radar:srt24\/srt\/EPSG:900913\/EPSG:900913:\{z\}\/\{y\}\/\{x\}\?format=image\/png$/);
});

test('ultima immagine: 15 minuti fa, su un multiplo di 5 minuti', () => {
  assert.equal(new Date(latestFrame(NOW)).toISOString(), '2026-12-20T14:10:00.000Z');
});

test('mezzanotte italiana', () => {
  assert.equal(new Date(romeMidnight(NOW)).toISOString(), '2026-12-19T23:00:00.000Z');
});

test('oggi: le ultime 24 ore, una immagine ogni 10 minuti, l\'ultima è adesso', () => {
  const { frames } = dayFrames(0, NOW);
  assert.equal(frames.length, 145);
  assert.equal(frames.at(-1), latestFrame(NOW));
  assert.equal(frames[1] - frames[0], 10 * MIN);
});

test('ieri: dalle 0 alle 23:50 di sabato', () => {
  const { frames } = dayFrames(1, NOW);
  assert.equal(new Date(frames[0]).toISOString(), '2026-12-18T23:00:00.000Z');
  assert.equal(new Date(frames.at(-1)).toISOString(), '2026-12-19T22:50:00.000Z');
  assert.equal(frames.length, 144);
});

test('animazione: le 2 ore che finiscono all\'istante scelto', () => {
  const { frames } = dayFrames(0, NOW);
  const p = playFrames(frames.at(-1), frames);
  assert.equal(p.length, 12);
  assert.equal(p.at(-1), frames.at(-1));
});

test('scritte', () => {
  const last = latestFrame(NOW);
  assert.equal(frameLabel(last, NOW), 'Radar delle 15:10 · adesso');
  assert.equal(frameLabel(last - 40 * MIN, NOW), 'Radar delle 14:30 · 40 min fa');
  assert.equal(frameLabel(last - 90 * MIN, NOW), 'Radar delle 13:40 · 1 h 30 min fa');
  assert.equal(frameLabel(Date.parse('2026-12-19T02:00:00Z'), NOW), 'Radar delle 03:00 di sabato 19 dicembre');
  assert.equal(dayChip(0, NOW), 'oggi');
  assert.equal(dayChip(1, NOW), 'ieri');
  assert.equal(dayChip(2, NOW), 'ven 18');
  assert.deepEqual(rangeEnds(0), ['24 ore fa', 'adesso']);
  assert.equal(sumLabel(1), "Pioggia caduta nell'ultima ora");
  assert.equal(sumLabel(24), 'Pioggia caduta nelle ultime 24 ore');
});

test('pioggia del radar in un punto: indirizzo WMS, valore, ore da chiedere', () => {
  const u = new URL(radarPointUrl(42.6065, 12.6069, Date.parse('2026-12-19T03:00:00Z')));
  assert.equal(u.hostname, 'radar-geowebcache.protezionecivile.it');
  assert.equal(u.searchParams.get('REQUEST'), 'GetFeatureInfo');
  assert.equal(u.searchParams.get('LAYERS'), 'radar:srt1');
  assert.equal(u.searchParams.get('BBOX'), '12.5969,42.5965,12.6169,42.6165');
  assert.equal(u.searchParams.get('TIME'), '2026-12-19T03:00:00Z');
  assert.equal(radarPointValue({ features: [{ properties: { PALETTE_INDEX: 11.2734 } }] }), 11.27);
  assert.equal(radarPointValue({ features: [] }), null);
  assert.equal(radarPointValue({ features: [{ properties: { PALETTE_INDEX: -9999 } }] }), null);
  assert.equal(radarPointValue(null), null);
  // alle 14:27 l'ultima ora uscita è quella delle 14 (finisce alle 14:00, pronta dalle 14:20)
  const now = Date.parse('2026-12-20T14:27:30Z');
  const all = radarHoursToFetch(new Set(), now, 1);
  assert.equal(all.length, 24);
  assert.equal(radarHourKey(all.at(-1)), '2026-12-20T14');
  assert.equal(radarHourKey(all[0]), '2026-12-19T15');
  const some = radarHoursToFetch(new Set(['2026-12-20T14', '2026-12-20T13']), now, 1);
  assert.equal(some.length, 22);
  assert.equal(radarHourKey(radarHoursToFetch(new Set(), Date.parse('2026-12-20T14:10:00Z'), 1).at(-1)), '2026-12-20T13');
});

test('home: indirizzo del servizio radar con i punti delle pareti', async () => {
  const { radarServiceUrl } = await import('../../src/lib/radar.js');
  assert.equal(radarServiceUrl('https://s.example.dev/', [{ lat: 42.60081, lng: 12.6273 }, { lat: 42.61, lng: 12.59 }]),
    'https://s.example.dev/radar?p=42.6008,12.6273;42.6100,12.5900');
  assert.equal(radarServiceUrl('', [{ lat: 1, lng: 1 }]), null);
  assert.equal(radarServiceUrl('https://s.example.dev', []), null);
  const many = Array.from({ length: 20 }, (_, i) => ({ lat: 42 + i / 100, lng: 12 }));
  assert.equal(new URL(radarServiceUrl('https://s.example.dev', many)).searchParams.get('p').split(';').length, 12);
});

test('home: pareti dove piove e scritta sopra la mappa', async () => {
  const { radarRainCount, rainPillText } = await import('../../src/lib/radar.js');
  assert.deepEqual(radarRainCount({ t: '2026-12-20T15:55:00Z', mm: [2.7, 1.4, 0.1, null] }),
    { t: Date.parse('2026-12-20T15:55:00Z'), wet: 2, total: 3 });
  assert.equal(radarRainCount({ t: 'x', mm: [1] }), null);
  assert.equal(radarRainCount({ t: '2026-12-20T15:55:00Z', mm: [null] }), null);
  assert.equal(rainPillText(3, 4), 'Piove su 3 pareti su 4');
  assert.equal(rainPillText(1, 4), 'Piove su 1 parete su 4');
  assert.equal(rainPillText(4, 4), 'Piove su tutte le pareti');
  assert.equal(rainPillText(2, 2), 'Piove su tutte e due le pareti');
  assert.equal(rainPillText(1, 1), 'Piove sulla parete');
});
