// Disegno automatico della parete da una foto: zone (roccia al sole, roccia in ombra,
// vegetazione) e linee principali della roccia (cenge, fessure, diedri), semplificate come in
// uno schizzo a mano. Codice puro (niente DOM): lo usa l'editor sul canvas della foto e i test.
//
// Ingresso: { width, height, data } con i pixel RGBA (come ImageData), già rimpicciolito
// (lato lungo ~400 px). Uscita in pixel dell'immagine: { width, height, regions, lines }.
//
// Come riconosce le cose (ogni soglia si calcola sulla foto, non è fissa):
// - cielo: liscio (senza tessitura) e collegato al bordo in alto, oppure azzurro; anche nuvole;
// - roccia chiara e zone scure: soglia di luminosità (Otsu) sul resto della foto;
// - tra le zone scure, vegetazione e roccia in ombra si distinguono dal colore: le foglie tirano
//   al verde-giallo, l'ombra sulla roccia all'azzurro (la luce del cielo), rispetto alla roccia
//   al sole della stessa foto;
// - linee: i tratti principali della roccia (cenge, fessure lunghe, diedri), cioè le «valli»
//   scure e sottili che continuano a lungo nella stessa direzione; non le macchie tonde dei
//   cespugli, né la grana o i graffi corti della roccia, né i tracciati disegnati sulla foto.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Livelli di dettaglio: 1 = poche zone e linee, 3 = molte */
export const DETAIL = {
  1: { cell: 7, minRegion: 0.02, lineScales: [2.2, 3.6], reach: 24, seed: 0.008, gap: 4, minLen: 0.14, maxLines: 6, bushMin: 140, bushes: 8 },
  2: { cell: 5, minRegion: 0.008, lineScales: [1.8, 3], reach: 20, seed: 0.02, gap: 4, minLen: 0.1, maxLines: 12, bushMin: 55, bushes: 30 },
  3: { cell: 4, minRegion: 0.003, lineScales: [1.5, 2.6], reach: 16, seed: 0.035, gap: 3, minLen: 0.07, maxLines: 22, bushMin: 28, bushes: 70 },
};

// Classi dei pixel
const SKY = 0, VEG = 1, LIT = 2, SHADE = 3, DEEP = 4;
const isRock = c => c === LIT || c === SHADE || c === DEEP;

// --- Colori -----------------------------------------------------------------------------------

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, mx ? d / mx : 0, mx / 255];
}

/**
 * Tracciati disegnati sulla foto (linee rosse, blu, gialle molto sature): si coprono con i
 * colori vicini, così non diventano «spigoli» della parete.
 */
function removeOverlays(img) {
  const { width: W, height: H, data } = img;
  const out = new Uint8ClampedArray(data);
  const bad = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const [h, s, v] = hsv(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    if (data[i * 4 + 3] < 128) continue; // fuori dalla foto
    const red = (h < 18 || h > 335) && s > 0.5 && v > 0.35;
    const vivid = s > 0.62 && v > 0.35 && !(h > 60 && h < 170); // blu, giallo, magenta accesi (non il verde)
    if (red || vivid) bad[i] = 1;
  }
  // Allarga di un pixel (i bordi delle linee sono sfumati)
  const grow = new Uint8Array(bad);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!bad[i] && (bad[i - 1] || bad[i + 1] || bad[i - W] || bad[i + W])) grow[i] = 1;
  }
  // Riempimento dal bordo verso l'interno: ogni giro colora i pixel che toccano quelli buoni con
  // la media dei vicini buoni (anche i cartelli grandi si chiudono)
  const done = Uint8Array.from(grow, v => 1 - v);
  for (let round = 0; round < 200; round++) {
    const add = [];
    for (let i = 0; i < W * H; i++) {
      if (done[i]) continue;
      const x = i % W, y = (i / W) | 0;
      let n = 0, sr = 0, sg = 0, sb = 0;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(H - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(W - 1, x + 2); xx++) {
        const j = yy * W + xx;
        if (!done[j]) continue;
        n++; sr += out[j * 4]; sg += out[j * 4 + 1]; sb += out[j * 4 + 2];
      }
      if (n) add.push([i, sr / n, sg / n, sb / n]);
    }
    if (!add.length) break;
    for (const [i, r, g, b] of add) { out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; done[i] = 1; }
  }
  return { width: W, height: H, data: out, mask: grow };
}

/** Soglia di Otsu: divide i valori (0–255) in due gruppi il più possibile distinti */
function otsu(values) {
  const hist = new Float64Array(256);
  for (const v of values) hist[clamp(Math.round(v), 0, 255)]++;
  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; t = i; }
  }
  return t;
}

function median(values) {
  if (!values.length) return 0;
  const s = Float32Array.from(values).sort();
  return s[s.length >> 1];
}

// --- Sfocature --------------------------------------------------------------------------------

function blur(src, W, H, sigma) {
  const r = Math.ceil(sigma * 2.5), k = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); sum += v; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[y * W + clamp(x + i, 0, W - 1)] * k[i + r];
    tmp[y * W + x] = s;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[clamp(y + i, 0, H - 1) * W + x] * k[i + r];
    out[y * W + x] = s;
  }
  return out;
}

/** Sfocatura che usa solo i pixel della maschera: le zone vicine non «sbavano» dentro */
function maskedBlur(src, W, H, sigma, mask) {
  const m = new Float32Array(W * H), v = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) if (mask[i]) { m[i] = 1; v[i] = src[i]; }
  const bm = blur(m, W, H, sigma), bv = blur(v, W, H, sigma);
  for (let i = 0; i < W * H; i++) bv[i] = bm[i] > 1e-3 ? bv[i] / bm[i] : src[i];
  return bv;
}

// --- Riconoscimento delle zone ----------------------------------------------------------------

/**
 * Cielo: pixel trasparenti (fuori dalla foto), azzurro, oppure liscio e chiaro (anche nuvole
 * bianche o grigie) purché collegato al bordo in alto o a un pezzo di cielo azzurro.
 */
function detectSky(img, lum) {
  const { width: W, height: H, data } = img;
  const N = W * H;
  const tex = new Float32Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    tex[i] = Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + W] - lum[i - W]);
  }
  const ts = blur(tex, W, H, 2);
  const out = new Uint8Array(N), can = new Uint8Array(N);
  const stack = [];
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    if (data[i * 4 + 3] < 128) { out[i] = 1; stack.push(i); continue; }
    const [h, s, v] = hsv(r, g, b);
    // azzurro chiaro e liscio (l'ombra sulla roccia è azzurrognola ma più scura e granulosa)
    const blue = h >= 185 && h <= 250 && v > 0.55 && s > 0.12 && b > r + 15;
    const smooth = ts[i] < 7 && lum[i] > 90;
    if (blue && ts[i] < 7) { out[i] = 1; stack.push(i); continue; }
    if (smooth) {
      can[i] = 1;
      if (i < W) { out[i] = 1; stack.push(i); }
    }
  }
  while (stack.length) {
    const i = stack.pop(), x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
      if (j < 0 || j >= N || out[j] || !can[j]) continue;
      out[j] = 1;
      stack.push(j);
    }
  }
  // Vicino al profilo la tessitura sfocata è alta e il cielo si ferma qualche pixel prima:
  // si allarga ai pixel dello stesso colore del cielo lì accanto (fino al profilo vero)
  for (let step = 0; step < 6; step++) {
    const add = [];
    for (let i = 0; i < N; i++) {
      if (out[i]) continue;
      const x = i % W, y = (i / W) | 0;
      if (!((x > 0 && out[i - 1]) || (x < W - 1 && out[i + 1]) || (y > 0 && out[i - W]) || (y < H - 1 && out[i + W]))) continue;
      let n = 0, r = 0, g = 0, b = 0;
      for (let yy = Math.max(0, y - 2); yy <= Math.min(H - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(W - 1, x + 2); xx++) {
        const j = yy * W + xx;
        if (!out[j] || data[j * 4 + 3] < 128) continue;
        n++; r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2];
      }
      if (!n) continue;
      const d = Math.hypot(data[i * 4] - r / n, data[i * 4 + 1] - g / n, data[i * 4 + 2] - b / n);
      if (d < 28) add.push(i);
    }
    if (!add.length) break;
    for (const i of add) out[i] = 1;
  }
  return out;
}

/** Zone collegate (4 vicini) dei pixel con mask = 1: per ogni pixel l'indice della sua zona */
function components(mask, W, H) {
  const id = new Int32Array(W * H).fill(-1);
  const sizes = [];
  for (let s = 0; s < W * H; s++) {
    if (!mask[s] || id[s] !== -1) continue;
    const k = sizes.length, stack = [s];
    id[s] = k;
    let n = 0;
    while (stack.length) {
      const i = stack.pop(), x = i % W;
      n++;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= W * H || !mask[j] || id[j] !== -1) continue;
        id[j] = k;
        stack.push(j);
      }
    }
    sizes.push(n);
  }
  return { id, sizes };
}

/**
 * Classe di ogni pixel: cielo, vegetazione, roccia al sole, roccia in ombra, ombra profonda.
 */
function classify(img) {
  const { width: W, height: H, data } = img;
  const N = W * H;
  const lum = new Float32Array(N), warm = new Float32Array(N), green = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    warm[i] = (g - b) / (r + g + b + 1); // verde-giallo > 0, azzurro < 0
    green[i] = (g - r) / (r + g + b + 1); // foglie ≥ 0, roccia rossiccia o bruna < 0
  }
  const sky = detectSky(img, lum);
  const ground = sky.map(v => 1 - v);
  const L = maskedBlur(lum, W, H, 1.5, ground);
  const vals = [];
  for (let i = 0; i < N; i++) if (ground[i]) vals.push(L[i]);
  const cls = new Uint8Array(N); // tutto cielo all'inizio
  if (!vals.length) return { cls, lum, blobs: [], blobMask: new Uint8Array(N) };
  const t = otsu(vals);
  const dark = new Uint8Array(N), lit = [];
  for (let i = 0; i < N; i++) {
    if (!ground[i]) continue;
    if (L[i] < t) dark[i] = 1;
    else { cls[i] = LIT; lit.push(warm[i]); }
  }
  // Ombra o vegetazione: colore medio delle zone scure rispetto alla roccia al sole
  // Il colore si misura solo sui pixel davvero scuri: ai bordi di una cengia sottile la zona
  // scura (presa dalla luminosità sfocata) comprende anche roccia chiara, che la farebbe
  // sembrare più calda, cioè vegetazione.
  const core = dark.map((d, i) => (d && lum[i] < t ? 1 : 0));
  const wDark = maskedBlur(warm, W, H, 2.5, core.some(Boolean) ? core : dark);
  const gDark = maskedBlur(green, W, H, 2.5, core.some(Boolean) ? core : dark);
  // Con la roccia calda (calcare arancio, foto velate) la roccia al sole è più «gialla» delle
  // foglie stesse: la soglia non sale oltre un verde-giallo leggero, e per non prendere l'ombra
  // bruna della roccia per vegetazione le foglie non devono tirare al rosso
  const wCut = Math.min(median(lit) - 0.013, 0.02);
  const { id, sizes } = components(dark, W, H);
  // Le zone scure piccole (un cespuglio, una fessura) si decidono tutte intere
  const small = Math.max(40, Math.round(N * 0.004));
  const sum = new Float64Array(sizes.length), sumG = new Float64Array(sizes.length);
  for (let i = 0; i < N; i++) if (dark[i]) { sum[id[i]] += wDark[i]; sumG[id[i]] += gDark[i]; }
  for (let i = 0; i < N; i++) {
    if (!dark[i]) continue;
    const k = id[i];
    const whole = sizes[k] <= small;
    const w = whole ? sum[k] / sizes[k] : wDark[i];
    const gr = whole ? sumG[k] / sizes[k] : gDark[i];
    cls[i] = w < wCut || gr < -0.035 ? SHADE : VEG;
  }
  // Macchie scure compatte (tonde, non allungate come una fessura o un'ombra): quasi sempre
  // cespugli. Servono per disegnarli come ciuffi e per non farne nascere linee.
  const K = sizes.length;
  const bx0 = new Float64Array(K).fill(W), bx1 = new Float64Array(K), by0 = new Float64Array(K).fill(H), by1 = new Float64Array(K);
  const sx = new Float64Array(K), sy = new Float64Array(K);
  for (let i = 0; i < N; i++) {
    if (!dark[i]) continue;
    const k = id[i], x = i % W, y = (i / W) | 0;
    sx[k] += x; sy[k] += y;
    if (x < bx0[k]) bx0[k] = x;
    if (x > bx1[k]) bx1[k] = x;
    if (y < by0[k]) by0[k] = y;
    if (y > by1[k]) by1[k] = y;
  }
  const blobs = [], isBlob = new Uint8Array(K);
  for (let k = 0; k < K; k++) {
    const a = sizes[k];
    if (a < 12) continue;
    const dw = bx1[k] - bx0[k] + 1, dh = by1[k] - by0[k] + 1;
    const elong = (dw * dw + dh * dh) / a; // tondo ≈ 2.5, linea sottile ≫ 6
    if (elong > 6 || Math.max(dw, dh) > 3 * Math.min(dw, dh)) continue;
    isBlob[k] = 1;
    blobs.push({ x: sx[k] / a, y: sy[k] / a, area: a, warm: sum[k] / a });
  }
  const blobMask = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (dark[i] && isBlob[id[i]]) blobMask[i] = 1;
  // Ombra profonda (tetti, grotte, diedri in ombra): la parte più scura dell'ombra, se si distingue
  const shadeL = [];
  for (let i = 0; i < N; i++) if (cls[i] === SHADE) shadeL.push(L[i]);
  if (shadeL.length > N * 0.01) {
    const t2 = otsu(shadeL);
    let lo = 0, nl = 0, hi = 0, nh = 0;
    for (const v of shadeL) if (v < t2) { lo += v; nl++; } else { hi += v; nh++; }
    if (nl && nh && hi / nh - lo / nl > 28) for (let i = 0; i < N; i++) if (cls[i] === SHADE && L[i] < t2) cls[i] = DEEP;
  }
  return { cls, lum, blobs, blobMask, wCut };
}

/** Griglia a celle con N classi: maggioranza, filtro di moda e isolette piccole assorbite */
function smoothGrid(cls, W, H, cell, n, minRegion) {
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  let grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const cnt = new Array(n).fill(0);
    for (let y = gy * cell; y < Math.min(H, (gy + 1) * cell); y++) for (let x = gx * cell; x < Math.min(W, (gx + 1) * cell); x++) cnt[cls[y * W + x]]++;
    grid[gy * gw + gx] = cnt.indexOf(Math.max(...cnt));
  }
  for (let it = 0; it < 3; it++) {
    const next = new Uint8Array(grid);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const cnt = new Array(n).fill(0);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[grid[clamp(gy + dy, 0, gh - 1) * gw + clamp(gx + dx, 0, gw - 1)]]++;
      const c = cnt.indexOf(Math.max(...cnt));
      if (cnt[c] >= 5) next[gy * gw + gx] = c;
    }
    grid = next;
  }
  // Isolette più piccole di minRegion (frazione dell'immagine): prendono la classe attorno.
  // Si ripete finché cambia qualcosa (un'isoletta assorbita può far crescere quella vicina).
  const minCells = Math.max(3, Math.round(minRegion * gw * gh));
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    const seen = new Int32Array(gw * gh).fill(-1);
    for (let s0 = 0; s0 < gw * gh; s0++) {
      if (seen[s0] !== -1) continue;
      const c = grid[s0], comp = [s0], around = new Array(n).fill(0);
      seen[s0] = s0;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k], x = i % gw, y = (i / gw) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
          const j = yy * gw + xx;
          if (grid[j] !== c) { around[grid[j]]++; continue; }
          if (seen[j] === -1) { seen[j] = s0; comp.push(j); }
        }
      }
      if (comp.length < minCells) {
        // l'ombra profonda isolata diventa ombra, non roccia al sole
        if (c === DEEP && around[SHADE]) around[SHADE] += comp.length * 4;
        const to = around.indexOf(Math.max(...around));
        if (around[to] > 0) { for (const i of comp) grid[i] = to; changed = true; }
      }
    }
    if (!changed) break;
  }
  return { grid, gw, gh };
}

// --- Contorni delle zone (marching squares) --------------------------------------------------

function contours(grid, gw, gh, inside) {
  // Oltre il bordo della foto la zona continua per due celle e poi si chiude: così gli anelli
  // si chiudono fuori dalla cornice e lungo il bordo non compaiono contorni arrotondati
  const at = (x, y) => {
    if (x < -2 || y < -2 || x > gw + 1 || y > gh + 1) return 0;
    return inside(grid[clamp(y, 0, gh - 1) * gw + clamp(x, 0, gw - 1)]) ? 1 : 0;
  };
  const segs = [];
  for (let y = -3; y < gh + 2; y++) for (let x = -3; x < gw + 2; x++) {
    const a = at(x, y), b = at(x + 1, y), c = at(x + 1, y + 1), d = at(x, y + 1);
    const k = a * 8 + b * 4 + c * 2 + d;
    if (k === 0 || k === 15) continue;
    // Punti medi dei lati della cella (centri delle celle della griglia in x+0.5)
    const T = [x + 1, y + 0.5], R = [x + 1.5, y + 1], B = [x + 1, y + 1.5], L = [x + 0.5, y + 1];
    const add = (p, q) => segs.push([p, q]);
    switch (k) {
      case 1: case 14: add(L, B); break;
      case 2: case 13: add(B, R); break;
      case 3: case 12: add(L, R); break;
      case 4: case 11: add(T, R); break;
      case 5: add(L, T); add(B, R); break;
      case 6: case 9: add(T, B); break;
      case 7: case 8: add(L, T); break;
      case 10: add(T, R); add(L, B); break;
      default: break;
    }
  }
  // Unisce i segmenti in anelli
  const key = p => `${p[0]},${p[1]}`;
  const ends = new Map();
  segs.forEach((s, i) => { for (const p of s) { const k = key(p); if (!ends.has(k)) ends.set(k, []); ends.get(k).push(i); } });
  const used = new Uint8Array(segs.length);
  const loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop = [segs[i][0], segs[i][1]];
    for (;;) {
      const last = loop[loop.length - 1];
      const next = (ends.get(key(last)) || []).find(j => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      const s = segs[next];
      loop.push(key(s[0]) === key(last) ? s[1] : s[0]);
    }
    if (loop.length >= 4) loops.push(loop);
  }
  return loops;
}

// --- Semplificazione delle linee -------------------------------------------------------------

/** Douglas-Peucker */
export function simplifyLine(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    let best = -1, bd = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * (pts[i][0] - ax) - dx * (pts[i][1] - ay)) / len;
      if (d > bd) { bd = d; best = i; }
    }
    if (best !== -1) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Douglas-Peucker per un anello chiuso: lo divide nel punto più lontano dal primo */
function simplifyLoop(loop, eps) {
  const pts = loop.length > 1 && loop[0][0] === loop[loop.length - 1][0] && loop[0][1] === loop[loop.length - 1][1] ? loop.slice(0, -1) : loop;
  if (pts.length < 4) return pts;
  let k = 0, bd = -1;
  pts.forEach((p, i) => { const d = Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]); if (d > bd) { bd = d; k = i; } });
  const a = simplifyLine(pts.slice(0, k + 1), eps);
  const b = simplifyLine(pts.slice(k).concat([pts[0]]), eps);
  return a.concat(b.slice(1, -1));
}

/** Arrotonda gli angoli (Chaikin): l'aspetto di un tratto a mano */
function chaikin(pts, closed, iter = 2) {
  let p = pts;
  for (let k = 0; k < iter; k++) {
    const out = [];
    const n = p.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = p[i], b = p[(i + 1) % n];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) { out.unshift(p[0]); out.push(p[n - 1]); }
    p = out;
  }
  return p;
}

// --- Linee della roccia: cenge, fessure e diedri ----------------------------------------------

/**
 * Linee principali della roccia: cenge, fessure lunghe, diedri, spigoli (i tratti che si
 * disegnerebbero a mano). Le «valli» da sole danno tanti pezzetti; qui conta la continuità:
 * 1. valli scure e sottili, ognuna con la sua direzione;
 * 2. a metà risoluzione, per ogni direzione si somma la forza delle valli allineate lungo un
 *    tratto lungo: una cengia o una fessura lunga somma molto, la grana della roccia poco;
 * 3. si seguono le creste di questa somma, anche oltre piccoli buchi (un cespuglio sulla cengia);
 * 4. ogni linea vale la somma della sua forza: si tengono le più lunghe e marcate.
 * Uscita: [{ c: punti in pixel dell'immagine, f: forza }].
 */
function mainLines(lum, W, H, allowed, P) {
  const N = W * H;
  // 1. Valli e loro direzione (angolo della linea, da 0 a π)
  const V = new Float32Array(N), TH = new Float32Array(N);
  for (const s of P.lineScales) {
    const g = blur(lum, W, H, s);
    const norm = s * s;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!allowed[i]) continue;
      const dxx = g[i + 1] - 2 * g[i] + g[i - 1];
      const dyy = g[i + W] - 2 * g[i] + g[i - W];
      const dxy = (g[i + W + 1] - g[i + W - 1] - g[i - W + 1] + g[i - W - 1]) / 4;
      const tr = (dxx + dyy) / 2, d = Math.hypot((dxx - dyy) / 2, dxy);
      const l1 = tr + d, l2 = tr - d;
      if (l1 <= 0) continue;
      const v = (l1 - Math.abs(l2) * 1.2) * norm;
      if (v <= V[i]) continue;
      V[i] = v;
      let th = 0.5 * Math.atan2(2 * dxy, dxx - dyy) + Math.PI / 2; // di traverso alla curvatura
      if (th >= Math.PI) th -= Math.PI;
      TH[i] = th;
    }
  }
  // 2. Metà risoluzione (il più forte di ogni quadretto 2×2)
  const W2 = W >> 1, H2 = H >> 1, N2 = W2 * H2;
  const V2 = new Float32Array(N2), T2 = new Float32Array(N2), ok2 = new Uint8Array(N2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    let best = 0, th = 0, a = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const i = (y * 2 + dy) * W + x * 2 + dx;
      if (allowed[i]) a = 1;
      if (V[i] > best) { best = V[i]; th = TH[i]; }
    }
    const j = y * W2 + x;
    V2[j] = best; T2[j] = th; ok2[j] = a;
  }
  // Somma lungo ogni direzione: S = media della forza allineata su 2R+1 punti
  const K = 16, R = P.reach;
  const S = new Float32Array(N2), KB = new Uint8Array(N2), A = new Float32Array(N2);
  const ox = new Int32Array(2 * R + 1), oy = new Int32Array(2 * R + 1);
  for (let k = 0; k < K; k++) {
    const ang = (k * Math.PI) / K, cx = Math.cos(ang), cy = Math.sin(ang);
    for (let j = 0; j < N2; j++) {
      if (!V2[j]) { A[j] = 0; continue; }
      const al = Math.cos(2 * (T2[j] - ang));
      A[j] = al > 0 ? V2[j] * al * al * al : 0;
    }
    for (let t = -R; t <= R; t++) { ox[t + R] = Math.round(t * cx); oy[t + R] = Math.round(t * cy); }
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const j = y * W2 + x;
      if (!ok2[j]) continue;
      let sum = 0;
      for (let t = 0; t <= 2 * R; t++) {
        const xx = x + ox[t], yy = y + oy[t];
        if (xx < 0 || yy < 0 || xx >= W2 || yy >= H2) continue;
        sum += A[yy * W2 + xx];
      }
      if (sum > S[j]) { S[j] = sum; KB[j] = k; }
    }
  }
  for (let j = 0; j < N2; j++) S[j] /= 2 * R + 1;
  // 3. Creste: il massimo di traverso alla direzione
  const ridge = new Float32Array(N2);
  const vals = [];
  for (let y = 1; y < H2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const j = y * W2 + x;
    if (!S[j]) continue;
    const ang = (KB[j] * Math.PI) / K, nx = Math.round(-Math.sin(ang)), ny = Math.round(Math.cos(ang));
    if (S[j] >= S[j + ny * W2 + nx] && S[j] >= S[j - ny * W2 - nx]) { ridge[j] = S[j]; vals.push(S[j]); }
  }
  if (!vals.length) return [];
  vals.sort((a, b) => b - a);
  let nOk = 0;
  for (let j = 0; j < N2; j++) nOk += ok2[j];
  // soglie dalla foto: le creste più forti (una quota della roccia) e mai la sola grana
  // quando ci sono linee molto marcate
  const hi = Math.max(vals[Math.min(vals.length - 1, Math.round(nOk * P.seed))], vals[0] * 0.2);
  const lo = Math.max(hi * 0.3, vals[0] * 0.08);
  const dirOf = j => { const a = (KB[j] * Math.PI) / K; return [Math.cos(a), Math.sin(a)]; };
  const used = new Uint8Array(N2);
  const cosMax = Math.cos((28 * Math.PI) / 180);
  // Segue la cresta da un punto in una direzione, anche oltre buchi di P.gap punti
  const follow = (j0, d0) => {
    const out = [];
    let x = j0 % W2, y = (j0 / W2) | 0, d = d0;
    for (let guard = 0; guard < W2 + H2; guard++) {
      let best = -1, bs = 0;
      for (let step = 1; step <= P.gap; step++) {
        const lat = Math.ceil(step * 0.6);
        for (let l = -lat; l <= lat; l++) {
          const xx = Math.round(x + d[0] * step - d[1] * l), yy = Math.round(y + d[1] * step + d[0] * l);
          if (xx < 1 || yy < 1 || xx >= W2 - 1 || yy >= H2 - 1) continue;
          const j = yy * W2 + xx;
          if (used[j] || ridge[j] < lo) continue;
          const dj = dirOf(j);
          if (Math.abs(dj[0] * d[0] + dj[1] * d[1]) < cosMax) continue;
          const sc = ridge[j] * (1 - 0.12 * Math.abs(l)) / step;
          if (sc > bs) { bs = sc; best = j; }
        }
        if (best !== -1) break; // il passo più corto che trova la cresta
      }
      if (best === -1) break;
      const nx = best % W2, ny = (best / W2) | 0;
      // la direzione cambia piano: le linee restano morbide
      let dj = dirOf(best);
      if (dj[0] * d[0] + dj[1] * d[1] < 0) dj = [-dj[0], -dj[1]];
      const mx = nx - x, my = ny - y, ml = Math.hypot(mx, my) || 1;
      let ex = d[0] * 0.6 + dj[0] * 0.25 + (mx / ml) * 0.15, ey = d[1] * 0.6 + dj[1] * 0.25 + (my / ml) * 0.15;
      const el = Math.hypot(ex, ey) || 1;
      d = [ex / el, ey / el];
      x = nx; y = ny;
      out.push(best);
      used[best] = 1;
    }
    return out;
  };
  const seeds = [];
  for (let j = 0; j < N2; j++) if (ridge[j] >= hi) seeds.push(j);
  seeds.sort((a, b) => ridge[b] - ridge[a]);
  const result = [];
  for (const j0 of seeds) {
    if (used[j0]) continue;
    used[j0] = 1;
    const d = dirOf(j0);
    const a = follow(j0, d), b = follow(j0, [-d[0], -d[1]]);
    const ids = b.reverse().concat([j0], a);
    // fascia intorno alla linea: le creste parallele della stessa cengia non danno doppioni
    for (const j of ids) {
      const x = j % W2, y = (j / W2) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W2 && yy < H2) used[yy * W2 + xx] = 1;
      }
    }
    if (ids.length < 4) continue;
    result.push({ c: ids.map(j => [(j % W2) * 2 + 1, ((j / W2) | 0) * 2 + 1]), f: ids.reduce((n, j) => n + ridge[j], 0) * 2 });
  }
  return result;
}

const polyLen = c => c.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), 0);

/** Spezza una linea dove gira di colpo (più di maxTurn gradi): due tratti dritti, non un gomito */
function splitAtCorners(c, maxTurn) {
  const out = [];
  let cur = [c[0]];
  const lim = Math.cos((maxTurn * Math.PI) / 180);
  for (let i = 1; i < c.length; i++) {
    cur.push(c[i]);
    if (i === c.length - 1) break;
    const ax = c[i][0] - c[i - 1][0], ay = c[i][1] - c[i - 1][1], bx = c[i + 1][0] - c[i][0], by = c[i + 1][1] - c[i][1];
    const cos = (ax * bx + ay * by) / ((Math.hypot(ax, ay) * Math.hypot(bx, by)) || 1);
    if (cos < lim) { out.push(cur); cur = [c[i]]; }
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

/**
 * Unisce i pezzi di linea che si continuano (estremi vicini, stessa direzione): una fessura
 * interrotta da un ciuffo d'erba torna una linea sola. Prima le coppie più vicine; ogni estremo
 * si unisce al massimo una volta e non si chiudono anelli.
 */
function joinLines(lines, gap, minCos = 0.75) {
  const n = lines.length;
  const end = (k, e) => (e ? lines[k].c[lines[k].c.length - 1] : lines[k].c[0]);
  const dirAt = (k, e) => {
    const c = lines[k].c, m = c.length;
    const a = e ? c[m - 1] : c[0], b = e ? c[Math.max(0, m - 3)] : c[Math.min(m - 1, 2)];
    const dx = a[0] - b[0], dy = a[1] - b[1], l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l]; // verso l'esterno della linea
  };
  // estremi in una griglia di lato gap: si confrontano solo quelli vicini
  const cellKey = (x, y) => `${Math.floor(x / gap)},${Math.floor(y / gap)}`;
  const hash = new Map();
  for (let k = 0; k < n; k++) for (const e of [false, true]) {
    const key = cellKey(...end(k, e));
    if (!hash.has(key)) hash.set(key, []);
    hash.get(key).push([k, e]);
  }
  const cand = [];
  for (let k = 0; k < n; k++) for (const e of [false, true]) {
    const pa = end(k, e), da = dirAt(k, e);
    const cx = Math.floor(pa[0] / gap), cy = Math.floor(pa[1] / gap);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const [k2, e2] of hash.get(`${cx + dx},${cy + dy}`) || []) {
        if (k2 <= k) continue;
        const pb = end(k2, e2), d = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
        if (d > gap) continue;
        const db = dirAt(k2, e2);
        // le due linee devono guardarsi: direzioni quasi opposte e il salto nella stessa direzione
        if (da[0] * db[0] + da[1] * db[1] > -minCos) continue;
        if (d > 2 && ((pb[0] - pa[0]) * da[0] + (pb[1] - pa[1]) * da[1]) / d < 0.7) continue;
        cand.push([d, k, e, k2, e2]);
      }
    }
  }
  cand.sort((a, b) => a[0] - b[0]);
  const link = new Map(), parent = Array.from({ length: n }, (_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const id = (k, e) => k * 2 + (e ? 1 : 0);
  for (const [, k, e, k2, e2] of cand) {
    if (link.has(id(k, e)) || link.has(id(k2, e2)) || find(k) === find(k2)) continue;
    link.set(id(k, e), [k2, e2]);
    link.set(id(k2, e2), [k, e]);
    parent[find(k)] = find(k2);
  }
  // Ricostruzione: da un estremo libero si percorre la catena di pezzi uniti
  const done = new Uint8Array(n), out = [];
  for (let k = 0; k < n; k++) {
    if (done[k]) continue;
    let cur = k, free = false;
    for (let guard = 0; guard < n; guard++) {
      const l = link.get(id(cur, free));
      if (!l) break;
      cur = l[0]; free = !l[1];
    }
    let pts = [], f = 0, c = cur, enter = free;
    for (let guard = 0; guard < n && !done[c]; guard++) {
      done[c] = 1;
      const seg = enter ? lines[c].c.slice().reverse() : lines[c].c;
      pts = pts.concat(seg);
      f += lines[c].f;
      const l = link.get(id(c, !enter));
      if (!l) break;
      c = l[0]; enter = l[1];
    }
    out.push({ c: pts, f });
  }
  return out;
}

/**
 * Disegno della parete. detail = 1, 2 o 3; bushes = 0 (nessuno), 1, 2 o 3 cespugli isolati.
 * regions: zone come anelli chiusi — veg (vegetazione), rock (tutta la roccia), mid (roccia in
 * ombra, sopra la roccia), dark (ombra profonda, sopra l'ombra); lines: linee della roccia.
 * hints (facoltativo): Uint8Array con un valore per pixel, le correzioni a pennello di chi disegna
 * (1 è roccia, 2 è bosco, 3 è cielo, 0 lascia decidere al calcolo).
 */
export function traceWall(img, opts = {}) {
  return traceFull(img, opts).out;
}

function traceFull(img, { detail = 2, bushes: bushLevel, overlays = true, smooth = true, hints = null } = {}) {
  const P = DETAIL[detail] || DETAIL[2];
  // cespugli isolati: si scelgono a parte (0 = nessuno), altrimenti come il dettaglio
  const B = bushLevel === 0 ? { bushMin: Infinity, bushes: 0 } : DETAIL[bushLevel] || P;
  const W = img.width, H = img.height;
  // overlays: i tracciati disegnati sulla foto si coprono (true) o si tengono (false)
  const clean = overlays ? removeOverlays(img) : img;
  // smooth = false: punti già semplificati, senza arrotondare (lo fa chi disegna, con curve)
  const round = (pts, closed) => (smooth ? chaikin(pts, closed, 2) : pts);
  const { cls, lum, blobs, blobMask, wCut } = classify(clean);
  // pennellate di chi disegna (un valore per pixel): 1 roccia, 2 bosco, 3 cielo; vincono sul calcolo
  if (hints) for (let i = 0; i < W * H; i++) {
    const h = hints[i];
    if (h === 1 && !isRock(cls[i])) cls[i] = LIT;
    else if (h === 2) cls[i] = VEG;
    else if (h === 3) cls[i] = SKY;
  }
  const { grid, gw, gh } = smoothGrid(cls, W, H, P.cell, 5, P.minRegion);
  const toPx = loop => loop.map(([x, y]) => [x * P.cell, y * P.cell]);
  const regions = [];
  // Zone una dentro l'altra (roccia ⊃ ombra ⊃ ombra profonda): niente fessure bianche tra i toni
  const kinds = [
    ['veg', c => c === VEG],
    ['rock', isRock],
    ['mid', c => c === SHADE || c === DEEP],
    ['dark', c => c === DEEP],
  ];
  for (const [kind, inside] of kinds) {
    for (const loop of contours(grid, gw, gh, inside)) {
      const s = simplifyLoop(toPx(loop), P.cell * 0.6);
      if (s.length >= 4) regions.push({ cls: kind, loop: round(s, true) });
    }
  }
  // Linee: solo dentro la roccia, lontano dal suo contorno e dalla vegetazione
  const cellOf = (x, y) => grid[Math.min(gh - 1, (y / P.cell) | 0) * gw + Math.min(gw - 1, (x / P.cell) | 0)];
  const allowed = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!isRock(cls[i]) && cls[i] !== VEG) continue; // niente cielo
    const gx = Math.min(gw - 1, (x / P.cell) | 0), gy = Math.min(gh - 1, (y / P.cell) | 0);
    let ok = isRock(grid[gy * gw + gx]);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!isRock(grid[clamp(gy + dy, 0, gh - 1) * gw + clamp(gx + dx, 0, gw - 1)])) ok = false;
    }
    allowed[i] = ok ? 1 : 0;
  }
  // i cespugli piccoli (assorbiti nella roccia dalla griglia) non devono dare contorni
  const vegNear = blur(Float32Array.from(cls, (c, i) => (c === VEG || blobMask[i] ? 1 : 0)), W, H, 2);
  for (let i = 0; i < W * H; i++) if (vegNear[i] > 0.25) allowed[i] = 0;
  // né i tracciati coperti (resta il segno del bordo): si stanno alla larga di qualche pixel
  if (clean.mask) {
    const near = blur(Float32Array.from(clean.mask), W, H, 2.5);
    for (let i = 0; i < W * H; i++) if (near[i] > 0.04) allowed[i] = 0;
  }
  // Cespugli isolati sulla roccia al sole: ciuffi tondi (zone di vegetazione piccole)
  // (non le masse grandi di bosco: un «ciuffo» grande come mezza foto copriva tutto)
  const clearAround = b => {
    const r = Math.sqrt(b.area / Math.PI) * 1.1 + P.cell;
    for (let a = 0; a < 8; a++) {
      const x = clamp(b.x + Math.cos((a * Math.PI) / 4) * r, 0, W - 1), y = clamp(b.y + Math.sin((a * Math.PI) / 4) * r, 0, H - 1);
      if (cellOf(x, y) === VEG) return false; // sopra il bosco un ciuffo farebbe un buco
    }
    return true;
  };
  const bushes = blobs
    .filter(b => b.area >= B.bushMin && b.area <= W * H * 0.006 && b.warm > (wCut ?? 0) - 0.012 && cellOf(b.x, b.y) === LIT && clearAround(b))
    .sort((a, b) => b.area - a.area)
    .slice(0, B.bushes);
  for (const b of bushes) {
    const r = Math.max(3, Math.sqrt(b.area / Math.PI) * 1.1);
    const loop = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + b.x, rr = r * (1 + 0.1 * Math.sin(k * 2.7 + b.y));
      loop.push([b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr]);
    }
    regions.push({ cls: 'veg', loop: round(loop, true) });
  }
  // Linee principali: lunghe e continue (cenge, fessure, diedri), le più marcate per prime
  const minLen = P.minLen * Math.max(W, H);
  const raw = mainLines(lum, W, H, allowed, P).map(o => ({ c: simplifyLine(o.c, 1.2), f: o.f }));
  const lines = joinLines(raw, Math.max(10, P.reach), 0.9)
    .flatMap(({ c, f }) => {
      const s = simplifyLine(c, 2.4); // pochi tratti, come una linea fatta a mano
      const total = polyLen(s) || 1;
      return splitAtCorners(s, 30).map(p => ({ c: p, f: (f * polyLen(p)) / total }));
    })
    .map(({ c, f }) => {
      const len = polyLen(c);
      const span = Math.hypot(c[c.length - 1][0] - c[0][0], c[c.length - 1][1] - c[0][1]);
      return { c, len, f, straight: len ? span / len : 0 };
    })
    .filter(o => o.len >= minLen && o.straight >= 0.85 && cellOf(...o.c[o.c.length >> 1]) !== VEG)
    .sort((a, b) => b.f - a.f)
    .slice(0, P.maxLines)
    .map(o => round(o.c, false));
  return { out: { width: W, height: H, regions, lines }, cls, lum };
}

// --- Stile «China» ------------------------------------------------------------------------------
// Come i disegni a china delle vecchie guide: profilo spesso contro il cielo, tante linee sottili
// nel verso della roccia (bancate, fessure, spigoli), tratteggio nell'ombra profonda, alberelli nel
// bosco (li mette il disegno, dentro le zone di vegetazione). Le zone sono quelle di traceWall.

/** Passo dei semi, forza minima della roccia al sole, lunghezza minima (in passi) per livello */
const INK = { 1: [7, 12, 16], 2: [5, 9, 12], 3: [4, 7, 9] };

/**
 * Disegno «China»: { width, height, regions, lines (linee della roccia), ridge (profilo contro il
 * cielo) }, in pixel dell'immagine. detail 1–3 = quante linee; bushes come in traceWall.
 */
export function inkWall(img, { detail = 2, bushes, overlays = true, hints = null } = {}) {
  const { out, cls: raw, lum } = traceFull(img, { detail: 2, bushes, overlays, smooth: false, hints });
  const W = img.width, H = img.height, N = W * H;
  const k = Math.max(W, H) / 400; // le misure sono pensate per un lato lungo di 400 px
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // classi «a maggioranza» su 5×5: niente puntini isolati
  const cls = new Uint8Array(raw);
  const cnt = new Uint8Array(5);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    cnt.fill(0);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) cnt[raw[(y + dy) * W + x + dx]]++;
    let best = 0;
    for (let c = 1; c < 5; c++) if (cnt[c] > cnt[best]) best = c;
    cls[y * W + x] = best;
  }
  const rock = i => isRock(cls[i]);
  // Verso della roccia: tensore di struttura (direzione lungo cui la luminosità cambia meno)
  const L = blur(lum, W, H, 1.4 * k);
  const gx = new Float32Array(N), gy = new Float32Array(N);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    gx[i] = (L[i + 1] - L[i - 1]) / 2;
    gy[i] = (L[i + W] - L[i - W]) / 2;
  }
  const sg = 4.5 * k;
  const jxx = blur(gx.map(v => v * v), W, H, sg), jyy = blur(gy.map(v => v * v), W, H, sg);
  const jxy = blur(gx.map((v, i) => v * gy[i]), W, H, sg);
  const dir = i => 0.5 * Math.atan2(2 * jxy[i], jxx[i] - jyy[i]) + Math.PI / 2;
  const coh = i => { const t = jxx[i] + jyy[i]; return t ? Math.hypot(jxx[i] - jyy[i], 2 * jxy[i]) / t : 0; };
  const mag = blur(gx.map((v, i) => Math.hypot(v, gy[i])), W, H, 2.4 * k);
  const [stepS, minMag, minLen] = INK[detail] || INK[2];
  const step = Math.max(2, Math.round(stepS * k));
  const occ = new Uint8Array(N), seeds = [];
  for (let y = 4; y < H - 4; y += step) for (let x = 4; x < W - 4; x += step) seeds.push([x + rnd() * 3 - 1.5, y + rnd() * 3 - 1.5]);
  const at = ([x, y]) => (y | 0) * W + (x | 0);
  seeds.sort((a, b) => mag[at(b)] - mag[at(a)]);
  const free = Math.round(3 * k), stride = 1.5 * k;
  const lines = [];
  for (const sp of seeds) {
    const i0 = at(sp);
    if (!rock(i0) || occ[i0]) continue;
    const shade = cls[i0] >= SHADE;
    if (mag[i0] < (shade ? minMag * 0.55 : minMag) || coh(i0) < 0.35) continue;
    const pts = [sp];
    for (const sgn of [1, -1]) {
      let [x, y] = sp, pa = dir(i0) + (sgn < 0 ? Math.PI : 0);
      for (let n = 0; n < 40; n++) {
        let a = dir((y | 0) * W + (x | 0));
        if (Math.cos(a - pa) < 0) a += Math.PI;
        x += Math.cos(a) * stride;
        y += Math.sin(a) * stride;
        pa = a;
        if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) break;
        const j = (y | 0) * W + (x | 0);
        if (!rock(j) || occ[j] || mag[j] < (shade ? 3 : 5)) break;
        if (sgn > 0) pts.push([x, y]); else pts.unshift([x, y]);
      }
    }
    if (pts.length < minLen) continue;
    for (const [x, y] of pts) {
      for (let dy = -free; dy <= free; dy++) for (let dx = -free; dx <= free; dx++) {
        const xx = (x | 0) + dx, yy = (y | 0) + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) occ[yy * W + xx] = 1;
      }
    }
    lines.push(simplifyLine(pts, 0.9 * k));
  }
  // Profilo contro il cielo: per ogni colonna il primo pixel (dall'alto) che non è cielo
  const ridge = [];
  let cur = [];
  const colStep = Math.max(2, Math.round(2 * k));
  for (let x = 0; x < W; x += colStep) {
    let y = 0;
    while (y < H && cls[y * W + x] === SKY) y++;
    if (y > 0 && y < H) cur.push([x, y]);
    else { if (cur.length > 2) ridge.push(cur); cur = []; }
  }
  if (cur.length > 2) ridge.push(cur);
  return { width: W, height: H, regions: out.regions, lines, ridge: ridge.map(r => simplifyLine(r, 0.8 * k)) };
}
