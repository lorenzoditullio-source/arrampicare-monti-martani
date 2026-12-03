// Traccia GPX di ogni via con un sentiero disegnato (accesso e/o discesa): /gpx/<id>.gpx
import type { APIRoute, GetStaticPaths } from 'astro';
import { getApproach, getGuide, getRoutes } from '../../lib/data.js';
import { buildGpx } from '../../lib/approach.js';

export const getStaticPaths = (async () => {
  const routes = await getRoutes();
  return routes.filter(r => r.data.approachTrack.length > 0 || (r.data.descentTrack?.length ?? 0) > 1).map(route => ({ params: { id: route.id }, props: { route } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const { route } = props as { route: Awaited<ReturnType<typeof getRoutes>>[number] };
  const a = await getApproach(route);
  const guide = await getGuide();
  const body = buildGpx({
    name: route.data.name,
    parking: a.parking?.at,
    parkingName: a.parking ? `${a.parking.code} — ${a.parking.title}` : undefined,
    track: route.data.approachTrack,
    attacco: a.precise ? a.attacco : undefined,
    descent: a.descent,
    creator: guide.title,
  });
  return new Response(body, { headers: { 'Content-Type': 'application/gpx+xml; charset=utf-8' } });
};
