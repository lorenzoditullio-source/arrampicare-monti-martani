// Cartolina della salita: un'immagine da condividere (storie, WhatsApp…) con la foto e la
// linea della via, o la foto della falesia e le vie della giornata, data, compagni e logo
// della guida. Qui i testi (postcardText) e il disegno su un canvas (drawPostcard): nessuna
// pagina né rete, così si crea anche senza campo. La finestra: src/scripts/postcard.js.
import { onFullDay, dayWithYear, partnersText, roleText, cleanPartners, nameKey } from './ascents.js';
import { cragRouteIndex } from './crag.js';
import { SKETCH_W, SKETCH_H } from './sketch.js';

/** Formati: «Storia» verticale (scuro) e «Quadrata» (chiaro) */
export const FORMATS = {
  storia: { w: 1080, h: 1920, label: 'Storia (verticale)' },
  quadrata: { w: 1080, h: 1080, label: 'Quadrata' },
};

/** «fino al 6a+», «fino all’8a» */
export const upTo = grade => `fino ${/^(8|11)/.test(grade) ? 'all’' : 'al '}${grade}`;

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const realGrade = g => (g && !/^n\.?\s*d\.?$/i.test(g) ? g : '');

/** Il grado più alto fra quelli di un elenco ('' se nessuno si confronta) */
export function hardest(grades) {
  let best = '', bestIndex = -Infinity;
  for (const g of grades) {
    const i = cragRouteIndex(g);
    if (typeof i === 'number' && i > bestIndex) { best = g; bestIndex = i; }
  }
  return best;
}

/** Compagni di tutte le vie, senza doppioni: prima chi c'era in più vie */
export function allPartners(items) {
  const names = cleanPartners(items.flatMap(it => it.partners || []));
  const times = name => items.filter(it => (it.partners || []).some(p => nameKey(p) === nameKey(name))).length;
  return names.map((name, i) => ({ name, i, n: times(name) })).sort((a, b) => b.n - a.n || a.i - b.i).map(x => x.name);
}

/**
 * Testi della cartolina.
 * card: { kind: 'via' | 'falesia', name, facts ('V+ · 105 m · 4 tiri'), area }
 * day: { date, items: [{ name, grade, band, partners, role }] } (via: una sola voce)
 * show: { date, partners, role } scelte nella finestra
 */
export function postcardText(card, day, show = {}) {
  const items = day.items || [];
  const partners = show.partners ? allPartners(items) : [];
  const withWho = partners.length ? `con ${partnersText(partners)}` : '';
  if (card.kind === 'falesia') {
    const grades = items.map(it => realGrade(it.grade)).filter(Boolean);
    const top = items.length === 1 ? grades[0] || '' : hardest(grades);
    return {
      chip: show.date && day.date ? dayWithYear(day.date) : 'Giornata in falesia',
      kicker: show.date && day.date ? 'Giornata in falesia' : '',
      title: card.name,
      accent: [count(items.length, 'via', 'vie'), top ? (items.length === 1 ? top : upTo(top)) : '', withWho].filter(Boolean).join(' · '),
      meta: '',
      rows: items.map(it => ({ name: it.name, grade: realGrade(it.grade), band: it.band || '', role: show.role ? roleText(it.role) : '' })),
    };
  }
  const it = items[0] || {};
  return {
    chip: show.date && day.date ? `Salita ${onFullDay(day.date)}` : 'Via salita',
    kicker: '',
    title: card.name,
    accent: card.facts || '',
    meta: [card.area, withWho, show.role ? roleText(it.role) : ''].filter(Boolean).join(' · '),
    rows: [],
  };
}

/** Cosa si può scegliere: compagni (i nomi, per l'etichetta) e ruolo, se ci sono */
export function postcardChoices(day) {
  const items = day.items || [];
  return { partners: allPartners(items), role: items.some(it => it.role), date: !!day.date };
}

/** Nome del file: «cartolina-via-austeri-2026-12-12.jpg» */
export function postcardFileName(name, date) {
  const slug = String(name || 'salita').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'salita';
  return `cartolina-${slug}${date ? `-${date}` : ''}.jpg`;
}

/**
 * Inquadratura dello schizzo nella zona della foto (rw × rh pixel): la linea di salita (box,
 * unità dello schizzo, con un margine) resta tutta dentro e sotto l'etichetta in alto (top),
 * ingrandita il più possibile ma non oltre quanto serve a riempire la zona. Dove lo schizzo
 * non arriva resta lo sfondo. Restituisce scala e spostamento: x = ox + s · xSchizzo.
 */
export function frameSketch(rw, rh, box, margin = 14, top = 0) {
  const sCover = Math.max(rw / SKETCH_W, rh / SKETCH_H);
  const b = box
    ? { x0: Math.max(0, box.x0 - margin), y0: Math.max(0, box.y0 - margin), x1: Math.min(SKETCH_W, box.x1 + margin), y1: Math.min(SKETCH_H, box.y1 + margin) }
    : { x0: 0, y0: 0, x1: SKETCH_W, y1: SKETCH_H };
  const free = Math.max(1, rh - top);
  const s = Math.min(sCover, rw / Math.max(1, b.x1 - b.x0), free / Math.max(1, b.y1 - b.y0));
  // Linea al centro della zona libera; senza bande vuote se lo schizzo basta a coprire;
  // la linea comunque sempre dentro
  const place = (size, view, lo, a0, a1) => {
    let o = lo + (view - lo) / 2 - s * (a0 + a1) / 2;
    o = Math.min(Math.max(o, Math.min(0, view - size * s)), Math.max(0, view - size * s));
    return Math.min(Math.max(o, lo - s * a0), view - s * a1);
  };
  return { s, ox: place(SKETCH_W, rw, 0, b.x0, b.x1), oy: place(SKETCH_H, rh, top, b.y0, b.y1) };
}

// --- Disegno ---------------------------------------------------------------------------
const FONT = '"Inter Variable", Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const THEMES = {
  dark: { bg: '#1c1917', text: '#ffffff', muted: '#d6d3d1', faint: '#a8a29e', line: '#44403c', pill: '#292524', pillText: '#d6d3d1' },
  light: { bg: '#ffffff', text: '#1c1917', muted: '#57534e', faint: '#78716c', line: '#e7e5e4', pill: '#f5f5f4', pillText: '#44403c' },
};
// Colori delle fasce di grado (come nella guida, src/styles/global.css)
const BANDS = {
  light: { facile: ['#dcfce7', '#14532d'], medio: ['#fef3c7', '#713f12'], impegnativo: ['#dbeafe', '#1e3a8a'], difficile: ['#fee2e2', '#7f1d1d'] },
  dark: { facile: ['rgba(21,128,61,0.3)', '#86efac'], medio: ['rgba(202,138,4,0.28)', '#fde68a'], impegnativo: ['rgba(37,99,235,0.32)', '#93c5fd'], difficile: ['rgba(220,38,38,0.3)', '#fca5a5'] },
};
const LAYOUT = {
  storia: { pad: 64, chip: 34, kicker: 30, title: 96, titleMin: 64, titleLines: 2, accent: 44, meta: 36, row: 40, rowH: 80, maxRows: 9, logo: 104, foot: 200, footTitle: 40, footTag: 30, photoMin: 0.42, photoMax: 0.68, gap: 14 },
  quadrata: { pad: 56, chip: 30, kicker: 26, title: 64, titleMin: 44, titleLines: 2, accent: 34, meta: 30, row: 34, rowH: 62, maxRows: 5, logo: 76, foot: 150, footTitle: 34, footTag: 26, photoMin: 0.34, photoMax: 0.6, gap: 10 },
};

const font = (weight, size) => `${weight} ${Math.round(size)}px ${FONT}`;

/** Righe di un testo che stanno in larghezza (al massimo maxLines, l'ultima con «…») */
export function wrapText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= maxWidth || !line) { line = next; continue; }
    lines.push(line);
    line = words[i];
    if (lines.length === maxLines) { line = [line, ...words.slice(i + 1)].join(' '); break; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) lines.length = maxLines;
  // Ultima riga troppo lunga (o testo avanzato): si taglia con i puntini
  const full = lines.join(' ').length < words.join(' ').length;
  let last = lines[lines.length - 1] || '';
  if (full || ctx.measureText(last).width > maxWidth) {
    while (last && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd();
    lines[lines.length - 1] = `${last}…`;
  }
  return lines;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Immagine che riempie un riquadro (tagliando i bordi), con il punto fx, fy al centro se si può
function drawCover(ctx, img, x, y, w, h, fx = 0.5, fy = 0.5) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  const dx = Math.min(0, Math.max(w - dw, w / 2 - fx * dw));
  const dy = Math.min(0, Math.max(h - dh, h / 2 - fy * dh));
  ctx.drawImage(img, x + dx, y + dy, dw, dh);
}

// Sfondo sfocato e scurito con la stessa foto (bande ai lati dello schizzo): la foto
// rimpicciolita e poi ingrandita si sfoca da sola, su ogni telefono
function drawBlurred(ctx, img, x, y, w, h, makeCanvas) {
  const small = makeCanvas(36, Math.max(1, Math.round(36 * h / w)));
  const sctx = small.getContext('2d');
  drawCover(sctx, img, 0, 0, small.width, small.height);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, x, y, w, h);
  ctx.fillStyle = 'rgba(12,10,9,0.45)';
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

function drawPhotoArea(ctx, area, W, H, top, accent, makeCanvas, logo) {
  const { mode } = area;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  if (mode === 'sketch' || mode === 'drawing') {
    const { s, ox, oy } = frameSketch(W, H, area.box, 14, top);
    const bw = SKETCH_W * s, bh = SKETCH_H * s;
    // Sotto: la stessa foto sfocata (si vede dove lo schizzo o la sua foto non arrivano)
    if (mode === 'sketch') drawBlurred(ctx, area.photo, 0, 0, W, H, makeCanvas);
    else { ctx.fillStyle = '#292524'; ctx.fillRect(0, 0, W, H); }
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, bw, bh);
    ctx.clip();
    if (mode === 'sketch') {
      const r = area.rect;
      ctx.drawImage(area.photo, ox + r.x * s, oy + r.y * s, r.w * s, r.h * s);
    }
    if (area.svg) ctx.drawImage(area.svg, ox, oy, bw, bh);
    ctx.restore();
  } else if (mode === 'photo') {
    drawCover(ctx, area.photo, 0, 0, W, H, 0.5, 0.45);
  } else {
    // Senza foto: sfondo con il colore della guida e il logo in trasparenza
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, accent.deep);
    g.addColorStop(1, '#1c1917');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (logo) {
      const size = Math.min(W, H) * 0.42;
      ctx.globalAlpha = 0.35;
      ctx.save();
      roundRect(ctx, (W - size) / 2, (H - size) / 2, size, size, size * 0.22);
      ctx.clip();
      ctx.drawImage(logo, (W - size) / 2, (H - size) / 2, size, size);
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();
}

function drawChip(ctx, text, x, y, size) {
  ctx.font = font(700, size);
  const h = Math.round(size * 2.05), icon = size * 0.95, padX = size * 0.75;
  const w = padX * 2 + icon + size * 0.4 + ctx.measureText(text).width;
  ctx.fillStyle = 'rgba(28,25,23,0.84)';
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  // Spunta verde
  const cx = x + padX, cy = y + h / 2;
  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = size * 0.17;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + icon * 0.08, cy + icon * 0.02);
  ctx.lineTo(cx + icon * 0.38, cy + icon * 0.32);
  ctx.lineTo(cx + icon * 0.92, cy - icon * 0.3);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx + icon + size * 0.4, cy + size * 0.04);
  ctx.textBaseline = 'alphabetic';
}

function gradePill(ctx, text, band, themeName, xRight, yMid, size) {
  const [bg, fg] = BANDS[themeName][band] || [THEMES[themeName].pill, THEMES[themeName].pillText];
  ctx.font = font(700, size);
  const w = ctx.measureText(text).width + size * 1.1, h = size * 1.55;
  ctx.fillStyle = bg;
  roundRect(ctx, xRight - w, yMid - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, xRight - w + size * 0.55, yMid + size * 0.04);
  ctx.textBaseline = 'alphabetic';
  return w;
}

/**
 * Disegna la cartolina su ctx (il canvas deve già avere la misura del formato).
 * model: testi di postcardText; area: { mode: 'sketch' | 'drawing' | 'photo' | 'none',
 * photo, svg, rect, box }; accent: { light, dark, deep } colori della guida;
 * guide: { title, tagline, logo }; makeCanvas(w, h): un canvas vuoto (per lo sfocato).
 */
export function drawPostcard(ctx, { format, model, area, accent, guide, makeCanvas }) {
  const { w: W, h: H } = FORMATS[format];
  const L = LAYOUT[format];
  const themeName = format === 'storia' ? 'dark' : 'light';
  const T = THEMES[themeName];
  const accentColor = themeName === 'dark' ? accent.light : accent.dark;
  const textW = W - L.pad * 2;

  // Misure del testo, per decidere quanto spazio lasciare alla foto
  let titleSize = L.title;
  let titleLines;
  for (;;) {
    ctx.font = font(800, titleSize);
    titleLines = wrapText(ctx, model.title, textW, L.titleLines);
    const fits = titleLines.every(l => ctx.measureText(l).width <= textW) && !titleLines[titleLines.length - 1].endsWith('…');
    if (fits || titleSize <= L.titleMin) break;
    titleSize -= 4;
  }
  ctx.font = font(700, L.accent);
  const accentLines = model.accent ? wrapText(ctx, model.accent, textW, 2) : [];
  ctx.font = font(500, L.meta);
  const metaLines = model.meta ? wrapText(ctx, model.meta, textW, 2) : [];
  const head = L.pad * 0.62
    + (model.kicker ? L.kicker * 1.5 : 0)
    + titleLines.length * titleSize * 1.08
    + (accentLines.length ? L.gap + accentLines.length * L.accent * 1.28 : 0)
    + (metaLines.length ? L.gap * 0.6 + metaLines.length * L.meta * 1.36 : 0)
    + (model.rows.length ? L.gap * 1.6 : 0);
  const fixed = head + L.foot + L.pad * 0.3;
  // Righe dell'elenco che ci stanno (le altre diventano «e altre N»)
  const roomForRows = H * (1 - L.photoMin) - fixed;
  let shown = Math.min(model.rows.length, L.maxRows, Math.max(0, Math.floor(roomForRows / L.rowH)));
  if (shown < model.rows.length && shown > 0) shown -= 1; // posto per «e altre N»
  const more = model.rows.length - shown;
  const rowsH = (shown + (more > 0 ? 1 : 0)) * L.rowH;
  const photoH = Math.round(Math.min(H * L.photoMax, Math.max(H * L.photoMin, H - fixed - rowsH)));

  // Sfondo e foto
  ctx.fillStyle = T.bg;
  ctx.fillRect(0, 0, W, H);
  // La linea dello schizzo resta sotto l'etichetta in alto (data o «Via salita»)
  const chipBottom = L.pad * 0.7 + Math.round(L.chip * 2.05) + L.pad * 0.25;
  drawPhotoArea(ctx, area, W, photoH, chipBottom, accent, makeCanvas, guide.logo);
  drawChip(ctx, model.chip, L.pad * 0.7, L.pad * 0.7, L.chip);

  // Testi
  let y = photoH + L.pad * 0.62;
  ctx.textBaseline = 'alphabetic';
  if (model.kicker) {
    ctx.font = font(700, L.kicker);
    ctx.fillStyle = T.faint;
    ctx.fillText(model.kicker.toUpperCase(), L.pad, y + L.kicker);
    y += L.kicker * 1.5;
  }
  ctx.font = font(800, titleSize);
  ctx.fillStyle = T.text;
  for (const line of titleLines) {
    ctx.fillText(line, L.pad, y + titleSize * 0.9);
    y += titleSize * 1.08;
  }
  if (accentLines.length) {
    y += L.gap;
    ctx.font = font(700, L.accent);
    ctx.fillStyle = accentColor;
    for (const line of accentLines) {
      ctx.fillText(line, L.pad, y + L.accent * 0.95);
      y += L.accent * 1.28;
    }
  }
  if (metaLines.length) {
    y += L.gap * 0.6;
    ctx.font = font(500, L.meta);
    ctx.fillStyle = T.muted;
    for (const line of metaLines) {
      ctx.fillText(line, L.pad, y + L.meta * 0.95);
      y += L.meta * 1.36;
    }
  }
  if (model.rows.length) {
    y += L.gap * 1.6;
    const rows = model.rows.slice(0, shown);
    rows.forEach((row, i) => {
      const mid = y + L.rowH / 2;
      const pillW = row.grade ? gradePill(ctx, row.grade, row.band, themeName, W - L.pad, mid, L.row * 0.78) : 0;
      ctx.font = font(600, L.row);
      ctx.fillStyle = T.text;
      ctx.textBaseline = 'middle';
      const nameW = textW - pillW - L.row * 0.8;
      const [name] = wrapText(ctx, row.name, nameW, 1);
      ctx.fillText(name, L.pad, mid);
      if (row.role) {
        const used = ctx.measureText(name).width;
        ctx.font = font(500, L.row * 0.72);
        ctx.fillStyle = T.faint;
        const [role] = wrapText(ctx, `· ${row.role}`, Math.max(0, nameW - used - L.row * 0.4), 1);
        if (role && role !== '…') ctx.fillText(role, L.pad + used + L.row * 0.4, mid + L.row * 0.04);
      }
      ctx.textBaseline = 'alphabetic';
      if (i < rows.length - 1 || more > 0) {
        ctx.fillStyle = T.line;
        ctx.fillRect(L.pad, y + L.rowH - 1, textW, 2);
      }
      y += L.rowH;
    });
    if (more > 0) {
      ctx.font = font(600, L.row * 0.85);
      ctx.fillStyle = T.faint;
      ctx.textBaseline = 'middle';
      ctx.fillText(`e altre ${more === 1 ? 'una via' : `${more} vie`}`, L.pad, y + L.rowH / 2);
      ctx.textBaseline = 'alphabetic';
    }
  }

  // Piede: logo, nome della guida e frase
  const footY = H - L.foot;
  ctx.fillStyle = T.line;
  ctx.fillRect(L.pad, footY, textW, 2);
  const mid = footY + L.foot / 2 + 2;
  let tx = L.pad;
  if (guide.logo) {
    ctx.save();
    roundRect(ctx, L.pad, mid - L.logo / 2, L.logo, L.logo, L.logo * 0.22);
    ctx.clip();
    drawCover(ctx, guide.logo, L.pad, mid - L.logo / 2, L.logo, L.logo);
    ctx.restore();
    tx += L.logo + L.pad * 0.4;
  }
  const footW = W - L.pad - tx;
  ctx.font = font(700, L.footTitle);
  ctx.fillStyle = T.text;
  const [title] = wrapText(ctx, guide.title, footW, 1);
  ctx.font = font(500, L.footTag);
  const [tag] = guide.tagline ? wrapText(ctx, guide.tagline, footW, 1) : [''];
  const block = L.footTitle * 1.15 + (tag ? L.footTag * 1.3 : 0);
  let fy = mid - block / 2;
  ctx.font = font(700, L.footTitle);
  ctx.fillStyle = T.text;
  ctx.fillText(title, tx, fy + L.footTitle * 0.92);
  fy += L.footTitle * 1.15;
  if (tag) {
    ctx.font = font(500, L.footTag);
    ctx.fillStyle = T.faint;
    ctx.fillText(tag, tx, fy + L.footTag * 1.02);
  }
  return { photoH, shown, more };
}
