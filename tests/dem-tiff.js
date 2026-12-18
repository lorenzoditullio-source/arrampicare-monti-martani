// Per i test: un file di quote finto, fatto come quelli di TINITALY

/** GeoTIFF di quote finto, come lo manda TINITALY (a piastrelle, matrice di posizione) o a
 *  strisce con scala e punto d'appoggio. z(e, n) dà la quota al centro di ogni cella. */
export function demTiff({ e0, n0, w, h, cell, z, le = false, strips = false }) {
  const tags = [];
  const data = new ArrayBuffer(w * h * 4), dv = new DataView(data);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) dv.setFloat32((r * w + c) * 4, z(e0 + (c + 0.5) * cell, n0 - (r + 0.5) * cell), le);
  const doubles = strips ? [[33550, [cell, cell, 0]], [33922, [0, 0, 0, e0, n0, 0]]] : [[34264, [cell, 0, 0, e0, 0, -cell, 0, n0, 0, 0, 0, 0, 0, 0, 0, 1]]];
  const short = (t, v) => tags.push([t, 3, 1, v]), long = (t, v) => tags.push([t, 4, 1, v]);
  short(256, w); short(257, h); short(258, 32); short(259, 1); short(277, 1); short(339, 3);
  const n = 6 + (strips ? 3 : 4) + doubles.length + 1;
  const ifd = 8, extra = ifd + 2 + n * 12 + 4;
  let at = extra;
  const dbl = doubles.map(([t, v]) => { const o = at; at += v.length * 8; return [t, v, o]; });
  const nodataAt = at; at += 8;
  const dataAt = at;
  if (strips) { long(273, dataAt); short(278, h); long(279, w * h * 4); }
  else { short(322, w); short(323, h); long(324, dataAt); long(325, w * h * 4); }
  const buf = new ArrayBuffer(dataAt + w * h * 4), v = new DataView(buf);
  v.setUint16(0, le ? 0x4949 : 0x4d4d); v.setUint16(2, 42, le); v.setUint32(4, ifd, le);
  const all = [...tags.map(([t, ty, c, val]) => ({ t, ty, c, val })), ...dbl.map(([t, val, o]) => ({ t, ty: 12, c: val.length, off: o })), { t: 42113, ty: 2, c: 8, off: nodataAt }].sort((a, b) => a.t - b.t);
  v.setUint16(ifd, all.length, le);
  all.forEach((g, i) => {
    const p = ifd + 2 + i * 12;
    v.setUint16(p, g.t, le); v.setUint16(p + 2, g.ty, le); v.setUint32(p + 4, g.c, le);
    if (g.off !== undefined) v.setUint32(p + 8, g.off, le);
    else if (g.ty === 3) v.setUint16(p + 8, g.val, le); else v.setUint32(p + 8, g.val, le);
  });
  dbl.forEach(([, val, o]) => val.forEach((x, k) => v.setFloat64(o + k * 8, x, le)));
  [...'-9999.0\0'].forEach((ch, k) => v.setUint8(nodataAt + k, ch.charCodeAt(0)));
  new Uint8Array(buf, dataAt).set(new Uint8Array(data));
  return buf;
}
