// Disegno SVG dello schizzo di una via: lo stesso codice per la guida (build) e per
// l'editor (anteprima e area di disegno), così quello che si vede nell'editor è
// esattamente quello che compare nella scheda.
import { smoothPath, smoothClosedPath, pitchSegments, midpoint, lineWidth, textScale, dotScale, markScale, stationLabel, MARK_TYPES, LINE_KINDS, LINE_KIND_KEYS, SKETCH_W, SKETCH_H, WALL_STYLES, WALL_ZONES, parsePts, wallShown, isNamedVariant } from './sketch.js';
import { gradeSpan, bandOf } from './crag.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n1 = v => Math.round(v * 10) / 10;

/** Colore di un tiro secondo la difficoltà (stesse fasce delle falesie) */
export function pitchColor(grade) {
  const span = gradeSpan(grade);
  return span ? bandOf(span[1]).color : '#a8a29e';
}

const dashFor = (w, dashed) => (dashed ? `${n1(w * 2)} ${n1(w * 1.2)}` : '');
const thinDash = { variante: w => `${n1(w * 0.5)} ${n1(w * 1.2)}`, discesa: w => `${n1(w * 1.8)} ${n1(w * 1.4)}`, fuga: w => `${n1(w * 1.1)} ${n1(w * 1.1)}` };

/**
 * Simbolo in SVG (forme, non caratteri: si vedono uguali su ogni telefono), con i disegni
 * della simbologia delle guide stampate. Bianco con bordo scuro: si legge su ogni foto.
 * s = scala (1 nello schizzo, più grande nella legenda); n = numero di chiodi («P8»).
 */
export function markSvg(type, x, y, s = 1, n) {
  const W = '#ffffff', K = '#1c1917';
  const g = inner => `<g transform="translate(${n1(x)} ${n1(y)}) scale(${s})" class="sketch-mark" data-mark="${esc(type)}">${inner}</g>`;
  const stroke = (d, w = 1.6) => `<path d="${d}" fill="none" stroke="${K}" stroke-width="${n1(w + 1.6)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${W}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  // Sigla (CL, CN, SP) scritta come nelle relazioni
  const code = t => `<text y="2.5" text-anchor="middle" font-size="7" font-weight="800" fill="${W}" stroke="${K}" stroke-width="2" paint-order="stroke" stroke-linejoin="round">${t}</text>`;
  switch (type) {
    // spit / chiodo resinato: croce con l'occhiello
    case 'fix': return g(stroke('M-2.4 -3 L2.4 3 M2.4 -3 L-2.4 3', 1.2) + `<circle cx="2.6" cy="-3.2" r="1.1" fill="${W}" stroke="${K}" stroke-width="0.8"/>`);
    // chiodo cementato o ad espansione: testa piena a cuneo
    case 'espansione': return g(`<path d="M-2.8 3 L-0.6 -0.6 L-1.6 -1.6 L2.8 -3.2 L1.4 1.2 L0.4 0.2 Z" fill="${W}" stroke="${K}" stroke-width="1" stroke-linejoin="round"/>`);
    // chiodo normale: la «P» del chiodo, con il numero accanto se sono più d'uno
    case 'chiodo': return g(stroke('M-1.8 4 V-3.6 H0.6 Q2.8 -3.6 2.8 -1.6 Q2.8 0.4 0.6 0.4 H-1.8', 1.2)
      + (n ? `<text x="4.4" y="2.6" font-size="7" font-weight="800" fill="${W}" stroke="${K}" stroke-width="2" paint-order="stroke" stroke-linejoin="round">${esc(n)}</text>` : ''));
    case 'staz': return g(`${stroke('M-2.6 0 Q0 3 2.6 0', 1)}<circle cx="-2.6" r="1.7" fill="${W}" stroke="${K}" stroke-width="1"/><circle cx="2.6" r="1.7" fill="${W}" stroke="${K}" stroke-width="1"/>`);
    case 'albsosta': return g(`<rect x="-0.7" y="0.5" width="1.4" height="3.2" fill="#78350f"/><circle cy="-1" r="3.2" fill="#4d7c0f" stroke="${W}" stroke-width="0.9"/><circle cx="3.6" cy="2.8" r="1.6" fill="none" stroke="${W}" stroke-width="1.1"/>`);
    case 'friend': return g(`<path d="M0 -3 L3 0 L0 3 L-3 0 Z" fill="${W}" stroke="${K}" stroke-width="1" stroke-linejoin="round"/>`);
    case 'clessidra': return g(code('CL'));
    case 'cuneo': return g(code('CN'));
    case 'spuntone': return g(code('SP'));
    // blocco incastrato: il masso tondo
    case 'blocco': return g(`<circle r="2.9" fill="none" stroke="${K}" stroke-width="2.8"/><circle r="2.9" fill="none" stroke="${W}" stroke-width="1.2"/>`);
    // fessura: la «S» attraversata da un tratto
    case 'fessura': return g(stroke('M2.6 -5 L-2.6 5', 0.7) + stroke('M1.6 -4.6 Q-2.6 -2.6 0 -0.2 Q2.6 2.2 -1.6 4.6', 1.2));
    // tetto: pettine (riga con i dentini)
    case 'tetto': return g(stroke('M-6 1.8 H6', 1.2) + stroke('M-5 1.8 V-1.6 M-3 1.8 V-1.6 M-1 1.8 V-1.6 M1 1.8 V-1.6 M3 1.8 V-1.6 M5 1.8 V-1.6', 0.7));
    // strapiombo: conca tratteggiata
    case 'strapiombo': return g(stroke('M-5.5 -2.2 Q0 7 5.5 -2.2', 1.2) + stroke('M-3.2 -1.8 V1.4 M-1.1 -1.8 V2.6 M1.1 -1.8 V2.6 M3.2 -1.8 V1.4', 0.7));
    // nicchia: cupola tratteggiata
    case 'nicchia': return g(stroke('M-5.5 2.8 Q0 -7 5.5 2.8', 1.2) + stroke('M-3.2 2.8 V-0.4 M-1.1 2.8 V-1.8 M1.1 2.8 V-1.8 M3.2 2.8 V-0.4', 0.7));
    // forcella: due sponde che si toccano
    case 'forcella': return g(stroke('M-4.2 -4.6 Q-0.4 0 -4.2 4.6 M4.2 -4.6 Q0.4 0 4.2 4.6', 1.2));
    // albero: abete a rami
    case 'albero': return g(stroke('M0 5 V-5 M0 -5 L-1.8 -2.6 M0 -5 L1.8 -2.6 M0 -2.6 L-2.8 0.2 M0 -2.6 L2.8 0.2 M0 -0.2 L-3.8 2.8 M0 -0.2 L3.8 2.8', 0.9));
    // mugo: ciuffo di rami bassi
    case 'mugo': return g(stroke('M-4.5 3 Q0 -0.6 5 -4 M-4.5 3 Q0.8 0.6 5.5 -1.6 M-4.5 3 Q1.4 2 5.5 1 M-4.5 3 Q1 3.2 5 3.6', 0.8));
    // erba: fila di «v»
    case 'erba': return g(stroke('M-6.2 -1.6 L-5.2 1.6 L-4.2 -1.6 M-2.6 -1.6 L-1.6 1.6 L-0.6 -1.6 M1 -1.6 L2 1.6 L3 -1.6 M4.6 -1.6 L5.6 1.6 L6.6 -1.6', 0.9));
    default: return '';
  }
}

// ---------------------------------------------------------------------------
// Linee lunghe: itinerario nascosto, via ferrata e forme della parete (canale, camino,
// diedro, colatoio, colata nera, cengia, placca) disegnate lungo il tratto
// ---------------------------------------------------------------------------

/** Punti ogni «step» unità lungo la spezzata, con la direzione in ogni punto */
function samplesAlong(points, step) {
  const out = [];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1], [bx, by] = points[i];
    const len = Math.hypot(bx - ax, by - ay);
    if (!len) continue;
    const tx = (bx - ax) / len, ty = (by - ay) / len;
    for (let d = carry; d <= len; d += step) out.push({ x: ax + tx * d, y: ay + ty * d, tx, ty });
    carry = (carry - len) % step;
    if (carry < 0) carry += step;
  }
  return out;
}

/** Spezzata spostata di «d» a lato (normale media in ogni vertice) */
function offsetLine(points, d) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] - ((b[1] - a[1]) / len) * d, p[1] + ((b[0] - a[0]) / len) * d];
  });
}

/** Direzione (unitaria) all'inizio e alla fine della spezzata */
function endDirs(points) {
  const dir = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  return [dir(points[1], points[0]), dir(points[points.length - 2], points[points.length - 1])];
}

const ptsPath = pts => `M${pts.map(p => `${n1(p[0])} ${n1(p[1])}`).join(' L')}`;

/**
 * SVG di una linea secondaria. W = spessore della via, M = misura dei simboli,
 * routeColor = colore della via (per l'itinerario nascosto).
 */
export function lineSvg(kind, points, { W = 2.6, M = 1, routeColor = '#f97316', attrs = '' } = {}) {
  const Wh = '#ffffff', K = '#1c1917';
  const pair = (d, w, core = Wh, halo = K, extra = '') => `<path d="${d}" fill="none" stroke="${halo}" stroke-width="${n1(w + 1.5)}" stroke-linecap="round" stroke-linejoin="round"${extra}/><path d="${d}" fill="none" stroke="${core}" stroke-width="${n1(w)}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  const wrap = inner => `<g data-line="${kind}"${attrs}>${inner}</g>`;
  if (points.length < 2) return '';
  const smooth = smoothPath(points);
  if (LINE_KINDS[kind] && thinDash[kind]) {
    const tw = Math.max(1.4, W * 0.75);
    return `<path d="${smooth}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="${n1(tw + 1.6)}" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path d="${smooth}" fill="none" stroke="${LINE_KINDS[kind].color}" stroke-width="${n1(tw)}" stroke-dasharray="${thinDash[kind](tw)}" stroke-linecap="round" stroke-linejoin="round" data-line="${kind}"${attrs}/>`;
  }
  switch (kind) {
    case 'nascosto': {
      // itinerario nascosto: puntini del colore della via
      const gap = n1(W * 2);
      return wrap(`<path d="${smooth}" fill="none" stroke="${K}" stroke-width="${n1(W + 1.6)}" stroke-linecap="round" stroke-dasharray="0 ${gap}"/><path d="${smooth}" fill="none" stroke="${routeColor}" stroke-width="${n1(W)}" stroke-linecap="round" stroke-dasharray="0 ${gap}"/>`);
    }
    case 'ferrata': {
      // via ferrata: cavo sottile con le crocette
      const c = 1.8 * M;
      const crosses = samplesAlong(points, 6 * M).slice(1).map(p => `M${n1(p.x - c)} ${n1(p.y)} H${n1(p.x + c)} M${n1(p.x)} ${n1(p.y - c)} V${n1(p.y + c)}`).join(' ');
      return wrap(pair(smooth, 0.8) + (crosses ? pair(crosses, 0.9) : ''));
    }
    case 'canale': return wrap(pair(smoothPath(offsetLine(points, -3.2 * M)), 1.1) + pair(smoothPath(offsetLine(points, 3.2 * M)), 1.1));
    case 'cengia': return wrap(pair(smoothPath(offsetLine(points, -1.1 * M)), 0.7) + pair(smoothPath(offsetLine(points, 1.1 * M)), 0.7));
    case 'camino': {
      // camino: due pareti parallele, svasate alle estremità
      const L = offsetLine(points, -2.6 * M), R = offsetLine(points, 2.6 * M);
      const [ds, de] = endDirs(points);
      const flare = (p, dir, side) => [p[0] + dir[0] * 2.4 * M - dir[1] * side * 2 * M, p[1] + dir[1] * 2.4 * M + dir[0] * side * 2 * M];
      const lPts = [flare(L[0], ds, -1), ...L, flare(L[L.length - 1], de, 1)];
      const rPts = [flare(R[0], ds, 1), ...R, flare(R[R.length - 1], de, -1)];
      return wrap(pair(smoothPath(lPts), 1.1) + pair(smoothPath(rPts), 1.1));
    }
    case 'diedro': {
      // diedro: libro aperto, a punta alle due estremità, con lo spigolo in mezzo
      const L = offsetLine(points, -3 * M), R = offsetLine(points, 3 * M);
      const [ds, de] = endDirs(points);
      const a = points[0], b = points[points.length - 1];
      const tipS = [a[0] + ds[0] * 3.4 * M, a[1] + ds[1] * 3.4 * M], tipE = [b[0] + de[0] * 3.4 * M, b[1] + de[1] * 3.4 * M];
      const outline = `M${n1(tipS[0])} ${n1(tipS[1])} ${smoothPath(L).replace(/^M/, 'L')} L${n1(tipE[0])} ${n1(tipE[1])} ${smoothPath(R.slice().reverse()).replace(/^M/, 'L')} Z`;
      return wrap(pair(outline, 1.1) + pair(smoothPath([tipS, ...points, tipE]), 0.7));
    }
    case 'colatoio': {
      // colatoio: solco con la lisca, le punte verso il basso (dove scende l'acqua)
      const down = points[points.length - 1][1] >= points[0][1] ? 1 : -1;
      const arms = samplesAlong(points, 5.5 * M).slice(1).map(p => {
        const tx = p.tx * down, ty = p.ty * down;
        const back = 2 * M, side = 2.4 * M;
        return `M${n1(p.x - tx * back - ty * side)} ${n1(p.y - ty * back + tx * side)} L${n1(p.x)} ${n1(p.y)} L${n1(p.x - tx * back + ty * side)} ${n1(p.y - ty * back - tx * side)}`;
      }).join(' ');
      return wrap(pair(smooth, 0.9) + (arms ? pair(arms, 0.7) : ''));
    }
    case 'colata': {
      // colata nera: righe ondulate scure, una accanto all'altra
      const waves = [-2.6, 0, 2.6].map(off => {
        const pts = samplesAlong(points, 0.8).map((p, i) => {
          const w = off * M + Math.sin(i * 0.8) * 0.9 * M;
          return [p.x - p.ty * w, p.y + p.tx * w];
        });
        return pts.length >= 2 ? ptsPath(pts) : '';
      }).filter(Boolean).join(' ');
      return wrap(pair(waves, 0.8, K, Wh));
    }
    case 'placca': {
      // placca: riquadro attorno al tratto disegnato
      const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const pad = 1;
      return wrap(pair(`M${n1(x0 - pad)} ${n1(y0 - pad)} H${n1(x1 + pad)} V${n1(y1 + pad)} H${n1(x0 - pad)} Z`, 1.1));
    }
    default: return '';
  }
}

/** Chiave del tiro chiave (dentro il bollino giallo) */
const keyIcon = (x, y) => `<g transform="translate(${n1(x)} ${n1(y)})"><circle cx="-1.2" cy="-1.6" r="1.6" fill="none" stroke="#1c1917" stroke-width="1"/><path d="M-0.1 -0.4 L1.9 3.4 M1 1.7 L2.4 1 M1.6 2.9 L2.9 2.3" fill="none" stroke="#1c1917" stroke-width="1" stroke-linecap="round"/></g>`;

/** Freccia della calata: esce dal pallino verso il basso, come nelle relazioni stampate */
const rappelArrow = (x, y) => {
  const d = `M${n1(x - 2.6)} ${n1(y + 5.4)} Q${n1(x - 5.4)} ${n1(y + 7.6)} ${n1(x - 5)} ${n1(y + 11)} M${n1(x - 7)} ${n1(y + 8.8)} L${n1(x - 5)} ${n1(y + 11)} L${n1(x - 3)} ${n1(y + 8.9)}`;
  return `<path d="${d}" fill="none" stroke="#1c1917" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" data-rappel=""/>`;
};

/** Testo con alone scuro, leggibile su qualsiasi foto */
function label(x, y, text, { anchor = 'start', size = 9, fill = '#fafaf9', weight = 700, halo = true } = {}) {
  return `<text x="${n1(x)}" y="${n1(y)}" text-anchor="${anchor}" font-size="${n1(size)}" font-weight="${weight}" fill="${fill}"${halo ? ` paint-order="stroke" stroke="#1c1917" stroke-width="${n1(size * 0.29)}" stroke-linejoin="round"` : ''}>${esc(text)}</text>`;
}

// ---------------------------------------------------------------------------
// Etichette (nomi delle soste e scritte dei tiri): ognuna sceglie il lato libero da
// pallini, simboli, passi chiave e altre scritte, e possibilmente dalle linee; oppure
// sta dove l'ha messa chi cura la guida (labelPos = lato, labelAt = spostata a mano).
// ---------------------------------------------------------------------------

/** Lati possibili, nell'ordine della griglia 3×3 dell'editor (il centro è «automatica») */
export const LABEL_DIRS = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];
const DIR_V = { e: [1, 0], w: [-1, 0], n: [0, -1], s: [0, 1], ne: [1, -1], se: [1, 1], nw: [-1, -1], sw: [-1, 1] };
// Larghezza stimata del testo (Inter grassetto: circa 0,58 del corpo per carattere)
const textWidth = (text, size) => [...String(text)].length * size * 0.58;
// Ingombro dei simboli (metà larghezza, metà altezza) a scala 1
const MARK_HALF = { tetto: [6.6, 2.6], fessura: [3, 5.4], staz: [4.6, 2.6], albsosta: [5.4, 4.8], albero: [4.4, 5.6], strapiombo: [6, 4.4], nicchia: [6, 4.4], forcella: [5, 5.4], mugo: [5.8, 4.6], erba: [7.2, 2.4], clessidra: [5, 3.6], cuneo: [5, 3.6], spuntone: [5, 3.6], fix: [3.6, 4.2] };
const markHalf = m => (m.type === 'chiodo' && m.n ? [4.4 + String(m.n).length * 4, 4.4] : MARK_HALF[m.type] || [3.3, 3.3]);

const ascent = size => size * 0.72;
const descent = size => size * 0.22;

/** Posizione del testo e riquadro occupato, con l'etichetta sul lato dir del punto */
function placeDir(px, py, dir, w, size, gapX, gapY) {
  const [dx, dy] = DIR_V[dir];
  const x0 = dx > 0 ? px + (dy ? gapX * 0.6 : gapX) : dx < 0 ? px - (dy ? gapX * 0.6 : gapX) - w : px - w / 2;
  const base = dy < 0 ? py - (dx ? gapY * 0.55 : gapY) - descent(size)
    : dy > 0 ? py + (dx ? gapY * 0.55 : gapY) + ascent(size)
      : py + size * 0.355;
  return {
    x: dx > 0 ? x0 : dx < 0 ? x0 + w : x0 + w / 2,
    y: base,
    anchor: dx > 0 ? 'start' : dx < 0 ? 'end' : 'middle',
    box: [x0, base - ascent(size), x0 + w, base + descent(size)],
  };
}

/** Etichetta spostata a mano: at = centro del testo rispetto al punto */
function placeAt(px, py, at, w, size) {
  const cx = px + at[0], cy = py + at[1];
  const base = cy + (ascent(size) - descent(size)) / 2;
  return { x: cx, y: base, anchor: 'middle', box: [cx - w / 2, base - ascent(size), cx + w / 2, base + descent(size)] };
}

const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const outside = b => (b[2] - b[0]) * (b[3] - b[1]) - overlap(b, [1, 1, SKETCH_W - 1, SKETCH_H - 1]);

/** Punti delle linee ogni ~3 unità: servono a evitare di scrivere sopra le linee */
function lineSamples(part) {
  const out = [];
  for (const pts of [part.route, ...part.lines.map(l => l.points)]) {
    for (let i = 1; i < (pts?.length || 0); i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3));
      for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
    }
  }
  return out;
}

/**
 * Dove vanno le etichette di una parte dello schizzo. Restituisce, per ogni sosta con nome e
 * per ogni scritta dei tiri, testo, posizione, allineamento e riquadro occupato (lo usa anche
 * l'editor per poterle selezionare e trascinare).
 */
export function layoutSketchLabels({ part, pitches = [], style, calataStart = 0, variantStart = 0 }) {
  const T = textScale(style), D = dotScale(style), M = markScale(style);
  const r = 6 * D + 1.2;
  const hard = [
    ...part.stations.map(s => [s.x - r, s.y - r, s.x + r, s.y + r]),
    ...part.marks.map(m => { const [hx, hy] = markHalf(m); return [m.x - hx * M, m.y - hy * M, m.x + hx * M, m.y + hy * M]; }),
    ...part.crux.map(c => { const w = (9 + String(c.grade ?? '').length * 4.6) * T; return [c.x - w / 2, c.y - 5.6 * T, c.x + w / 2, c.y + 5.6 * T]; }),
  ];
  const samples = lineSamples(part);
  const lineHits = b => samples.reduce((n, [x, y]) => n + (x > b[0] - 0.5 && x < b[2] + 0.5 && y > b[1] - 0.5 && y < b[3] + 0.5 ? 1 : 0), 0);
  const pad = b => [b[0] - 1, b[1] - 0.8, b[2] + 1, b[3] + 0.8];

  const items = [];
  part.stations.forEach((s, i) => {
    const text = stationLabel(s, part, calataStart) + (s.kind === 'calata' && s.rappel ? ` · ${s.rappel}` : '');
    if (!text) return;
    items.push({ type: 'station', index: i, text, px: s.x, py: s.y, size: 9 * T, fill: s.kind === 'calata' ? '#bfdbfe' : '#fafaf9', gapX: 6 * D + 4, gapY: 6 * D + 2.6, pos: s.labelPos, at: s.labelAt, dirs: s.x > 165 ? ['w', 'e', 'nw', 'sw', 'ne', 'se', 'n', 's'] : ['e', 'w', 'ne', 'se', 'nw', 'sw', 'n', 's'] });
  });
  if (style.labels) {
    const { segments } = pitchSegments(part, pitches.length);
    const manual = new Map((part.segLabels || []).map(l => [l.pitchIndex, l]));
    for (const sg of segments) {
      const p = pitches[sg.pitchIndex];
      if (!p) continue;
      const text = [p.num, p.grade, p.length].filter(Boolean).join(' · ');
      if (!text) continue;
      const [mx, my] = midpoint(sg.points);
      const m = manual.get(sg.pitchIndex) || {};
      items.push({ type: 'seg', index: sg.pitchIndex, text, px: mx, py: my, size: 8 * T, fill: '#fafaf9', gapX: 8, gapY: 6, pos: m.pos, at: m.at, dirs: mx > 165 ? ['w', 'e', 'nw', 'sw', 'ne', 'se'] : ['e', 'w', 'ne', 'se', 'nw', 'sw'] });
    }
  }

  // Bollini delle varianti con nome («V1»): a metà della linea, sul lato libero da linee e
  // scritte, oppure dove li ha messi chi cura la guida (badgePos = lato, badgeAt = a mano)
  const B = Math.max(T, 1);
  let vn = variantStart;
  part.lines.forEach((l, li) => {
    if (!isNamedVariant(l) || l.points.length < 2) return;
    const m = midAlong(l.points);
    // il lato «verso l'esterno» (a destra della linea) è il primo tentativo, come prima
    let nx = -m.ty, ny = m.tx;
    if (nx < 0) { nx = -nx; ny = -ny; }
    const out = nx > 0.38 ? (ny < -0.38 ? 'ne' : ny > 0.38 ? 'se' : 'e') : ny < 0 ? 'n' : 's';
    const opp = { e: 'w', ne: 'sw', se: 'nw', n: 's', s: 'n' }[out];
    const dirs = [out, opp, ...['e', 'w', 'ne', 'nw', 'se', 'sw', 'n', 's'].filter(d => d !== out && d !== opp)];
    // il riquadro del bollino è un quadrato di 11,2 (cerchio di raggio 5,6) a scala B
    items.push({ type: 'variant', index: li, text: `V${++vn}`, px: m.x, py: m.y, size: (11.2 * B) / 0.94, boxW: 11.2 * B, fill: '#facc15', gapX: 2.2 * B, gapY: 2.2 * B, pos: l.badgePos, at: l.badgeAt, dirs });
  });

  const placed = new Map();
  const finish = (it, pl, manual) => {
    const out = { type: it.type, index: it.index, text: it.text, size: it.size, fill: it.fill, px: it.px, py: it.py, manual, ...pl };
    if (manual === 'at') {
      // Etichetta lontana dal suo punto: una sottile linea li collega
      const b = pl.box;
      const qx = Math.max(b[0], Math.min(it.px, b[2])), qy = Math.max(b[1], Math.min(it.py, b[3]));
      const d = Math.hypot(qx - it.px, qy - it.py);
      const start = it.type === 'station' ? r : 2;
      if (d > it.gapX + 3) out.leader = [it.px + ((qx - it.px) * start) / d, it.py + ((qy - it.py) * start) / d, qx, qy];
    }
    placed.set(it, out);
    hard.push(pad(pl.box));
  };
  // Prima quelle sistemate a mano (fanno da ostacolo), poi le altre: soste, poi scritte dei tiri
  const widthOf = it => it.boxW ?? textWidth(it.text, it.size);
  for (const it of items) {
    const w = widthOf(it);
    if (Array.isArray(it.at)) finish(it, placeAt(it.px, it.py, it.at, w, it.size), 'at');
    else if (it.pos && DIR_V[it.pos]) finish(it, placeDir(it.px, it.py, it.pos, w, it.size, it.gapX, it.gapY), 'pos');
  }
  for (const it of items) {
    if (Array.isArray(it.at) || (it.pos && DIR_V[it.pos])) continue;
    const w = widthOf(it);
    let best = null;
    it.dirs.forEach((dir, k) => {
      const pl = placeDir(it.px, it.py, dir, w, it.size, it.gapX, it.gapY);
      const covered = hard.reduce((a, b) => a + overlap(pl.box, b), 0);
      const cost = covered * 4 + outside(pl.box) * 4 + lineHits(pl.box) * 0.6 + k * 0.45;
      if (!best || cost < best.cost - 1e-6) best = { cost, pl };
    });
    finish(it, best.pl, false);
  }
  // Sempre nello stesso ordine (soste, scritte dei tiri, bollini), qualunque sia l'ordine di sistemazione
  return items.map(it => placed.get(it));
}

const labelSvg = l => `${l.leader ? `<path d="M${n1(l.leader[0])} ${n1(l.leader[1])} L${n1(l.leader[2])} ${n1(l.leader[3])}" stroke="#1c1917" stroke-width="1.8" stroke-linecap="round"/><path d="M${n1(l.leader[0])} ${n1(l.leader[1])} L${n1(l.leader[2])} ${n1(l.leader[3])}" stroke="${l.fill}" stroke-width="0.7" stroke-linecap="round"/>` : ''}${label(l.x, l.y, l.text, { anchor: l.anchor, size: l.size, fill: l.fill })}`;

// Impronta breve di un testo (FNV-1a): stessa entrata, stesso risultato in ogni build
const shortHash = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };

/**
 * Disegno della parete (zone e linee) al posto della foto. opacity < 1: nell'editor, per
 * vedere la foto sotto e ricalcare.
 */
export function wallSvg(w, opacity = 1, idKey = '') {
  if (w.style === 'china') return chinaSvg(w, opacity, idKey);
  const C = WALL_STYLES[w.style] || WALL_STYLES.classico;
  const zone = k => w.zones.filter(z => z.kind === k).map(z => smoothClosedPath(parsePts(z.pts))).filter(Boolean).join(' ');
  const out = [`<g class="sketch-wall"${opacity < 1 ? ` opacity="${n1(opacity)}"` : ''}><rect x="-6" y="-6" width="${SKETCH_W + 12}" height="${SKETCH_H + 12}" fill="${C.bg}"/>`];
  // la roccia sotto, poi ghiaione, vegetazione (anche i cespugli sulla roccia) e toni d'ombra sopra
  for (const k of ['rock', 'scree', 'veg', 'mid', 'dark']) {
    const d = zone(k);
    if (!d) continue;
    if (k === 'scree') {
      // ghiaione: fondo chiaro a puntini
      // Id diverso per ogni disegno: con più parti nella pagina, url(#id) userebbe il primo,
      // che nelle parti nascoste (display:none) Chrome non dipinge. Viene dal disegno stesso
      // (e dalla parte), così non cambia fra una build e l'altra né a ogni tasto nell'editor
      const id = `ghiaione-${w.style === 'scuro' ? 'scuro' : 'classico'}-${shortHash(`${idKey}|${d}`)}`;
      out.push(`<defs><pattern id="${id}" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="${C.scree}"/><circle cx="1.3" cy="1.4" r="0.55" fill="${C.dots}"/><circle cx="3.8" cy="3.6" r="0.45" fill="${C.dots}"/></pattern></defs>`);
      out.push(`<path d="${d}" fill="url(#${id})" fill-rule="evenodd" stroke="${C.inner}" stroke-width="0.6" stroke-dasharray="1.6 1.2" stroke-linejoin="round" data-wall="scree"/>`);
    } else if (k === 'veg') out.push(`<path d="${d}" fill="${C.veg}" fill-rule="evenodd" stroke="${C.edge}" stroke-width="0.6" stroke-linejoin="round" data-wall="veg"/>`);
    else if (k === 'rock') out.push(`<path d="${d}" fill="${C.rock}" fill-rule="evenodd" data-wall="rock"/>`);
    else out.push(`<path d="${d}" fill="${C[k]}" fill-rule="evenodd" stroke="${C.inner}" stroke-width="0.6" stroke-linejoin="round" data-wall="${k}"/>`);
  }
  const rock = zone('rock');
  if (rock) out.push(`<path d="${rock}" fill="none" stroke="${C.edge}" stroke-width="1.3" stroke-linejoin="round"/>`);
  for (const l of w.lines) {
    const pts = parsePts(l);
    if (pts.length >= 2) out.push(`<path d="${smoothPath(pts)}" fill="none" stroke="${C.line}" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round" data-wall-line=""/>`);
  }
  // scritte sulla parete: maiuscoletto con alone, come nelle relazioni stampate
  for (const l of w.labels || []) {
    out.push(`<text x="${n1(l.x)}" y="${n1(l.y)}" text-anchor="middle" dominant-baseline="middle" font-size="7" font-weight="800" letter-spacing="0.6" fill="${C.line}" stroke="${C.halo}" stroke-width="1.6" paint-order="stroke" stroke-linejoin="round" data-wall-label="">${esc(l.text)}</text>`);
  }
  out.push('</g>');
  return out.join('');
}

// --- Parete «a china» -------------------------------------------------------------------------

const inPoly = (pts, x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const polyArea = pts => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
/** Dimensione degli alberelli nel bosco per livello (0 = bosco lasciato bianco) */
const TREE_SIZE = { 0: 0, 1: 1.25, 2: 1, 3: 0.8 };
const MAX_TREES = 420;

/**
 * Alberelli: il bosco (zone di vegetazione grandi, con i loro «buchi») si riempie di alberelli che
 * non si accavallano troppo; i cespugli (zone piccole) diventano un alberello ciascuno. Le
 * posizioni dipendono solo dal disegno: stesse zone, stessi alberi, in ogni build.
 */
const treeCache = new Map();
function chinaTrees(w) {
  // nell'editor il disegno si rifà a ogni movimento: gli alberi si ricalcolano solo se cambia il bosco
  const key = `${w.trees ?? w.detail ?? 2}|${w.zones.filter(z => z.kind === 'veg').map(z => z.pts).join('|')}`;
  if (treeCache.has(key)) return treeCache.get(key);
  const res = placeTrees(w);
  if (treeCache.size > 12) treeCache.delete(treeCache.keys().next().value);
  treeCache.set(key, res);
  return res;
}
function placeTrees(w) {
  const loops = w.zones.filter(z => z.kind === 'veg').map(z => parsePts(z.pts)).filter(p => p.length >= 3)
    .map(pts => ({ pts, area: polyArea(pts) }));
  const big = loops.filter(l => l.area >= 90);
  const insideBig = (x, y) => big.reduce((n, l) => n + (inPoly(l.pts, x, y) ? 1 : 0), 0) % 2 === 1;
  const bushes = [];
  for (const l of loops.filter(o => o.area < 90)) {
    const cx = l.pts.reduce((a, p) => a + p[0], 0) / l.pts.length, cy = l.pts.reduce((a, p) => a + p[1], 0) / l.pts.length;
    // un «buco» del bosco (o un ciuffo dentro il bosco) non è un cespuglio
    if (big.some(b => inPoly(b.pts, cx, cy))) continue;
    bushes.push([cx, cy, Math.min(5.5, Math.max(3.2, Math.sqrt(l.area / Math.PI) * 1.15))]);
  }
  const size = TREE_SIZE[w.trees ?? w.detail ?? 2] ?? 1;
  const forest = [];
  if (size && big.length) {
    let seed = parseInt(shortHash(big.map(l => l.pts.length).join(',') + big[0].pts.slice(0, 3).join(';')), 36) % 2147483646 + 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const cand = [];
    for (const l of big) {
      const xs = l.pts.map(p => p[0]), ys = l.pts.map(p => p[1]);
      const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(SKETCH_W, Math.max(...xs));
      const y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(SKETCH_H, Math.max(...ys));
      for (let y = y0; y < y1; y += 1.8) for (let x = x0; x < x1; x += 1.8) cand.push([x + rnd() * 1.8, y + rnd() * 1.8]);
    }
    for (let k = cand.length - 1; k > 0; k--) { const j = (rnd() * (k + 1)) | 0; [cand[k], cand[j]] = [cand[j], cand[k]]; }
    const cell = 8, grid = new Map(), key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
    for (const [x, y] of cand) {
      if (forest.length >= MAX_TREES) break;
      if (!insideBig(x, y)) continue;
      const r = (3 + rnd() * 2.4) * size;
      let clash = false;
      for (let gy = -1; gy <= 1 && !clash; gy++) for (let gx = -1; gx <= 1 && !clash; gx++) {
        for (const t of grid.get(key(x + gx * cell, y + gy * cell)) || []) if (Math.hypot(t[0] - x, t[1] - y) < (t[2] + r) * 0.85) { clash = true; break; }
      }
      if (clash) continue;
      const t = [x, y, r];
      forest.push(t);
      const kk = key(x, y);
      grid.set(kk, (grid.get(kk) || []).concat([t]));
    }
    forest.sort((a, b) => a[1] - b[1]); // quelli davanti (più in basso) coprono quelli dietro
  }
  return { forest, bushes };
}

const TREE_SYMBOL = '<path d="M-8 2Q-11-4-6-6Q-5-11 0-9Q5-11 6-6Q11-4 8 2Q8 7 2 6Q0 9-2 6Q-8 7-8 2Z" fill="#fff" stroke="#1c1917" stroke-width="1.1"/><path d="M-3 2q3 3 6 0" fill="none" stroke="#1c1917" stroke-width=".9"/>';

/** Disegno della parete «a china» (bianco e nero, come le relazioni disegnate a mano) */
function chinaSvg(w, opacity, idKey) {
  const K = '#1c1917';
  const zonePaths = k => w.zones.filter(z => z.kind === k).map(z => smoothClosedPath(parsePts(z.pts))).filter(Boolean).join(' ');
  // Id diversi per ogni disegno (vedi il ghiaione in wallSvg)
  const id = `china-${shortHash(`${idKey}|${w.zones.length}|${w.lines.length}|${w.zones.map(z => z.pts.slice(0, 24)).join('|')}`)}`;
  const { forest, bushes } = chinaTrees(w);
  const use = ([x, y, r]) => `<use href="#${id}-t" x="${n1(x - r)}" y="${n1(y - r)}" width="${n1(2 * r)}" height="${n1(2 * r)}"/>`;
  const defs = [`<symbol id="${id}-t" viewBox="-10 -10 20 20" overflow="visible">${TREE_SYMBOL}</symbol>`,
    `<pattern id="${id}-h" width="2.2" height="2.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V2.2" stroke="${K}" stroke-width="0.5"/></pattern>`];
  const body = [];
  body.push(forest.map(use).join(''));
  const scree = zonePaths('scree');
  if (scree) {
    defs.push(`<pattern id="${id}-g" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#fff"/><circle cx="1.3" cy="1.4" r="0.5" fill="${K}"/><circle cx="3.8" cy="3.6" r="0.4" fill="${K}"/></pattern>`);
    body.push(`<path d="${scree}" fill="url(#${id}-g)" fill-rule="evenodd" stroke="${K}" stroke-width="0.5" stroke-dasharray="1.6 1.2" stroke-linejoin="round" data-wall="scree"/>`);
  }
  const rock = zonePaths('rock');
  if (rock) body.push(`<path d="${rock}" fill="#fff" fill-rule="evenodd" stroke="${K}" stroke-width="0.9" stroke-linejoin="round" data-wall="rock"/>`);
  // ombra profonda: tratteggio fitto a 45°
  const dark = zonePaths('dark');
  if (dark) body.push(`<path d="${dark}" fill="url(#${id}-h)" fill-rule="evenodd" data-wall="dark"/>`);
  if (bushes.length) body.push(`<g data-wall="veg">${bushes.map(use).join('')}</g>`);
  body.push(`<g fill="none" stroke="${K}" stroke-width="0.55" stroke-linecap="round" stroke-linejoin="round">`);
  for (const l of w.lines) {
    const pts = parsePts(l);
    if (pts.length >= 2) body.push(`<path d="${smoothPath(pts)}" data-wall-line=""/>`);
  }
  body.push('</g>');
  for (const r of w.ridge || []) {
    const pts = parsePts(r);
    if (pts.length >= 2) body.push(`<path d="${smoothPath(pts)}" fill="none" stroke="${K}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" data-wall-ridge=""/>`);
  }
  let inner = body.join('');
  // primo piano che sfuma: in basso e ai lati il disegno si perde nel bianco, come a matita
  if (w.fade) {
    defs.push(`<linearGradient id="${id}-fv" x1="0" y1="0" x2="0" y2="1"><stop offset="0.76" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>`,
      `<linearGradient id="${id}-fh" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000"/><stop offset="0.06" stop-color="#fff"/><stop offset="0.94" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>`,
      `<mask id="${id}-mv" maskUnits="userSpaceOnUse" x="0" y="0" width="${SKETCH_W}" height="${SKETCH_H}"><rect width="${SKETCH_W}" height="${SKETCH_H}" fill="url(#${id}-fv)"/></mask>`,
      `<mask id="${id}-mh" maskUnits="userSpaceOnUse" x="0" y="0" width="${SKETCH_W}" height="${SKETCH_H}"><rect width="${SKETCH_W}" height="${SKETCH_H}" fill="url(#${id}-fh)"/></mask>`);
    inner = `<g mask="url(#${id}-mv)"><g mask="url(#${id}-mh)">${inner}</g></g>`;
  }
  const out = [`<g class="sketch-wall" data-wall-style="china"${opacity < 1 ? ` opacity="${n1(opacity)}"` : ''}><defs>${defs.join('')}</defs><rect x="-6" y="-6" width="${SKETCH_W + 12}" height="${SKETCH_H + 12}" fill="#fff"/>`, inner];
  for (const l of w.labels || []) {
    out.push(`<text x="${n1(l.x)}" y="${n1(l.y)}" text-anchor="middle" dominant-baseline="middle" font-size="7" font-weight="800" letter-spacing="0.6" fill="${K}" stroke="#fff" stroke-width="1.6" paint-order="stroke" stroke-linejoin="round" data-wall-label="">${esc(l.text)}</text>`);
  }
  out.push('</g>');
  return out.join('');
}

/**
 * Barra dei tiri di corda: dall'attacco all'ultima sosta, un tratto per tiro (neri e
 * bianchi alterni), con una tacca a ogni sosta. Sta sul bordo sinistro dello schizzo.
 */
export function pitchBarSvg(part) {
  const att = part.stations.find(s => s.kind === 'attacco');
  const sostas = part.stations.filter(s => s.kind === 'sosta').sort((a, b) => (a.pitchIndex ?? 1e9) - (b.pitchIndex ?? 1e9) || b.y - a.y);
  const ys = [...(att ? [att.y] : []), ...sostas.map(s => s.y)];
  if (ys.length < 2) return '';
  const x = 3, w = 3, K = '#1c1917';
  const out = ['<g class="sketch-pitchbar" data-pitchbar="">'];
  for (let i = 1; i < ys.length; i++) {
    const top = Math.min(ys[i - 1], ys[i]), h = Math.abs(ys[i] - ys[i - 1]);
    out.push(`<rect x="${x}" y="${n1(top)}" width="${w}" height="${n1(h)}" fill="${i % 2 ? K : '#ffffff'}" stroke="${K}" stroke-width="0.8"/>`);
  }
  for (const y of ys) out.push(`<path d="M${x + w} ${n1(y)} H${x + w + 6}" stroke="${K}" stroke-width="2.2" stroke-linecap="round"/><path d="M${x + w} ${n1(y)} H${x + w + 6}" stroke="#ffffff" stroke-width="0.8" stroke-linecap="round"/>`);
  out.push('</g>');
  return out.join('');
}

/** Punto a metà lunghezza della spezzata, con la direzione del tratto */
function midAlong(points) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const len = Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    segs.push(len);
    total += len;
  }
  let d = total / 2;
  for (let i = 1; i < points.length; i++) {
    const len = segs[i - 1];
    if (len && d <= len) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i];
      return { x: ax + (bx - ax) * (d / len), y: ay + (by - ay) * (d / len), tx: (bx - ax) / len, ty: (by - ay) / len };
    }
    d -= len;
  }
  const [x, y] = points[points.length - 1];
  return { x, y, tx: 0, ty: -1 };
}

/** Bollino giallo «V1» (etichetta di tipo 'variant' di layoutSketchLabels), con la lineetta se è lontano */
function variantBadgeSvg(l, T = 1) {
  const x = (l.box[0] + l.box[2]) / 2, y = (l.box[1] + l.box[3]) / 2, code = l.text;
  const leader = l.leader ? `<path d="M${n1(l.leader[0])} ${n1(l.leader[1])} L${n1(l.leader[2])} ${n1(l.leader[3])}" stroke="#1c1917" stroke-width="1.6" stroke-linecap="round"/><path d="M${n1(l.leader[0])} ${n1(l.leader[1])} L${n1(l.leader[2])} ${n1(l.leader[3])}" stroke="#facc15" stroke-width="0.6" stroke-linecap="round"/>` : '';
  return `${leader}<g class="sketch-variant" data-variant-badge="${code.slice(1) - 1}" transform="translate(${n1(x)} ${n1(y)})${T !== 1 ? ` scale(${T})` : ''}"><title>Variante ${code}</title><circle r="5.6" fill="#facc15" stroke="#1c1917" stroke-width="1"/><text y="1.9" text-anchor="middle" font-size="${code.length > 2 ? 4.4 : 5.2}" font-weight="800" fill="#1c1917">${code}</text></g>`;
}

/**
 * SVG di una parte dello schizzo.
 * @param {{ part, pitches?: {num, grade, length}[], style, hasPhoto?: boolean, ariaLabel?: string, className?: string }} o
 */
export function renderSketchSvg({ part, pitches = [], style, hasPhoto = false, ariaLabel = 'Schizzo della via', className = '', calataStart = 0, variantStart = 0, wallOpacity = 1, idKey = '' }) {
  const W = lineWidth(style);
  const T = textScale(style); // scritte
  const D = dotScale(style); // pallini delle soste
  const out = [];
  out.push(`<svg viewBox="0 0 ${SKETCH_W} ${SKETCH_H}" preserveAspectRatio="none" role="img" aria-label="${esc(ariaLabel)}" class="${esc(className)}" font-family="Inter, system-ui, sans-serif">`);
  // Sfondo: disegno della parete, foto (fuori dall'SVG) oppure parete stilizzata
  const wall = wallShown(part);
  if (wall) out.push(wallSvg(part.wall, wallOpacity, idKey));
  else if (!hasPhoto) out.push('<polygon points="15,220 45,35 195,20 225,220" fill="#292524" stroke="#44403c" stroke-width="1.5"/>');

  // Forme della parete (canale, camino, diedro…), poi le linee secondarie: tutte sotto la via
  const M = markScale(style);
  const kinds = [...LINE_KIND_KEYS.filter(k => LINE_KINDS[k].feature), 'fuga', 'discesa', 'variante', 'ferrata', 'nascosto'];
  // Varianti con nome: numerate V1, V2… (di seguito nelle parti), con il bollino sopra la via
  const variantNo = new Map();
  part.lines.forEach(l => { if (isNamedVariant(l)) variantNo.set(l, variantStart + variantNo.size); });
  for (const kind of kinds) {
    for (const l of part.lines.filter(x => x.kind === kind)) {
      const n = variantNo.get(l);
      out.push(lineSvg(kind, l.points, { W, M, routeColor: style.color, attrs: n === undefined ? '' : ` data-variant="${n}"` }));
    }
  }

  // Barra dei tiri di corda a lato: un tratto per tiro, alterni neri e bianchi
  if (style.pitchBar) out.push(pitchBarSvg(part));

  // Via: divisa per tiro (colori per difficoltà e avanzamento) o tutta di un colore
  const { segments, rest } = pitchSegments(part, pitches.length);
  const all = [...rest.map(points => ({ points, color: style.color })), ...segments.map(s => ({ ...s, color: style.byGrade ? pitchColor(pitches[s.pitchIndex]?.grade) : style.color }))];
  if (hasPhoto || wall) for (const s of all) out.push(`<path d="${smoothPath(s.points)}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="${n1(W + 2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of all) {
    const seg = s.pitchIndex !== undefined ? ` data-seg="${s.pitchIndex}" data-color="${s.color}" data-w="${W}" data-dash="${dashFor(W, style.dashed)}"` : '';
    out.push(`<path d="${smoothPath(s.points)}" fill="none" stroke="${s.color}" stroke-width="${W}"${style.dashed ? ` stroke-dasharray="${dashFor(W, true)}"` : ''} stroke-linecap="round" stroke-linejoin="round"${seg}/>`);
  }

  // Etichette: posizioni scelte una volta per tutte (soste e scritte dei tiri)
  const labels = layoutSketchLabels({ part, pitches, style, calataStart, variantStart });
  const stationLabelOf = new Map(labels.filter(l => l.type === 'station').map(l => [l.index, l]));

  // Scritte dei tiri: "L2 · IV+ · 30 m"
  for (const l of labels.filter(x => x.type === 'seg')) out.push(`<g data-seg-label="${l.index}">${labelSvg(l)}</g>`);

  for (const m of part.marks) out.push(markSvg(m.type, m.x, m.y, M, m.n));

  for (const c of part.crux) {
    const text = c.grade ? String(c.grade) : '';
    const w = 9 + text.length * 4.6;
    out.push(`<g class="sketch-crux" transform="translate(${n1(c.x)} ${n1(c.y)})${T !== 1 ? ` scale(${T})` : ''}"><rect x="${n1(-w / 2)}" y="-5.5" width="${n1(w)}" height="11" rx="3" fill="#fde047" stroke="#1c1917" stroke-width="1.1"/>${keyIcon(-w / 2 + 4.6, 0)}${text ? `<text x="${n1(-w / 2 + 8.4)}" y="3" font-size="8" font-weight="800" fill="#1c1917">${esc(text)}</text>` : ''}</g>`);
  }

  // Bollini delle varianti: a metà della linea, sul lato libero (o dove li ha messi chi cura la guida)
  for (const l of labels.filter(x => x.type === 'variant')) out.push(variantBadgeSvg(l, Math.max(T, 1)));

  // Soste: "sei qui" (acceso dalla pagina), cerchio, nome
  part.stations.forEach((s, i) => {
    const pitch = s.kind === 'sosta' && Number.isInteger(s.pitchIndex) ? ` data-sketch-pitch="${s.pitchIndex}"` : '';
    const ring = s.kind === 'calata' ? '#60a5fa' : s.kind === 'attacco' ? '#ffffff' : '#fb923c';
    const fill = s.kind === 'calata' ? '#1e3a8a' : s.kind === 'attacco' ? '#15803d' : '#1c1917';
    out.push(`<g class="sketch-station" data-kind="${s.kind}"${pitch}>`);
    // Pallino (ingrandito o rimpicciolito attorno al suo centro); il nome resta fuori
    if (D !== 1) out.push(`<g transform="translate(${n1(s.x)} ${n1(s.y)}) scale(${D}) translate(${n1(-s.x)} ${n1(-s.y)})">`);
    // "Sei qui" e spunta: nascosti, li accende la scheda secondo i tiri saliti
    if (pitch) out.push(`<circle class="sketch-here" display="none" cx="${n1(s.x)}" cy="${n1(s.y)}" r="9" fill="none" stroke="#fde047" stroke-width="2.4"/>`);
    out.push(`<circle class="sketch-dot" cx="${n1(s.x)}" cy="${n1(s.y)}" r="6" fill="${fill}" stroke="${ring}" stroke-width="2"${pitch ? ` data-sketch-dot="${s.pitchIndex}"` : ''}/>`);
    if (pitch) out.push(`<path class="sketch-check" display="none" d="M${n1(s.x - 2.6)} ${n1(s.y + 0.2)} L${n1(s.x - 0.7)} ${n1(s.y + 2.2)} L${n1(s.x + 2.8)} ${n1(s.y - 2.3)}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`);
    if (s.kind === 'calata') out.push(rappelArrow(s.x, s.y));
    if (D !== 1) out.push('</g>');
    const lab = stationLabelOf.get(i);
    if (lab) out.push(labelSvg(lab));
    out.push('</g>');
  });
  out.push('</svg>');
  return out.join('');
}

/** Voci della legenda: solo ciò che compare davvero nello schizzo (tutte le parti) */
export function legendItems(parts, style) {
  const items = [];
  const has = f => parts.some(f);
  const swatch = (color, dash, w = 2.6) => `<svg viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><path d="M1 5 H21" stroke="${color}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round"/></svg>`;
  const dot = (fill, ring, extra = '') => `<svg viewBox="-8 -8 16 16" width="14" height="14" aria-hidden="true"><circle r="6" fill="${fill}" stroke="${ring}" stroke-width="2"/>${extra}</svg>`;
  const icon = type => `<svg viewBox="-8 -8 16 16" width="16" height="16" aria-hidden="true">${markSvg(type, 0, 0, 1.1)}</svg>`;
  if (has(p => p.route.length >= 2 || p.stations.length >= 2)) {
    items.push(style.byGrade
      ? { key: 'via', label: 'Via: colore del tiro = difficoltà (verde fino al 5c, giallo 6a–6c, blu 7a–7c, rosso dall\'8a)', svg: swatch('#16a34a', style.dashed ? '4 2.4' : '') }
      : { key: 'via', label: 'Via', svg: swatch(style.color, style.dashed ? '4 2.4' : '') });
  }
  // Linee e forme della parete: un pezzetto disegnato come nello schizzo
  const sample = kind => {
    const pts = kind === 'placca' ? [[3, 1.5], [19, 8.5]] : [[2, 5], [20, 5]];
    return `<svg viewBox="0 0 22 10" width="22" height="10" aria-hidden="true">${lineSvg(kind, pts, { W: 2, M: 0.6, routeColor: style.color })}</svg>`;
  };
  for (const kind of ['variante', 'discesa', 'fuga', 'nascosto', 'ferrata', ...LINE_KIND_KEYS.filter(k => LINE_KINDS[k].feature)]) {
    if (has(p => p.lines.some(l => l.kind === kind))) items.push({ key: kind, label: LINE_KINDS[kind].label, svg: thinDash[kind] ? swatch(LINE_KINDS[kind].color, thinDash[kind](2), 2) : sample(kind) });
  }
  if (style.pitchBar && has(p => p.stations.filter(s => s.kind !== 'calata').length >= 2)) {
    items.push({ key: 'tiri', label: 'Tiri di corda', svg: '<svg viewBox="0 0 22 10" width="22" height="10" aria-hidden="true"><rect x="1" y="3.5" width="7" height="3" fill="#1c1917" stroke="#1c1917" stroke-width="0.6"/><rect x="8" y="3.5" width="7" height="3" fill="#fff" stroke="#1c1917" stroke-width="0.6"/><rect x="15" y="3.5" width="6" height="3" fill="#1c1917" stroke="#1c1917" stroke-width="0.6"/></svg>' });
  }
  if (has(p => p.stations.some(s => s.kind === 'attacco'))) items.push({ key: 'attacco', label: 'Attacco', svg: dot('#15803d', '#ffffff') });
  if (has(p => p.stations.some(s => s.kind === 'sosta'))) items.push({ key: 'sosta', label: 'Sosta', svg: dot('#1c1917', '#fb923c') });
  if (has(p => p.stations.some(s => s.kind === 'calata'))) items.push({ key: 'calata', label: 'Ancoraggio per corda doppia (calata)', svg: `<svg viewBox="-8 -7 16 19" width="14" height="17" aria-hidden="true"><circle r="6" fill="#1e3a8a" stroke="#60a5fa" stroke-width="2"/>${rappelArrow(0, 0)}</svg>` });
  if (has(p => p.crux.length > 0)) items.push({ key: 'crux', label: 'Tiro chiave', svg: `<svg viewBox="-8 -6 16 12" width="16" height="12" aria-hidden="true"><rect x="-7" y="-5" width="14" height="10" rx="3" fill="#fde047" stroke="#1c1917"/>${keyIcon(0, 0)}</svg>` });
  for (const type of Object.keys(MARK_TYPES)) {
    if (!has(p => p.marks.some(m => m.type === type))) continue;
    const counted = type === 'chiodo' && has(p => p.marks.some(m => m.type === 'chiodo' && m.n));
    items.push({ key: type, label: counted ? `${MARK_TYPES[type]} (il numero dice quanti)` : MARK_TYPES[type], svg: icon(type) });
  }
  return items;
}
