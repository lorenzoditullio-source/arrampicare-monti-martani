// Funzioni di accesso ai contenuti (usate solo in fase di build).
import { getCollection, getEntry } from 'astro:content';
import { approachInfo } from './approach.js';
import { cragSectorList, hasGps } from './crag-sectors.js';
import { addRouteUnits, withUnit } from './units.js';

const byOrder = (a, b) => a.data.ordine - b.data.ordine || a.id.localeCompare(b.id);

export async function getGuide() {
  const entry = await getEntry('guida', 'info');
  if (!entry) throw new Error('Manca src/content/guida/info.yaml');
  return entry.data;
}

/** Novità della guida, dalla più recente; le voci che dipendono da funzioni spente sono tolte */
export async function getNews() {
  const guide = await getGuide();
  const on = { segnalazioni: !!guide.reportsUrl && guide.sections.report, salite: guide.sections.climbs, dove: guide.sections.whereToday };
  return (await getCollection('novita'))
    .map(n => ({ id: n.id, ...n.data, items: n.data.items.filter(i => typeof i === 'string' || on[i.requires]).map(i => (typeof i === 'string' ? i : i.text)) }))
    // Un aggiornamento con tutte le voci tolte non si mostra
    .filter(n => n.items.length)
    .sort((a, b) => b.date - a.date || b.id.localeCompare(a.id, 'en', { numeric: true }));
}

export async function getSectors() {
  const sectors = (await getCollection('settori')).sort(byOrder);
  for (const s of sectors) if ('approachTime' in s.data) s.data.approachTime = withUnit(s.data.approachTime, 'min');
  return sectors;
}

export async function getChapters() {
  return (await getCollection('capitoli')).sort(byOrder);
}

export async function getMapPoints() {
  const points = (await getCollection('punti')).sort(byOrder);
  const sectorIds = new Set((await getCollection('settori')).map(s => s.id));
  const problems = points
    .filter(p => p.data.sector && !sectorIds.has(p.data.sector.id))
    .map(p => `punti/${p.id}.yaml: il settore "${p.data.sector.id}" non esiste (settori validi: ${[...sectorIds].join(', ')})`);
  if (problems.length) throw new Error('Errori nei punti della mappa:\n- ' + problems.join('\n- '));
  return points;
}

let routesCache;
/**
 * Schede della guida, nell'ordine della guida. Le schede nascoste (hidden: true, le bozze
 * dell'editor) restano fuori da tutto il sito: ogni pagina prende le schede da qui, mai
 * direttamente da getCollection('vie') (lo controlla tests/unit/hidden.test.js).
 * I controlli sui dati valgono anche per le nascoste: quando si pubblicano sono già a posto.
 */
export async function getRoutes() {
  if (routesCache) return routesCache;
  const routes = (await getCollection('vie')).sort(byOrder);
  const sectorIds = new Set((await getCollection('settori')).map(s => s.id));
  const parkingIds = new Set((await getCollection('punti')).filter(p => p.data.kind === 'parcheggio').map(p => p.id));
  const problems = [];
  for (const r of routes) {
    const d = r.data;
    // «20» → «20 min», «50» → «50 m» (vedi src/lib/units.js)
    addRouteUnits(d);
    if (!sectorIds.has(d.sector.id)) {
      problems.push(`vie/${r.id}.yaml: il settore "${d.sector.id}" non esiste (settori validi: ${[...sectorIds].join(', ')})`);
    }
    if (d.type === 'multipitch') {
      d.svgPath.forEach((pt, i) => {
        if (pt.pitchIndex !== undefined && pt.pitchIndex >= d.pitches.length) {
          problems.push(`vie/${r.id}.yaml: svgPath[${i}].pitchIndex = ${pt.pitchIndex}, ma la via ha solo ${d.pitches.length} tiri (si parte da 0)`);
        }
      });
      d.sketchParts.forEach((part, k) => part.stations.forEach((pt, i) => {
        if (pt.pitchIndex !== undefined && pt.pitchIndex >= d.pitches.length) {
          problems.push(`vie/${r.id}.yaml: sketchParts[${k}].stations[${i}].pitchIndex = ${pt.pitchIndex}, ma la via ha solo ${d.pitches.length} tiri (si parte da 0)`);
        }
        if (pt.kind !== 'sosta' && pt.pitchIndex !== undefined) {
          problems.push(`vie/${r.id}.yaml: sketchParts[${k}].stations[${i}] è "${pt.kind}": solo le soste chiudono un tiro (togli pitchIndex)`);
        }
      }));
    }
    if (d.parking && !parkingIds.has(d.parking)) {
      problems.push(`vie/${r.id}.yaml: il parcheggio "${d.parking}" non esiste tra i punti mappa di tipo parcheggio (validi: ${[...parkingIds].join(', ')})`);
    }
    if ((d.gps.lat === undefined) !== (d.gps.lng === undefined)) {
      problems.push(`vie/${r.id}.yaml: gps deve avere sia lat sia lng (oppure nessuno dei due)`);
    }
  }
  if (problems.length) throw new Error('Errori nei dati delle vie:\n- ' + problems.join('\n- '));
  routesCache = routes.filter(r => !r.data.hidden);
  return routesCache;
}

// Colore del badge del grado
/**
 * Etichetta del settore senza il numero dell'itinerario davanti
 * ("2.2.1 Penna della Rocca — Parete Sud-Ovest" → "Penna della Rocca — Parete Sud-Ovest").
 */
export function sectorTitle(label = '') {
  return String(label).replace(/^\s*\d+(?:\.\d+)*(?:\s*(?:&|e|-|–)\s*\d+(?:\.\d+)*)*\.?\s+/, '');
}

// Colore del grado: in crag.js (si prova nei test senza Astro)
export { gradeBadgeClass } from './crag.js';

/** JSON da mettere dentro un <script>: «<» scritto come \u003c, così un testo con
 *  «</script>» (nome di una via, un riassunto incollato) non chiude lo script prima del tempo */
export const scriptJson = data => JSON.stringify(data).replace(/</g, '\\u003c');

// Percorso interno con la base del sito (es. /arrampicare-monti-martani/via/x/)
export function url(path = '') {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
  return base + path.replace(/^\//, '');
}

export function mapsDirectionsUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(5)},${lng.toFixed(5)}`;
}

/** Dati della mappa dell'avvicinamento di una scheda (vedi approachInfo) */
export async function getApproach(route) {
  const d = route.data;
  const points = (await getCollection('punti')).map(p => ({ id: p.id, ...p.data }));
  const parking = d.parking ? points.find(p => p.id === d.parking) : null;
  const info = approachInfo({ gps: d.gps, parking, track: d.approachTrack, points, descent: d.descentTrack || [] });
  // Falesie: un segnaposto numerato per ogni settore con la posizione
  info.sectors = d.type === 'falesia'
    ? cragSectorList(d).filter(s => !s.other && hasGps(s)).map(s => ({ num: s.num, name: s.name, key: s.key, at: [s.gps.lat, s.gps.lng] }))
    : [];
  if (info.sectors.length) info.show = true;
  return info;
}
