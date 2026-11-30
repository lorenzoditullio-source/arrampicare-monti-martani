// Scala dei gradi ed esposizione (filtri avanzati)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import YAML from 'yaml';
import { frenchEquivalent, gradeIndex, exposureCardinals } from '../../src/lib/grades.js';
import { activeAlerts } from '../../src/lib/alerts.js';
import { gradeInfo } from '../../src/lib/crag.js';

test('gradi francesi e UIAA sulla stessa scala', () => {
  assert.equal(frenchEquivalent('6b+'), '6b+');
  assert.equal(frenchEquivalent('5'), '5a');
  assert.equal(frenchEquivalent('VI+'), '6a');
  assert.equal(frenchEquivalent('IV+'), '4b');
  assert.equal(frenchEquivalent('N.D.'), null);
  assert.ok(gradeIndex('7a') > gradeIndex('6c+'));
  assert.ok(gradeIndex('VII') > gradeIndex('VI+'));
});

test('ogni scheda ha un grado leggibile (tranne N.D.)', () => {
  const dir = new URL('../../src/content/vie/', import.meta.url);
  for (const f of readdirSync(dir).filter(n => n.endsWith('.yaml'))) {
    const d = YAML.parse(readFileSync(new URL(f, dir), 'utf8'));
    if (d.gradeMax === 'N.D.') continue;
    assert.notEqual(gradeInfo(d).max, null, `${f}: nessun grado leggibile`);
  }
});

test('esposizione in punti cardinali', () => {
  assert.deepEqual(exposureCardinals('Sud-Ovest'), ['S', 'O']);
  assert.deepEqual(exposureCardinals('Est / Sud-Est'), ['E', 'S']);
  assert.deepEqual(exposureCardinals('Ovest'), ['O']);
});

test('avvisi scaduti esclusi, ordinati dal più recente', () => {
  const now = new Date('2026-06-15');
  const out = activeAlerts([
    { date: '2026-01-01', text: 'vecchio', until: '2026-03-01' },
    { date: '2026-05-01', text: 'b' },
    { date: '2026-06-01', text: 'c', until: '2026-06-15' },
  ], now);
  assert.deepEqual(out.map(a => a.text), ['c', 'b']);
});
