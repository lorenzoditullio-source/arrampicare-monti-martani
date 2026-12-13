// «Dove vado oggi?»: i posti fra cui scegliere, preparati durante la build della Home
// (src/pages/index.astro) e letti dal telefono (src/scripts/where-today.js), che fa il
// calcolo con il sole e il meteo del giorno (src/lib/where-today.js).
import { gradeInfo } from './crag.js';
import { exposureAzimuth } from './sun.js';
import { activeAlerts, closedUntil } from './alerts.js';
import { parseAltitude } from './where-today.js';

/** Il parcheggio in una frase: «Parcheggio Sant'Andrea» → «parcheggio Sant'Andrea»;
 *  se il nome non comincia con «Parcheggio», con la sigla della mappa: «parcheggio P4» */
export function parkingName(p) {
  if (!p) return '';
  const title = String(p.title ?? '').trim();
  if (/^parcheggio\b/i.test(title)) return `p${title.slice(1)}`;
  return p.code ? `parcheggio ${p.code}` : '';
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * routes: le schede (raccolta «vie», { id, data }); sectors e points: settori e punti mappa.
 * Restano le falesie con l'elenco delle vie e le vie lunghe, se hanno una posizione
 * (l'attacco o almeno il parcheggio). Per ogni posto:
 * { id, name, type, lat, lng, az, exposure, season, altitude, approach, parking, nav: [lat, lng]
 *   del parcheggio (o dell'attacco), closedUntil, closedText, meta: «Falesia · 26 vie · 4b – 7a
 *   · 400 m», area: nome breve del settore }
 */
export function wherePlaces(routes, { sectors = [], points = [], now = new Date() } = {}) {
  const parkings = new Map(points.filter(p => p.data.kind === 'parcheggio').map(p => [p.id, p.data]));
  const sectorOf = new Map(sectors.map(s => [s.id, s.data]));
  const places = [];
  for (const route of routes) {
    const d = route.data;
    const crag = d.type === 'falesia';
    if (crag && !(d.cragRoutes || []).length) continue;
    const park = d.parking ? parkings.get(d.parking) : null;
    const gps = Number.isFinite(d.gps?.lat) && Number.isFinite(d.gps?.lng) ? d.gps : null;
    const at = gps || (park ? { lat: park.lat, lng: park.lng } : null);
    if (!at) continue;
    const sector = sectorOf.get(d.sector?.id ?? d.sector);
    const grade = gradeInfo(d).label.replace(/^N\.D\.$/, '');
    const altitude = parseAltitude(d.altitude);
    const meta = crag
      ? ['Falesia', count(d.cragRoutes.length, 'via', 'vie'), grade, altitude && `${altitude} m`]
      : ['Via lunga', grade, d.length, d.pitches?.length && count(d.pitches.length, 'tiro', 'tiri')];
    const active = activeAlerts(d.alerts, now);
    places.push({
      id: route.id,
      name: d.name,
      type: d.type,
      lat: at.lat,
      lng: at.lng,
      az: exposureAzimuth(d.exposure),
      exposure: d.exposure || '',
      season: d.season || '',
      altitude,
      approach: d.approachTime || sector?.approachTime || '',
      parking: parkingName(park),
      nav: park ? [park.lat, park.lng] : [at.lat, at.lng],
      closedUntil: closedUntil(active) || '',
      closedText: active.find(a => a.level === 'chiusa')?.text || '',
      meta: meta.filter(Boolean).join(' · '),
      area: sector?.shortName || '',
    });
  }
  return places;
}
