// Geometria dello schizzo della via, condivisa tra la guida (build) e l'editor.
// Coordinate nello spazio dello schizzo: x 0–240, y 0–230.

export const SKETCH_W = 240;
export const SKETCH_H = 230;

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

/** Stile CSS della foto di sfondo (stesso risultato nella guida e nell'editor). */
export function sketchPhotoStyle({ zoom = 1, x = 50, y = 50 } = {}) {
  return `position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 50%;transform-origin:${x}% ${y}%;transform:scale(${zoom});`;
}
