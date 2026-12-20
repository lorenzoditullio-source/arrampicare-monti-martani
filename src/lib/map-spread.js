// Pin della mappa che si coprono: di quanto spostare il disegno di ciascuno (in pixel).
// I settori restano fermi; un parcheggio sopra un settore (o sopra un altro parcheggio)
// si sposta di lato, nella direzione in cui già stava.
const HIT = 22;   // distanza in pixel sotto la quale due pin si coprono
const GAP = 38;   // distanza del pin spostato dal pin che lo copriva
export function spreadOffsets(pts) {
  // pts: [{x, y, sector}] in pixel; restituisce per ognuno [dx, dy] (0,0 se resta dov'è)
  const out = pts.map(() => [0, 0]);
  const placed = pts.map((p, i) => ({ ...p, i }));
  // i settori restano fermi; i parcheggi si spostano se coprono qualcosa già al suo posto
  const order = placed.filter(p => p.sector).concat(placed.filter(p => !p.sector));
  const fixed = [];
  for (const p of order) {
    if (!p.sector) {
      const hit = fixed.find(o => Math.hypot(p.x - o.x, p.y - o.y) < HIT);
      if (hit) {
        let dx = p.x - hit.x, dy = p.y - hit.y;
        const n = Math.hypot(dx, dy);
        if (n < 12) { dx = -0.97; dy = 0.25; } else { dx /= n; dy /= n; }
        const x = Math.round(hit.x + dx * GAP), y = Math.round(hit.y + dy * GAP);
        out[p.i] = [x - p.x, y - p.y];
        fixed.push({ x, y });
        continue;
      }
    }
    fixed.push(p);
  }
  return out;
}

