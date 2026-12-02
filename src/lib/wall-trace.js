// Disegno automatico della parete da una foto: zone (roccia, vegetazione) e linee principali
// della roccia (spigoli, fessure, tetti, cenge), semplificate come in uno schizzo a mano.
// Codice puro (niente DOM): lo usa l'editor sul canvas della foto e i test in Node.
//
// Ingresso: { width, height, data } con i pixel RGBA (come ImageData), già rimpicciolito
// (lato lungo ~400 px). Uscita in pixel dell'immagine: { width, height, regions, lines }.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Livelli di dettaglio: 1 = poche linee, 3 = molte */
export const DETAIL = {
  1: { sigma: 3.2, keep: 0.05, minLen: 40, maxLines: 14, cell: 7, minRegion: 0.02 },
  2: { sigma: 2.6, keep: 0.08, minLen: 28, maxLines: 28, cell: 5, minRegion: 0.008 },
  3: { sigma: 2.0, keep: 0.12, minLen: 18, maxLines: 55, cell: 4, minRegion: 0.003 },
};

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

/** Due soglie (tre gruppi) che separano meglio i valori: toni scuro, medio, chiaro */
function otsu3(values) {
  const hist = new Float64Array(256);
  for (const v of values) hist[clamp(Math.round(v), 0, 255)]++;
  const P = new Float64Array(257), S = new Float64Array(257);
  for (let i = 0; i < 256; i++) { P[i + 1] = P[i] + hist[i]; S[i + 1] = S[i] + i * hist[i]; }
  const part = (a, b) => { const w = P[b] - P[a]; return w ? ((S[b] - S[a]) ** 2) / w : 0; };
  let best = -1, t1 = 85, t2 = 170;
  for (let a = 8; a < 248; a += 2) for (let b = a + 8; b < 250; b += 2) {
    const v = part(0, a) + part(a, b) + part(b, 256);
    if (v > best) { best = v; t1 = a; t2 = b; }
  }
  return [t1, t2];
}

/** Griglia a celle con N classi: maggioranza, filtro di moda e isolette piccole assorbite */
function smoothGrid(cls, W, H, cell, n, minRegion, keep = () => true) {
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
      const i = gy * gw + gx;
      if (!keep(grid[i])) continue;
      const cnt = new Array(n).fill(0);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cnt[grid[clamp(gy + dy, 0, gh - 1) * gw + clamp(gx + dx, 0, gw - 1)]]++;
      const c = cnt.indexOf(Math.max(...cnt));
      if (cnt[c] >= 5 && keep(c)) next[i] = c;
    }
    grid = next;
  }
  const seen = new Int32Array(gw * gh).fill(-1);
  const minCells = Math.max(3, Math.round(minRegion * gw * gh));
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
    if (comp.length < minCells && keep(c)) {
      let to = -1, bv = 0;
      around.forEach((v, k) => { if (v > bv && keep(k)) { bv = v; to = k; } });
      if (to !== -1) for (const i of comp) grid[i] = to;
    }
  }
  return { grid, gw, gh };
}

/**
 * 0 = cielo, 1 = zona scura (vegetazione, ombre, canali), 2 = roccia chiara.
 * La roccia calcarea è la parte chiara: la soglia tra scuro e chiaro si calcola su ogni foto.
 */
function classify(img, lum) {
  const { width: W, height: H, data } = img;
  const sky = new Uint8Array(W * H);
  const rest = [];
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const [h, s, v] = hsv(r, g, b);
    const y = (i / W) | 0;
    sky[i] = data[i * 4 + 3] < 128 || (h >= 185 && h <= 250 && v > 0.45 && s > 0.12 && b > r + 15) || (v > 0.9 && s < 0.08 && y < H * 0.45) ? 1 : 0;
    if (!sky[i]) rest.push(lum[i]);
  }
  const t = rest.length ? otsu(rest) : 128;
  const cls = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const g = data[i * 4 + 1], exg = 2 * g - data[i * 4] - data[i * 4 + 2];
    cls[i] = sky[i] ? 0 : lum[i] < t || exg > 18 ? 1 : 2;
  }
  return cls;
}

/** Zone grandi: maggioranza per celle, filtro di moda, isolette piccole assorbite */
function smoothClasses(cls, W, H, cell, minRegion) {
  const gw = Math.ceil(W / cell), gh = Math.ceil(H / cell);
  let grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const cnt = [0, 0, 0];
    for (let y = gy * cell; y < Math.min(H, (gy + 1) * cell); y++) for (let x = gx * cell; x < Math.min(W, (gx + 1) * cell); x++) cnt[cls[y * W + x]]++;
    grid[gy * gw + gx] = cnt[2] >= cnt[1] && cnt[2] >= cnt[0] ? 2 : cnt[1] >= cnt[0] ? 1 : 0;
  }
  for (let it = 0; it < 3; it++) {
    const next = new Uint8Array(grid);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const cnt = [0, 0, 0];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = clamp(gx + dx, 0, gw - 1), y = clamp(gy + dy, 0, gh - 1);
        cnt[grid[y * gw + x]]++;
      }
      const c = cnt[2] >= cnt[1] && cnt[2] >= cnt[0] ? 2 : cnt[1] >= cnt[0] ? 1 : 0;
      if (cnt[c] >= 5) next[gy * gw + gx] = c;
    }
    grid = next;
  }
  // Isolette più piccole di minRegion (frazione dell'immagine): prendono il colore attorno
  const seen = new Int32Array(gw * gh).fill(-1);
  const minCells = Math.max(3, Math.round(minRegion * gw * gh));
  for (let s = 0; s < gw * gh; s++) {
    if (seen[s] !== -1) continue;
    const c = grid[s], comp = [s], around = [0, 0, 0];
    seen[s] = s;
    for (let k = 0; k < comp.length; k++) {
      const i = comp[k], x = i % gw, y = (i / gw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gh) continue;
        const j = yy * gw + xx;
        if (grid[j] !== c) { around[grid[j]]++; continue; }
        if (seen[j] === -1) { seen[j] = s; comp.push(j); }
      }
    }
    if (comp.length < minCells) {
      const to = around.indexOf(Math.max(...around));
      if (around[to] > 0) for (const i of comp) grid[i] = to;
    }
  }
  return { grid, gw, gh };
}

// --- Contorni delle zone (marching squares) --------------------------------------------------

function contours(grid, gw, gh, value) {
  // Oltre il bordo della foto la zona continua per due celle e poi si chiude: così gli anelli
  // si chiudono fuori dalla cornice e lungo il bordo non compaiono contorni arrotondati
  const at = (x, y) => {
    if (x < -2 || y < -2 || x > gw + 1 || y > gh + 1) return 0;
    return grid[clamp(y, 0, gh - 1) * gw + clamp(x, 0, gw - 1)] === value ? 1 : 0;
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

// --- Spigoli della roccia (Canny semplificato) ------------------------------------------------

function gray(img) {
  const { width: W, height: H, data } = img;
  const g = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) g[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  return g;
}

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

function edges(g, W, H, keepFrac, allowed) {
  const mag = new Float32Array(W * H), dir = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const gx = -g[i - W - 1] - 2 * g[i - 1] - g[i + W - 1] + g[i - W + 1] + 2 * g[i + 1] + g[i + W + 1];
    const gy = -g[i - W - 1] - 2 * g[i - W] - g[i - W + 1] + g[i + W - 1] + 2 * g[i + W] + g[i + W + 1];
    mag[i] = Math.hypot(gx, gy);
    const a = ((Math.atan2(gy, gx) * 180) / Math.PI + 180) % 180;
    dir[i] = a < 22.5 || a >= 157.5 ? 0 : a < 67.5 ? 1 : a < 112.5 ? 2 : 3;
  }
  // Soppressione dei non massimi
  const thin = new Float32Array(W * H);
  const off = [[1, 0], [1, 1], [0, 1], [-1, 1]];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (!allowed[i]) continue;
    const [dx, dy] = off[dir[i]];
    const m = mag[i];
    if (m >= mag[i + dy * W + dx] && m >= mag[i - dy * W - dx]) thin[i] = m;
  }
  // Soglie dai percentili dei pixel di roccia
  const vals = [];
  for (let i = 0; i < W * H; i++) if (allowed[i] && thin[i] > 0) vals.push(thin[i]);
  if (!vals.length) return new Uint8Array(W * H);
  vals.sort((a, b) => a - b);
  const nAllowed = allowed.reduce((n, v) => n + v, 0);
  const hiIdx = clamp(vals.length - Math.round(nAllowed * keepFrac * 0.35), 0, vals.length - 1);
  const hi = vals[hiIdx], lo = hi * 0.45;
  const out = new Uint8Array(W * H);
  const stack = [];
  for (let i = 0; i < W * H; i++) if (thin[i] >= hi) { out[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop(), x = i % W, y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1) continue;
      const j = yy * W + xx;
      if (!out[j] && thin[j] >= lo) { out[j] = 1; stack.push(j); }
    }
  }
  return out;
}

/** Pixel di bordo collegati → catene (polilinee) */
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

/**
 * Disegno della parete. detail = 1, 2 o 3.
 * regions: zone di vegetazione e di roccia come anelli chiusi; lines: linee della roccia.
 */
export function traceWall(img, { detail = 2, overlays = true, smooth = true } = {}) {
  const P = DETAIL[detail] || DETAIL[2];
  const W = img.width, H = img.height;
  // overlays: i tracciati disegnati sulla foto si coprono (true) o si tengono (false)
  const clean = overlays ? removeOverlays(img) : img;
  // smooth = false: punti già semplificati, senza arrotondare (lo fa chi disegna, con curve)
  const round = (pts, closed) => (smooth ? chaikin(pts, closed, 2) : pts);
  const g0 = gray(clean);
  const { grid, gw, gh } = smoothClasses(classify(clean, blur(g0, W, H, 3)), W, H, P.cell, P.minRegion);
  const toPx = loop => loop.map(([x, y]) => [x * P.cell, y * P.cell]);
  const regions = [];
  for (const [cls, value] of [['veg', 1], ['rock', 2]]) {
    for (const loop of contours(grid, gw, gh, value)) {
      const s = simplifyLoop(toPx(loop), P.cell * 0.6);
      if (s.length >= 4) regions.push({ cls, loop: round(s, true) });
    }
  }
  // Toni della roccia (come le facce in luce e in ombra degli schizzi a mano): chiaro, medio,
  // scuro, divisi con due soglie calcolate sulla roccia di questa foto
  const lumT = blur(g0, W, H, P.sigma + 0.6);
  const rockVals = [];
  const inRock = i => grid[Math.min(gh - 1, ((i / W) | 0) / P.cell | 0) * gw + Math.min(gw - 1, ((i % W) / P.cell) | 0)] === 2;
  for (let i = 0; i < W * H; i++) if (inRock(i)) rockVals.push(lumT[i]);
  if (rockVals.length > 50) {
    const [t1, t2] = otsu3(rockVals);
    const tone = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) tone[i] = !inRock(i) ? 0 : lumT[i] < t1 ? 1 : lumT[i] < t2 ? 2 : 3;
    const tg = smoothGrid(tone, W, H, P.cell, 4, P.minRegion * 0.7, c => c !== 0);
    // le zone fuori dalla roccia restano fuori
    for (let i = 0; i < tg.gw * tg.gh; i++) if (grid[i] !== 2) tg.grid[i] = 0;
    for (const [cls, value] of [['mid', 2], ['dark', 1]]) {
      for (const loop of contours(tg.grid, tg.gw, tg.gh, value)) {
        const s2 = simplifyLoop(toPx(loop), P.cell * 0.6);
        if (s2.length >= 4) regions.push({ cls, loop: round(s2, true) });
      }
    }
  }
  // Linee: solo dentro la roccia, lontano dal suo contorno (il contorno c'è già)
  const allowed = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = Math.min(gw - 1, (x / P.cell) | 0), gy = Math.min(gh - 1, (y / P.cell) | 0);
    let inside = grid[gy * gw + gx] === 2;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = clamp(gx + dx, 0, gw - 1), yy = clamp(gy + dy, 0, gh - 1);
      if (grid[yy * gw + xx] !== 2) inside = false;
    }
    allowed[y * W + x] = inside ? 1 : 0;
  }
  const e = edges(blur(g0, W, H, P.sigma), W, H, P.keep, allowed);
  const lines = chains(e, W, H)
    .map(c => simplifyLine(c, 1.6))
    .filter(c => c.length >= 2)
    .map(c => {
      const len = c.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - c[i - 1][0], p[1] - c[i - 1][1]) : 0), 0);
      const span = Math.hypot(c[c.length - 1][0] - c[0][0], c[c.length - 1][1] - c[0][1]);
      return { c, len, straight: len ? span / len : 0 };
    })
    // Linee lunghe e poco arricciate: spigoli, fessure, cenge (non i riccioli della texture)
    .filter(o => o.len >= P.minLen && o.straight >= 0.6)
    .sort((a, b) => b.len - a.len)
    .slice(0, P.maxLines)
    .map(o => round(o.c, false));
  return { width: W, height: H, regions, lines };
}
