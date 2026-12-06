// Statistiche dell'elenco vie di una falesia: grado minimo e massimo,
// numero di vie per grado e fasce di colore. Usato dal sito e dall'editor.
import { FRENCH_GRADES, gradeIndex } from './grades.js';

/** Indice usato per grafico e filtro di una via dell'elenco: numero, 'progetto' oppure null */
export function cragRouteIndex(grade) {
  if (isProject(grade)) return 'progetto';
  const span = gradeSpan(grade);
  return span ? span[1] : null;
}

// Fasce: verde fino al 5c, giallo 6a–6c+, blu 7a–7c+, rosso dall'8a e progetti
// (colori verificati anche per chi distingue male i colori, su fondo chiaro e scuro)
export const BANDS = [
  { key: 'facile', label: 'Facile fino al 5c', short: 'Facile', color: '#15803d', upTo: '5c' },
  { key: 'medio', label: 'Medio 6a–6c', short: 'Medio', color: '#ca8a04', upTo: '6c+' },
  { key: 'impegnativo', label: 'Impegnativo 7a–7c', short: 'Impegnativo', color: '#2563eb', upTo: '7c+' },
  { key: 'difficile', label: 'Difficile dall’8a e progetti', short: 'Difficile', color: '#dc2626', upTo: '9a' },
];
const HARDEST = BANDS[BANDS.length - 1];

/** Vero per le vie in progetto ("Progetto", "Prog.", "progetto 8b?") */
export const isProject = grade => /^\s*prog/i.test(String(grade || ''));

/** Fascia di un indice della scala (vedi gradeIndex) */
export function bandOf(index) {
  if (index === null || index === undefined) return null;
  return BANDS.find(b => index <= FRENCH_GRADES.indexOf(b.upTo)) || BANDS[BANDS.length - 1];
}

/**
 * Indici minimo e massimo di un grado; "6b+/6c" → [6b+, 6c].
 * Restituisce null se il grado non è leggibile (es. "Progetto").
 */
export function gradeSpan(grade) {
  const parts = String(grade || '').split('/').map(gradeIndex).filter(i => i !== null);
  if (!parts.length) return null;
  return [Math.min(...parts), Math.max(...parts)];
}

/**
 * @param {{name:string, grade:string, meters?:string, sectorTag?:string}[]} cragRoutes
 * @returns {null | {
 *   easiest, hardest, total, graded, mode,
 *   bars: {grade:string, index:number, count:number, band}[],
 *   bands: {key, label, color, count}[]
 * }}
 */
export function cragStats(cragRoutes = []) {
  const graded = cragRoutes
    .map(r => ({ ...r, span: gradeSpan(r.grade) }))
    .filter(r => r.span);
  if (!graded.length) return null;
  const projects = cragRoutes.filter(r => isProject(r.grade)).length;
  // Nel grafico un grado doppio conta nel più alto ("6b+/6c" → 6c), come per il grado massimo
  for (const r of graded) r.index = r.span[1];
  const lo = Math.min(...graded.map(r => r.span[0]));
  const hi = Math.max(...graded.map(r => r.span[1]));
  const easiest = graded.find(r => r.span[0] === lo);
  const hardest = graded.find(r => r.span[1] === hi);
  const counts = new Map();
  for (const r of graded) counts.set(r.index, (counts.get(r.index) || 0) + 1);
  const bars = [];
  for (let i = lo; i <= hi; i++) bars.push({ grade: FRENCH_GRADES[i], index: i, count: counts.get(i) || 0, band: bandOf(i) });
  const top = Math.max(...counts.values());
  const modes = bars.filter(b => b.count === top).map(b => b.grade);
  // I progetti hanno una barra rossa in fondo al grafico
  if (projects) bars.push({ grade: 'Prog.', index: 'progetto', label: 'Progetti', count: projects, band: HARDEST });
  return {
    easiest: { name: easiest.name, grade: easiest.grade, index: lo, band: bandOf(lo) },
    hardest: { name: hardest.name, grade: hardest.grade, index: hi, band: bandOf(hi) },
    total: cragRoutes.length,
    graded: graded.length,
    projects,
    mode: { grades: modes, count: top },
    bars,
    bands: BANDS.map(b => ({ ...b, count: graded.filter(r => bandOf(r.index).key === b.key).length + (b === HARDEST ? projects : 0) })),
  };
}

/** Testo del grado di una falesia, es. "5a – 8a+" */
export function rangeLabel(stats) {
  if (!stats) return '';
  return stats.easiest.grade === stats.hardest.grade ? stats.hardest.grade : `${stats.easiest.grade} – ${stats.hardest.grade}`;
}

/**
 * Grado da mostrare per una scheda (via o falesia) e indici per i filtri.
 * Falesia con elenco vie: dal più facile al più difficile. Altrimenti il grado massimo scritto.
 */
export function gradeInfo(d) {
  const stats = d.type === 'falesia' ? cragStats(d.cragRoutes) : null;
  if (stats) return { label: rangeLabel(stats), min: stats.easiest.index, max: stats.hardest.index, band: stats.hardest.band, stats };
  const span = gradeSpan(d.gradeMax);
  return { label: d.gradeMax || 'N.D.', min: span ? span[0] : null, max: span ? span[1] : null, band: span ? bandOf(span[1]) : null, stats: null };
}

/** Fascia di colore di una via dell'elenco (i progetti sono nel rosso) */
export function cragRouteBand(grade) {
  const i = cragRouteIndex(grade);
  return i === 'progetto' ? HARDEST : bandOf(i);
}

/**
 * Sviluppo di una falesia calcolato dall'elenco vie, es. "39 vie (6 settori)".
 * "Lo spigolo L1" e "Lo spigolo L2" sono una via di due tiri. Dal testo scritto
 * si tengono solo i settori ("(6 settori)"). Senza elenco resta il testo scritto.
 */
export function cragLength(cragRoutes = [], written = '') {
  const rows = cragRoutes.length;
  if (!rows) return written;
  const vie = new Set(cragRoutes.map(c => String(c.name).replace(/\s+L\d+$/i, '').trim().toLowerCase())).size;
  const parts = [];
  if (rows !== vie) parts.push(`${rows} tiri`);
  const settori = /(\d+\s+settori)/i.exec(written)?.[1];
  if (settori) parts.push(settori.toLowerCase());
  return `${vie} ${vie === 1 ? 'via' : 'vie'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

/** Classi del bollino del grado: verde fino al 6a+, giallo 6b–6c+, rosso dal 7a e progetti */
export function gradeBadgeClass(grade) {
  const ROSE = 'bg-rose-50 text-rose-700 border-rose-200';
  const AMBER = 'bg-amber-50 text-amber-800 border-amber-200';
  const EMERALD = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  const STONE = 'bg-stone-50 text-stone-700 border-stone-200';
  const g = (grade || '').toLowerCase();
  if (isProject(grade)) return ROSE;
  // Grado complessivo alpinistico (TD+, D, PD…): conta anche accanto al grado dei tiri
  // («VI+ (TD+)» è una via difficile). Accanto a un numero si leggono solo le sigle in
  // maiuscolo, per non confondere «ed» (congiunzione) con ED.
  const alpine = re => re.test(grade || '');
  const alpineRank = alpine(/\b(TD|ED)(?![a-z])/) ? 2 : alpine(/\b(AD|D)(?![a-z])/) ? 1 : alpine(/\b(PD|F)(?![a-z])/) ? 0 : -1;
  // Grado letto con la stessa scala di grafici e schizzi (francese o UIAA: VII ≈ 6b, IX- ≈ 7b+)
  const span = gradeSpan(grade);
  if (span) {
    const rank = span[1] >= FRENCH_GRADES.indexOf('7a') ? 2 : span[1] >= FRENCH_GRADES.indexOf('6b') ? 1 : 0;
    return [EMERALD, AMBER, ROSE][Math.max(rank, alpineRank)];
  }
  // Gradi alpinistici scritti da soli (anche in minuscolo) e gradi non leggibili (N.D.)
  if (/^\s*n\.?\s*d\.?\s*$/.test(g)) return STONE;
  if (/\b(td|ed)/.test(g)) return ROSE;
  if (/\b(d|ad)\b/.test(g)) return AMBER;
  if (/\b(f|pd)\b/.test(g)) return EMERALD;
  return STONE;
}
