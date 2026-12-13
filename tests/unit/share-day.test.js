// Giornata condivisa con i compagni: codice nel link, messaggio, compagni e vie da aggiungere
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toBase64Url, fromBase64Url, encodeDay, decodeDay, dayCodeFrom, dayLink, routesText, shareText,
  companionsFor, importPlan, importChanges, dayFromGroup, MAX_SHARED,
} from '../../src/lib/share-day.js';
import { buildDiary } from '../../src/lib/ascents.js';

const DAY = {
  date: '2026-12-12',
  from: 'Anna',
  partners: ['Marco', 'Sara'],
  place: 'Falesia della Rocca',
  routes: [
    { id: 'falesia-rocca/assalto', name: 'Assalto alla rocca', grade: '5c' },
    { id: 'falesia-rocca/olio-bollente', name: 'Olio bollente', grade: '6a+' },
    { id: 'falesia-rocca/cactus', name: 'Cactus', grade: '6a' },
  ],
};

test('base64url: testo con accenti e apostrofi, solo caratteri sicuri nel link', () => {
  const text = 'Sant’Erasmo · «già» è così';
  const code = toBase64Url(text);
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  assert.equal(fromBase64Url(code), text);
});

test('codice della giornata: andata e ritorno', () => {
  const back = decodeDay(encodeDay(DAY));
  assert.deepEqual(back, DAY);
});

test('codice della giornata: link rotti o strani non aprono nulla', () => {
  const code = encodeDay(DAY);
  assert.equal(decodeDay(code.slice(0, code.length - 9)), null); // link tagliato
  assert.equal(decodeDay(''), null);
  assert.equal(decodeDay('abc$%'), null);
  assert.equal(decodeDay(toBase64Url('non è json')), null);
  assert.equal(decodeDay(toBase64Url(JSON.stringify({ v: 1, d: '2026-02-31', r: [['a', 'A', '']] }))), null);
  assert.equal(decodeDay(toBase64Url(JSON.stringify({ v: 1, d: '2026-12-12', r: [] }))), null);
  assert.equal(decodeDay(toBase64Url(JSON.stringify([1, 2]))), null);
  // campi sbagliati si puliscono: nomi lunghissimi, doppioni, compagni ripetuti
  const messy = decodeDay(toBase64Url(JSON.stringify({
    v: 1, d: '2026-12-12', f: '  Anna  ', p: ['Marco', 'marco', '', 7], l: 'x'.repeat(200),
    r: [['a', 'Via A', '6a'], ['a', 'doppione', ''], [42, 'numero', ''], ['b', '', '']],
  })));
  assert.equal(messy.from, 'Anna');
  assert.deepEqual(messy.partners, ['Marco']);
  assert.equal(messy.place.length, 80);
  assert.deepEqual(messy.routes, [{ id: 'a', name: 'Via A', grade: '6a' }, { id: 'b', name: 'b', grade: '' }]);
  // al massimo MAX_SHARED vie
  const many = { ...DAY, routes: Array.from({ length: 80 }, (_, i) => ({ id: `v${i}`, name: `Via ${i}`, grade: '6a' })) };
  assert.equal(decodeDay(encodeDay(many)).routes.length, MAX_SHARED);
});

test('link: dall’indirizzo o da un testo incollato', () => {
  const link = dayLink('https://esempio.github.io/guida/salite/#diario', DAY);
  assert.match(link, /^https:\/\/esempio\.github\.io\/guida\/salite\/#giornata=[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeDay(dayCodeFrom(link)), DAY);
  assert.equal(dayCodeFrom(`Guarda qui: ${link} ciao`), dayCodeFrom(link));
  assert.equal(dayCodeFrom('https://esempio.github.io/guida/salite/'), null);
});

test('messaggio che accompagna il link', () => {
  assert.equal(routesText(DAY.routes), 'Assalto alla rocca, Olio bollente e Cactus');
  const six = Array.from({ length: 6 }, (_, i) => ({ name: `V${i + 1}` }));
  assert.equal(routesText(six), 'V1, V2, V3 e altre 3');
  assert.equal(shareText(DAY, '2026-12-12'),
    'Sabato 12 dicembre, Falesia della Rocca: Assalto alla rocca, Olio bollente e Cactus. Ho segnato la nostra giornata nel diario della guida: tocca il link per aggiungerla al tuo.');
  assert.match(shareText({ ...DAY, place: '' }, '2026-12-12'), /^Sabato 12 dicembre: Assalto/);
});

test('chi riceve: compagni senza sé stesso', () => {
  assert.deepEqual(companionsFor(DAY, 'Marco'), ['Anna', 'Sara']);
  assert.deepEqual(companionsFor(DAY, 'sara '), ['Anna', 'Marco']);
  assert.deepEqual(companionsFor(DAY, ''), ['Anna', 'Marco', 'Sara']);
  assert.deepEqual(companionsFor({ ...DAY, from: '' }, 'Marco'), ['Sara']);
});

test('chi riceve: vie nuove, già segnate quel giorno o un altro, assenti nella guida', () => {
  const day = { ...DAY, routes: [...DAY.routes, { id: 'via-tolta', name: 'Via tolta', grade: '' }] };
  const known = new Set(DAY.routes.map(r => r.id));
  const plan = importPlan(day, {
    known,
    completed: ['falesia-rocca/olio-bollente', 'falesia-rocca/cactus'],
    ascents: { 'falesia-rocca/olio-bollente': { date: '2026-12-12', partners: [], role: '' }, 'falesia-rocca/cactus': { date: '2026-11-03', partners: [], role: 'primo' } },
  });
  assert.deepEqual(plan.map(p => p.state), ['new', 'same', 'other', 'missing']);
  assert.equal(plan[1].fill, true); // segnata quel giorno senza compagni: si aggiungono
  assert.equal(plan[2].date, '2026-11-03');
  const withPartners = importPlan(day, { known, completed: ['falesia-rocca/olio-bollente'], ascents: { 'falesia-rocca/olio-bollente': { date: '2026-12-12', partners: ['Luca'], role: '' } } });
  assert.equal(withPartners[1].fill, false);
  const changes = importChanges(day, ['falesia-rocca/assalto', 'falesia-rocca/cactus'], {
    me: 'Marco', ascents: { 'falesia-rocca/cactus': { date: '2026-11-03', partners: [], role: 'primo' } },
  });
  assert.deepEqual(changes, {
    'falesia-rocca/assalto': { date: '2026-12-12', partners: ['Anna', 'Sara'], role: '' },
    'falesia-rocca/cactus': { date: '2026-12-12', partners: ['Anna', 'Sara'], role: 'primo' },
  });
});

test('giornata da mandare: un luogo del diario', () => {
  const climbs = [
    { id: 'falesia-rocca/cactus', name: 'Cactus', grade: '6a', place: 'Falesia della Rocca', placeKey: 'falesia-rocca' },
    { id: 'falesia-rocca/olio-bollente', name: 'Olio bollente', grade: '6a+', place: 'Falesia della Rocca', placeKey: 'falesia-rocca' },
    { id: 'via-nd', name: 'Via senza grado', grade: 'N.D.', place: 'La Rocca', placeKey: 'luogo:La Rocca' },
  ];
  const ids = climbs.map(c => c.id);
  // Stessi compagni per tutte le vie
  let d = buildDiary(climbs, ids, {
    'falesia-rocca/cactus': { date: '2026-12-12', partners: ['Marco', 'Sara'], role: 'primo' },
    'falesia-rocca/olio-bollente': { date: '2026-12-12', partners: ['Marco', 'Sara'], role: '' },
    'via-nd': { date: '2026-12-12', partners: [], role: '' },
  });
  const [rocca, lunga] = d.days[0].groups;
  assert.deepEqual(dayFromGroup('2026-12-12', rocca, ' Anna '), {
    date: '2026-12-12', from: 'Anna', partners: ['Marco', 'Sara'], place: 'Falesia della Rocca',
    routes: [{ id: 'falesia-rocca/cactus', name: 'Cactus', grade: '6a' }, { id: 'falesia-rocca/olio-bollente', name: 'Olio bollente', grade: '6a+' }],
  });
  assert.equal(dayFromGroup('2026-12-12', lunga).routes[0].grade, '');
  // Compagni diversi da via a via: tutti quelli della giornata
  d = buildDiary(climbs, ids, {
    'falesia-rocca/cactus': { date: '2026-12-12', partners: ['Marco'], role: '' },
    'falesia-rocca/olio-bollente': { date: '2026-12-12', partners: ['Sara', 'marco'], role: '' },
  });
  assert.deepEqual(dayFromGroup('2026-12-12', d.days[0].groups[0]).partners, ['Marco', 'Sara']);
});
