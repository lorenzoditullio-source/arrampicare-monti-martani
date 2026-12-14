// Geometria dello schizzo della via, condivisa tra la guida (build) e l'editor.
// Coordinate nello spazio dello schizzo: x 0–240, y 0–230.

export const SKETCH_W = 240;
export const SKETCH_H = 230;
/** Spostamento massimo della foto di sfondo, in % della cornice (anche nello schema dei dati) */
export const PHOTO_SHIFT_MAX = 3000;

/** Curva morbida (Catmull-Rom → Bézier) che passa per tutti i punti. */
export function smoothPath(points) {
  if (!points || points.length === 0) return '';
  const f = n => Math.round(n * 10) / 10;
  if (points.length === 1) return `M${f(points[0][0])} ${f(points[0][1])}`;
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** Come smoothPath, per un contorno chiuso (zone del disegno della parete) */
export function smoothClosedPath(points) {
  const n = points?.length || 0;
  if (n < 3) return '';
  const f = v => Math.round(v * 10) / 10;
  let d = `M${f(points[0][0])} ${f(points[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d} Z`;
}

/** Riduce i punti di un tratto disegnato a mano (Ramer–Douglas–Peucker). */
export function simplify(points, epsilon = 1.6) {
  if (points.length < 3) return points;
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  let dmax = 0;
  let idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = Math.abs(dy * points[i][0] - dx * points[i][1] + b[0] * a[1] - b[1] * a[0]) / len;
    if (d > dmax) { dmax = d; idx = i; }
  }
  if (dmax <= epsilon) return [a, b];
  const left = simplify(points.slice(0, idx + 1), epsilon);
  return left.slice(0, -1).concat(simplify(points.slice(idx), epsilon));
}

/** Punto della linea più vicino a (x, y), se entro maxDist; altrimenti null. */
export function nearestOnLine(points, x, y, maxDist = 18) {
  if (!points || points.length < 2) return null;
  let best = null;
  let bd = Infinity;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[i + 1];
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
    const px = ax + t * vx;
    const py = ay + t * vy;
    const d = Math.hypot(px - x, py - y);
    if (d < bd) { bd = d; best = [Math.round(px), Math.round(py)]; }
  }
  return bd <= maxDist ? best : null;
}

/** Linea da disegnare: il tracciato se presente, altrimenti i segmenti tra le soste. */
export function sketchLine(route, stations) {
  if (route && route.length >= 2) return route;
  return (stations || []).map(s => [s.x, s.y]);
}

// ---------------------------------------------------------------------------
// Foto di sfondo: inquadratura (zoom + spostamento)
// ---------------------------------------------------------------------------

const FRAME_AR = SKETCH_W / SKETCH_H;

/**
 * Misure della foto a zoom 1, in frazioni della cornice: a zoom 1 la foto riempie la cornice
 * («cover»), quindi una foto più larga della cornice sborda ai lati e una più alta sopra e
 * sotto. aspect = larghezza / altezza della foto (sconosciuto: come la cornice).
 */
export function photoBox(aspect) {
  const a = Number(aspect) > 0 ? Number(aspect) : FRAME_AR;
  return { w: Math.max(1, a / FRAME_AR), h: Math.max(1, FRAME_AR / a) };
}

/**
 * Zoom minimo: la foto intera dentro la cornice («contain»), con bande scure ai lati.
 * Arrotondato per difetto (lo zoom si salva con due decimali): la foto resta tutta visibile.
 */
export function minPhotoZoom(aspect) {
  const b = photoBox(aspect);
  return Math.min(1, Math.floor((100 / Math.max(b.w, b.h)) + 1e-9) / 100);
}

/**
 * Inquadratura della foto: zoom z (1 = riempie la cornice; meno di 1 = foto intera con bande)
 * e spostamento ox, oy in % della cornice.
 * Le schede salvate prima dello spostamento usano un "punto fermo" x, y (in %):
 * scalare attorno a un punto equivale a scalare al centro e spostare di (1 − z)(x − 50).
 */
export function photoFrame(photo) {
  const z = Math.max(0.1, Number(photo?.zoom) || 1);
  if (photo && (photo.ox !== undefined || photo.oy !== undefined)) return { z, ox: Number(photo.ox) || 0, oy: Number(photo.oy) || 0 };
  const x = photo?.x ?? 50;
  const y = photo?.y ?? 50;
  const r = n => Math.round(n * 100) / 100;
  return { z, ox: r((1 - z) * (x - 50)) || 0, oy: r((1 - z) * (y - 50)) || 0 };
}

/**
 * Zoom e spostamento ammessi. Dove la foto è più grande della cornice la si sposta fino ai
 * suoi bordi (anche le parti tagliate a zoom 1, es. i lati di una foto larga), senza lasciare
 * vuoti; dove è più piccola (zoom sotto 1) la si sposta dentro la cornice.
 * Lo spostamento non supera PHOTO_SHIFT_MAX: basta fino a foto larghe 10 volte l'altezza a
 * zoom 6; oltre, i bordi estremi di un panorama non si raggiungono.
 */
export function clampFrame({ z, ox, oy }, aspect) {
  const b = photoBox(aspect);
  const zz = Math.min(6, Math.max(minPhotoZoom(aspect), z));
  const mx = Math.min(PHOTO_SHIFT_MAX, Math.abs(zz * b.w - 1) * 50);
  const my = Math.min(PHOTO_SHIFT_MAX, Math.abs(zz * b.h - 1) * 50);
  const r = n => Math.round(n * 100) / 100;
  return { z: r(zz), ox: r(Math.max(-mx, Math.min(mx, ox))) || 0, oy: r(Math.max(-my, Math.min(my, oy))) || 0 };
}

/**
 * Stile CSS della foto di sfondo (stesso risultato nella guida, nella stampa e nell'editor).
 * La foto ha le sue proporzioni vere (aspect = larghezza / altezza), centrata nella cornice
 * più lo spostamento, e ingrandita di z: così si vede anche quello che a zoom 1 sborda.
 */
export function sketchPhotoStyle(photo, aspect) {
  const { z, ox, oy } = photoFrame(photo);
  const b = photoBox(aspect);
  const pc = n => Math.round(n * 10000) / 100;
  return `position:absolute;left:calc(50% + ${ox}%);top:calc(50% + ${oy}%);width:${pc(b.w)}%;height:${pc(b.h)}%;max-width:none;object-fit:cover;transform-origin:50% 50%;transform:translate(-50%,-50%) scale(${z});`;
}

/**
 * Dove sta la foto nello schizzo (unità dello schizzo, SKETCH_W × SKETCH_H): lo stesso
 * posto di sketchPhotoStyle, per disegnarla su un canvas (cartolina della salita)
 */
export function sketchPhotoRect(photo, aspect) {
  const { z, ox, oy } = photoFrame(photo);
  const b = photoBox(aspect);
  const w = b.w * SKETCH_W * z, h = b.h * SKETCH_H * z;
  const r = n => Math.round(n * 100) / 100;
  return { x: r(SKETCH_W * (0.5 + ox / 100) - w / 2), y: r(SKETCH_H * (0.5 + oy / 100) - h / 2), w: r(w), h: r(h) };
}

/** Riquadro della linea di salita e delle soste (unità dello schizzo); null se non c'è */
export function climbBox(part) {
  const pts = [...climbingLine(part), ...part.stations.filter(s => s.kind !== 'calata').map(s => [s.x, s.y])]
    .filter(p => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!pts.length) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/**
 * Riporta un punto dello schizzo da un'inquadratura a un'altra, così il disegno resta
 * agganciato alla parete quando la foto viene spostata o ingrandita.
 */
export function reframePoint([x, y], from, to) {
  const a = photoFrame(from), b = photoFrame(to);
  const cx = SKETCH_W / 2, cy = SKETCH_H / 2;
  const px = cx + (x - cx - (a.ox * SKETCH_W) / 100) / a.z;
  const py = cy + (y - cy - (a.oy * SKETCH_H) / 100) / a.z;
  const r = n => Math.round(n * 10) / 10;
  return [r(cx + (b.ox * SKETCH_W) / 100 + b.z * (px - cx)), r(cy + (b.oy * SKETCH_H) / 100 + b.z * (py - cy))];
}

/** Tutto il disegno di una parte riportato nella nuova inquadratura. */
export function reframePart(part, from, to) {
  const P = p => reframePoint(p, from, to);
  const XY = o => { const [x, y] = P([o.x, o.y]); return { ...o, x, y }; };
  return {
    ...part,
    route: part.route.map(P),
    lines: part.lines.map(l => ({ ...l, points: l.points.map(P) })),
    stations: part.stations.map(XY),
    marks: part.marks.map(XY),
    crux: part.crux.map(XY),
    // il disegno della parete viene dalla foto: la segue come il resto
    wall: part.wall && {
      ...part.wall,
      zones: part.wall.zones.map(z => ({ ...z, pts: ptsString(parsePts(z.pts).map(P)) })),
      lines: part.wall.lines.map(l => ptsString(parsePts(l).map(P))),
      labels: (part.wall.labels || []).map(XY),
    },
  };
}

// ---------------------------------------------------------------------------
// Disegno della parete (al posto della foto): zone e linee ricavate dalla foto con
// src/lib/wall-trace.js, poi ritoccabili nell'editor. Punti come testo "x,y x,y …"
// (unità dello schizzo): nel file occupano poco.
// ---------------------------------------------------------------------------

/** Colori dei due stili: classico (come le relazioni stampate) e scuro (come lo schizzo) */
export const WALL_STYLES = {
  classico: { bg: '#ffffff', rock: '#e4e4e2', mid: '#c2c2bf', dark: '#8e8e8a', veg: '#6aa84f', scree: '#f5f5f4', dots: '#78716c', edge: '#1c1917', inner: '#1c1917', line: '#1c1917', halo: '#ffffff' },
  scuro: { bg: '#292524', rock: '#78716c', mid: '#5f5954', dark: '#44403c', veg: '#3a4532', scree: '#57534e', dots: '#d6d3d1', edge: '#e7e5e4', inner: '#a8a29e', line: '#f5f5f4', halo: '#1c1917' },
  // a china: tutto bianco e nero, come le relazioni disegnate a mano
  china: { bg: '#ffffff', rock: '#ffffff', mid: '#ffffff', dark: '#ffffff', veg: '#ffffff', scree: '#ffffff', dots: '#1c1917', edge: '#1c1917', inner: '#1c1917', line: '#1c1917', halo: '#ffffff' },
};
export const WALL_STYLE_KEYS = ['classico', 'scuro', 'china'];
/** Tipi di zona, nell'ordine in cui si disegnano (le ombre della roccia sopra la roccia) */
export const WALL_ZONES = ['veg', 'rock', 'mid', 'dark', 'scree'];
export const WALL_ZONE_NAMES = { veg: 'Vegetazione', rock: 'Roccia chiara', mid: 'Roccia in ombra', dark: 'Roccia scura', scree: 'Ghiaione' };

export const parsePts = str => String(str || '').trim().split(/\s+/).filter(Boolean)
  .map(p => p.split(',').map(Number)).filter(p => p.length === 2 && p.every(Number.isFinite));
export const ptsString = pts => pts.map(([x, y]) => `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`).join(' ');

/** La parte ha un disegno della parete (zone, linee o scritte) */
export const wallDrawn = part => !!(part?.wall && (part.wall.zones.length || part.wall.lines.length || part.wall.labels?.length));

/**
 * Cosa si vede nella guida: 'disegno' (al posto della foto), 'foto' (disegno nascosto),
 * 'entrambi' (foto e disegno con un tasto per passare dall'una all'altro) o 'none' (niente disegno).
 */
export function wallMode(part) {
  if (!wallDrawn(part)) return 'none';
  if (part.wall.show === 'entrambi' && part.photo) return 'entrambi';
  return part.wall.off ? 'foto' : 'disegno';
}
/** Con foto e disegno: la vista con cui si apre la scheda */
export const wallStart = part => (part?.wall?.start === 'disegno' ? 'disegno' : 'foto');

/** Lo schizzo mostra (all'apertura) il disegno della parete al posto della foto */
export const wallShown = part => {
  const m = wallMode(part);
  return m === 'disegno' || (m === 'entrambi' && wallStart(part) === 'disegno');
};

/** La parte vista sulla foto o sul disegno (per disegnare le due viste di «entrambi») */
export const partInView = (part, view) => (part?.wall
  ? { ...part, wall: { ...part.wall, show: undefined, start: undefined, off: view === 'foto' } }
  : part);

function normalizeWall(w) {
  if (!w || (!Array.isArray(w.zones) && !Array.isArray(w.lines))) return undefined;
  const o = {
    style: WALL_STYLE_KEYS.includes(w.style) ? w.style : 'classico',
    detail: [1, 2, 3].includes(w.detail) ? w.detail : 2,
    ...([0, 1, 2, 3].includes(w.trees) ? { trees: w.trees } : {}),
    zones: (w.zones || []).filter(z => z && WALL_ZONES.includes(z.kind) && z.pts).map(z => ({ kind: z.kind, pts: String(z.pts) })),
    lines: (w.lines || []).map(String).filter(Boolean),
    // scritte sulla parete (es. «LA ROCCA»), in unità dello schizzo
    labels: (w.labels || []).filter(l => l && String(l.text ?? '').trim() && Number.isFinite(Number(l.x)) && Number.isFinite(Number(l.y)))
      .map(l => ({ x: Number(l.x), y: Number(l.y), text: String(l.text).trim() })),
  };
  if (w.style === 'china') {
    const ridge = (w.ridge || []).map(String).filter(Boolean);
    if (ridge.length) o.ridge = ridge;
    if (w.fade) o.fade = true;
  }
  if (w.off) o.off = true;
  if (w.show === 'entrambi') o.show = 'entrambi';
  if (w.start === 'disegno') o.start = 'disegno';
  return o;
}

// ---------------------------------------------------------------------------
// Formato dello schizzo: parti e aspetto
// ---------------------------------------------------------------------------

// Linee da disegnare. «feature»: forme della parete lunghe (canale, camino, diedro…),
// disegnate lungo il tratto come nella simbologia delle guide stampate
export const LINE_KINDS = {
  via: { label: 'Via', color: null },
  variante: { label: 'Variante', color: '#facc15' },
  discesa: { label: 'Discesa', color: '#60a5fa' },
  fuga: { label: 'Via di fuga', color: '#ef4444' },
  nascosto: { label: 'Itinerario nascosto', color: null },
  ferrata: { label: 'Via ferrata', color: null },
  canale: { label: 'Canale', color: null, feature: true },
  camino: { label: 'Camino', color: null, feature: true },
  diedro: { label: 'Diedro', color: null, feature: true },
  colatoio: { label: 'Colatoio', color: null, feature: true },
  colata: { label: 'Colata nera', color: null, feature: true },
  cengia: { label: 'Cengia', color: null, feature: true },
  placca: { label: 'Placca', color: null, feature: true },
};
export const LINE_KIND_KEYS = Object.keys(LINE_KINDS);

// Simboli da mettere con un tocco (misura fissa), con i disegni della simbologia delle guide
export const MARK_TYPES = {
  fix: 'Spit / chiodo resinato',
  espansione: 'Chiodo cementato o ad espansione',
  chiodo: "Chiodo normale d'alpinismo",
  staz: 'Sosta attrezzata',
  albsosta: 'Sosta su albero',
  friend: 'Friend / nut',
  clessidra: 'CL clessidra, sasso incastrato, strozzatura',
  cuneo: 'CN cuneo di legno',
  spuntone: 'SP spuntone',
  blocco: 'Blocco incastrato',
  fessura: 'Fessura',
  tetto: 'Tetto',
  strapiombo: 'Strapiombo',
  nicchia: 'Nicchia',
  forcella: 'Forcella',
  albero: 'Albero',
  mugo: 'Mugo',
  erba: 'Erba',
};
export const MARK_TYPE_KEYS = Object.keys(MARK_TYPES);
/** Numero di chiodi scritto accanto al simbolo del chiodo («P8»), da 1 a 99 */
export const markCount = v => (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 99 ? Number(v) : undefined);

export const LINE_COLORS = [['Arancione', '#f97316'], ['Giallo', '#facc15'], ['Rosso', '#ef4444'], ['Bianco', '#ffffff']];
export const DEFAULT_STYLE = { width: 3, dashed: true, color: '#f97316', byGrade: false, labels: false, pitchBar: false, textSize: 3, dotSize: 3, markSize: 3 };
const WIDTHS = [1.3, 1.9, 2.6, 3.5, 4.6];
// Testo, pallini e simboli: misure da -1 (minima) a 5; 3 = normale. Le misure -1 e 0 sono
// più piccole della vecchia minima (1): gli schizzi già salvati restano uguali.
export const SIZE_MIN = -1;
const TEXT_SCALES = [0.5, 0.6, 0.7, 0.85, 1, 1.2, 1.45];
const DOT_SCALES = [0.35, 0.45, 0.6, 0.8, 1, 1.25, 1.55];
const MARK_SCALES = [0.3, 0.4, 0.55, 0.75, 1, 1.25, 1.55];
const step = v => Math.min(5, Math.max(1, Math.round(v || 3))) - 1;
/** Misura (da -1 a 5, 3 se manca) → posizione nelle scale */
export const sizeValue = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(5, Math.max(SIZE_MIN, Math.round(Number(v)))) : 3);
const sizeStep = v => sizeValue(v) - SIZE_MIN;

/** Aspetto dello schizzo con i valori di partenza */
export function sketchStyleOf(d) {
  return { ...DEFAULT_STYLE, ...(d?.sketchStyle || {}) };
}

/** Spessore della linea della via (unità dello schizzo) */
export const lineWidth = style => WIDTHS[step(style.width)];

/** Fattore per le scritte (nomi delle soste, tiri, passi chiave): 1 = normale */
export const textScale = style => TEXT_SCALES[sizeStep(style.textSize)];

/** Fattore per i pallini delle soste (attacco, soste, calate): 1 = normale */
export const dotScale = style => DOT_SCALES[sizeStep(style.dotSize)];

/** Fattore per i simboli (fix, clessidre, tetti…): 1 = normale */
export const markScale = style => MARK_SCALES[sizeStep(style.markSize)];

function normalizeStation(s) {
  const kind = s.kind || (s.pitchIndex === undefined && /^attacco/i.test(s.label || '') ? 'attacco' : 'sosta');
  const o = { x: s.x, y: s.y, label: s.label ?? '', kind };
  if (kind === 'sosta' && Number.isInteger(s.pitchIndex)) o.pitchIndex = s.pitchIndex;
  if (kind === 'calata') { o.rappel = s.rappel || ''; o.anchor = s.anchor || ''; }
  // Etichetta sistemata a mano: lato scelto oppure posizione esatta (centro rispetto al punto)
  if (Array.isArray(s.labelAt) && s.labelAt.length === 2) o.labelAt = [Number(s.labelAt[0]) || 0, Number(s.labelAt[1]) || 0];
  else if (s.labelPos) o.labelPos = s.labelPos;
  return o;
}

/** Scritte dei tiri sistemate a mano */
const normalizeSegLabels = list => (list || []).filter(l => l && Number.isInteger(l.pitchIndex) && (l.pos || Array.isArray(l.at)))
  .map(l => (Array.isArray(l.at) ? { pitchIndex: l.pitchIndex, at: [Number(l.at[0]) || 0, Number(l.at[1]) || 0] } : { pitchIndex: l.pitchIndex, pos: l.pos }));

/** Campi facoltativi di una variante (nome, grado, lunghezza, sosta di partenza, descrizione) */
export const VARIANT_FIELDS = ['name', 'grade', 'length', 'from', 'desc'];

function normalizeLine(l) {
  const o = { kind: l.kind, points: l.points.map(q => [q[0], q[1]]) };
  if (l.kind === 'variante') {
    for (const f of VARIANT_FIELDS) { const v = String(l[f] ?? '').trim(); if (v) o[f] = v; }
    // Bollino «V1» sistemato a mano: lato scelto oppure posizione esatta (centro rispetto a metà linea)
    if (Array.isArray(l.badgeAt) && l.badgeAt.length === 2) o.badgeAt = [Number(l.badgeAt[0]) || 0, Number(l.badgeAt[1]) || 0];
    else if (l.badgePos) o.badgePos = l.badgePos;
  }
  return o;
}

/** Variante con un nome: ha il bollino V1, V2… sullo schizzo e compare nell'elenco «Varianti» */
export const isNamedVariant = l => l?.kind === 'variante' && !!String(l.name || '').trim();

/** Varianti con nome nelle parti precedenti (si numerano V1, V2… di seguito in tutte le parti) */
export const variantStartOf = (parts, k) => parts.slice(0, k).reduce((n, p) => n + p.lines.filter(isNamedVariant).length, 0);

/** Elenco delle varianti con nome di tutte le parti, nell'ordine dei bollini */
export function routeVariants(parts) {
  const out = [];
  parts.forEach((p, k) => p.lines.forEach((l, j) => {
    if (!isNamedVariant(l)) return;
    out.push({ index: out.length, code: `V${out.length + 1}`, part: k, line: j, name: l.name, grade: l.grade || '', length: l.length || '', from: l.from || '', desc: l.desc || '' });
  }));
  return out;
}

export function normalizePart(p = {}) {
  return {
    label: p.label || '',
    photo: p.photo && p.photo.src ? p.photo : undefined,
    route: (p.route || []).map(q => [q[0], q[1]]),
    lines: (p.lines || []).filter(l => l && l.points && l.points.length >= 2 && LINE_KINDS[l.kind]).map(normalizeLine),
    stations: (p.stations || []).map(normalizeStation),
    marks: (p.marks || []).filter(m => m && MARK_TYPES[m.type]).map(m => {
      const o = { x: m.x, y: m.y, type: m.type };
      const n = m.type === 'chiodo' ? markCount(m.n) : undefined;
      if (n) o.n = n;
      return o;
    }),
    crux: (p.crux || []).map(c => ({ x: c.x, y: c.y, grade: String(c.grade ?? '') })),
    segLabels: normalizeSegLabels(p.segLabels),
    wall: normalizeWall(p.wall),
  };
}

/**
 * Parti dello schizzo di una via. Le schede salvate prima delle parti (route, svgPath,
 * sketchPhoto) diventano una parte sola, con le stesse soste e lo stesso tracciato.
 */
export function sketchParts(d) {
  if (Array.isArray(d?.sketchParts) && d.sketchParts.length) return d.sketchParts.map(normalizePart);
  const legacy = { photo: d?.sketchPhoto, route: d?.route || [], stations: d?.svgPath || [] };
  if (!legacy.photo?.src && legacy.route.length === 0 && legacy.stations.length === 0) return [];
  return [normalizePart(legacy)];
}

export const partHasDrawing = p => p.route.length >= 2 || p.stations.length > 0 || p.lines.length > 0 || p.marks.length > 0 || p.crux.length > 0;

/**
 * Nome da mostrare per una sosta. Le calate si numerano D1, D2… di seguito in tutte le
 * parti: calataStart = calate delle parti precedenti.
 */
export function stationLabel(s, part, calataStart = 0) {
  if (s.label) return s.label;
  if (s.kind === 'attacco') return 'Attacco';
  if (s.kind === 'calata') return `D${calataStart + part.stations.filter(q => q.kind === 'calata').indexOf(s) + 1}`;
  return Number.isInteger(s.pitchIndex) ? `S${s.pitchIndex + 1}` : 'S';
}

// ---------------------------------------------------------------------------
// Tiri sulla linea della via
// ---------------------------------------------------------------------------

/** Linea di salita: il tracciato disegnato, altrimenti le soste unite (senza le calate) */
export function climbingLine(part) {
  if (part.route.length >= 2) return part.route;
  return part.stations.filter(s => s.kind !== 'calata').map(s => [s.x, s.y]);
}

function cumulative(line) {
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  return cum;
}

/** Distanza lungo la linea del punto della linea più vicino a p */
function project(line, cum, [x, y]) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i], [bx, by] = line[i + 1];
    const vx = bx - ax, vy = by - ay, len2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / len2));
    const d = Math.hypot(ax + t * vx - x, ay + t * vy - y);
    if (d < bd) { bd = d; best = cum[i] + t * (cum[i + 1] - cum[i]); }
  }
  return best;
}

function pointAt(line, cum, s) {
  for (let i = 0; i < line.length - 1; i++) {
    if (s <= cum[i + 1] || i === line.length - 2) {
      const t = cum[i + 1] === cum[i] ? 0 : Math.max(0, Math.min(1, (s - cum[i]) / (cum[i + 1] - cum[i])));
      return [line[i][0] + t * (line[i + 1][0] - line[i][0]), line[i][1] + t * (line[i + 1][1] - line[i][1])];
    }
  }
  return line[line.length - 1];
}

/** Pezzo della linea tra due distanze */
function subpath(line, cum, s0, s1) {
  const out = [pointAt(line, cum, s0)];
  for (let i = 1; i < line.length - 1; i++) if (cum[i] > s0 && cum[i] < s1) out.push(line[i]);
  out.push(pointAt(line, cum, s1));
  return out.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

/**
 * La linea della via divisa per tiro: ogni sosta collegata a un tiro chiude il suo tratto.
 * Il tratto oltre l'ultima sosta è il tiro successivo, se esiste e non ha una sua sosta
 * (pitchCount = numero di tiri della via; es. l'ultimo tiro che esce in cima).
 * `rest` sono i pezzi non assegnati a nessun tiro (prima dell'attacco, oltre l'ultimo tiro…).
 */
export function pitchSegments(part, pitchCount = 0) {
  const line = climbingLine(part);
  if (line.length < 2) return { segments: [], rest: [] };
  const cum = cumulative(line);
  const total = cum[cum.length - 1];
  const att = part.stations.find(s => s.kind === 'attacco');
  const start0 = att ? project(line, cum, [att.x, att.y]) : 0;
  const soste = part.stations
    .filter(s => s.kind === 'sosta' && Number.isInteger(s.pitchIndex))
    .map(s => ({ p: s.pitchIndex, s: project(line, cum, [s.x, s.y]) }))
    .sort((a, b) => a.p - b.p);
  const segments = [];
  let prev = start0;
  for (const st of soste) {
    if (st.s - prev > 0.5) segments.push({ pitchIndex: st.p, points: subpath(line, cum, prev, st.s) });
    if (st.s > prev) prev = st.s;
  }
  const rest = [];
  if (segments.length === 0) rest.push(line.map(p => [p[0], p[1]]));
  else {
    if (start0 > 0.5) rest.push(subpath(line, cum, 0, start0));
    if (total - prev > 0.5) {
      const next = Math.max(...soste.map(s => s.p)) + 1;
      const tail = subpath(line, cum, prev, total);
      if (next < pitchCount && !soste.some(s => s.p === next)) segments.push({ pitchIndex: next, points: tail });
      else rest.push(tail);
    }
  }
  return { segments, rest };
}

/** Punto a metà di una linea (per le scritte dei tiri) */
export function midpoint(points) {
  const cum = cumulative(points);
  return pointAt(points, cum, cum[cum.length - 1] / 2);
}

/** Calate delle parti precedenti alla parte k (per numerarle di seguito) */
export const calataStartOf = (parts, k) => parts.slice(0, k).reduce((n, p) => n + p.stations.filter(s => s.kind === 'calata').length, 0);

/** Tiri che finiscono in questa parte (indici, in ordine) */
export const partPitches = part => [...new Set(part.stations.filter(s => s.kind === 'sosta' && Number.isInteger(s.pitchIndex)).map(s => s.pitchIndex))].sort((a, b) => a - b);

// ---------------------------------------------------------------------------
// Modifica delle linee e aggancio della via alle soste
// ---------------------------------------------------------------------------

const r1 = n => Math.round(n * 10) / 10;

/** Punto a metà di ogni tratto della curva disegnata (dove aggiungere un punto) */
export function curveMidpoints(points) {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i], p1 = points[i], p2 = points[i + 1], p3 = points[i + 2] || p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    out.push([r1((p1[0] + 3 * c1[0] + 3 * c2[0] + p2[0]) / 8), r1((p1[1] + 3 * c1[1] + 3 * c2[1] + p2[1]) / 8)]);
  }
  return out;
}

/** Tratto della linea più vicino a p: indice del tratto, posizione t (0–1), distanza, punto */
export function nearestSegment(points, [x, y]) {
  let best = { i: 0, t: 0, d: Infinity, p: points[0] };
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    const vx = bx - ax, vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1)));
    const px = ax + t * vx, py = ay + t * vy;
    const d = Math.hypot(px - x, py - y);
    if (d < best.d) best = { i, t, d, p: [r1(px), r1(py)] };
  }
  return best;
}

/** Indice del punto della linea che coincide con (x, y), oppure −1 */
export const vertexAt = (points, x, y, tol = 0.6) => points.findIndex(p => Math.hypot(p[0] - x, p[1] - y) <= tol);

/** Sosta agganciata: la linea della via ha un punto proprio sul pallino */
export const isGlued = (part, s) => s.kind !== 'calata' && part.route.length >= 2 && vertexAt(part.route, s.x, s.y) !== -1;

/**
 * Linea della via agganciata alle soste: ogni sosta e l'attacco entro tol diventano un punto
 * della linea, così la linea passa esattamente dal pallino e i tiri finiscono lì.
 * Restituisce la nuova linea, le soste agganciate e quelle troppo lontane (indici).
 */
export function glueRoute(route, stations, tol = 20) {
  const r = route.map(p => [p[0], p[1]]);
  const glued = [], far = [];
  if (r.length < 2) return { route: r, glued, far };
  stations.forEach((s, idx) => {
    if (s.kind === 'calata') return;
    const q = [s.x, s.y];
    if (vertexAt(r, s.x, s.y) !== -1) { glued.push(idx); return; }
    const n = nearestSegment(r, q);
    if (n.d > tol) { far.push(idx); return; }
    const near = j => Math.hypot(r[j][0] - s.x, r[j][1] - s.y) < 2.5;
    if (near(n.i)) r[n.i] = q;
    else if (near(n.i + 1)) r[n.i + 1] = q;
    else if (n.i === 0 && n.t === 0) r.unshift(q); // prima dell'inizio della linea (es. l'attacco)
    else if (n.i === r.length - 2 && n.t === 1) r.push(q); // oltre la fine
    else r.splice(n.i + 1, 0, q);
    glued.push(idx);
  });
  return { route: r, glued, far };
}
