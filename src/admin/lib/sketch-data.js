// Schizzo nell'editor: dal formato di lavoro (parti normalizzate) al file YAML e
// operazioni che tengono insieme soste dello schizzo e tiri della relazione.
import { DEFAULT_STYLE, PHOTO_SHIFT_MAX, sketchParts, sizeValue, markCount, VARIANT_FIELDS, WALL_STYLE_KEYS } from '../../lib/sketch.js';

const r1 = n => Math.round(n * 10) / 10;
const r2 = n => Math.round(n * 100) / 100;
// Stessi limiti dello schema (src/content.config.ts): fino a tre volte la cornice
const clampX = x => Math.max(-480, Math.min(720, r1(x)));
const clampY = y => Math.max(-460, Math.min(690, r1(y)));
const pt = p => [clampX(p[0]), clampY(p[1])];
// Spostamento della foto entro il limite accettato dalla pubblicazione
const shift = v => Math.max(-PHOTO_SHIFT_MAX, Math.min(PHOTO_SHIFT_MAX, r2(v || 0)));
// Etichetta spostata a mano: centro del testo rispetto al punto, entro una cornice di distanza
const labelOffset = a => [Math.max(-240, Math.min(240, r1(a[0]))), Math.max(-230, Math.min(230, r1(a[1])))];

/** Una parte dello schizzo come si scrive nel file (solo le chiavi usate) */
export function serializePart(p) {
  const o = {};
  if (p.label && p.label.trim()) o.label = p.label.trim();
  if (p.photo && p.photo.src) {
    const ph = { src: p.photo.src, zoom: r2(p.photo.zoom ?? 1) };
    if (p.photo.ox !== undefined || p.photo.oy !== undefined) { ph.ox = shift(p.photo.ox); ph.oy = shift(p.photo.oy); }
    else { if (p.photo.x !== undefined) ph.x = p.photo.x; if (p.photo.y !== undefined) ph.y = p.photo.y; }
    o.photo = ph;
  }
  if (p.route && p.route.length >= 2) o.route = p.route.map(pt);
  const lines = (p.lines || []).filter(l => l.points && l.points.length >= 2);
  if (lines.length) o.lines = lines.map(l => {
    const q = { kind: l.kind };
    // varianti: nome, grado, lunghezza, sosta di partenza e descrizione (solo quelli scritti)
    if (l.kind === 'variante') {
      for (const f of VARIANT_FIELDS) { const v = String(l[f] ?? '').trim(); if (v) q[f] = v; }
      if (Array.isArray(l.badgeAt)) q.badgeAt = labelOffset(l.badgeAt);
      else if (l.badgePos) q.badgePos = l.badgePos;
    }
    q.points = l.points.map(pt);
    return q;
  });
  if (p.stations && p.stations.length) {
    o.stations = p.stations.map(s => {
      const st = { x: clampX(s.x), y: clampY(s.y), label: s.label || '', kind: s.kind || 'sosta' };
      if (st.kind === 'sosta' && Number.isInteger(s.pitchIndex)) st.pitchIndex = s.pitchIndex;
      if (st.kind === 'calata') {
        if (s.rappel && String(s.rappel).trim()) st.rappel = String(s.rappel).trim();
        if (s.anchor && String(s.anchor).trim()) st.anchor = String(s.anchor).trim();
      }
      if (Array.isArray(s.labelAt)) st.labelAt = labelOffset(s.labelAt);
      else if (s.labelPos) st.labelPos = s.labelPos;
      return st;
    });
  }
  if (p.marks && p.marks.length) o.marks = p.marks.map(m => ({ x: clampX(m.x), y: clampY(m.y), type: m.type, ...(m.type === 'chiodo' && markCount(m.n) ? { n: markCount(m.n) } : {}) }));
  if (p.crux && p.crux.length) o.crux = p.crux.map(c => ({ x: clampX(c.x), y: clampY(c.y), grade: String(c.grade ?? '').trim() }));
  if (p.wall && ((p.wall.zones || []).length || (p.wall.lines || []).length || (p.wall.labels || []).length)) {
    o.wall = { style: WALL_STYLE_KEYS.includes(p.wall.style) ? p.wall.style : 'classico', detail: p.wall.detail || 2 };
    if ([0, 1, 2, 3].includes(p.wall.trees)) o.wall.trees = p.wall.trees;
    if (p.wall.off) o.wall.off = true;
    if (p.wall.show === 'entrambi') o.wall.show = 'entrambi';
    if (p.wall.show === 'entrambi' && p.wall.start === 'disegno') o.wall.start = 'disegno';
    o.wall.zones = (p.wall.zones || []).map(z => ({ kind: z.kind, pts: z.pts }));
    o.wall.lines = (p.wall.lines || []).slice();
    const labels = (p.wall.labels || []).filter(l => String(l.text ?? '').trim());
    if (labels.length) o.wall.labels = labels.map(l => ({ x: Math.round(l.x * 10) / 10, y: Math.round(l.y * 10) / 10, text: String(l.text).trim() }));
    if (o.wall.style === 'china') {
      if ((p.wall.ridge || []).length) o.wall.ridge = p.wall.ridge.slice();
      if (p.wall.fade) o.wall.fade = true;
    }
  }
  const segLabels = (p.segLabels || []).filter(l => Number.isInteger(l.pitchIndex) && (l.pos || Array.isArray(l.at)));
  if (segLabels.length) o.segLabels = segLabels.map(l => (Array.isArray(l.at) ? { pitchIndex: l.pitchIndex, at: labelOffset(l.at) } : { pitchIndex: l.pitchIndex, pos: l.pos }));
  return o;
}

/** Parti da salvare: quelle vuote (senza foto né disegno) si scartano */
export function serializeParts(parts) {
  return (parts || []).map(serializePart).filter(o => Object.keys(o).some(k => k !== 'label'));
}

/** Aspetto da salvare: niente se è quello di partenza */
export function serializeStyle(style) {
  if (!style) return undefined;
  const s = { ...DEFAULT_STYLE, ...style };
  const size = v => Math.min(5, Math.max(1, Math.round(v || 3)));
  const out = { width: size(s.width), dashed: !!s.dashed, color: s.color, byGrade: !!s.byGrade, labels: !!s.labels };
  if (s.pitchBar) out.pitchBar = true;
  // Dimensioni di testo e soste: scritte solo se diverse dal normale (3)
  if (sizeValue(s.textSize) !== 3) out.textSize = sizeValue(s.textSize);
  if (sizeValue(s.dotSize) !== 3) out.dotSize = sizeValue(s.dotSize);
  if (sizeValue(s.markSize) !== 3) out.markSize = sizeValue(s.markSize);
  return Object.keys(DEFAULT_STYLE).every(k => (out[k] ?? DEFAULT_STYLE[k]) === DEFAULT_STYLE[k]) ? undefined : out;
}

/** Parti dello schizzo di una scheda, pronte per il file (anche dalle schede del vecchio formato) */
export const routeSketchParts = d => serializeParts(sketchParts(d));

/** Etichetta automatica "S3" che segue il tiro quando cambia numero */
function relabel(s, from, to) {
  return s.label === `S${from + 1}` ? `S${to + 1}` : s.label;
}

/**
 * Soste ricollegate dopo una modifica all'elenco dei tiri (eliminati, spostati):
 * mapping[i] = nuovo indice del tiro i, oppure undefined se il tiro non c'è più.
 * Le soste di un tiro eliminato restano sullo schizzo, senza tiro.
 */
export function remapStations(parts, mapping) {
  return parts.map(p => ({
    ...p,
    stations: (p.stations || []).map(s => {
      if (s.kind !== 'sosta' || !Number.isInteger(s.pitchIndex)) return s;
      const to = mapping[s.pitchIndex];
      if (to === s.pitchIndex) return s;
      const n = { ...s, label: to === undefined ? s.label : relabel(s, s.pitchIndex, to) };
      if (to === undefined) delete n.pitchIndex; else n.pitchIndex = to;
      return n;
    }),
    // Scritte dei tiri sistemate a mano: seguono il loro tiro (quelle di un tiro eliminato spariscono)
    segLabels: (p.segLabels || []).filter(l => mapping[l.pitchIndex] !== undefined).map(l => ({ ...l, pitchIndex: mapping[l.pitchIndex] })),
  }));
}

/**
 * Corrispondenza tra due elenchi di tiri (prima e dopo una modifica con l'elenco a schede
 * dell'editor): i tiri non toccati sono gli stessi oggetti; un tiro modificato resta al suo posto.
 */
export function pitchMapping(before, after) {
  const map = {};
  before.forEach((p, i) => {
    const j = after.indexOf(p);
    if (j !== -1) map[i] = j;
    else if (after.length === before.length && !before.includes(after[i])) map[i] = i;
  });
  return map;
}

/** Numero in metri da una lunghezza scritta a mano ("30 m", "35-40m", "25") */
export function meters(text) {
  const m = /(\d+(?:[.,]\d+)?)(?:\s*[-–/]\s*(\d+(?:[.,]\d+)?))?/.exec(String(text || ''));
  if (!m) return null;
  return Number((m[2] || m[1]).replace(',', '.'));
}

/** Somma delle lunghezze dei tiri; missing = tiri senza una lunghezza leggibile */
export function pitchesTotal(pitches) {
  let total = 0, missing = 0;
  for (const p of pitches || []) {
    const m = meters(p.length);
    if (m === null) missing++; else total += m;
  }
  return { total: Math.round(total), missing };
}
