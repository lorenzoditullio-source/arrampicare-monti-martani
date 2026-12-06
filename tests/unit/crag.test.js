// Gradi delle falesie: intervallo, grafico per grado e fasce di colore
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandOf, cragRouteBand, cragRouteIndex, cragStats, gradeInfo, gradeSpan, rangeLabel } from '../../src/lib/crag.js';
import { gradeIndex } from '../../src/lib/grades.js';

test('fasce: verde fino al 5c, giallo 6a–6c+, blu 7a–7c+, rosso dall\'8a e progetti', () => {
  assert.equal(bandOf(gradeIndex('4b')).key, 'facile');
  assert.equal(bandOf(gradeIndex('5c')).key, 'facile');
  assert.equal(bandOf(gradeIndex('6a')).key, 'medio');
  assert.equal(bandOf(gradeIndex('6c+')).key, 'medio');
  assert.equal(bandOf(gradeIndex('7a')).key, 'impegnativo');
  assert.equal(bandOf(gradeIndex('7c+')).key, 'impegnativo');
  assert.equal(cragRouteBand('Progetto').key, 'difficile');
  assert.equal(cragRouteIndex('Progetto'), 'progetto');
  assert.equal(bandOf(gradeIndex('8a')).key, 'difficile');
  assert.equal(bandOf(null), null);
});

test('gradi doppi e non leggibili', () => {
  assert.deepEqual(gradeSpan('6b+/6c'), [gradeIndex('6b+'), gradeIndex('6c')]);
  assert.equal(gradeSpan('Progetto'), null);
});

test('intervallo, barre e conteggi', () => {
  const s = cragStats([
    { name: 'A', grade: '5c+' }, { name: 'B', grade: '6a' }, { name: 'C', grade: '6a' },
    { name: 'D', grade: '7c+/8a+' }, { name: 'E', grade: 'Progetto' },
  ]);
  assert.equal(s.easiest.name, 'A');
  assert.equal(s.hardest.name, 'D');
  assert.equal(rangeLabel(s), '5c+ – 7c+/8a+');
  assert.equal(s.hardest.band.key, 'difficile');
  assert.equal(s.total, 5);
  assert.equal(s.graded, 4);
  assert.equal(s.projects, 1);
  // i progetti hanno una barra rossa in fondo
  assert.deepEqual([s.bars.at(-1).index, s.bars.at(-1).count, s.bars.at(-1).band.key], ['progetto', 1, 'difficile']);
  // dal 5c all'8a+ senza buchi; il grado doppio conta nel più alto (8a+)
  assert.equal(s.bars[0].grade, '5c');
  assert.equal(s.bars.at(-2).grade, '8a+');
  assert.equal(s.bars.find(b => b.grade === '6a').count, 2);
  assert.equal(s.bars.find(b => b.grade === '7c+').count, 0);
  assert.equal(s.bars.find(b => b.grade === '8a+').count, 1);
  assert.deepEqual(s.bands.map(b => b.count), [1, 2, 0, 2]);
  assert.deepEqual(s.mode, { grades: ['6a'], count: 2 });
});

test('falesia senza elenco usa il grado scritto; via multipitch il grado massimo', () => {
  assert.equal(cragStats([]), null);
  assert.equal(gradeInfo({ type: 'falesia', gradeMax: 'N.D.', cragRoutes: [] }).label, 'N.D.');
  const v = gradeInfo({ type: 'multipitch', gradeMax: '6b+' });
  assert.equal(v.label, '6b+');
  assert.equal(v.min, v.max);
  const f = gradeInfo({ type: 'falesia', cragRoutes: [{ name: 'x', grade: '6a' }, { name: 'y', grade: '7a' }] });
  assert.equal(f.label, '6a – 7a');
  assert.ok(f.min < f.max);
});

test('sviluppo di una falesia calcolato dall\'elenco vie', async () => {
  const { cragLength } = await import('../../src/lib/crag.js');
  const r = n => Array.from({ length: n }, (_, i) => ({ name: `Via ${i}`, grade: '6a' }));
  assert.equal(cragLength(r(39), '59 vie (6 settori)'), '39 vie (6 settori)');
  assert.equal(cragLength([{ name: 'Lo spigolo L1' }, { name: 'Lo spigolo L2' }, { name: 'Cactus' }], '11 vie (12 tiri)'), '2 vie (3 tiri)');
  assert.equal(cragLength([{ name: 'A' }], ''), '1 via');
  assert.equal(cragLength([], 'Settore monotiri'), 'Settore monotiri');
});

test('colore del grado: anche i gradi UIAA (VII, IX-) e i progetti', async () => {
  const { gradeBadgeClass } = await import('../../src/lib/crag.js');
  const color = g => gradeBadgeClass(g).split(' ')[0];
  assert.equal(color('6a'), 'bg-emerald-50');
  assert.equal(color('6b'), 'bg-amber-50');
  assert.equal(color('6b+/6c'), 'bg-amber-50');
  assert.equal(color('7a'), 'bg-rose-50');
  assert.equal(color('VI'), 'bg-emerald-50');
  assert.equal(color('VII'), 'bg-amber-50');
  assert.equal(color('VIII+'), 'bg-rose-50');
  assert.equal(color('IX-'), 'bg-rose-50');
  assert.equal(color('Progetto'), 'bg-rose-50');
  assert.equal(color('TD+'), 'bg-rose-50');
  assert.equal(color('N.D.'), 'bg-stone-50');
  // grado dei tiri + grado complessivo: vale il più difficile dei due
  assert.equal(color('VI+ (TD+)'), 'bg-rose-50');
  assert.equal(color('V (D)'), 'bg-amber-50');
  assert.equal(color('6b (PD)'), 'bg-amber-50');
  assert.equal(color('5c ed A0'), 'bg-emerald-50');
  assert.equal(color('pd'), 'bg-emerald-50');
});
