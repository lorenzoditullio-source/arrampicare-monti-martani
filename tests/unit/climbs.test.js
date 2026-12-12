// Vie spuntabili e copia di sicurezza delle salite
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import YAML from 'yaml';
import { slugName, cragClimbIds, listClimbs, shortPlace, metersText } from '../../src/lib/climbs.js';
import { BACKUP_APP, backupFile, backupFileName, parseBackup, mergeProgress, replaceProgress } from '../../src/lib/backup.js';
import { STORE } from '../../src/lib/store.js';

test('identificativi delle vie di una falesia', () => {
  assert.equal(slugName("L'anello di Sandokan"), 'l-anello-di-sandokan');
  assert.equal(slugName('Zozzi d’intelletto'), 'zozzi-d-intelletto');
  assert.equal(slugName('Più è meglio'), 'piu-e-meglio');
  assert.deepEqual(cragClimbIds('f', [{ name: 'A' }, { name: 'B' }, { name: 'a' }]), ['f/a', 'f/b', 'f/a-2']);
});

test('vie lunghe e vie delle falesie della guida: identificativi unici', () => {
  const dir = new URL('../../src/content/vie/', import.meta.url);
  const routes = readdirSync(dir).filter(f => f.endsWith('.yaml'))
    .map(f => ({ id: f.replace('.yaml', ''), data: YAML.parse(readFileSync(new URL(f, dir), 'utf8')) }));
  const climbs = listClimbs(routes);
  const ids = climbs.map(c => c.id);
  assert.equal(new Set(ids).size, ids.length);
  const long = routes.filter(r => r.data.type === 'multipitch').length;
  assert.equal(climbs.filter(c => c.kind === 'via').length, long);
  assert.ok(climbs.filter(c => c.kind === 'falesia').every(c => c.id.includes('/')));
  // Ogni via ha un luogo, per il diario delle salite
  assert.ok(climbs.every(c => c.place && c.placeKey));
});

test('luogo e lunghezza delle vie, per il diario', () => {
  assert.equal(shortPlace('Monte Eolo — Penne di Sant’Andrea'), 'Penne di Sant’Andrea');
  assert.equal(shortPlace('3 Colle Zannuto'), 'Colle Zannuto');
  assert.equal(shortPlace(''), '');
  assert.equal(metersText('15m'), '15 m');
  assert.equal(metersText('22 m'), '22 m');
  assert.equal(metersText('-'), '');
  assert.equal(metersText(undefined), '');
  assert.equal(metersText('circa 20'), 'circa 20');
});

test('copia di sicurezza: file, lettura, unione', () => {
  const d = new Date(2026, 10, 30, 12);
  assert.equal(backupFileName(d), `salite-${STORE}-2026-11-30.json`);
  const file = backupFile({ completed: ['a', 'f/x'], pitches: { a_0: true } }, d);
  assert.equal(file.version, 2);
  const back = parseBackup(JSON.stringify(file));
  assert.deepEqual(back, { completed: ['a', 'f/x'], pitches: { a_0: true }, ascents: {} });
  assert.throws(() => parseBackup('ciao'), /non è una copia/);
  assert.throws(() => parseBackup(JSON.stringify({ completed: [] })), /non è una copia/);
  const m = mergeProgress({ completed: ['a', 'b'], pitches: { a_0: true } }, { completed: ['b', 'c'], pitches: { c_1: true } });
  assert.deepEqual(m.completed, ['a', 'b', 'c']);
  assert.deepEqual(m.pitches, { a_0: true, c_1: true });
  assert.deepEqual(m.ascents, {});
});

test('copia di sicurezza con data, compagni e ruolo delle salite', () => {
  const ascents = {
    a: { date: '2026-12-12', partners: ['Marco', 'Sara'], role: 'primo' },
    'f/x': { date: '', partners: [], role: '' },
    tolta: { date: '2026-01-01', partners: [], role: '' },
  };
  const file = backupFile({ completed: ['a', 'f/x'], pitches: {}, ascents });
  // Nel file solo le vie spuntate
  assert.deepEqual(Object.keys(file.ascents), ['a', 'f/x']);
  assert.deepEqual(parseBackup(JSON.stringify(file)).ascents.a, ascents.a);
  // Dati sporchi: restano solo i campi validi e le vie spuntate
  const dirty = parseBackup(JSON.stringify({
    app: BACKUP_APP, version: 2, completed: ['a'], pitches: {},
    ascents: { a: { date: '2026-02-30', partners: ['  Luca  ', 'luca', 3, ''], role: 'capo', extra: 1 }, b: { date: '2026-01-01' }, c: 'x' },
  }));
  assert.deepEqual(dirty.ascents, { a: { date: '', partners: ['Luca'], role: '' } });
  // File della versione 1 (prima delle date): ascents null
  assert.equal(parseBackup(JSON.stringify({ app: BACKUP_APP, version: 1, completed: ['a'], pitches: {} })).ascents, null);

  // Unione: restano i dati del telefono; quelli del file servono alle vie che non li hanno
  const here = { completed: ['a', 'b'], pitches: {}, ascents: { a: { date: '2026-12-12', partners: ['Marco'], role: '' }, b: { date: '', partners: [], role: '' } } };
  const fromFile = {
    completed: ['a', 'b', 'c'], pitches: {},
    ascents: { a: { date: '2025-05-01', partners: ['Altro'], role: 'secondo' }, b: { date: '2026-11-29', partners: ['Luca'], role: '' }, c: { date: '2026-10-10', partners: [], role: 'primo' } },
  };
  const m = mergeProgress(here, fromFile);
  assert.deepEqual(m.ascents, { a: here.ascents.a, b: fromFile.ascents.b, c: fromFile.ascents.c });
  assert.deepEqual(mergeProgress(here, { completed: ['c'], pitches: {}, ascents: null }).ascents, here.ascents);
  // Sostituzione: valgono le date del file; con un file della versione 1 restano quelle
  // del telefono per le vie ancora spuntate
  assert.deepEqual(replaceProgress(here, fromFile), { completed: ['a', 'b', 'c'], pitches: {}, ascents: fromFile.ascents });
  assert.deepEqual(replaceProgress(here, { completed: ['a', 'c'], pitches: { c_0: true }, ascents: null }), { completed: ['a', 'c'], pitches: { c_0: true }, ascents: { a: here.ascents.a } });
});
