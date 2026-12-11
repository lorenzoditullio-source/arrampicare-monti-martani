// Unità di misura mancanti: un numero scritto da solo («20», «50») diventa «20 min» o «50 m».
// Tutto il resto («2h 30m», «ca. 200 m», «45 min a piedi») resta com'è.

const BARE_NUMBER = /^\s*\d+(?:[.,]\d+)?\s*$/;

export function withUnit(value, unit) {
  if (value === undefined || value === null) return value;
  const s = String(value);
  return BARE_NUMBER.test(s) ? `${s.trim()} ${unit}` : value;
}

/** Aggiunge le unità ai campi di una via (tempi in minuti, lunghezze in metri) */
export function addRouteUnits(d) {
  for (const k of ['approachTime', 'climbTime', 'descentTime']) if (k in d) d[k] = withUnit(d[k], 'min');
  for (const k of ['length', 'wallHeight']) if (k in d) d[k] = withUnit(d[k], 'm');
  for (const p of d.pitches || []) if (p && 'length' in p) p.length = withUnit(p.length, 'm');
  for (const c of d.cragSectors || []) if (c && 'approachTime' in c) c.approachTime = withUnit(c.approachTime, 'min');
  for (const c of d.cragRoutes || []) if (c && 'length' in c) c.length = withUnit(c.length, 'm');
  for (const part of d.sketchParts || []) for (const l of part.lines || []) if (l && 'length' in l) l.length = withUnit(l.length, 'm');
  return d;
}
