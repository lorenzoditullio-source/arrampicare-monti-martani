// Ricerca nell'elenco delle vie: il confronto non tiene conto di maiuscole, accenti,
// apostrofi e punteggiatura. L'apostrofo dritto (tastiera Android o del computer) e quello
// curvo (iPhone) valgono uguale: «sant'erasmo», «Sant’Erasmo», «sant erasmo» e «santerasmo»
// trovano la stessa scheda, «zazza» trova «Zazzà».

/** Testo semplificato: minuscole senza accenti, parole separate da un solo spazio
 *  (resta il «+» dei gradi, così «6b+» non trova le vie di 6b) */
export function searchNormalize(text) {
  return String(text ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim();
}

/** Testo di ricerca di una scheda: tutte le parti (anche elenchi) semplificate e unite */
export function searchText(...parts) {
  return searchNormalize(parts.flat(Infinity).filter(Boolean).join(' '));
}

const compact = s => s.replace(/ /g, '');

/** La scheda (testo già semplificato con searchText) contiene quello che si cerca?
 *  Si confronta anche senza spazi: «santerasmo» trova «Sant’Erasmo». */
export function searchMatches(text, query) {
  const q = searchNormalize(query);
  if (!q) return true;
  const t = String(text ?? '');
  return t.includes(q) || compact(t).includes(compact(q));
}

/** Ordine dei risultati di una ricerca: 0 = quello che si cerca è nel nome della scheda,
 *  1 = nel settore, 2 = altrove (vie della falesia, apritori, descrizione…).
 *  name e sector: testi già semplificati con searchText. Senza ricerca: tutte 0. */
export function searchRank({ name = '', sector = '' } = {}, query) {
  const q = searchNormalize(query);
  if (!q) return 0;
  const hit = t => t.includes(q) || compact(t).includes(compact(q));
  return hit(String(name)) ? 0 : hit(String(sector)) ? 1 : 2;
}
