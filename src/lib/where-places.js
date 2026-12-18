// «Dove vado oggi?»: i posti fra cui scegliere, preparati durante la build della Home
// (src/pages/index.astro) e letti dal telefono (src/scripts/where-today.js), che fa il
// calcolo con il sole e il meteo del giorno (src/lib/where-today.js).
import { gradeInfo, isProject } from './crag.js';
import { gradeIndex } from './grades.js';
import { cragClimbIds } from './climbs.js';
import { beautyValue } from './route-info.js';
import { exposureAzimuth } from './sun.js';
import { activeAlerts, closedUntil, isoDay } from './alerts.js';
import { parseAltitude } from './where-today.js';
import { rockTypeOf, tiltOf } from './rock-conditions.js';
import { horizonOf } from './horizon.js';

/** Il parcheggio in una frase: «Parcheggio Sant'Andrea» → «parcheggio Sant'Andrea»;
 *  se il nome non comincia con «Parcheggio», con la sigla della mappa: «parcheggio P4» */
export function parkingName(p) {
  if (!p) return '';
  const title = String(p.title ?? '').trim();
  if (/^parcheggio\b/i.test(title)) return `p${title.slice(1)}`;
  return p.code ? `parcheggio ${p.code}` : '';
}

/** Stelle di una via di falesia: «+++» (o «***», «★★★») → 3, da 0 a 5 */
export const cragStars = v => Math.min(5, (String(v ?? '').match(/[+*★]/g) || []).length);

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * routes: le schede (raccolta «vie», { id, data }); sectors e points: settori e punti mappa.
 * Restano le falesie con l'elenco delle vie e le vie lunghe, se hanno una posizione
 * (l'attacco o almeno il parcheggio). Per ogni posto:
 * { id, name, type, lat, lng, az, tilt (inclinazione in gradi, null = verticale), exposure, season,
 *   altitude, approach, parking, nav: [lat, lng]
 *   del parcheggio (o dell'attacco), closedUntil, closedText, meta: «Falesia · 26 vie · 4b – 7a
 *   · 400 m», area: nome breve del settore,
 *   climbs: le vie da spuntare con grado e stelle, per proporre quelle adatte a chi guarda:
 *   [{ id, name, grade, g: indice del grado o null, stars: 0–5 }] (una sola per la via lunga),
 *   rock: tipo di roccia (dal campo «Roccia» della scheda, altrimenti quello della guida) }
 */
export function wherePlaces(routes, { sectors = [], points = [], now = new Date(), rockType = 'calcare' } = {}) {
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
    const climbs = crag
      ? cragClimbIds(route.id, d.cragRoutes).map((id, i) => {
        const cr = d.cragRoutes[i];
        return { id, name: cr.name, grade: cr.grade, g: isProject(cr.grade) ? null : gradeIndex(cr.grade), stars: cragStars(cr.stars) };
      })
      : [{ id: route.id, name: d.name, grade: d.gradeMax, g: gradeIndex(d.gradeMax), stars: beautyValue(d.beauty) }];
    places.push({
      id: route.id,
      name: d.name,
      type: d.type,
      lat: at.lat,
      lng: at.lng,
      az: exposureAzimuth(d.exposure),
      tilt: tiltOf(d.inclination),
      // orizzonte all'attacco (montagne intorno), se calcolato nell'editor
      hz: horizonOf(d.horizon)?.base ?? null,
      exposure: d.exposure || '',
      season: d.season || '',
      altitude,
      approach: d.approachTime || sector?.approachTime || '',
      parking: parkingName(park),
      nav: park ? [park.lat, park.lng] : [at.lat, at.lng],
      closedUntil: closedUntil(active) || '',
      closedText: active.find(a => a.level === 'chiusa')?.text || '',
      // Avviso «attenzione» ancora valido: si vede dentro la proposta
      warn: active.filter(a => a.level === 'attenzione').map(a => ({ text: a.text, until: a.until ? isoDay(a.until) : '' }))[0] || null,
      meta: meta.filter(Boolean).join(' · '),
      area: sector?.shortName || '',
      climbs,
      rock: rockTypeOf(d.rock) || rockType,
    });
  }
  return places;
}
