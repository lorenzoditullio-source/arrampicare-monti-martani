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
