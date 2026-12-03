// Manifest dell'app (nome sul telefono, icone, colori) dai dati della guida.
import { getGuide } from '../lib/data.js';
import { iconPaths } from '../lib/icons.js';
import { appNameOf, HEADER_COLORS } from '../lib/theme.js';

export async function GET() {
  const guide = await getGuide();
  const name = appNameOf(guide);
  const ic = iconPaths(guide);
  const color = HEADER_COLORS[guide.header];
  const manifest = {
    name,
    short_name: name,
    description: guide.description || `Guida open source all'arrampicata: ${guide.area}. Funziona anche offline.`,
    lang: 'it',
    dir: 'ltr',
    id: './',
    start_url: './',
    scope: './',
    display: 'standalone',
    orientation: 'any',
    background_color: color,
    theme_color: color,
    categories: ['sports', 'travel', 'navigation'],
    icons: [
      { src: ic.i192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: ic.i512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: ic.m192, sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: ic.m512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ...(guide.icon ? [] : [{ src: ic.favicon, sizes: 'any', type: 'image/svg+xml', purpose: 'any' }]),
    ],
    shortcuts: [
      { name: 'Elenco vie', short_name: 'Vie', url: './vie/', icons: [{ src: ic.i192, sizes: '192x192' }] },
      { name: 'Introduzione', short_name: 'Intro', url: './introduzione/', icons: [{ src: ic.i192, sizes: '192x192' }] },
    ],
  };
  return new Response(JSON.stringify(manifest, null, 2), { headers: { 'Content-Type': 'application/manifest+json' } });
}
