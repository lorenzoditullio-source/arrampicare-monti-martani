// Avvicinamento: distanza, semplificazione, GPX, link Mapy.com, cosa mostrare
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversine, pathLength, formatDistance, simplifyTrack, parseGpx, buildGpx, mapyRouteUrl, mapyGpxUrl, approachInfo } from '../../src/lib/approach.js';

test('distanze', () => {
  const d = haversine([42.6, 12.6221], [42.6016, 12.6241]);
  assert.ok(d > 220 && d < 260, String(d));
  assert.equal(pathLength([[42.6, 12.6], [42.6, 12.6]]), 0);
  assert.equal(formatDistance(643), '640 m');
  assert.equal(formatDistance(1234), '1,2 km');
});

test('semplificazione di una traccia registrata', () => {
  // 101 punti quasi in linea retta + una curva netta
  const pts = [];
  for (let i = 0; i <= 50; i++) pts.push([42.6 + i * 0.00002, 12.62 + (i % 2) * 0.000001]);
  for (let i = 1; i <= 50; i++) pts.push([42.601, 12.62 + i * 0.00002]);
  const s = simplifyTrack(pts, 5);
  assert.ok(s.length <= 5, String(s.length));
  assert.deepEqual(s[0], pts[0]);
  assert.deepEqual(s.at(-1), pts.at(-1));
});

test('GPX: scrittura e lettura', () => {
  const gpx = buildGpx({ name: 'Via <prova> & co', parking: [42.6, 12.6221], parkingName: 'P1', track: [[42.6008, 12.6229]], attacco: [42.6016, 12.6241] });
  assert.match(gpx, /<trkpt lat="42.6" lon="12.6221">/);
  assert.match(gpx, /Via &lt;prova&gt; &amp; co/);
  assert.deepEqual(parseGpx(gpx), [[42.6, 12.6221], [42.6008, 12.6229], [42.6016, 12.6241]]);
  assert.deepEqual(parseGpx('<gpx><rte><rtept lon="12.1" lat="42.1"/><rtept lat=\'42.2\' lon=\'12.2\'/></rte></gpx>'), [[42.1, 12.1], [42.2, 12.2]]);
  assert.throws(() => parseGpx('<gpx></gpx>'), /non contiene una traccia/);
});

test('link Mapy.com: longitudine,latitudine e al massimo 15 punti intermedi', () => {
  const track = Array.from({ length: 40 }, (_, i) => [42.6 + i * 0.0001, 12.62]);
  const u = new URL(mapyRouteUrl({ start: [42.6, 12.6221], end: [42.6016, 12.6241], track }));
  assert.equal(u.origin + u.pathname, 'https://mapy.com/fnc/v1/route');
  assert.equal(u.searchParams.get('start'), '12.6221,42.6');
  assert.equal(u.searchParams.get('end'), '12.6241,42.6016');
  assert.equal(u.searchParams.get('routeType'), 'foot_hiking');
  assert.ok(u.searchParams.get('waypoints').split(';').length <= 15);
  assert.ok(!new URL(mapyRouteUrl({ start: [42.6, 12.6], end: [42.61, 12.61] })).searchParams.has('waypoints'));
  assert.equal(new URL(mapyRouteUrl({ start: [42.6, 12.6], end: [42.61, 12.61], navigate: true })).searchParams.get('navigate'), 'true');
});

test('link Mapy.com per importare la traccia GPX esatta', () => {
  const gpx = 'https://esempio.github.io/guida/gpx/assalto-rocca.gpx';
  const u = new URL(mapyGpxUrl(gpx));
  assert.equal(u.origin + u.pathname, 'https://mapy.com/fnc/v1/gpx');
  assert.equal(u.searchParams.get('url'), gpx);
  assert.match(mapyGpxUrl(gpx), /url=https%3A%2F%2Fesempio/);
});

test('attacco preciso solo se non coincide con un punto della mappa generale', () => {
  const points = [{ lat: 42.6008, lng: 12.6273 }, { lat: 42.6, lng: 12.6221 }];
  const parking = { lat: 42.6, lng: 12.6221, code: 'P1', title: 'Santuario' };
  const zona = approachInfo({ gps: { lat: 42.6008, lng: 12.6273 }, parking, points });
  assert.equal(zona.precise, false);
  assert.equal(zona.mapyUrl, null);
  assert.equal(zona.distance, null);
  const ok = approachInfo({ gps: { lat: 42.6016, lng: 12.6241 }, parking, track: [[42.6008, 12.6229]], points });
  assert.equal(ok.precise, true);
  assert.ok(ok.mapyUrl.startsWith('https://mapy.com/'));
  assert.equal(ok.line.length, 3);
  assert.ok(ok.distance > 200);
  assert.equal(approachInfo({}).show, false);
});

test('sentiero di discesa: distanza, mappa e seconda traccia nel GPX', () => {
  const descent = [[42.6012, 12.6262], [42.6006, 12.6268], [42.5999, 12.6262]];
  const parking = { lat: 42.6, lng: 12.6221, code: 'P1', title: 'Parcheggio' };
  const a = approachInfo({ gps: { lat: 42.6016, lng: 12.6241 }, parking, track: [[42.6008, 12.6229]], points: [], descent });
  assert.deepEqual(a.descent, descent);
  assert.ok(a.descentDistance > 150 && a.descentDistance < 200, String(a.descentDistance));
  // Un punto solo non è un sentiero
  assert.deepEqual(approachInfo({ parking, descent: [[42.6, 12.62]] }).descent, []);
  // Solo la discesa: la mappa si mostra lo stesso
  assert.equal(approachInfo({ descent }).show, true);
  const both = buildGpx({ name: 'Via', parking: [42.6, 12.6221], track: [[42.6008, 12.6229]], attacco: [42.6016, 12.6241], descent });
  assert.equal((both.match(/<trk>/g) || []).length, 2);
  assert.match(both, /<trk><name>Discesa — Via<\/name>/);
  assert.equal((both.match(/<trkpt /g) || []).length, 3 + 3);
  // Solo la discesa: niente traccia di accesso inventata tra parcheggio e attacco
  const only = buildGpx({ name: 'Via', parking: [42.6, 12.6221], attacco: [42.6016, 12.6241], descent });
  assert.equal((only.match(/<trk>/g) || []).length, 1);
  assert.match(only, /<metadata><name>Discesa — Via/);
  assert.match(only, /<wpt lat="42.6" lon="12.6221">/);
});
