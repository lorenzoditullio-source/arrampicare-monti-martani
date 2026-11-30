// Controlli dell'editor (devono rispecchiare lo schema della guida)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseYamlFile } from '../../src/admin/lib/content.js';
import { validateRoute, validatePoint } from '../../src/admin/lib/validate.js';

// Settori letti dai file: i test restano validi quando se ne aggiungono con l'editor
const sectors = readdirSync(new URL('../../src/content/settori/', import.meta.url))
  .filter(n => n.endsWith('.yaml')).map(n => n.replace('.yaml', ''));
const vie = new URL('../../src/content/vie/', import.meta.url);
const punti = new URL('../../src/content/punti/', import.meta.url);

test('tutte le vie della guida superano i controlli dell\'editor', () => {
  for (const f of readdirSync(vie).filter(n => n.endsWith('.yaml'))) {
    const { data } = parseYamlFile(readFileSync(new URL(f, vie), 'utf8'));
    assert.deepEqual(validateRoute(data, sectors), [], f);
  }
});

test('tutti i punti della mappa superano i controlli', () => {
  for (const f of readdirSync(punti).filter(n => n.endsWith('.yaml'))) {
    const { data } = parseYamlFile(readFileSync(new URL(f, punti), 'utf8'));
    assert.deepEqual(validatePoint(data, sectors), [], f);
  }
});

test('errori tipici vengono segnalati', () => {
  const base = { ordine: 10, type: 'multipitch', sector: sectors[0], sectorLabel: 'X', name: 'Via', gradeMax: '6a', difficultyLevel: 'facile', protectionCategory: 'sport', pitches: [{ num: 'L1', grade: '6a' }] };
  assert.deepEqual(validateRoute(base, sectors), []);
  assert.ok(validateRoute({ ...base, name: '' }, sectors).some(e => /nome/.test(e)));
  assert.ok(validateRoute({ ...base, sector: 'penna-rocka' }, sectors).some(e => /settore/.test(e)));
  assert.ok(validateRoute({ ...base, pitches: [] }, sectors).some(e => /almeno un tiro/.test(e)));
  assert.ok(validateRoute({ ...base, gps: { lat: 42.6 } }, sectors).some(e => /latitudine sia longitudine/.test(e)));
  assert.ok(validateRoute({ ...base, svgPath: [{ x: 1, y: 1, pitchIndex: 3 }] }, sectors).some(e => /tiro che non esiste/.test(e)));
});
