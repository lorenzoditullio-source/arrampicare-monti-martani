// Pin della mappa che si coprono
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spreadOffsets } from '../../src/lib/map-spread.js';

test('lascia fermi i pin lontani', () => {
  assert.deepEqual(spreadOffsets([{ x: 0, y: 0, sector: true }, { x: 60, y: 0, sector: false }]), [[0, 0], [0, 0]]);
});
test('sposta il parcheggio sotto un settore, mai il settore', () => {
  const [s, p] = spreadOffsets([{ x: 100, y: 100, sector: true }, { x: 104, y: 103, sector: false }]);
  assert.deepEqual(s, [0, 0]);
  assert.ok(Math.hypot(104 + p[0] - 100, 103 + p[1] - 100) >= 37);
});
test('allontana nella direzione in cui il parcheggio già stava', () => {
  const [, p] = spreadOffsets([{ x: 0, y: 0, sector: true }, { x: 15, y: 0, sector: false }]);
  assert.ok(p[0] > 0);
  assert.equal(p[1], 0);
});
test('anche due parcheggi uno sopra l\'altro si separano', () => {
  const out = spreadOffsets([{ x: 0, y: 0, sector: false }, { x: 2, y: 1, sector: false }]);
  assert.deepEqual(out[0], [0, 0]);
  assert.notDeepEqual(out[1], [0, 0]);
});
