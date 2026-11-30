// Scala unica dei gradi per confrontare gradi francesi (6a+) e UIAA (V+).
// Restituisce un numero crescente con la difficoltà, oppure null se il grado non è leggibile.

export const FRENCH_GRADES = ['3', '4a', '4b', '4c', '5a', '5b', '5c', '6a', '6a+', '6b', '6b+', '6c', '6c+', '7a', '7a+', '7b', '7b+', '7c', '7c+', '8a', '8a+', '8b', '8b+', '8c', '8c+', '9a'];

// Corrispondenze approssimative UIAA → francese
const UIAA = {
  'I': '3', 'II': '3', 'III': '3', 'III+': '3', 'IV-': '4a', 'IV': '4a', 'IV+': '4b', 'V-': '4c', 'V': '5a', 'V+': '5b',
  'VI-': '5c', 'VI': '5c', 'VI+': '6a', 'VII-': '6a+', 'VII': '6b', 'VII+': '6b+', 'VIII-': '6c', 'VIII': '7a', 'VIII+': '7b',
  'IX-': '7b+', 'IX': '7c', 'IX+': '8a', 'X-': '8a+', 'X': '8b',
};

export function frenchEquivalent(grade) {
  const g = String(grade || '').trim();
  const fr = /^([3-9])([abc])?(\+)?/i.exec(g);
  if (fr) {
    const base = fr[1] + (fr[2] ? fr[2].toLowerCase() : (Number(fr[1]) >= 4 ? 'a' : ''));
    const withPlus = base + (fr[3] ? '+' : '');
    if (FRENCH_GRADES.includes(withPlus)) return withPlus;
    if (FRENCH_GRADES.includes(base)) return base;
    return null;
  }
  const roman = /^(X|IX|VIII|VII|VI|V|IV|III|II|I)([+-])?/.exec(g.toUpperCase());
  if (roman) return UIAA[roman[1] + (roman[2] || '')] || UIAA[roman[1]] || null;
  return null;
}

/** Indice nella scala (0 = 3, 1 = 4a, …) oppure null */
export function gradeIndex(grade) {
  const fr = frenchEquivalent(grade);
  return fr ? FRENCH_GRADES.indexOf(fr) : null;
}

/** Punti cardinali principali presenti nell'esposizione ("Sud-Ovest" → ['S', 'O']) */
export function exposureCardinals(exposure) {
  const tokens = String(exposure || '').split(/[^A-Za-zÀ-ú]+/).map(t => t.toLowerCase());
  const out = [];
  if (tokens.includes('nord')) out.push('N');
  if (tokens.includes('est')) out.push('E');
  if (tokens.includes('sud')) out.push('S');
  if (tokens.includes('ovest')) out.push('O');
  return out;
}
