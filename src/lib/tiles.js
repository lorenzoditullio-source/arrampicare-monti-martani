// Riquadri (tasselli) della mappa dei sentieri da scaricare per l'uso offline.
// Si calcolano in fase di build per la zona della guida: Home e dintorni di
// parcheggi, attacchi e sentieri di avvicinamento. Solo OpenTopoMap (vista "Sentieri").

/** Riquadro che contiene un punto a un certo zoom (schema "slippy map" di OSM) */
export function tileOf(lat, lng, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

/** Tutti i riquadri [z, x, y] di un rettangolo {south, west, north, east} tra due zoom */
export function tilesForBox({ south, west, north, east }, zMin, zMax) {
  const out = [];
  for (let z = zMin; z <= zMax; z++) {
    const [x1, y1] = tileOf(north, west, z);
    const [x2, y2] = tileOf(south, east, z);
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) out.push([z, x, y]);
  }
  return out;
}

/**
 * Indirizzo del riquadro OpenTopoMap. Il sottodominio (a, b, c) va scelto come fa
 * Leaflet ({s} = "abc"[|x + y| % 3]), altrimenti la copia salvata non verrebbe trovata.
 */
export function topoTileUrl(z, x, y) {
  return `https://${'abc'[Math.abs(x + y) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png`;
}

const boxAround = (pts, margin) => ({
  south: Math.min(...pts.map(p => p[0])) - margin,
  north: Math.max(...pts.map(p => p[0])) + margin,
  west: Math.min(...pts.map(p => p[1])) - margin,
  east: Math.max(...pts.map(p => p[1])) + margin,
});

/**
 * Elenco dei riquadri da scaricare.
 * @param {{ mapPoints: [number, number][], approaches: [number, number][][] }} input
 *   mapPoints: i punti della mappa della Home; approaches: per ogni via i punti
 *   del suo avvicinamento (parcheggio, sentiero, attacco).
 */
export function offlineTileList({ mapPoints = [], approaches = [] }) {
  const seen = new Set();
  const out = [];
  const add = tiles => {
    for (const [z, x, y] of tiles) {
      const k = `${z}/${x}/${y}`;
      if (!seen.has(k)) { seen.add(k); out.push(topoTileUrl(z, x, y)); }
    }
  };
  // Home: panoramica della zona (≈ 1 km di margine), zoom 12–15
  if (mapPoints.length) add(tilesForBox(boxAround(mapPoints, 0.01), 12, 15));
  // Avvicinamenti: ≈ 300 m attorno a parcheggio, sentiero e attacco, zoom 15–17
  for (const pts of approaches) if (pts.length) add(tilesForBox(boxAround(pts, 0.003), 15, 17));
  return out;
}
