// Documento del metodo delle condizioni della roccia (PDF): c'è o non c'è, peso, pagine, collegamenti.
// Uguale nella guida e nel modello: il modello non ha il documento e non mostra collegamenti.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { METHOD_DOC_FILE, methodDoc, pdfPageCount, sizeLabel, docCardHtml, docLinkHtml } from '../../src/lib/method-doc.js';

const fakePdf = pages => Buffer.from(`%PDF-1.7\n1 0 obj << /Type /Pages /Count ${pages} >> endobj\n` + Array.from({ length: pages }, (_, i) => `${i + 2} 0 obj << /Type /Page /Parent 1 0 R >> endobj\n`).join('') + '%%EOF\n', 'latin1');

test('pagine: si contano gli oggetti /Type /Page, non /Pages', () => {
  assert.equal(pdfPageCount(fakePdf(3)), 3);
  assert.equal(pdfPageCount(Buffer.from('<< /Type/Page >> << /Type /Page>>')), 2);
  // pagine non leggibili (PDF compresso): nessun numero, invece di uno sbagliato
  assert.equal(pdfPageCount(Buffer.from('%PDF-1.7 /ObjStm')), null);
});

test('peso del file: megabyte con la virgola, sotto il mega in kB', () => {
  assert.equal(sizeLabel(2310879), '2,3 MB');
  assert.equal(sizeLabel(1000000), '1,0 MB');
  assert.equal(sizeLabel(850400), '850 kB');
  assert.equal(sizeLabel(12), '1 kB');
});

test('il documento c\'è solo se il file è in public/docs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guida-doc-'));
  try {
    assert.equal(methodDoc(join(dir, 'senza')), null);
    const pub = join(dir, 'con');
    mkdirSync(join(pub, 'docs'), { recursive: true });
    writeFileSync(join(pub, METHOD_DOC_FILE), Buffer.concat([fakePdf(4), Buffer.alloc(1_200_000)]));
    const doc = methodDoc(pub);
    assert.deepEqual(doc, { path: 'docs/metodologia-condizioni-roccia.pdf', size: '1,2 MB', pages: 4, meta: 'PDF · 4 pagine · 1,2 MB' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('la guida: collegamenti solo se il documento è stato messo nel sito', () => {
  const pub = new URL('../../public/', import.meta.url).pathname;
  const doc = methodDoc(pub);
  assert.equal(!!doc, existsSync(join(pub, METHOD_DOC_FILE)));
  if (doc) assert.match(doc.meta, /^PDF · \d+ pagine · \d+,\d MB$/);
});

test('riquadro e link corto: si aprono a parte e portano il peso del file', () => {
  const doc = { path: METHOD_DOC_FILE, size: '2,3 MB', pages: 35, meta: 'PDF · 35 pagine · 2,3 MB' };
  const card = docCardHtml(doc, '/guida/docs/metodologia-condizioni-roccia.pdf', { attrs: 'data-where-sheet-doc hidden' });
  assert.match(card, /^<a href="\/guida\/docs\/metodologia-condizioni-roccia\.pdf" target="_blank" rel="noopener" class="doc-link" data-doc-link data-where-sheet-doc hidden>/);
  assert.match(card, /<strong>Il metodo spiegato per intero<span class="sr-only"> \(si apre a parte\)<\/span><\/strong><span>PDF · 35 pagine · 2,3 MB<\/span>/);
  const link = docLinkHtml(doc, '/guida/docs/metodologia-condizioni-roccia.pdf');
  assert.match(link, /class="rock-doc" data-doc-link>Il metodo per intero \(PDF, 2,3 MB\)/);
  assert.doesNotMatch(link, /undefined/);
});
