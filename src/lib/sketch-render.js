// Disegno SVG dello schizzo di una via: lo stesso codice per la guida (build) e per
// l'editor (anteprima e area di disegno), così quello che si vede nell'editor è
// esattamente quello che compare nella scheda.
import { smoothPath, pitchSegments, midpoint, lineWidth, textScale, dotScale, markScale, stationLabel, MARK_TYPES, LINE_KINDS, SKETCH_W, SKETCH_H } from './sketch.js';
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
 * Simbolo in SVG (forme, non caratteri: si vedono uguali su ogni telefono).
 * s = scala (1 nello schizzo, più grande nella legenda).
 */
export function markSvg(type, x, y, s = 1) {
  const W = '#ffffff', K = '#1c1917';
  const g = inner => `<g transform="translate(${n1(x)} ${n1(y)}) scale(${s})" class="sketch-mark" data-mark="${esc(type)}">${inner}</g>`;
  const stroke = (d, w = 1.6) => `<path d="${d}" fill="none" stroke="${K}" stroke-width="${n1(w + 1.6)}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${W}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  switch (type) {
    case 'fix': return g(`<circle r="2.3" fill="${W}" stroke="${K}" stroke-width="1.1"/>`);
    case 'chiodo': return g(`<path d="M0 -3 L2.8 2.2 L-2.8 2.2 Z" fill="${W}" stroke="${K}" stroke-width="1.1" stroke-linejoin="round"/>`);
    case 'staz': return g(`${stroke('M-2.6 0 Q0 3 2.6 0', 1)}<circle cx="-2.6" r="1.7" fill="${W}" stroke="${K}" stroke-width="1"/><circle cx="2.6" r="1.7" fill="${W}" stroke="${K}" stroke-width="1"/>`);
    case 'albsosta': return g(`<rect x="-0.7" y="0.5" width="1.4" height="3.2" fill="#78350f"/><circle cy="-1" r="3.2" fill="#4d7c0f" stroke="${W}" stroke-width="0.9"/><circle cx="3.6" cy="2.8" r="1.6" fill="none" stroke="${W}" stroke-width="1.1"/>`);
    case 'albero': return g(`<rect x="-0.7" y="0.5" width="1.4" height="3.2" fill="#78350f"/><circle cy="-1" r="3.2" fill="#4d7c0f" stroke="${W}" stroke-width="0.9"/>`);
    case 'clessidra': return g(`<path d="M-2.6 -3.2 H2.6 L-2.6 3.2 H2.6 Z" fill="${W}" stroke="${K}" stroke-width="1" stroke-linejoin="round"/>`);
    case 'friend': return g(`<path d="M0 -3 L3 0 L0 3 L-3 0 Z" fill="${W}" stroke="${K}" stroke-width="1" stroke-linejoin="round"/>`);
    case 'tetto': return g(stroke('M-6.5 2 Q0 -4.5 6.5 2', 1.7));
    case 'diedro': return g(stroke('M-3.5 3.5 L0 -3.5 L3.5 3.5', 1.5));
    case 'fessura': return g(stroke('M0 -5 L1.4 -2.5 L-1.4 0 L1.4 2.5 L0 5', 1.4));
    case 'camino': return g(stroke('M-1.8 -5 V5 M1.8 -5 V5', 1.4));
    case 'cengia': return g(stroke('M-6 -1 H6 M-6 1.6 H6', 1.2));
    default: return '';
  }
}

/** Freccia della calata (dentro il cerchio della sosta) */
const rappelArrow = (x, y) => `<path d="M${n1(x)} ${n1(y - 3)} V${n1(y + 2)} M${n1(x - 2.2)} ${n1(y)} L${n1(x)} ${n1(y + 2.6)} L${n1(x + 2.2)} ${n1(y)}" fill="none" stroke="#fff" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`;
const bolt = (x, y) => `<path d="M${n1(x + 0.8)} ${n1(y - 3)} L${n1(x - 1.6)} ${n1(y + 0.4)} H${n1(x)} L${n1(x - 0.8)} ${n1(y + 3)} L${n1(x + 1.8)} ${n1(y - 0.6)} H${n1(x + 0.2)} Z" fill="#1c1917"/>`;

/** Testo con alone scuro, leggibile su qualsiasi foto */
function label(x, y, text, { anchor = 'start', size = 9, fill = '#fafaf9', weight = 700, halo = true } = {}) {
  return `<text x="${n1(x)}" y="${n1(y)}" text-anchor="${anchor}" font-size="${n1(size)}" font-weight="${weight}" fill="${fill}"${halo ? ` paint-order="stroke" stroke="#1c1917" stroke-width="${n1(size * 0.29)}" stroke-linejoin="round"` : ''}>${esc(text)}</text>`;
}

/**
 * SVG di una parte dello schizzo.
 * @param {{ part, pitches?: {num, grade, length}[], style, hasPhoto?: boolean, ariaLabel?: string, className?: string }} o
 */
export function renderSketchSvg({ part, pitches = [], style, hasPhoto = false, ariaLabel = 'Schizzo della via', className = '', calataStart = 0 }) {
  const W = lineWidth(style);
  const T = textScale(style); // scritte
  const D = dotScale(style); // pallini delle soste
  const out = [];
  out.push(`<svg viewBox="0 0 ${SKETCH_W} ${SKETCH_H}" preserveAspectRatio="none" role="img" aria-label="${esc(ariaLabel)}" class="${esc(className)}" font-family="Inter, system-ui, sans-serif">`);
  if (!hasPhoto) out.push('<polygon points="15,220 45,35 195,20 225,220" fill="#292524" stroke="#44403c" stroke-width="1.5"/>');

  // Linee secondarie sotto la via
  for (const kind of ['fuga', 'discesa', 'variante']) {
    for (const l of part.lines.filter(x => x.kind === kind)) {
      const d = smoothPath(l.points), tw = Math.max(1.4, W * 0.75);
      out.push(`<path d="${d}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="${n1(tw + 1.6)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      out.push(`<path d="${d}" fill="none" stroke="${LINE_KINDS[kind].color}" stroke-width="${n1(tw)}" stroke-dasharray="${thinDash[kind](tw)}" stroke-linecap="round" stroke-linejoin="round" data-line="${kind}"/>`);
    }
  }

  // Via: divisa per tiro (colori per difficoltà e avanzamento) o tutta di un colore
  const { segments, rest } = pitchSegments(part, pitches.length);
  const all = [...rest.map(points => ({ points, color: style.color })), ...segments.map(s => ({ ...s, color: style.byGrade ? pitchColor(pitches[s.pitchIndex]?.grade) : style.color }))];
  if (hasPhoto) for (const s of all) out.push(`<path d="${smoothPath(s.points)}" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="${n1(W + 2)}" stroke-linecap="round" stroke-linejoin="round"/>`);
  for (const s of all) {
    const seg = s.pitchIndex !== undefined ? ` data-seg="${s.pitchIndex}" data-color="${s.color}" data-w="${W}" data-dash="${dashFor(W, style.dashed)}"` : '';
    out.push(`<path d="${smoothPath(s.points)}" fill="none" stroke="${s.color}" stroke-width="${W}"${style.dashed ? ` stroke-dasharray="${dashFor(W, true)}"` : ''} stroke-linecap="round" stroke-linejoin="round"${seg}/>`);
  }

  // Scritte dei tiri: "L2 · IV+ · 30 m"
  if (style.labels) {
    for (const s of segments) {
      const p = pitches[s.pitchIndex];
      if (!p) continue;
      const [mx, my] = midpoint(s.points);
      const right = mx > 165;
      const text = [p.num, p.grade, p.length].filter(Boolean).join(' · ');
      out.push(`<g data-seg-label="${s.pitchIndex}">${label(right ? mx - 8 : mx + 8, my + 2.8 * T, text, { anchor: right ? 'end' : 'start', size: 8 * T })}</g>`);
    }
  }

  const M = markScale(style);
  for (const m of part.marks) out.push(markSvg(m.type, m.x, m.y, M));

  for (const c of part.crux) {
    const text = c.grade ? String(c.grade) : '';
    const w = 9 + text.length * 4.6;
    out.push(`<g class="sketch-crux" transform="translate(${n1(c.x)} ${n1(c.y)})${T !== 1 ? ` scale(${T})` : ''}"><rect x="${n1(-w / 2)}" y="-5.5" width="${n1(w)}" height="11" rx="3" fill="#fde047" stroke="#1c1917" stroke-width="1.1"/>${bolt(-w / 2 + 4.6, 0)}${text ? `<text x="${n1(-w / 2 + 8.4)}" y="3" font-size="8" font-weight="800" fill="#1c1917">${esc(text)}</text>` : ''}</g>`);
  }

  // Soste: "sei qui" (acceso dalla pagina), cerchio, nome
  for (const s of part.stations) {
    const right = s.x > 165;
    const name = stationLabel(s, part, calataStart) + (s.kind === 'calata' && s.rappel ? ` · ${s.rappel}` : '');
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
    const gap = 6 * D + 4;
    if (name) out.push(label(right ? s.x - gap : s.x + gap, s.y + 3.2 * T, name, { anchor: right ? 'end' : 'start', size: 9 * T, fill: s.kind === 'calata' ? '#bfdbfe' : '#fafaf9' }));
    out.push('</g>');
  }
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
  for (const kind of ['variante', 'discesa', 'fuga']) {
    if (has(p => p.lines.some(l => l.kind === kind))) items.push({ key: kind, label: LINE_KINDS[kind].label, svg: swatch(LINE_KINDS[kind].color, thinDash[kind](2), 2) });
  }
  if (has(p => p.stations.some(s => s.kind === 'attacco'))) items.push({ key: 'attacco', label: 'Attacco', svg: dot('#15803d', '#ffffff') });
  if (has(p => p.stations.some(s => s.kind === 'sosta'))) items.push({ key: 'sosta', label: 'Sosta', svg: dot('#1c1917', '#fb923c') });
  if (has(p => p.stations.some(s => s.kind === 'calata'))) items.push({ key: 'calata', label: 'Calata in doppia', svg: dot('#1e3a8a', '#60a5fa', rappelArrow(0, 0)) });
  if (has(p => p.crux.length > 0)) items.push({ key: 'crux', label: 'Passo chiave', svg: `<svg viewBox="-8 -6 16 12" width="16" height="12" aria-hidden="true"><rect x="-7" y="-5" width="14" height="10" rx="3" fill="#fde047" stroke="#1c1917"/>${bolt(0, 0)}</svg>` });
  for (const type of Object.keys(MARK_TYPES)) {
    if (has(p => p.marks.some(m => m.type === type))) items.push({ key: type, label: MARK_TYPES[type], svg: icon(type) });
  }
  return items;
}
