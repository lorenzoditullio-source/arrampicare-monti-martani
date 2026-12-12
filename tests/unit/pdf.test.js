// PDF senza librerie (src/lib/pdf.js) e PDF del Diario di «Le mie salite» (src/lib/diary-pdf.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PdfDocument, toWinAnsi, textWidth, wrapText, fitText } from '../../src/lib/pdf.js';
import { diaryPdf, diaryPdfName, climbDetails, diarySummary } from '../../src/lib/diary-pdf.js';

const latin1 = bytes => Buffer.from(bytes).toString('latin1');
// Un testo come si trova nel file: codici WinAnsi, un byte per lettera
const inPdf = s => latin1(toWinAnsi(s));

// Testi scritti nelle pagine (… Tj), con le sequenze «\(» «\)» «\\» e «\350» risolte
function pdfTexts(bytes) {
  const texts = [];
  for (const [, raw] of latin1(bytes).matchAll(/\(((?:\\[\s\S]|[^\\)])*)\) Tj/g)) {
    let s = '';
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] !== '\\') { s += raw[i]; continue; }
      if (/[0-7]/.test(raw[i + 1])) { s += String.fromCharCode(parseInt(raw.slice(i + 1, i + 4), 8)); i += 3; } else { s += raw[i + 1]; i += 1; }
    }
    texts.push(s);
  }
  return texts;
}
const pageCount = bytes => Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(latin1(bytes))[1]);
const countOf = (list, s) => list.filter(t => t === inPdf(s)).length;

// Tabella degli oggetti (xref): ogni posizione porta all'inizio del suo oggetto
function checkXref(pdf) {
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(pdf)[1]);
  assert.ok(pdf.startsWith('xref\n', start));
  const [, size] = /^xref\n0 (\d+)\n/.exec(pdf.slice(start));
  const table = pdf.slice(start).split('\n').slice(2, 2 + Number(size));
  assert.equal(table[0], '0000000000 65535 f ');
  table.slice(1).forEach((row, i) => {
    assert.equal(row.length + 1, 20, 'ogni riga è lunga 20 byte');
    assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, Number(row.slice(0, 10))), `oggetto ${i + 1}`);
  });
  assert.match(pdf, new RegExp(`trailer\\n<< /Size ${size} /Root 1 0 R /Info \\d+ 0 R >>`));
}

test('pdf: lettere italiane, segni tipografici e lettere che WinAnsi non ha', () => {
  assert.deepEqual(toWinAnsi('àèéìòù'), [224, 232, 233, 236, 242, 249]);
  assert.deepEqual(toWinAnsi('€’—«»'), [128, 146, 151, 171, 187]);
  assert.deepEqual(toWinAnsi('Zoë'), [90, 111, 235]);
  assert.deepEqual(toWinAnsi('č ł'), [99, 32, 108], 'accento straniero tolto, ł → l');
  assert.deepEqual(toWinAnsi('ok 👍🏽!'), [111, 107, 32, 33], 'le emoji spariscono');
  assert.deepEqual(toWinAnsi('山'), [63], 'il resto diventa «?»');
  assert.deepEqual(toWinAnsi('5 m'), [53, 160, 109], 'lo spazio che non va a capo resta');
});

test('pdf: larghezze dei testi in Helvetica e Helvetica grassetto', () => {
  assert.equal(textWidth('Hello', 10), 22.78);
  assert.equal(textWidth('Hello', 10, true), 24.45);
  assert.ok(textWidth('ì', 10) > textWidth('i', 10), 'ì è più larga di i');
  assert.equal(textWidth(' ', 10), textWidth(' ', 10));
  assert.equal(textWidth('', 10), 0);
});

test('pdf: righe a capo agli spazi, numero e unità insieme, parole lunghe spezzate', () => {
  const text = 'Penne di Sant’Andrea · via lunga · 5 tiri · 135 m';
  for (const width of [60, 90, 120, 170]) {
    const lines = wrapText(text, width, 8.5);
    assert.ok(lines.every(l => textWidth(l, 8.5) <= width), `righe entro ${width} punti`);
    assert.equal(lines.join(' '), text);
    assert.ok(!lines.some(l => l === 'm' || l.startsWith('m ') || l === 'tiri' || l.startsWith('tiri ')), 'l’unità non resta da sola');
  }
  const word = 'Supercalifragilistichespiralidoso';
  const parts = wrapText(word, 40, 10);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(''), word);
  assert.ok(parts.every(l => textWidth(l, 10) <= 40));
  assert.deepEqual(wrapText('', 100, 10), []);
});

test('pdf: testo accorciato con «…» solo se non ci sta', () => {
  assert.equal(fitText('Monti Martani', 200, 9), 'Monti Martani');
  const short = fitText('Diario personale creato con la guida «Arrampicare nei Monti Martani»', 150, 8);
  assert.ok(short.endsWith('…'));
  assert.ok(textWidth(short, 8) <= 150);
});

test('pdf: file valido, con tabella degli oggetti giusta e testi protetti', () => {
  const doc = new PdfDocument();
  doc.addPage();
  doc.text('Prova (con parentesi) e \\ barra', 40, 50, { size: 12, bold: true, color: '#c2410c' });
  doc.text('Perché sì', 40, 70, { align: 'right', width: 200 });
  doc.line(40, 80, 240, 80, { width: 0.5, color: '#d6d3d1' });
  doc.addPage();
  doc.rect(40, 40, 100, 20, { color: '#1c1917' });
  const bytes = doc.toBytes({ title: 'Diario — Zoë', creator: 'Guida', date: new Date(2026, 11, 12, 18, 30) });
  const pdf = latin1(bytes);

  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.ok(pdf.endsWith('%%EOF\n'));
  assert.ok(bytes.every(b => b < 128), 'solo caratteri ASCII');
  assert.equal(pageCount(bytes), 2);
  assert.match(pdf, /\/BaseFont \/Helvetica \/Encoding \/WinAnsiEncoding/);
  assert.match(pdf, /\/BaseFont \/Helvetica-Bold \/Encoding \/WinAnsiEncoding/);

  checkXref(pdf);

  // Lunghezza dichiarata dei contenuti delle pagine
  for (const [, length, content] of pdf.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) {
    assert.equal(content.length, Number(length));
  }

  // Parentesi e barre protette, lettere accentate in ottale
  assert.ok(pdf.includes('(Prova \\(con parentesi\\) e \\\\ barra) Tj'));
  assert.ok(pdf.includes('(Perch\\351 s\\354) Tj'));
  assert.deepEqual(pdfTexts(bytes), ['Prova (con parentesi) e \\ barra', inPdf('Perché sì')]);
  // Allineato a destra: finisce a x + width
  const x = Number(/rg ([\d.]+) [\d.]+ Td \(Perch/.exec(pdf)[1]);
  assert.ok(Math.abs(x + textWidth('Perché sì', 10) - 240) < 0.01);
  // y misurata dall'alto: 50 punti dall'alto di un A4
  assert.ok(pdf.includes('40 791.89 Td (Prova'));
  assert.ok(pdf.includes('0.76 0.25 0.05 rg'), 'colore arancio');

  // Titolo del documento in UTF-16: accenti e lineette restano come sono
  const [, hex] = /\/Title <FEFF([0-9A-F]*)>/.exec(pdf);
  assert.equal(String.fromCharCode(...hex.match(/.{4}/g).map(h => parseInt(h, 16))), 'Diario — Zoë');
  assert.match(pdf, /\/CreationDate \(D:20261212183000[+-]\d\d'\d\d'\)/);
});

test('pdf: documento senza pagine ha comunque una pagina vuota', () => {
  const bytes = new PdfDocument().toBytes();
  assert.equal(pageCount(bytes), 1);
});

test('pdf: immagine JPEG (il logo) in esadecimale, una volta sola anche su più pagine', () => {
  const jpeg = Uint8Array.from({ length: 70 }, (_, i) => (i * 37) % 256);
  const img = { width: 3, height: 2, jpeg };
  const doc = new PdfDocument();
  doc.addPage();
  doc.image(img, 40, 30, 64, 32);
  doc.addPage();
  doc.image(img, 40, 30, 22, 11);
  doc.text('Testo', 40, 60);
  const bytes = doc.toBytes();
  const pdf = latin1(bytes);

  assert.ok(bytes.every(b => b < 128), 'anche con l’immagine il file è in ASCII');
  checkXref(pdf);
  assert.equal(pdf.match(/\/Subtype \/Image/g).length, 1, 'un solo oggetto immagine');
  const [, dict, data] = /<< \/Type \/XObject \/Subtype \/Image ([^>]*) >>\nstream\n([\s\S]*?)\nendstream/.exec(pdf);
  assert.match(dict, /^\/Width 3 \/Height 2 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \[\/ASCIIHexDecode \/DCTDecode\] \/Length \d+$/);
  assert.equal(Number(/\/Length (\d+)/.exec(dict)[1]), data.length);
  // Righe di 64 byte (128 cifre), in fondo il segno di fine «>»; i byte tornano uguali
  assert.deepEqual(data.split('\n').map(l => l.length), [128, 13]);
  assert.ok(data.endsWith('>'));
  assert.deepEqual([...Buffer.from(data.replace(/[\n>]/g, ''), 'hex')], [...jpeg]);
  // Le due pagine la usano, posizione e misura dall'alto della pagina
  assert.equal(pdf.match(/\/XObject << \/Im1 \d+ 0 R >>/g).length, 2);
  assert.ok(pdf.includes('q 64 0 0 32 40 779.89 cm /Im1 Do Q'));
  assert.ok(pdf.includes('q 22 0 0 11 40 800.89 cm /Im1 Do Q'));
  // Senza immagini le pagine non hanno la voce XObject
  const plain = new PdfDocument();
  plain.addPage();
  assert.ok(!latin1(plain.toBytes()).includes('/XObject'));
});

// --- Diario --------------------------------------------------------------------------------
const climbs = [
  { id: 'rocca/assalto', kind: 'falesia', name: 'Assalto alla rocca', grade: '5c', gradeObbl: '', place: 'Falesia della Rocca', placeKey: 'rocca', length: '15 m', index: 6 },
  { id: 'rocca/olio', kind: 'falesia', name: 'Olio bollente', grade: '6a+', gradeObbl: '', place: 'Falesia della Rocca', placeKey: 'rocca', length: '', index: 8 },
  { id: 'akuna', kind: 'via', name: 'Akuna Matata', grade: '6a+', gradeObbl: '5c', place: 'Penne di Sant’Andrea', placeKey: 'luogo:Penne di Sant’Andrea', pitches: 5, length: '135 m', index: 8 },
  { id: 'austeri', kind: 'via', name: 'Via Austeri', grade: 'V+', gradeObbl: '', place: 'Parete Austeri', placeKey: 'luogo:Parete Austeri', pitches: 4, length: '105 m', index: 5 },
  { id: 'rocca/cactus', kind: 'falesia', name: 'Cactus', grade: '7a', gradeObbl: '', place: 'Falesia della Rocca', placeKey: 'rocca', length: '', index: 13 },
];
const completed = ['rocca/assalto', 'rocca/olio', 'akuna', 'austeri'];
const ascents = {
  'rocca/assalto': { date: '2026-12-12', partners: ['Marco', 'Sara'], role: 'primo' },
  'rocca/olio': { date: '2026-12-12', partners: ['Marco', 'Sara'], role: 'secondo' },
  akuna: { date: '2026-11-29', partners: [], role: 'alternato' },
};
const now = new Date(2026, 11, 12, 18, 30);

test('diario pdf: nome del file, dettagli delle vie e riga di sintesi', () => {
  assert.equal(diaryPdfName(now), 'diario-salite-guida-2026-12-12.pdf');
  assert.equal(climbDetails(climbs[0]), 'Falesia della Rocca · 15 m');
  assert.equal(climbDetails(climbs[1]), 'Falesia della Rocca');
  assert.equal(climbDetails(climbs[2]), 'Penne di Sant’Andrea · via lunga · 5 tiri · 135 m');
  assert.equal(climbDetails({ ...climbs[3], pitches: 1, length: '' }), 'Parete Austeri · via lunga · 1 tiro');
  assert.equal(diarySummary(climbs, completed, ascents), '4 vie salite · 1 da primo · 2 giornate · grado più alto 6a+');
  // Come in «Le mie salite»: il grado più alto si scrive nella scala francese
  assert.equal(diarySummary(climbs, ['austeri'], {}), '1 via salita · grado più alto 5b');
  assert.equal(diarySummary([{ ...climbs[0], index: null }], ['rocca/assalto'], {}), '1 via salita');
  assert.equal(diarySummary(climbs, [], {}), '0 vie salite');
});

test('diario pdf: giornate, vie, ruolo, compagni e vie senza data', () => {
  const bytes = diaryPdf({ title: 'Guida di prova', climbs, completed, ascents, now });
  const texts = pdfTexts(bytes);
  const all = texts.join('\n');
  assert.equal(pageCount(bytes), 1);
  for (const s of ['Guida di prova', 'Creato il 12 dicembre 2026', 'Diario delle salite', '4 vie salite · 1 da primo · 2 giornate · grado più alto 6a+',
    'DATA', 'VIA', 'GRADO', 'RUOLO', 'COMPAGNI', 'sabato', 'domenica', 'Assalto alla rocca', 'Olio bollente', 'Akuna Matata', 'Via Austeri',
    'Da primo', 'Da secondo', 'Marco, Sara', '5c obbl.', 'SENZA DATA', 'Pagina 1 di 1', 'Diario personale creato con la guida «Guida di prova»']) {
    assert.ok(texts.includes(inPdf(s)), `nel PDF: ${s}`);
  }
  assert.ok(all.includes(inPdf('Falesia della Rocca · 15 m')));
  assert.ok(all.replace(/\n/g, ' ').includes('A comando alternato'));
  // La data si scrive alla prima via della giornata, non alle altre
  assert.equal(countOf(texts, '12/12/2026'), 1);
  assert.equal(countOf(texts, '29/11/2026'), 1);
  // La giornata più recente viene prima
  assert.ok(texts.indexOf('12/12/2026') < texts.indexOf('29/11/2026'));
  assert.ok(texts.indexOf('29/11/2026') < texts.indexOf('SENZA DATA'));
  // Le vie non salite non ci sono
  assert.ok(!texts.includes('Cactus'));
  // Titolo del documento
  assert.match(latin1(bytes), /\/Title <FEFF/);
});

// 80 vie salite nello stesso giorno: il diario occupa più pagine
const many = Array.from({ length: 80 }, (_, i) => ({
  id: `grande/v${i}`, kind: 'falesia', name: `Via numero ${i + 1}`, grade: '6a', gradeObbl: '', place: 'Falesia grande', placeKey: 'grande', length: '20 m', index: 7,
}));
const manyAscents = Object.fromEntries(many.map(c => [c.id, { date: '2026-12-12', partners: ['Giovanni Battista Rossi', 'Maria Grazia Bianchi'], role: 'primo' }]));

test('diario pdf: tante vie in un giorno vanno su più pagine, con la data ripetuta', () => {
  const bytes = diaryPdf({ title: 'Guida di prova', climbs: many, completed: many.map(c => c.id), ascents: manyAscents, now });
  const texts = pdfTexts(bytes);
  const pages = pageCount(bytes);
  assert.ok(pages >= 3, `pagine: ${pages}`);
  for (let p = 1; p <= pages; p++) assert.ok(texts.includes(`Pagina ${p} di ${pages}`));
  assert.equal(countOf(texts, 'COMPAGNI'), pages, 'intestazione della tabella in ogni pagina');
  assert.equal(countOf(texts, '12/12/2026'), pages, 'la giornata che continua ripete la data');
  assert.equal(countOf(texts, 'Diario delle salite'), 1);
  for (const c of many) assert.ok(texts.includes(c.name), c.name);
});

test('diario pdf: nessuna via salita, o solo vie senza data', () => {
  const empty = pdfTexts(diaryPdf({ climbs, completed: [], ascents: {}, now }));
  assert.ok(empty.includes('Nessuna via salita, per ora.'));
  assert.ok(!empty.includes('DATA'));
  assert.ok(empty.includes(inPdf('Diario personale creato con la guida «Guida di arrampicata»')));

  const undated = pdfTexts(diaryPdf({ title: 'Guida di prova', climbs, completed: ['austeri', 'rocca/olio'], ascents: {}, now }));
  assert.ok(undated.includes('SENZA DATA'));
  assert.ok(undated.includes('COMPAGNI'), 'anche senza giornate la tabella ha le colonne');
  assert.ok(undated.indexOf('SENZA DATA') < undated.indexOf('COMPAGNI'));
  assert.ok(undated.includes('Via Austeri') && undated.includes('Olio bollente'));
});

test('diario pdf: logo grande accanto al titolo nella prima pagina, piccolo nelle altre', () => {
  const logo = { width: 2, height: 2, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) };
  const bytes = diaryPdf({ title: 'Guida di prova', climbs: many, completed: many.map(c => c.id), ascents: manyAscents, now, logo });
  const pdf = latin1(bytes);
  const pages = pageCount(bytes);
  assert.ok(pages >= 3, `pagine: ${pages}`);
  checkXref(pdf);
  assert.equal(pdf.match(/\/Subtype \/Image/g).length, 1, 'il logo è nel file una volta sola');
  const contents = [...pdf.matchAll(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g)].map(m => m[1]);
  assert.equal(contents.length, pages);
  // Prima pagina: logo di 64 punti in alto a sinistra; accanto nome della guida, titolo e riepilogo
  assert.ok(contents[0].includes('q 64 0 0 64 40 743.89 cm /Im1 Do Q'));
  assert.match(contents[0], /118 794\.89 Td \(Guida di prova\) Tj/);
  assert.match(contents[0], /118 764\.89 Td \(Diario delle salite\) Tj/);
  assert.match(contents[0], /118 746\.89 Td \(80 vie salite/);
  // Altre pagine: logo di 22 punti accanto al nome della guida
  for (const c of contents.slice(1)) {
    assert.ok(c.includes('q 22 0 0 22 40 789.89 cm /Im1 Do Q'));
    assert.match(c, /70 797\.89 Td \(Guida di prova\) Tj/);
    assert.ok(!c.includes('q 64 0 0 64'));
  }
  const texts = pdfTexts(bytes);
  for (const c of many) assert.ok(texts.includes(c.name), c.name);

  // Senza logo: nessuna immagine, tutto al margine come prima
  const plain = latin1(diaryPdf({ title: 'Guida di prova', climbs, completed, ascents, now }));
  assert.ok(!plain.includes('/XObject'));
  assert.match(plain, /40 797\.89 Td \(Guida di prova\) Tj/);
  assert.match(plain, /40 757\.89 Td \(Diario delle salite\) Tj/);
});
