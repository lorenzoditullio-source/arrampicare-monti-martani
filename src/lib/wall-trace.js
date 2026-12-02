// Disegno automatico della parete da una foto: zone (roccia al sole, roccia in ombra,
// vegetazione) e linee principali della roccia (fessure, diedri, tetti), semplificate come in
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
// - linee: «valli» scure e sottili nella roccia (fessure, diedri), non le macchie tonde dei
//   cespugli né la grana della roccia.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Livelli di dettaglio: 1 = poche zone e linee, 3 = molte */
export const DETAIL = {
  1: { cell: 7, minRegion: 0.02, lineSigma: 2.4, keep: 0.035, minLen: 40, maxLines: 8, bushMin: 140, bushes: 8 },
  2: { cell: 5, minRegion: 0.008, lineSigma: 1.9, keep: 0.06, minLen: 28, maxLines: 16, bushMin: 55, bushes: 30 },
  3: { cell: 4, minRegion: 0.003, lineSigma: 1.5, keep: 0.09, minLen: 18, maxLines: 36, bushMin: 28, bushes: 70 },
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
  // Riempimento: media dei pixel buoni in una finestra che si allarga
  for (let i = 0; i < W * H; i++) {
    if (!grow[i]) continue;
    const x = i % W, y = (i / W) | 0;
    for (let rr = 2; rr <= 10; rr += 2) {
      let n = 0, sr = 0, sg = 0, sb = 0;
      for (let yy = Math.max(0, y - rr); yy <= Math.min(H - 1, y + rr); yy++) for (let xx = Math.max(0, x - rr); xx <= Math.min(W - 1, x + rr); xx++) {
        const j = yy * W + xx;
        if (grow[j]) continue;
        n++; sr += data[j * 4]; sg += data[j * 4 + 1]; sb += data[j * 4 + 2];
      }
      if (n >= 4) { out[i * 4] = sr / n; out[i * 4 + 1] = sg / n; out[i * 4 + 2] = sb / n; break; }
    }
  }
  return { width: W, height: H, data: out };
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
  const lum = new Float32Array(N), warm = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    warm[i] = (g - b) / (r + g + b + 1); // verde-giallo > 0, azzurro < 0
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
  const wDark = maskedBlur(warm, W, H, 2.5, dark);
  const wCut = median(lit) - 0.013;
  const { id, sizes } = components(dark, W, H);
  // Le zone scure piccole (un cespuglio, una fessura) si decidono tutte intere
  const small = Math.max(40, Math.round(N * 0.004));
  const sum = new Float64Array(sizes.length);
  for (let i = 0; i < N; i++) if (dark[i]) sum[id[i]] += wDark[i];
  for (let i = 0; i < N; i++) {
    if (!dark[i]) continue;
    const k = id[i];
    const w = sizes[k] <= small ? sum[k] / sizes[k] : wDark[i];
    cls[i] = w < wCut ? SHADE : VEG;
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

// --- Linee della roccia: fessure e diedri ----------------------------------------------------

/**
 * «Valli» scure e sottili (fessure, diedri, bordi d'ombra dei tetti): curvatura forte di
 * traverso e debole per il lungo. Le macchie tonde (cespugli) hanno curvatura forte in tutte
 * le direzioni e si scartano. Due scale: fessure sottili e diedri/canali più larghi.
 * Uscita: { mask, strength } (maschera dei pixel di linea e forza di ogni pixel).
 */
function valleys(lum, W, H, sigma, keepFrac, allowed) {
  const V = new Float32Array(W * H), nx = new Float32Array(W * H), ny = new Float32Array(W * H);
  for (const s of [sigma, sigma * 1.8]) {
    const g = blur(lum, W, H, s);
    const norm = s * s; // a parità di contrasto, le due scale pesano uguale
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      const dxx = g[i + 1] - 2 * g[i] + g[i - 1];
      const dyy = g[i + W] - 2 * g[i] + g[i - W];
      const dxy = (g[i + W + 1] - g[i + W - 1] - g[i - W + 1] + g[i - W - 1]) / 4;
      const tr = (dxx + dyy) / 2, d = Math.hypot((dxx - dyy) / 2, dxy);
      const l1 = tr + d, l2 = tr - d; // l1: curvatura di traverso (positiva = valle scura)
      if (l1 <= 0) continue;
      const v = (l1 - Math.abs(l2) * 1.5) * norm;
      if (v <= V[i]) continue;
      V[i] = v;
      const th = 0.5 * Math.atan2(2 * dxy, dxx - dyy);
      nx[i] = Math.cos(th); ny[i] = Math.sin(th);
    }
  }
  // Soppressione dei non massimi di traverso alla linea
  const thin = new Float32Array(W * H);
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const i = y * W + x;
    if (!allowed[i] || !V[i]) continue;
    const ox = Math.round(nx[i]), oy = Math.round(ny[i]);
    if (V[i] >= V[i + oy * W + ox] && V[i] >= V[i - oy * W - ox]) thin[i] = V[i];
  }
  const vals = [];
  let nAllowed = 0;
  for (let i = 0; i < W * H; i++) { if (allowed[i]) nAllowed++; if (thin[i] > 0) vals.push(thin[i]); }
  const mask = new Uint8Array(W * H);
  if (!vals.length) return { mask, strength: thin };
  vals.sort((a, b) => a - b);
  const hi = vals[clamp(vals.length - Math.round(nAllowed * keepFrac * 0.3), 0, vals.length - 1)];
  const lo = hi * 0.4;
  const stack = [];
  for (let i = 0; i < W * H; i++) if (thin[i] >= hi) { mask[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
      const j = yy * W + xx;
      if (!mask[j] && thin[j] >= lo) { mask[j] = 1; stack.push(j); }
    }
  }
  return { mask, strength: thin, hi };
}

/** Pixel di linea collegati → catene (polilinee) */
function chains(mask, W, H) {
  const used = new Uint8Array(W * H);
  const nbrs = i => {
    const x = i % W, y = (i / W) | 0, out = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = yy * W + xx;
      if (mask[j]) out.push(j);
    }
    return out;
  };
  const result = [];
  const walk = start => {
    const line = [start];
    used[start] = 1;
    for (let cur = start; ;) {
      const next = nbrs(cur).find(j => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      line.push(next);
      cur = next;
    }
    return line;
  };
  // Prima dagli estremi (un solo vicino), poi il resto
  for (const pass of [1, 2]) {
    for (let i = 0; i < W * H; i++) {
      if (!mask[i] || used[i]) continue;
      if (pass === 1 && nbrs(i).length !== 1) continue;
      const a = walk(i);
      // continua anche dall'altra parte del punto di partenza
      const b = walk(a[0]).slice(1);
      const ids = b.reverse().concat(a);
      result.push(ids.map(j => [j % W, (j / W) | 0]));
    }
  }
  return result;
}

const polyLen = c => c.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), 0);

/**
 * Unisce i pezzi di linea che si continuano (estremi vicini, stessa direzione): una fessura
 * interrotta da un ciuffo d'erba torna una linea sola. Prima le coppie più vicine; ogni estremo
 * si unisce al massimo una volta e non si chiudono anelli.
 */
function joinLines(lines, gap) {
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
        if (da[0] * db[0] + da[1] * db[1] > -0.75) continue;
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
 * Disegno della parete. detail = 1, 2 o 3.
 * regions: zone come anelli chiusi — veg (vegetazione), rock (tutta la roccia), mid (roccia in
 * ombra, sopra la roccia), dark (ombra profonda, sopra l'ombra); lines: linee della roccia.
 */
export function traceWall(img, { detail = 2, overlays = true, smooth = true } = {}) {
  const P = DETAIL[detail] || DETAIL[2];
  const W = img.width, H = img.height;
  // overlays: i tracciati disegnati sulla foto si coprono (true) o si tengono (false)
  const clean = overlays ? removeOverlays(img) : img;
  // smooth = false: punti già semplificati, senza arrotondare (lo fa chi disegna, con curve)
  const round = (pts, closed) => (smooth ? chaikin(pts, closed, 2) : pts);
  const { cls, lum, blobs, blobMask, wCut } = classify(clean);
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
  // Cespugli isolati sulla roccia al sole: ciuffi tondi (zone di vegetazione piccole)
  const bushes = blobs
    .filter(b => b.area >= P.bushMin && b.warm > (wCut ?? 0) - 0.012 && cellOf(b.x, b.y) === LIT)
    .sort((a, b) => b.area - a.area)
    .slice(0, P.bushes);
  for (const b of bushes) {
    const r = Math.max(3, Math.sqrt(b.area / Math.PI) * 1.1);
    const loop = [];
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + b.x, rr = r * (1 + 0.1 * Math.sin(k * 2.7 + b.y));
      loop.push([b.x + Math.cos(a) * rr, b.y + Math.sin(a) * rr]);
    }
    regions.push({ cls: 'veg', loop: round(loop, true) });
  }
  const { mask, strength, hi } = valleys(lum, W, H, P.lineSigma, P.keep, allowed);
  // forza di una linea: somma della forza dei suoi pixel (lunga e marcata = importante)
  const force = c => c.reduce((n, [x, y]) => n + strength[y * W + x], 0);
  const raw = chains(mask, W, H).filter(c => c.length >= 4).map(c => ({ c: simplifyLine(c, 1.2), f: force(c) }))
    .sort((a, b) => b.f - a.f).slice(0, 400);
  const joined = joinLines(raw, P.cell * 3);
  const lines = joined
    .map(({ c, f }) => {
      c = simplifyLine(c, 2.4); // pochi tratti, come una linea fatta a mano
      const len = polyLen(c);
      const span = Math.hypot(c[c.length - 1][0] - c[0][0], c[c.length - 1][1] - c[0][1]);
      return { c, len, f, straight: len ? span / len : 0 };
    })
    // Linee lunghe, marcate e poco arricciate: fessure, diedri, tetti (non la grana della roccia)
    .filter(o => o.len >= P.minLen && o.straight >= 0.7 && o.f >= (hi || 0) * P.minLen * 0.5 && cellOf(...o.c[o.c.length >> 1]) !== VEG)
    .sort((a, b) => b.f - a.f)
    .slice(0, P.maxLines)
    .map(o => round(o.c, false));
  return { width: W, height: H, regions, lines };
}
