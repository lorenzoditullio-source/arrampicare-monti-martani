// Strumenti per correggere il disegno automatico della parete, nella finestra «Disegna la parete
// dalla foto»: pennelli «È roccia / È bosco / È cielo», «Ricalcola qui», «Linea calamitata»,
// «Bosco a spruzzo» e «Gomma tratto». Codice puro (niente DOM): lo usano l'editor e i test.
//
// Ogni correzione è un «passo» in un elenco, in pixel della foto usata per il calcolo:
// - { t: 'brush', k: 1|2|3, r, pts }   pennellata (1 roccia, 2 bosco, 3 cielo): rifà il calcolo
// - { t: 'rect', x0, y0, x1, y1 }       riquadro: lì dentro le linee col dettaglio «Molto»
// - { t: 'line', pts }                  linea agganciata alla foto
// - { t: 'trees', list: [[x, y, r]] }   alberelli seminati (diventano piccole zone di bosco)
// - { t: 'erase', p: [x, y] }           toglie la linea o l'alberello più vicino
// I passi si applicano in ordine; «Annulla» toglie l'ultimo.
import { traceWall, inkWall, simplifyLine } from './wall-trace.js';
import { SKETCH_W, SKETCH_H, ptsString } from './sketch.js';

export const HINT = { rock: 1, veg: 2, sky: 3 };

/** Pennellate → un valore per pixel (null se non ce ne sono) */
export function hintsFromSteps(steps, W, H) {
  let hints = null;
  const dab = (x, y, r, k) => {
    for (let yy = Math.max(0, Math.floor(y - r)); yy <= Math.min(H - 1, Math.ceil(y + r)); yy++)
      for (let xx = Math.max(0, Math.floor(x - r)); xx <= Math.min(W - 1, Math.ceil(x + r)); xx++)
        if ((xx - x) ** 2 + (yy - y) ** 2 <= r * r) hints[yy * W + xx] = k;
  };
  for (const s of steps) {
    if (s.t !== 'brush' || !s.pts?.length) continue;
    hints ||= new Uint8Array(W * H);
    // anche tra un punto e l'altro: un gesto veloce lascia punti lontani
    s.pts.forEach((p, i) => {
      const q = s.pts[i - 1] || p;
      const n = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / 2));
      for (let j = 1; j <= n; j++) dab(q[0] + ((p[0] - q[0]) * j) / n, q[1] + ((p[1] - q[1]) * j) / n, s.r, s.k);
    });
  }
  return hints;
}

/** Calcolo del disegno (in pixel) con le pennellate: classico/scuro con traceWall, china con inkWall */
export function traceWithHints(pixels, { detail, trees, style, overlays }, hints) {
  const t = style === 'china'
    ? inkWall(pixels, { detail, bushes: trees, overlays, hints })
    : traceWall(pixels, { detail, bushes: trees, overlays, smooth: false, hints });
  return { regions: t.regions, lines: t.lines, ridge: t.ridge || [] };
}

/** Chiave del calcolo: cambia solo con le regolazioni e le pennellate (non con gli altri passi) */
export function traceKey(opts, steps) {
  return JSON.stringify([opts.detail, opts.trees, opts.style === 'china', opts.overlays, steps.filter(s => s.t === 'brush')]);
}

const mid = l => l[l.length >> 1];
const inRect = ([x, y], r) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

function segDist(p, l) {
  let best = Infinity;
  for (let i = 1; i < l.length; i++) {
    const [ax, ay] = l[i - 1], [bx, by] = l[i], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L2));
    best = Math.min(best, Math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy));
  }
  return l.length === 1 ? Math.hypot(p[0] - l[0][0], p[1] - l[0][1]) : best;
}

function area(loop) {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const [x1, y1] = loop[i], [x2, y2] = loop[(i + 1) % loop.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a / 2);
}

function centroid(loop) {
  let x = 0, y = 0;
  for (const p of loop) { x += p[0]; y += p[1]; }
  return [x / loop.length, y / loop.length];
}

/** Alberello: piccolo anello di vegetazione (come l'«Albero» dell'editor) */
export function treeLoop(x, y, r) {
  return Array.from({ length: 9 }, (_, k) => {
    const a = (k / 9) * Math.PI * 2, rr = r * (1 + 0.1 * Math.sin(k * 2.7));
    return [x + Math.cos(a) * rr, y + Math.sin(a) * rr];
  });
}

// Zone di bosco piccole come un alberello o un cespuglio: la gomma le toglie con un tocco
const SMALL_VEG = 500;
const ERASE_LINE = 7, ERASE_TREE = 9;

/**
 * Disegno (in pixel) dopo i passi. base = calcolo con il dettaglio scelto; hi = calcolo con il
 * dettaglio «Molto» (serve solo se c'è un riquadro «Ricalcola qui»).
 */
export function applySteps(base, hi, steps) {
  let lines = base.lines.map(pts => ({ pts, auto: true }));
  let ridge = base.ridge.slice();
  const regions = base.regions.slice();
  for (const s of steps) {
    if (s.t === 'rect' && hi) {
      lines = lines.filter(l => !l.auto || !inRect(mid(l.pts), s)).concat(hi.lines.filter(pts => inRect(mid(pts), s)).map(pts => ({ pts, auto: true })));
    } else if (s.t === 'line' && s.pts?.length >= 2) {
      lines.push({ pts: s.pts, auto: false });
    } else if (s.t === 'trees') {
      for (const [x, y, r] of s.list || []) regions.push({ cls: 'veg', loop: treeLoop(x, y, r) });
    } else if (s.t === 'erase') {
      // il più vicino tra linee, profilo e alberelli
      let best = null, bd = Infinity;
      lines.forEach((l, i) => { const d = segDist(s.p, l.pts); if (d < ERASE_LINE && d < bd) { bd = d; best = ['line', i]; } });
      ridge.forEach((l, i) => { const d = segDist(s.p, l); if (d < ERASE_LINE && d < bd) { bd = d; best = ['ridge', i]; } });
      regions.forEach((z, i) => {
        if (z.cls !== 'veg' || area(z.loop) > SMALL_VEG) return;
        const c = centroid(z.loop), d = Math.hypot(c[0] - s.p[0], c[1] - s.p[1]);
        if (d < ERASE_TREE && d < bd) { bd = d; best = ['tree', i]; }
      });
      if (best?.[0] === 'line') lines.splice(best[1], 1);
      else if (best?.[0] === 'ridge') ridge.splice(best[1], 1);
      else if (best?.[0] === 'tree') regions.splice(best[1], 1);
    }
  }
  return { regions, lines: lines.map(l => l.pts), ridge };
}

/** Disegno in pixel → dati della parete (unità dello schizzo) */
export function sketchWall(t, pixels, { detail, trees, style, fade = true }) {
  const china = style === 'china';
  const kx = SKETCH_W / pixels.width, ky = SKETCH_H / pixels.height;
  const conv = pts => ptsString(pts.map(([x, y]) => [x * kx, y * ky]));
  return {
    style,
    detail,
    trees,
    zones: t.regions.map(r => ({ kind: r.cls, pts: conv(r.loop) })),
    lines: t.lines.map(conv),
    ...(china ? { ridge: t.ridge.map(conv), ...(fade ? { fade: true } : {}) } : {}),
  };
}

// --- Linea calamitata ----------------------------------------------------------------------

/** Luminosità sfocata (3×3) della foto: la linea calamitata cerca il punto più scuro vicino */
export function blurredLum(pixels) {
  const { width: W, height: H, data } = pixels;
  const L = new Float32Array(W * H), out = new Float32Array(W * H).fill(255);
  for (let i = 0; i < W * H; i++) L[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    let s = 0;
    for (let d = -1; d <= 1; d++) for (let e = -1; e <= 1; e++) s += L[(y + d) * W + x + e];
    out[y * W + x] = s / 9;
  }
  return out;
}

/** Punto agganciato: il più scuro entro `reach` pixel, con una piccola penalità per la distanza */
export function snapPoint(lum, W, H, [x, y], reach = 5) {
  let best = [Math.round(x), Math.round(y)], bv = Infinity;
  for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
    const xx = Math.round(x + dx), yy = Math.round(y + dy);
    if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1 || dx * dx + dy * dy > reach * reach) continue;
    const v = lum[yy * W + xx] + Math.hypot(dx, dy) * 2;
    if (v < bv) { bv = v; best = [xx, yy]; }
  }
  return best;
}

/** Linea finita: tolti i punti superflui (resta morbida come le altre linee) */
export const tidyLine = pts => simplifyLine(pts, 0.8);
