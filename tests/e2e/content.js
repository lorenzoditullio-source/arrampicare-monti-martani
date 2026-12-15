// Dati attuali della guida, letti dai file: i test non dipendono da numeri o nomi fissi
// e continuano a funzionare quando si aggiungono o modificano contenuti con l'editor.
import { readdirSync, readFileSync } from 'node:fs';
import YAML from 'yaml';
import { cragStats } from '../../src/lib/crag.js';
import { approachInfo } from '../../src/lib/approach.js';

const dir = name => new URL(`../../src/content/${name}/`, import.meta.url);
const load = (name, ext) => readdirSync(dir(name))
  .filter(f => f.endsWith(ext))
  .map(f => {
    const text = readFileSync(new URL(f, dir(name)), 'utf8');
    const data = ext === '.md' ? YAML.parse(/^---\n([\s\S]*?)\n---/.exec(text)[1]) : YAML.parse(text);
    return { id: f.replace(ext, ''), data };
  })
  .sort((a, b) => a.data.ordine - b.data.ordine || a.id.localeCompare(b.id));

/** Tutte le schede, anche quelle nascoste (l'editor le mostra tutte) */
export const allRoutes = load('vie', '.yaml');
/** Le schede della guida: le nascoste (hidden: true) sul sito non ci sono */
export const routes = allRoutes.filter(r => !r.data.hidden);
export const points = load('punti', '.yaml');
export const chapters = load('capitoli', '.md');
export const sectors = load('settori', '.yaml');

export const countBy = (pred) => routes.filter(r => pred(r.data)).length;
export const multipitch = routes.filter(r => r.data.type === 'multipitch');
/** Una via con almeno due tiri (per i test dei tiri). Se possibile non la prima via lunga:
 *  il primo test dello schizzo ne ridisegna la linea e le soste. */
export const routeWithPitches = multipitch.find((r, i) => i > 0 && r.data.pitches.length >= 2)
  || multipitch.find(r => r.data.pitches.length >= 2);
/** Una via lunga con lo schizzo e almeno due soste collegate ai tiri (per i test dello schizzo) */
// Via con una variante descritta (nome): bollino V1 sullo schizzo ed elenco «Varianti»
export const routeWithVariant = multipitch.find(r => (r.data.sketchParts || []).some(p => (p.lines || []).some(l => l.kind === 'variante' && l.name)));
export const routeWithSketch = multipitch.find(r => (r.data.sketchParts?.[0]?.stations || []).filter(s => s.kind === 'sosta' && Number.isInteger(s.pitchIndex)).length >= 2);
/** Una foto la cui didascalia contiene un apostrofo (per il test della lightbox) */
export const apostropheCaption = (() => {
  for (const r of routes) for (const f of [r.data.photo, ...(r.data.gallery || [])]) {
    if (f && /'/.test(f.caption || '')) return { route: r, caption: f.caption };
  }
  return null;
})();

/** Una falesia con l'elenco vie e gradi leggibili (per il grafico "Vie per grado") */
export const cragWithRoutes = routes.find(r => r.data.type === 'falesia' && cragStats(r.data.cragRoutes));

/** Una falesia con almeno due settori (scritti nelle vie o salvati) */
export const cragWithSectors = routes.find(r => r.data.type === 'falesia'
  && new Set([...(r.data.cragSectors || []).map(s => s.name), ...(r.data.cragRoutes || []).map(c => c.sectorTag).filter(Boolean)]).size >= 2);

/** Schede con la mappa dell'avvicinamento: con il parcheggio, con attacco preciso o solo indicativo */
const parkOf = d => points.find(p => p.id === d.parking)?.data;
export const approachOf = r => approachInfo({ gps: r.data.gps || {}, parking: parkOf(r.data), track: r.data.approachTrack || [], points: points.map(p => p.data) });
export const routeWithMapy = routes.find(r => approachOf(r).mapyUrl);
/** Una via lunga con il sentiero di discesa disegnato (se c'è) */
export const routeWithDescent = routes.find(r => (r.data.descentTrack || []).length > 1);
export const routeWithZone = routes.find(r => r.data.parking && approachOf(r).attacco && !approachOf(r).precise);

/** Novità della guida, dalla più recente */
export const news = readdirSync(dir('novita')).filter(f => f.endsWith('.yaml'))
  .map(f => ({ ...YAML.parse(readFileSync(new URL(f, dir('novita')), 'utf8')), file: f }))
  .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.file.localeCompare(a.file, 'en', { numeric: true }));

export const guide = YAML.parse(readFileSync(new URL('../../src/content/guida/info.yaml', import.meta.url), 'utf8'));
