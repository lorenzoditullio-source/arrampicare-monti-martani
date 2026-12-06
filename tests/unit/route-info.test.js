// Dati in più delle schede: difficoltà complessiva, bellezza, data di verifica, filtro dell'elenco
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overallClass, beautyValue, starsText, checkedText, matchesInfoFilter, OVERALL_GRADES, OVERALL_CLASSES, OVERALL_NAMES } from '../../src/lib/route-info.js';

test('classe della difficoltà complessiva: senza + e -', () => {
  assert.equal(overallClass('AD+'), 'AD');
  assert.equal(overallClass('TD-'), 'TD');
  assert.equal(overallClass('F'), 'F');
  assert.equal(overallClass(undefined), '');
  for (const g of OVERALL_GRADES) assert.ok(OVERALL_CLASSES.includes(overallClass(g)), g);
  for (const c of OVERALL_CLASSES) assert.ok(OVERALL_NAMES[c], c);
});

test('bellezza: da 1 a 5 stelle, il resto non conta', () => {
  assert.equal(beautyValue(4), 4);
  assert.equal(beautyValue('3'), 3);
  for (const v of [0, 6, 2.5, undefined, '', 'tre']) assert.equal(beautyValue(v), 0, String(v));
  assert.equal(starsText(3), '★★★☆☆');
});

test('data di verifica in italiano', () => {
  assert.equal(checkedText('2026-05-01'), '1 maggio 2026');
  assert.equal(checkedText(new Date('2026-12-31T00:00:00Z')), '31 dicembre 2026');
  assert.equal(checkedText(undefined), '');
});

test('filtro dell\'elenco: classi scelte e stelle minime', () => {
  assert.equal(matchesInfoFilter({ overall: 'AD+', beauty: '' }, {}), true);
  assert.equal(matchesInfoFilter({ overall: 'AD+' }, { classes: ['AD', 'D'] }), true);
  assert.equal(matchesInfoFilter({ overall: 'TD' }, { classes: ['AD', 'D'] }), false);
  assert.equal(matchesInfoFilter({}, { classes: ['F'] }), false);
  assert.equal(matchesInfoFilter({ beauty: '4' }, { minStars: 3 }), true);
  assert.equal(matchesInfoFilter({ beauty: '2' }, { minStars: 3 }), false);
  assert.equal(matchesInfoFilter({}, { minStars: 1 }), false);
});
