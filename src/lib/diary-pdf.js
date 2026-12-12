// PDF del Diario di «Le mie salite»: per ogni giornata le vie salite, con grado, ruolo in
// cordata e compagni; in fondo le vie senza data. Su A4, pronto da stampare o da allegare
// a un curriculum (corsi e scuole di alpinismo). Si crea nel browser, senza rete.
import { PdfDocument, A4, textWidth, wrapText, fitText } from './pdf.js';
import { buildDiary, numericDay, weekday, fullDay, localDay, ROLES } from './ascents.js';
import { FRENCH_GRADES } from './grades.js';
import { STORE } from './store.js';

/** Nome del file, es. diario-salite-martani-2026-12-12.pdf */
export const diaryPdfName = (date = new Date()) => `diario-salite-${STORE}-${localDay(date)}.pdf`;

const INK = '#1c1917';
const TEXT = '#44403c';
const MUTED = '#57534e';
const FAINT = '#78716c';
const RULE = '#d6d3d1';
const LIGHT = '#e7e5e4';

const MARGIN = 40;
const WIDTH = A4.width - 2 * MARGIN;
const LOGO_BIG = 64;   // circa 2,3 cm
const LOGO_SMALL = 22;
const BOTTOM = A4.height - 52; // sotto: il piè di pagina
const GAP = 8;
const COLUMNS = [
  { key: 'date', label: 'DATA', width: 62 },
  { key: 'climb', label: 'VIA', width: 170 },
  { key: 'grade', label: 'GRADO', width: 54 },
  { key: 'role', label: 'RUOLO', width: 76 },
  { key: 'partners', label: 'COMPAGNI' },
];
{
  let x = MARGIN;
  const fixed = COLUMNS.reduce((s, c) => s + (c.width || 0), 0) + GAP * (COLUMNS.length - 1);
  for (const c of COLUMNS) {
    c.x = x;
    c.width ??= WIDTH - fixed;
    x += c.width + GAP;
  }
}
const col = key => COLUMNS.find(c => c.key === key);

// Righe di testo: corpo 10 per i dati, 8,5 per i dettagli
const MAIN = { size: 10, lead: 12.5 };
const SMALL = { size: 8.5, lead: 10.5 };
const PAD = 5;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Numero e unità sulla stessa riga: «135 m», «5 tiri»
const together = s => String(s).replace(/(\d) (?=\S)/g, '$1\u00a0');
const roleLabel = key => ROLES.find(r => r.key === key)?.label || '';

/** Dettagli sotto il nome: «Falesia della Rocca · 15 m», «Penne di Sant’Andrea · via lunga · 5 tiri · 135 m» */
export function climbDetails(climb) {
  const parts = [climb.place];
  if (climb.kind === 'via') {
    parts.push('via lunga');
    if (climb.pitches) parts.push(together(plural(climb.pitches, 'tiro', 'tiri')));
  }
  if (climb.length) parts.push(together(climb.length));
  return parts.filter(Boolean).join(' · ');
}

/** Riga di sintesi: «5 vie salite · 3 da primo · 2 giornate · grado più alto 6a+» */
export function diarySummary(climbs, completed, ascents) {
  const diary = buildDiary(climbs, completed, ascents);
  const done = new Set(completed);
  const doneClimbs = climbs.filter(c => done.has(c.id));
  const lead = doneClimbs.filter(c => ascents[c.id]?.role === 'primo').length;
  const best = doneClimbs.reduce((m, c) => (typeof c.index === 'number' && c.index > m ? c.index : m), -1);
  return [
    plural(diary.count, 'via salita', 'vie salite'),
    lead ? `${lead} da primo` : '',
    diary.days.length ? plural(diary.days.length, 'giornata', 'giornate') : '',
    best >= 0 ? `grado più alto ${FRENCH_GRADES[best]}` : '',
  ].filter(Boolean).join(' · ');
}

/**
 * Il PDF del diario, come byte.
 * climbs: le vie della guida (come in «Le mie salite»: id, name, grade, gradeObbl, kind,
 * place, placeKey, pitches, length, index); completed e ascents: i dati del telefono.
 * logo (facoltativo): il logo della guida in JPEG, { width, height, jpeg }; senza logo il PDF
 * ha solo il nome della guida in cima.
 */
export function diaryPdf({ title = 'Guida di arrampicata', climbs, completed, ascents, now = new Date(), accent = '#c2410c', logo = null }) {
  const diary = buildDiary(climbs, completed, ascents);
  const doc = new PdfDocument();
  let y = 0;
  let columnsOnPage = false;

  // In cima: nome della guida e data; con il logo, grande nella prima pagina e piccolo nelle altre.
  // Restituisce dove comincia il testo accanto al logo
  const pageHeader = ({ first = false } = {}) => {
    doc.addPage();
    let x = MARGIN;
    let baseline = 44;
    if (logo && first) {
      doc.image(logo, MARGIN, 34, LOGO_BIG, LOGO_BIG);
      x += LOGO_BIG + 14;
      baseline = 47;
    } else if (logo) {
      doc.image(logo, MARGIN, 30, LOGO_SMALL, LOGO_SMALL);
      x += LOGO_SMALL + 8;
    }
    doc.text(fitText(title, WIDTH - 160 - (x - MARGIN), 9, true), x, baseline, { size: 9, bold: true, color: accent });
    doc.text(`Creato il ${fullDay(localDay(now))}`, MARGIN, baseline, { size: 9, color: MUTED, align: 'right', width: WIDTH });
    y = 64;
    columnsOnPage = false;
    return x;
  };
  // Intestazione della tabella; «SENZA DATA» ha la sua riga, e i nomi delle colonne
  // solo se in quella pagina non ci sono già
  const tableHeader = (label = '') => {
    if (label) {
      y += 12;
      doc.text(label, MARGIN, y, { size: 8.5, bold: true, color: INK });
    }
    if (!label || !columnsOnPage) {
      y += label ? 14 : 12;
      COLUMNS.forEach(c => doc.text(c.label, c.x, y, { size: 8, bold: true, color: MUTED }));
      columnsOnPage = true;
    }
    y += 5;
    doc.line(MARGIN, y, MARGIN + WIDTH, y, { width: 1.2, color: INK });
    y += 2;
  };

  // Celle di una riga: righe di testo per ogni colonna
  const cells = ({ climb, ascent }, showDate) => {
    const lines = (text, key, style = MAIN, opts = {}) => wrapText(text, col(key).width, style.size, opts.bold)
      .map(t => ({ text: t, ...style, ...opts }));
    const none = { text: '—', ...MAIN, color: FAINT };
    let date = [];
    if (!ascent.date) date = [none];
    else if (showDate) date = [{ text: numericDay(ascent.date), ...MAIN, bold: true, color: INK }, { text: weekday(ascent.date), ...SMALL, color: MUTED }];
    return {
      date,
      climb: [...lines(climb.name, 'climb', MAIN, { color: INK }), ...lines(climbDetails(climb), 'climb', SMALL, { color: MUTED })],
      grade: [...lines(climb.grade || '—', 'grade', MAIN, { bold: true, color: INK }), ...(climb.gradeObbl ? lines(`${climb.gradeObbl} obbl.`, 'grade', SMALL, { color: MUTED }) : [])],
      role: ascent.role ? lines(roleLabel(ascent.role), 'role', MAIN, { color: INK }) : [none],
      partners: ascent.partners.length ? lines(ascent.partners.join(', '), 'partners', MAIN, { color: INK }) : [none],
    };
  };
  const heightOf = c => 2 * PAD + Math.max(...Object.values(c).map(ls => ls.reduce((s, l) => s + l.lead, 0)));
  const drawRow = c => {
    for (const column of COLUMNS) {
      let ly = y + PAD;
      for (const l of c[column.key]) {
        doc.text(l.text, column.x, ly + l.lead * 0.78, { size: l.size, bold: l.bold, color: l.color });
        ly += l.lead;
      }
    }
    y += heightOf(c);
  };

  const textX = pageHeader({ first: true });
  const summary = diarySummary(climbs, completed, ascents);
  if (logo) {
    // Accanto al logo: nome della guida, titolo e riepilogo
    doc.text('Diario delle salite', textX, 77, { size: 24, bold: true, color: INK });
    doc.text(fitText(summary, WIDTH - (textX - MARGIN), 11), textX, 95, { size: 11, color: TEXT });
    y = 110;
  } else {
    doc.text('Diario delle salite', MARGIN, y + 20, { size: 24, bold: true, color: INK });
    y += 40;
    doc.text(summary, MARGIN, y, { size: 11, color: TEXT });
    y += 14;
  }
  if (!diary.count) {
    doc.text('Nessuna via salita, per ora.', MARGIN, y + 24, { size: 11, color: MUTED });
  } else if (diary.days.length) {
    tableHeader();
  }

  for (const day of diary.days) {
    const items = day.groups.flatMap(g => g.items);
    items.forEach((item, i) => {
      let c = cells(item, i === 0);
      if (y + heightOf(c) > BOTTOM) {
        pageHeader();
        tableHeader();
        // La giornata continua sulla pagina nuova: si ripete la data
        c = cells(item, true);
      }
      drawRow(c);
    });
    y += 1;
    doc.line(MARGIN, y, MARGIN + WIDTH, y, { width: 0.6, color: RULE });
    y += 2;
  }

  if (diary.undated.length) {
    const first = cells(diary.undated[0], false);
    if (y + 40 + (columnsOnPage ? 0 : 14) + heightOf(first) > BOTTOM) pageHeader(); else y += 14;
    tableHeader('SENZA DATA');
    for (const item of diary.undated) {
      const c = cells(item, false);
      if (y + heightOf(c) > BOTTOM) {
        pageHeader();
        tableHeader('SENZA DATA');
      }
      drawRow(c);
      y += 1;
      doc.line(MARGIN, y, MARGIN + WIDTH, y, { width: 0.6, color: LIGHT });
      y += 2;
    }
  }

  // Piè di pagina, ora che si sa quante pagine ci sono
  const total = doc.pages.length;
  doc.pages.forEach((page, i) => {
    doc.page = page;
    const pageText = `Pagina ${i + 1} di ${total}`;
    const footY = A4.height - 28;
    doc.line(MARGIN, footY - 12, MARGIN + WIDTH, footY - 12, { width: 0.5, color: LIGHT });
    doc.text(fitText(`Diario personale creato con la guida «${title}»`, WIDTH - textWidth(pageText, 8) - 24, 8), MARGIN, footY, { size: 8, color: MUTED });
    doc.text(pageText, MARGIN, footY, { size: 8, color: MUTED, align: 'right', width: WIDTH });
  });

  return doc.toBytes({ title: `Diario delle salite — ${title}`, creator: title, date: now });
}
