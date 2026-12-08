// Lettura/scrittura dei file di contenuto nell'editor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseYamlFile, stringifyYaml, parseMarkdownFile, stringifyMarkdown, slugify, photoName, photoSrc } from '../../src/admin/lib/content.js';

const dir = new URL('../../src/content/vie/', import.meta.url);

test('ogni file di via sopravvive a lettura e riscrittura senza perdere dati', () => {
  for (const f of readdirSync(dir).filter(n => n.endsWith('.yaml'))) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    const { data, header } = parseYamlFile(text);
    const again = parseYamlFile(stringifyYaml(data, header));
    assert.deepEqual(again.data, data, f);
    assert.equal(again.header, header, f);
  }
});

test('i campi undefined/null non vengono scritti', () => {
  const out = stringifyYaml({ a: 1, b: undefined, c: null, d: { e: undefined, f: 'x' } });
  assert.equal(out.trim(), 'a: 1\nd:\n  f: x');
});

test('capitoli Markdown: intestazione e testo', () => {
  const text = stringifyMarkdown({ ordine: 10, title: 'Titolo' }, 'Primo paragrafo.\n\nSecondo.');
  const { data, body } = parseMarkdownFile(text);
  assert.deepEqual(data, { ordine: 10, title: 'Titolo' });
  assert.equal(body.trim(), 'Primo paragrafo.\n\nSecondo.');
});

test('slugify crea identificativi validi e unici', () => {
  assert.equal(slugify('Le Ali dell’Angelo (Itinerario 4)'), 'le-ali-dellangelo-itinerario-4');
  assert.equal(slugify('Città è bella'), 'citta-e-bella');
  assert.equal(slugify('Rock', ['rock', 'rock-2']), 'rock-3');
});

test('percorsi delle foto', () => {
  assert.equal(photoName(photoSrc('parete.jpg')), 'parete.jpg');
  assert.equal(photoSrc('x.jpg'), '../../assets/foto/x.jpg');
});

test('foto usate e non usate: schede, schizzi, testo dei capitoli, settori, copertina', async () => {
  const { photoUsage, unusedPhotos } = await import('../../src/admin/lib/content.js');
  const P = '../../assets/foto/';
  const store = {
    photos: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'libera.jpg'],
    vie: [{ id: 'v', data: { name: 'Via Uno', photo: { src: P + 'a.jpg' }, sketchParts: [{ photo: { src: P + 'b.jpg' } }] } }],
    capitoli: [{ id: 'c', data: { title: 'Storia' }, body: `testo ![x](${P}c.jpg)` }],
    settori: [{ id: 's', data: { name: 'Penna Rocca', photo: P + 'd.jpg' } }],
    punti: [],
    guida: { data: { cover: P + 'e.jpg' } },
  };
  const u = photoUsage(store);
  assert.deepEqual(u.get('a.jpg'), ['Via Uno']);
  assert.deepEqual(u.get('b.jpg'), ['Via Uno']);
  assert.deepEqual(u.get('c.jpg'), ['Storia']);
  assert.deepEqual(u.get('d.jpg'), ['Penna Rocca']);
  assert.deepEqual(u.get('e.jpg'), ['Copertina della guida']);
  assert.deepEqual(unusedPhotos(store), ['libera.jpg']);
  // un nome che è la coda di un altro non risulta usato per sbaglio
  const store2 = { ...store, photos: ['via.jpg', 'lavia.jpg'], vie: [{ id: 'v', data: { name: 'Via Uno', photo: { src: P + 'lavia.jpg' } } }], capitoli: [], settori: [], guida: null };
  assert.deepEqual([...photoUsage(store2).keys()], ['lavia.jpg']);
  assert.deepEqual(unusedPhotos(store2), ['via.jpg']);
  // nome seguito da altri caratteri (immagine HTML nel testo, elenco con virgole): usata
  const store3 = { ...store2, vie: [], capitoli: [{ id: 'c', data: { title: 'Storia' }, body: `<img src=${P}via.jpg> e ${P}lavia.jpg, altre` }] };
  assert.deepEqual(unusedPhotos(store3), []);
});

test('bozze più vecchie di 30 giorni tolte dal dispositivo, le altre restano', async () => {
  const mem = new Map();
  globalThis.localStorage = {
    get length() { return mem.size; },
    key: i => [...mem.keys()][i] ?? null,
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  };
  const { pruneDrafts } = await import('../../src/admin/lib/drafts.js');
  const { storeKey } = await import('../../src/lib/store.js');
  const now = Date.parse('2026-12-03T10:00:00Z');
  localStorage.setItem(storeKey('draft:vecchia'), JSON.stringify({ value: 1, savedAt: '2026-10-01T10:00:00Z' }));
  localStorage.setItem(storeKey('draft:recente'), JSON.stringify({ value: 2, savedAt: '2026-11-25T10:00:00Z' }));
  localStorage.setItem(storeKey('draft:rotta'), '{');
  localStorage.setItem('altro', 'resta');
  assert.equal(pruneDrafts(30, now), 2);
  assert.deepEqual([...mem.keys()].sort(), ['altro', storeKey('draft:recente')]);
  delete globalThis.localStorage;
});

test('«nuova» e «nuovo» non diventano mai identificativi (nell\'editor vogliono dire «crea»)', () => {
  assert.equal(slugify('Nuova'), 'nuova-2');
  assert.equal(slugify('Nuovo', ['nuovo-2']), 'nuovo-3');
  assert.equal(slugify(''), 'nuovo-2');
  assert.equal(slugify('Nuova via'), 'nuova-via');
});
