// Tutte le vie che si possono spuntare come salite: le vie lunghe e le singole
// vie delle falesie. Usato dal sito (spunte, contatore, "Le mie salite").
import { gradeSpan, bandOf, cragRouteIndex, cragRouteBand } from './crag.js';

/** Parte di identificativo leggibile dal nome di una via ("L'anello di Sandokan" → "l-anello-di-sandokan") */
export function slugName(name) {
  return String(name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'via';
}

/**
 * Identificativi delle vie di una falesia: "falesia-id/nome-via".
 * Se due vie hanno lo stesso nome si aggiunge -2, -3…
 * Le spunte restano valide finché il nome della via non cambia.
 */
export function cragClimbIds(routeId, cragRoutes = []) {
  const used = new Map();
  return cragRoutes.map(cr => {
    const base = `${routeId}/${slugName(cr.name)}`;
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  });
}

/** Luogo di una via lunga, breve: «Monte Eolo — Penne di Sant’Andrea» → «Penne di Sant’Andrea» */
export function shortPlace(label) {
  return String(label || '').split('—').pop().trim()
    .replace(/^\s*\d+(?:\.\d+)*(?:\s*(?:&|e|-|–)\s*\d+(?:\.\d+)*)*\.?\s+/, '');
}

/** Lunghezza di una via di falesia: «15m» → «15 m», «-» → '' */
export function metersText(meters) {
  const s = String(meters || '').trim();
  if (!s || /^[-–—]$/.test(s)) return '';
  return s.replace(/^(\d+(?:[.,]\d+)?)\s*m$/i, '$1 m');
}

/**
 * @param {{id: string, data: any}[]} routes schede della guida (già ordinate)
 * @returns {{id, kind: 'via'|'falesia', routeId, routeName, name, grade, index, band, pitches,
 *   place, placeKey, length, gradeObbl}[]} place: falesia o zona; placeKey: per raggruppare
 */
export function listClimbs(routes) {
  const out = [];
  for (const r of routes) {
    const d = r.data;
    if (d.type === 'multipitch') {
      const span = gradeSpan(d.gradeMax);
      const place = shortPlace(d.sectorLabel);
      out.push({ id: r.id, kind: 'via', routeId: r.id, routeName: d.name, name: d.name, grade: d.gradeMax,
        index: span ? span[1] : null, band: span ? bandOf(span[1]) : null, pitches: (d.pitches || []).length,
        place, placeKey: `luogo:${place}`, length: d.length || '', gradeObbl: d.gradeObbl || '' });
    } else {
      const ids = cragClimbIds(r.id, d.cragRoutes);
      (d.cragRoutes || []).forEach((cr, i) => {
        const index = cragRouteIndex(cr.grade);
        out.push({ id: ids[i], kind: 'falesia', routeId: r.id, routeName: d.name, name: cr.name, grade: cr.grade,
          index, band: cragRouteBand(cr.grade), pitches: 1,
          place: d.name, placeKey: r.id, length: metersText(cr.meters), gradeObbl: '' });
      });
    }
  }
  return out;
}
