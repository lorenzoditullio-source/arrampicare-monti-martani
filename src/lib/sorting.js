// Ordinamento dell'elenco vie: minuti di avvicinamento scritti a mano, distanza in linea
// d'aria e scelte di ordinamento. Usato da src/scripts/routes-list.js e dai test.

/** Minuti dal testo dell'avvicinamento: «20 min», «20», «1 h», «1h 15'», «1:15», «15-20 min» → il primo valore */
export function parseMinutes(text) {
  const t = String(text ?? '').toLowerCase().trim();
  if (!t) return null;
  let m = t.match(/(\d+)\s*[:.]\s*(\d{2})\s*(h|ore?)?/);
  if (m && (m[3] || t.includes(':'))) return Number(m[1]) * 60 + Number(m[2]);
  m = t.match(/(\d+(?:[.,]\d+)?)\s*(h|ore?|ora)\b\s*(?:e\s*)?(\d+)?/);
  if (m) return Math.round(Number(m[1].replace(',', '.')) * 60) + (m[3] ? Number(m[3]) : 0);
  m = t.match(/(\d+)/);
  return m ? Number(m[1]) : null;
}

/** Distanza in km in linea d'aria */
export function distanceKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** «800 m», «3,2 km», «24 km» */
export function distanceText(km) {
  if (km < 1) return `${Math.round(km * 10) * 100} m`;
  return km < 10 ? `${km.toFixed(1).replace('.', ',')} km` : `${Math.round(km)} km`;
}

export const SORTS = [
  ['guida', 'Ordine della guida'],
  ['vicino', 'Più vicine a me'],
  ['sole', 'Al sole adesso'],
  ['avvicinamento', 'Avvicinamento più breve'],
  ['grado', 'Grado, dal più facile'],
  ['bellezza', 'Bellezza'],
  ['nome', 'Nome'],
];

/**
 * Ordina gli elementi con una chiave numerica (o testo per «nome»): chi non ha il dato va
 * in fondo, a pari merito resta l'ordine della guida. key(item) → numero, testo o null.
 */
export function sortBy(items, key, { desc = false } = {}) {
  return items
    .map((item, i) => ({ item, i, k: key(item) }))
    .sort((a, b) => {
      const na = a.k === null || a.k === undefined || Number.isNaN(a.k);
      const nb = b.k === null || b.k === undefined || Number.isNaN(b.k);
      if (na !== nb) return na ? 1 : -1;
      if (!na && a.k !== b.k) {
        const c = typeof a.k === 'string' ? a.k.localeCompare(b.k, 'it') : a.k - b.k;
        return desc ? -c : c;
      }
      return a.i - b.i;
    })
    .map(x => x.item);
}
