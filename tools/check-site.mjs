// Controllo del sito generato (dist/): eseguito automaticamente da `npm run build`.
// Verifica che ogni link, immagine, script e foglio di stile interno punti a
// un file esistente e che i file della PWA siano presenti.
import { fileURLToPath } from 'node:url'; // percorso giusto anche con spazi o accenti
import { readdir, readFile, access } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const errors = [];

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(full)); else out.push(full);
  }
  return out;
}
const exists = p => access(p).then(() => true, () => false);

try {
  await access(dist);
} catch {
  console.error('✗ dist/ non trovato: esegui prima `npm run build`');
  process.exit(1);
}

// La base (es. /arrampicare-monti-martani/) si ricava da sw.js
const sw = await readFile(join(dist, 'sw.js'), 'utf8').catch(() => null);
if (!sw) errors.push('dist/sw.js mancante');
const base = sw ? JSON.parse(/const BASE = ("[^"]*")/.exec(sw)[1]) : '/';

for (const f of ['manifest.webmanifest', 'offline-images.json', '404.html', 'index.html', 'icons/apple-touch-icon.png']) {
  if (!(await exists(join(dist, f)))) errors.push(`dist/${f} mancante`);
}

const manifest = JSON.parse(await readFile(join(dist, 'manifest.webmanifest'), 'utf8'));
for (const icon of manifest.icons) {
  if (!(await exists(join(dist, icon.src)))) errors.push(`manifest: icona ${icon.src} mancante`);
}

const html = (await walk(dist)).filter(f => f.endsWith('.html'));
const attr = /\s(?:href|src|data-lightbox)="([^"]+)"/g;
let checked = 0;
for (const file of html) {
  const page = relative(dist, file).split(sep).join('/');
  const content = await readFile(file, 'utf8');
  for (const [, raw] of content.matchAll(attr)) {
    if (/^(https?:|mailto:|tel:|data:|#|javascript:)/.test(raw)) continue;
    const clean = raw.split('#')[0].split('?')[0].replace(/&amp;/g, '&');
    if (!clean) continue;
    // Schede in PDF non create (SKIP_PDF=1): non si controllano
    if (process.env.SKIP_PDF && clean.endsWith('.pdf')) continue;
    if (!clean.startsWith(base)) {
      errors.push(`${page}: link "${raw}" non inizia con la base ${base}`);
      continue;
    }
    let target = join(dist, decodeURI(clean.slice(base.length)));
    if (clean.endsWith('/')) target = join(target, 'index.html');
    checked++;
    if (!(await exists(target))) errors.push(`${page}: link interrotto → ${raw}`);
  }
}

if (errors.length) {
  console.error(`✗ Controllo del sito fallito (${errors.length} problemi):`);
  errors.forEach(e => console.error('  - ' + e));
  process.exit(1);
}
console.log(`✓ Controllo del sito: ${html.length} pagine, ${checked} link interni verificati, PWA completa`);
