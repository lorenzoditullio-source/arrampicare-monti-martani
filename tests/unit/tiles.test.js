// Riquadri della mappa dei sentieri da scaricare per l'offline
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tileOf, tilesForBox, topoTileUrl, offlineTileList } from '../../src/lib/tiles.js';

test('riquadro di un punto (schema OSM)', () => {
  assert.deepEqual(tileOf(0, 0, 1), [1, 1]);
  assert.deepEqual(tileOf(42.6, 12.6221, 15), [17532, 12090]); // verificato con la formula OSM indipendente
  const t = tilesForBox({ south: 42.6, west: 12.62, north: 42.601, east: 12.621 }, 15, 16);
  assert.ok(t.every(([z]) => z === 15 || z === 16));
  assert.ok(t.length >= 2);
});

test('sottodominio scelto come Leaflet: "abc"[|x + y| % 3]', () => {
  assert.equal(topoTileUrl(15, 17460, 12093), 'https://a.tile.opentopomap.org/15/17460/12093.png');
  assert.equal(topoTileUrl(15, 17461, 12093), 'https://b.tile.opentopomap.org/15/17461/12093.png');
  assert.equal(topoTileUrl(15, 17462, 12093), 'https://c.tile.opentopomap.org/15/17462/12093.png');
});

test('elenco senza doppioni: Home + avvicinamenti', () => {
  const list = offlineTileList({
    mapPoints: [[42.6, 12.6221], [42.6143, 12.5914]],
    approaches: [[[42.6, 12.6221], [42.6016, 12.6241]], [[42.6, 12.6221], [42.6016, 12.6241]]],
  });
  assert.equal(new Set(list).size, list.length);
  assert.ok(list.some(u => u.includes('/17/')));
  assert.ok(list.some(u => u.includes('/12/')));
  assert.ok(list.length < 400, String(list.length));
  assert.deepEqual(offlineTileList({}), []);
});
