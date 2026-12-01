// Elenco dei riquadri della mappa dei sentieri da scaricare per l'offline (vedi src/lib/tiles.js)
import type { APIRoute } from 'astro';
import { getMapPoints, getRoutes, getApproach } from '../lib/data.js';
import { offlineTileList } from '../lib/tiles.js';

export const GET: APIRoute = async () => {
  const mapPoints = (await getMapPoints()).map(p => [p.data.lat, p.data.lng]);
  const approaches = [];
  for (const route of await getRoutes()) {
    const a = await getApproach(route);
    const pts = [...(a.parking ? [a.parking.at] : []), ...route.data.approachTrack, ...(a.attacco ? [a.attacco] : []), ...a.descent];
    if (pts.length) approaches.push(pts);
  }
  return new Response(JSON.stringify(offlineTileList({ mapPoints, approaches })), { headers: { 'Content-Type': 'application/json' } });
};
