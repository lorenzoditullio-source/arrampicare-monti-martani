// Schede in PDF: eseguito da `npm run build`, dopo la build e prima del controllo del sito.
// Apre ogni scheda da stampare (dist/via/<id>/stampa/) in un browser senza finestra e la
// salva come PDF A4 in dist/via/<id>/scheda-<id>.pdf. Il pulsante «Apri il PDF» della
// scheda funziona così su ogni telefono, anche dall'app installata sulla Home, dove la
// stampa del browser spesso non si apre.
//
// I PDF già fatti si riusano finché la pagina non cambia (node_modules/.cache/schede-pdf,
// conservata anche tra una pubblicazione e l'altra): di solito se ne rifà solo uno.
// Anche i riquadri della mappa scaricati si conservano, per non chiederli ogni volta a
// OpenTopoMap. Con SKIP_PDF=1 i PDF non si fanno (build più veloce in locale).
import { fileURLToPath } from 'node:url'; // percorso giusto anche con spazi o accenti
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, readdir, rm, copyFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, extname, dirname } from 'node:path';
import { chromium } from '@playwright/test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const CACHE = join(ROOT, 'node_modules/.cache/schede-pdf');
const TILES = join(CACHE, 'riquadri');
// Cambiarlo se cambia il modo di creare i PDF: tutti vengono rifatti
const VERSION = 'pdf-1';
const PARALLEL = 4;
const TILE_RE = /^https:\/\/[abc]\.tile\.opentopomap\.org\//;

if (process.env.SKIP_PDF) {
  console.log('• Schede in PDF saltate (SKIP_PDF)');
  process.exit(0);
}

const exists = p => access(p).then(() => true, () => false);
const sw = await readFile(join(DIST, 'sw.js'), 'utf8');
const BASE = JSON.parse(/const BASE = ("[^"]*")/.exec(sw)[1]);
const ids = (await readdir(join(DIST, 'via'), { withFileTypes: true }))
  .filter(e => e.isDirectory())
  .map(e => e.name)
  .filter(id => !id.includes('.'));
const pages = [];
for (const id of ids) {
  const file = join(DIST, 'via', id, 'stampa', 'index.html');
  if (!(await exists(file))) continue;
  // La data di stampa cambia ogni giorno: non conta per capire se la scheda è cambiata
  const html = (await readFile(file, 'utf8')).replace(/<span data-print-date>[^<]*<\/span>/g, '');
  const hash = createHash('sha256').update(VERSION).update(html).digest('hex').slice(0, 20);
  pages.push({ id, hash, cached: join(CACHE, `${hash}.pdf`), out: join(DIST, 'via', id, `scheda-${id}.pdf`) });
}

await mkdir(CACHE, { recursive: true });
// indice.json: l'ultimo PDF fatto per ogni scheda (si usa se quello nuovo non riesce)
// e quelli con la mappa incompleta (da rifare alla prossima build)
const INDEX = join(CACHE, 'indice.json');
const previous = JSON.parse(await readFile(INDEX, 'utf8').catch(() => 'null')) || {};
const prevSchede = previous.schede || {};
const prevParziali = new Set(previous.parziali || []);
const todo = [];
for (const p of pages) if (prevParziali.has(p.hash) || !(await exists(p.cached))) todo.push(p);

// Piccolo server che serve dist/ come GitHub Pages
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!path.startsWith(BASE)) { res.writeHead(404).end(); return; }
  path = path.slice(BASE.length);
  if (path === '' || path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(DIST, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

let made = 0;
const incomplete = [];
const failed = [];
const started = Date.now();
if (todo.length) {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1000, height: 1400 } });
  const queue = [...todo];
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      // Un secondo tentativo, poi si tiene la versione precedente
      try { await makePdf(context, origin, p); } catch {
        try { await makePdf(context, origin, p); } catch (e) { failed.push(p); console.warn(`! ${p.id}: ${e.message.split('\n')[0]}`); }
      }
    }
  }));
  await browser.close();
  server.close();
}

// Copia i PDF in dist/; se uno non è riuscito si usa l'ultimo fatto per quella scheda
const schede = {};
const missing = [];
for (const p of pages) {
  let hash = p.hash;
  if (!(await exists(p.cached))) {
    hash = prevSchede[p.id];
    if (!hash || !(await exists(join(CACHE, `${hash}.pdf`)))) { missing.push(p.id); continue; }
  }
  schede[p.id] = hash;
  await copyFile(join(CACHE, `${hash}.pdf`), p.out);
}
// I PDF delle schede cambiate o che non esistono più escono dalla cache
const keep = new Set(Object.values(schede).map(h => `${h}.pdf`));
for (const f of await readdir(CACHE)) if (f.endsWith('.pdf') && !keep.has(f)) await rm(join(CACHE, f));
await writeFile(INDEX, JSON.stringify({ schede, parziali: incomplete.map(p => p.hash) }, null, 1));

const secs = ((Date.now() - started) / 1000).toFixed(0);
const notes = [
  incomplete.length && `mappa incompleta, da rifare: ${incomplete.map(p => p.id).join(', ')}`,
  failed.length && `non riuscite, uso la versione precedente: ${failed.map(p => p.id).join(', ')}`,
].filter(Boolean);
if (missing.length) {
  console.error(`✗ Schede in PDF non riuscite: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`✓ Schede in PDF: ${pages.length} (${made} nuove in ${secs} s, ${pages.length - made} già pronte)${notes.length ? ' · ' + notes.join(' · ') : ''}`);

async function launch() {
  // Il browser dei test se c'è, altrimenti Google Chrome (già presente su GitHub Actions)
  let error;
  for (const options of [{}, { channel: 'chrome' }]) {
    try { return await chromium.launch(options); } catch (e) { error = e; }
  }
  console.error('✗ Schede in PDF: nessun browser disponibile (installa Chrome, oppure `npx playwright install chromium`; SKIP_PDF=1 per saltarle)');
  throw error;
}

async function makePdf(context, origin, p) {
  const page = await context.newPage();
  const state = { tilesOk: true };
  await page.route(TILE_RE, tile);
  watchTiles(page, state);
  try {
    await page.goto(`${origin}${BASE}via/${p.id}/stampa/`, { waitUntil: 'load' });
    await page.waitForSelector('html[data-print-ready="true"]', { timeout: 20_000 });
    await page.emulateMedia({ media: 'print' });
    await page.evaluate(() => {
      window.dispatchEvent(new Event('beforeprint'));
      const label = document.querySelector('[data-print-date-label]');
      if (label) label.textContent = 'Scheda aggiornata al';
    });
    // Riquadri della mappa tutti caricati (dopo il riadattamento alla pagina)
    await page.waitForFunction(() => [...document.querySelectorAll('img.leaflet-tile')].every(i => i.complete), null, { timeout: 15_000 })
      .catch(() => { state.tilesOk = false; });
    await page.waitForTimeout(200);
    await page.pdf({ path: p.cached, format: 'A4', printBackground: true, preferCSSPageSize: true });
    made++;
    if (!state.tilesOk) incomplete.push(p);
  } finally {
    await page.close();
  }
}

// Riquadri di OpenTopoMap: dalla copia salvata, oppure li scarica il browser (e si salvano)
async function tile(route) {
  const file = join(TILES, new URL(route.request().url()).pathname);
  try {
    const body = await readFile(file);
    await route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*', 'x-copia': '1' }, body });
  } catch {
    await route.continue();
  }
}

function watchTiles(page, state) {
  page.on('response', async resp => {
    if (!TILE_RE.test(resp.url()) || resp.headers()['x-copia']) return;
    if (!resp.ok()) { state.tilesOk = false; return; }
    try {
      const file = join(TILES, new URL(resp.url()).pathname);
      const body = await resp.body();
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body);
    } catch { /* la copia è solo un aiuto */ }
  });
  page.on('requestfailed', req => { if (TILE_RE.test(req.url())) state.tilesOk = false; });
}
