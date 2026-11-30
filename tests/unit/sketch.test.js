// Geometria dello schizzo (condivisa tra guida ed editor)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smoothPath, simplify, nearestOnLine, sketchLine, sketchPhotoStyle } from '../../src/lib/sketch.js';

test('smoothPath passa per primo e ultimo punto', () => {
  const d = smoothPath([[10, 200], [50, 120], [90, 30]]);
  assert.match(d, /^M10 200 C/);
  assert.match(d, /90 30$/);
  assert.equal((d.match(/C/g) || []).length, 2);
});

test('smoothPath gestisce elenchi vuoti o di un punto', () => {
  assert.equal(smoothPath([]), '');
  assert.equal(smoothPath([[5, 6]]), 'M5 6');
});

test('simplify riduce i punti di una linea quasi retta', () => {
  const pts = Array.from({ length: 50 }, (_, i) => [i * 2, 100 + (i % 2) * 0.5]);
  const out = simplify(pts, 1.6);
  assert.deepEqual(out, [pts[0], pts[pts.length - 1]]);
});

test('simplify conserva una curva', () => {
  const pts = [[0, 0], [50, 80], [100, 0]];
  assert.equal(simplify(pts, 1.6).length, 3);
});

test('nearestOnLine aggancia entro la distanza e non oltre', () => {
  const line = [[0, 100], [200, 100]];
  assert.deepEqual(nearestOnLine(line, 50, 110), [50, 100]);
  assert.equal(nearestOnLine(line, 50, 150), null);
});

test('sketchLine usa il tracciato o, se manca, le soste', () => {
  assert.deepEqual(sketchLine([[1, 2], [3, 4]], [{ x: 9, y: 9 }]), [[1, 2], [3, 4]]);
  assert.deepEqual(sketchLine([], [{ x: 9, y: 9 }, { x: 5, y: 5 }]), [[9, 9], [5, 5]]);
});

test('sketchPhotoStyle produce lo stesso CSS per guida ed editor', () => {
  assert.equal(
    sketchPhotoStyle({ zoom: 2.5, x: 40, y: 30 }),
    'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 50%;transform-origin:40% 30%;transform:scale(2.5);',
  );
});
