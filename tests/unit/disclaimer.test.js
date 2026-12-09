import { test } from 'node:test';
import assert from 'node:assert/strict';
import { disclaimerOf, inlineMarkup, DEFAULT_DISCLAIMER_SHORT } from '../../src/lib/disclaimer.js';

test('avvertenze: testi predefiniti se i campi sono vuoti', () => {
  const d = disclaimerOf({ disclaimerShort: '  ', disclaimer: '' });
  assert.equal(d.short, DEFAULT_DISCLAIMER_SHORT);
  assert.ok(d.paragraphs.length >= 3);
  assert.match(d.paragraphs.join(' '), /proprietari dei terreni/);
});

test('avvertenze: testi della guida divisi in paragrafi', () => {
  const d = disclaimerOf({ disclaimerShort: 'Riga mia', disclaimer: 'Uno\nsegue\n\n  \nDue' });
  assert.equal(d.short, 'Riga mia');
  assert.deepEqual(d.paragraphs, ['Uno\nsegue', 'Due']);
});

test('avvertenze: grassetto e corsivo, niente HTML', () => {
  assert.equal(inlineMarkup('**a** e *b* <i>x</i>'), '<strong>a</strong> e <em>b</em> &lt;i&gt;x&lt;/i&gt;');
});
