// =====================================================================
// Documento del metodo delle condizioni della roccia (PDF in public/docs/).
//
// Il collegamento al documento compare solo se la guida ha il file: si
// controlla durante la build, senza nessuna impostazione da cambiare.
// Peso e pagine si leggono dal file, così il testo resta giusto quando il
// documento cambia.
// Si usa solo durante la build (pagine .astro): legge i file dal disco.
// =====================================================================
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Dove sta il documento, dentro public/ (e quindi nel sito) */
export const METHOD_DOC_FILE = 'docs/metodologia-condizioni-roccia.pdf';

/** Numero di pagine di un PDF (gli oggetti /Type /Page); null se non si riesce a contarle */
export function pdfPageCount(bytes) {
  const n = (Buffer.from(bytes).toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g) || []).length;
  return n > 0 ? n : null;
}

/** Peso del file come lo legge chi usa i dati del telefono: «2,3 MB», «850 kB» */
export function sizeLabel(bytes) {
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} kB`;
}

const cache = new Map();
/**
 * Il documento della guida, o null se non c'è.
 * { path, size: '2,3 MB', pages: 35, meta: 'PDF · 35 pagine · 2,3 MB' }
 */
export function methodDoc(publicDir = join(process.cwd(), 'public')) {
  if (cache.has(publicDir)) return cache.get(publicDir);
  const file = join(publicDir, METHOD_DOC_FILE);
  let doc = null;
  if (existsSync(file)) {
    const bytes = readFileSync(file);
    const pages = pdfPageCount(bytes);
    const size = sizeLabel(bytes.length);
    doc = { path: METHOD_DOC_FILE, size, pages, meta: ['PDF', pages && `${pages} pagine`, size].filter(Boolean).join(' · ') };
  }
  cache.set(publicDir, doc);
  return doc;
}

const ICON_DOC = '<svg class="doc-ic" width="30" height="36" viewBox="0 0 30 36" fill="none" aria-hidden="true"><path d="M5 2h13l8 8v22a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M18 2v8h8" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><text x="14.5" y="27" text-anchor="middle" font-size="8.5" font-weight="800" fill="currentColor">PDF</text></svg>';
// Freccia «si apre a parte»
const iconOut = size => `<svg class="doc-go" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7"/><path d="M8 7h9v9"/></svg>`;
const OUT_SR = '<span class="sr-only"> (si apre a parte)</span>';

/**
 * Riquadro del documento: icona, titolo, peso del file e freccia.
 * attrs: attributi in più (es. 'data-where-sheet-doc hidden').
 * Il tocco senza rete lo gestisce initDocLinks (scripts/app.js) grazie a data-doc-link.
 */
export function docCardHtml(doc, href, { title = 'Il metodo spiegato per intero', attrs = '' } = {}) {
  return `<a href="${href}" target="_blank" rel="noopener" class="doc-link" data-doc-link${attrs ? ' ' + attrs : ''}>${ICON_DOC}<span class="doc-tx"><strong>${title}${OUT_SR}</strong><span>${doc.meta}</span></span>${iconOut(18)}</a>`;
}

/** Link corto, dove lo spazio è poco (riquadro «Condizioni della roccia» delle schede) */
export function docLinkHtml(doc, href, { attrs = '' } = {}) {
  return `<a href="${href}" target="_blank" rel="noopener" class="rock-doc" data-doc-link${attrs ? ' ' + attrs : ''}>Il metodo per intero (PDF, ${doc.size})${OUT_SR}${iconOut(14)}</a>`;
}
