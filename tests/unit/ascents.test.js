// Salite con data, compagni e ruolo: date in italiano, compagni, diario
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  roleText, rolesFor, isDay, addDays, weekday, numericDay, longDay, fullDay, shortDay, onDay, ofDay,
  cleanName, nameKey, cleanPartners, partnersText, partnersShort, samePartners,
  cleanAscent, emptyAscent, cleanAscents, cragOf, sameDayAtCrag, newAscent, recentPartners, buildDiary,
} from '../../src/lib/ascents.js';

test('date: giorni validi e scritte in italiano', () => {
  assert.ok(isDay('2026-12-12'));
  assert.ok(isDay('2024-02-29'));
  assert.ok(!isDay('2026-02-29'));
  assert.ok(!isDay('2026-13-01'));
  assert.ok(!isDay('12/12/2026'));
  assert.ok(!isDay(null));
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-29', 1), '2026-03-30');
  assert.equal(weekday('2026-12-12'), 'sabato');
  assert.equal(numericDay('2026-01-05'), '05/01/2026');
  assert.equal(longDay('2026-12-12', '2026-12-12'), 'Sabato 12 dicembre');
  assert.equal(longDay('2025-11-29', '2026-12-12'), 'Sabato 29 novembre 2025');
  assert.equal(fullDay('2026-12-01'), '1 dicembre 2026');
  assert.equal(shortDay('2026-12-12', '2026-12-12'), 'oggi');
  assert.equal(shortDay('2026-12-11', '2026-12-12'), 'ieri');
  assert.equal(shortDay('2026-12-31', '2027-01-01'), 'ieri');
  assert.equal(shortDay('2026-11-29', '2026-12-12'), '29 nov');
  assert.equal(shortDay('2025-11-29', '2026-12-12'), '29 nov 2025');
  assert.equal(onDay('2026-12-12', '2026-12-12'), 'oggi');
  assert.equal(onDay('2026-11-29', '2026-12-12'), 'il 29 nov');
  assert.equal(onDay('2026-11-08', '2026-12-12'), 'l’8 nov');
  assert.equal(ofDay('2026-12-11', '2026-12-12'), 'di ieri');
  assert.equal(ofDay('2026-11-01', '2026-12-12'), 'del 1 nov');
  assert.equal(ofDay('2026-11-11', '2026-12-12'), 'dell’11 nov');
});

test('ruolo in cordata', () => {
  assert.equal(roleText('primo'), 'da primo');
  assert.equal(roleText('alternato'), 'a comando alternato');
  assert.equal(roleText('secondo'), 'da secondo');
  assert.equal(roleText(''), '');
  assert.equal(roleText('capo'), '');
  // In falesia (un tiro) non si va a comando alternato
  assert.deepEqual(rolesFor('falesia').map(r => r.key), ['primo', 'secondo']);
  assert.deepEqual(rolesFor('via').map(r => r.key), ['primo', 'alternato', 'secondo']);
});

test('compagni: nomi puliti, senza doppioni, elenco in italiano', () => {
  assert.equal(cleanName('  Marco   Rossi  '), 'Marco Rossi');
  assert.equal(cleanName('x'.repeat(60)).length, 40);
  assert.equal(nameKey('Élena '), nameKey('elena'));
  assert.deepEqual(cleanPartners(['Marco', ' marco ', '', 3, null, 'Sara', 'Élena', 'elena']), ['Marco', 'Sara', 'Élena']);
  assert.deepEqual(cleanPartners('Marco'), []);
  assert.equal(cleanPartners(Array.from({ length: 20 }, (_, i) => `P${i}`)).length, 12);
  assert.equal(partnersText([]), '');
  assert.equal(partnersText(['Marco']), 'Marco');
  assert.equal(partnersText(['Marco', 'Sara']), 'Marco e Sara');
  assert.equal(partnersText(['Marco', 'Sara', 'Luca']), 'Marco, Sara e Luca');
  assert.equal(partnersText(['Luca', 'Elena']), 'Luca ed Elena');
  assert.equal(partnersShort(['A', 'B', 'C']), 'A, B e C');
  assert.equal(partnersShort(['A', 'B', 'C', 'D', 'E']), 'A, B e altri 3');
  assert.ok(samePartners(['Marco', 'Sara'], ['sara', 'Marco']));
  assert.ok(samePartners([], []));
  assert.ok(!samePartners(['Marco'], ['Marco', 'Sara']));
});

test('salite: dati puliti e solo per le vie spuntate', () => {
  assert.deepEqual(cleanAscent({ date: '2026-12-12', partners: ['Marco'], role: 'secondo', x: 1 }), { date: '2026-12-12', partners: ['Marco'], role: 'secondo' });
  assert.deepEqual(cleanAscent('ciao'), { date: '', partners: [], role: '' });
  assert.ok(emptyAscent(undefined));
  assert.ok(emptyAscent(cleanAscent(null)));
  assert.ok(!emptyAscent(cleanAscent({ role: 'primo' })));
  assert.deepEqual(cleanAscents({ a: { date: '2026-12-12' }, b: { date: '2026-12-12' }, c: [] }, ['a', 'c']), { a: { date: '2026-12-12', partners: [], role: '' } });
  assert.deepEqual(cleanAscents([1, 2]), {});
  assert.deepEqual(cleanAscents(null), {});
  assert.deepEqual(cleanAscents({ ['x'.repeat(300)]: {} }), {});
});

test('nuova salita: data di oggi e compagni delle altre vie di oggi nella stessa falesia', () => {
  const today = '2026-12-12';
  const ascents = {
    'rocca/assalto': { date: today, partners: ['Marco', 'Sara'], role: 'primo' },
    'rocca/akuna': { date: today, partners: [], role: '' },
    'rocca/cactus': { date: '2026-11-29', partners: ['Luca'], role: '' },
    'altra/zazza': { date: today, partners: ['Pippo'], role: '' },
    'via-lunga': { date: today, partners: ['Gianni'], role: '' },
  };
  assert.equal(cragOf('rocca/olio'), 'rocca');
  assert.equal(cragOf('via-lunga'), null);
  assert.deepEqual(sameDayAtCrag(ascents, 'rocca/olio', today), ['rocca/assalto', 'rocca/akuna']);
  assert.deepEqual(sameDayAtCrag(ascents, 'rocca/olio', ''), []);
  const n = newAscent(ascents, 'rocca/olio', today);
  // Il ruolo non si eredita
  assert.deepEqual(n, { date: today, partners: ['Marco', 'Sara'], role: '' });
  n.partners.push('X');
  assert.deepEqual(ascents['rocca/assalto'].partners, ['Marco', 'Sara']);
  // Vie lunghe: niente compagni presi da altre vie
  assert.deepEqual(newAscent(ascents, 'altra-via', today), { date: today, partners: [], role: '' });
});

test('compagni già usati: prima i più recenti', () => {
  const ascents = {
    a: { date: '2026-12-12', partners: ['Marco', 'Sara'], role: '' },
    b: { date: '2026-11-29', partners: ['Luca', 'Elena', 'marco'], role: '' },
    c: { date: '2026-11-29', partners: ['Luca'], role: '' },
    d: { date: '', partners: ['Zeno'], role: '' },
  };
  assert.deepEqual(recentPartners(ascents), ['Marco', 'Sara', 'Luca', 'Elena', 'Zeno']);
  assert.deepEqual(recentPartners(ascents, ['sara', 'MARCO']), ['Luca', 'Elena', 'Zeno']);
});

test('diario: giornate dalla più recente, luoghi in ordine di guida, vie senza data', () => {
  const climbs = [
    { id: 'via-a', name: 'Via A', place: 'Monte Eolo', placeKey: 'settore:eolo' },
    { id: 'rocca/assalto', name: 'Assalto', place: 'Falesia della Rocca', placeKey: 'rocca' },
    { id: 'rocca/olio', name: 'Olio', place: 'Falesia della Rocca', placeKey: 'rocca' },
    { id: 'rocca/akuna', name: 'Akuna', place: 'Falesia della Rocca', placeKey: 'rocca' },
    { id: 'rocca/cactus', name: 'Cactus', place: 'Falesia della Rocca', placeKey: 'rocca' },
    { id: 'via-b', name: 'Via B', place: 'Monte Eolo', placeKey: 'settore:eolo' },
    { id: 'via-c', name: 'Via C', place: 'Monte Eolo', placeKey: 'settore:eolo' },
    { id: 'via-d', name: 'Via D' },
  ];
  const completed = ['rocca/olio', 'rocca/assalto', 'rocca/akuna', 'rocca/cactus', 'via-b', 'via-c', 'via-d', 'sparita'];
  const ascents = {
    'rocca/assalto': { date: '2026-12-12', partners: ['Marco', 'Sara'], role: 'primo' },
    'rocca/olio': { date: '2026-12-12', partners: ['Sara', 'Marco'], role: '' },
    'rocca/akuna': { date: '2026-12-12', partners: [], role: '' },
    'rocca/cactus': { date: '2026-11-29', partners: ['Luca', 'Elena'], role: '' },
    'via-b': { date: '2026-12-12', partners: ['Marco'], role: 'alternato' },
    'via-d': { date: '2026-11-29', partners: [], role: '' },
  };
  const d = buildDiary(climbs, completed, ascents);
  // «sparita»: spuntata ma non più nella guida
  assert.equal(d.count, 7);
  assert.deepEqual(d.days.map(x => x.date), ['2026-12-12', '2026-11-29']);
  const [today, before] = d.days;
  assert.deepEqual(today.groups.map(g => g.key), ['rocca', 'settore:eolo']);
  assert.deepEqual(today.groups[0].items.map(i => i.climb.id), ['rocca/assalto', 'rocca/olio', 'rocca/akuna']);
  // Compagni diversi tra le vie del gruppo: null; uguali (in qualunque ordine): l'elenco
  assert.equal(today.groups[0].partners, null);
  assert.deepEqual(today.groups[1].partners, ['Marco']);
  assert.deepEqual(before.groups.map(g => [g.key, g.place]), [['rocca', 'Falesia della Rocca'], ['via-d', '']]);
  assert.deepEqual(before.groups[0].partners, ['Luca', 'Elena']);
  assert.deepEqual(before.groups[1].partners, []);
  assert.deepEqual(d.undated.map(u => u.climb.id), ['via-c']);
  assert.deepEqual(d.undated[0].ascent, { date: '', partners: [], role: '' });
});
