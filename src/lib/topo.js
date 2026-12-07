// Foto del settore con le vie disegnate e numerate (topo), come nelle guide di carta.
// Ogni via della falesia può avere `topo`: i punti della sua linea sulla foto del suo
// settore, dal piede alla catena, in millesimi della larghezza e dell'altezza della foto
// (0–1000): così la linea resta al suo posto con qualunque dimensione della foto.
// Lo stesso disegno (SVG) è usato dal sito, dalla scheda da stampare e dall'editor.
import { smoothPath } from './sketch.js';
import { cragRouteBand } from './crag.js';

export const TOPO_MAX = 1000;

/** Punti validi di una linea (almeno due), arrotondati e dentro la foto */
export function cleanTopo(points) {
  if (!Array.isArray(points)) return [];
  const clamp = v => Math.min(TOPO_MAX, Math.max(0, Math.round(Number(v))));
  const out = points.filter(p => Array.isArray(p) && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1]))).map(p => [clamp(p[0]), clamp(p[1])]);
  return out.length >= 2 ? out : [];
}

/** Altezza del disegno per una foto di proporzioni w/h (la larghezza è sempre 1000) */
export const topoHeight = aspect => Math.round(TOPO_MAX / (aspect > 0 ? aspect : 4 / 3));

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Vie di un settore da disegnare: numero, colore della fascia di grado e punti.
 * @param {{routes: {route, index, num}[]}} sector settore di cragSectorList
 */
export function topoLines(sector) {
  return (sector?.routes || [])
    .map(({ route, index, num }) => ({ index, num, name: route.name, grade: route.grade, color: cragRouteBand(route.grade)?.color || '#78716c', points: cleanTopo(route.topo) }))
    .filter(l => l.points.length);
}

/**
 * SVG delle vie sopra la foto (la foto è sotto, a parte). Linee con bordo scuro,
 * numero nel cerchio al piede, pallino bianco alla catena.
 * @param {{aspect:number, lines: ReturnType<typeof topoLines>, ids?: string[], label?: string}} o
 *   ids: identificativi delle spunte per indice di cragRoutes (per colorare le vie salite)
 */
export function renderTopoSvg({ aspect, lines, ids = [], label = '' }) {
  const H = topoHeight(aspect);
  const sy = H / TOPO_MAX;
  const R = 22;
  const parts = lines.map(l => {
    const pts = l.points.map(([x, y]) => [x, y * sy]);
    const d = smoothPath(pts);
    const [bx, by] = pts[0];
    const [ex, ey] = pts[pts.length - 1];
    // Il numero sta sotto il piede, se c'è spazio; altrimenti sopra
    const ny = by + R + 6 <= H - R ? by + R + 6 : Math.max(R, by - R - 6);
    const id = ids[l.index] ? ` data-climb-id="${esc(ids[l.index])}"` : '';
    return `<g class="topo-route" data-topo-route="${l.index}"${id} role="button" tabindex="0" aria-label="${esc(`${l.num}. ${l.name} ${l.grade}`)}">`
      + `<path class="topo-hit" d="${d}" fill="none" stroke="transparent" stroke-width="34" stroke-linecap="round"/>`
      + `<path class="topo-edge" d="${d}" fill="none" stroke="#1c1917" stroke-opacity=".7" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path class="topo-line" d="${d}" fill="none" stroke="${l.color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<circle class="topo-end" cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="7" fill="#fff" stroke="#1c1917" stroke-width="3"/>`
      + `<line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="#1c1917" stroke-width="3" stroke-opacity=".7"/>`
      + `<circle class="topo-num" cx="${bx.toFixed(1)}" cy="${ny.toFixed(1)}" r="${R}" fill="${l.color}" stroke="#1c1917" stroke-width="3.5"/>`
      + `<text class="topo-num-text" x="${bx.toFixed(1)}" y="${(ny + 8.5).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="25" font-weight="800" fill="#1c1917">${l.num}</text>`
      + `</g>`;
  });
  return `<svg class="topo-svg" viewBox="0 0 ${TOPO_MAX} ${H}" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg"${label ? ` role="group" aria-label="${esc(label)}"` : ' aria-hidden="true"'}>${parts.join('')}</svg>`;
}
