// Dati in più della scheda di una via (difficoltà complessiva, impegno, chiodatura,
// bellezza…): valori ammessi e piccole funzioni usate da sito, editor, filtri e test.

/** Difficoltà complessiva (scala alpina francese) */
export const OVERALL_GRADES = ['F', 'F+', 'PD-', 'PD', 'PD+', 'AD-', 'AD', 'AD+', 'D-', 'D', 'D+', 'TD-', 'TD', 'TD+', 'ED-', 'ED', 'ED+'];
/** Classi del filtro dell'elenco vie: la difficoltà senza + e − */
export const OVERALL_CLASSES = ['F', 'PD', 'AD', 'D', 'TD', 'ED'];
export const OVERALL_NAMES = { F: 'facile', PD: 'poco difficile', AD: 'abbastanza difficile', D: 'difficile', TD: 'molto difficile', ED: 'estremamente difficile' };
/** Impegno complessivo (lunghezza, isolamento, ritirata) */
export const COMMITMENT = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
/** Chiodatura con la scala delle guide: S per le vie a spit, R per quelle da proteggere */
export const BOLT_SCALES = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'R1', 'R2', 'R3', 'R4', 'R5'];
export const BEAUTY_MAX = 5;

/** Classe della difficoltà complessiva («TD+» → «TD»), '' se non c'è */
export const overallClass = g => (g ? String(g).replace(/[+-]$/, '') : '');

/** Stelle della bellezza da 1 a 5, 0 se non c'è */
export const beautyValue = v => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= BEAUTY_MAX ? Number(v) : 0);

/** «★★★★☆» (piene e vuote) */
export const starsText = v => '★'.repeat(beautyValue(v)) + '☆'.repeat(BEAUTY_MAX - beautyValue(v));

/** Data di verifica in italiano: «14 settembre 2026» */
export const checkedText = d => (d ? new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');

/**
 * Filtro dell'elenco vie. classes: classi scelte (vuoto = tutte); minStars: almeno tante
 * stelle (0 = nessun limite). overall e beauty sono quelli della scheda.
 */
export function matchesInfoFilter({ overall, beauty }, { classes = [], minStars = 0 } = {}) {
  if (classes.length && !classes.includes(overallClass(overall))) return false;
  if (minStars && beautyValue(beauty) < minStars) return false;
  return true;
}
