// =====================================================================
// Integrazione Astro: genera dist/sw.js e dist/offline-images.json
// alla fine della build.
//
// - Tutte le pagine HTML, CSS, JS, font e icone vengono salvate subito
//   sul dispositivo (precache): la guida funziona offline dopo la prima visita.
// - Le foto ottimizzate sono elencate in offline-images.json: si scaricano
//   col pulsante "Scarica foto per l'offline" o man mano che si guardano.
// - La versione della cache è l'impronta (hash) dei file: ogni modifica alla
//   guida produce automaticamente una nuova versione, senza numeri da gestire.
// =====================================================================
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, relative, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const IMAGE_EXT = /\.(webp|avif|jpe?g|png|gif)$/i;
// admin/: l'editor non va salvato per l'offline e deve essere sempre aggiornato
// .pdf: le schede in PDF si scaricano solo quando si aprono
// heic-to: il convertitore delle foto HEIC (qualche MB), si scarica solo quando serve
const SKIP = [/^sw\.js$/, /^offline-images\.json$/, /^icons\/icon-source\.svg$/, /\.map$/, /^admin\//, /\.pdf$/, /(^|\/)heic-to[^/]*\.js$/];
// Dei font scarichiamo solo i sottoinsiemi latini (gli altri non servono per l'italiano)
const isUnneededFont = p => /\.woff2?$/.test(p) && !/latin/.test(p);

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else out.push(full);
  }
  return out;
}

export default function serviceWorker({ storageId = 'guida' } = {}) {
  let base = '/';
  return {
    name: 'guida-service-worker',
    hooks: {
      'astro:config:done': ({ config }) => {
        base = config.base.endsWith('/') ? config.base : config.base + '/';
      },
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const files = (await walk(root))
          .map(f => relative(root, f).split(sep).join('/'))
          .filter(p => !SKIP.some(re => re.test(p)))
          .sort();

        const hash = createHash('sha256');
        const core = [];
        const images = [];
        const imageSizes = new Map();
        let coreBytes = 0;
        let imageBytes = 0;

        // File raggiungibili dalle pagine pubbliche (HTML → CSS/JS → import/url):
        // così il codice usato solo dall'editor (/admin/) non finisce nella copia offline.
        const reachable = new Set();
        // Un link con un «%» isolato non deve fermare la build: si prende com'è
        const decode = u => { try { return decodeURI(u); } catch { return u; } };
        const toRel = (ref, from) => {
          const clean = ref.split('#')[0].split('?')[0].replace(/&amp;/g, '&');
          if (!clean || /^(https?:|data:|mailto:|tel:|javascript:|geo:)/.test(clean)) return null;
          if (clean.startsWith(base)) return decode(clean.slice(base.length));
          if (clean.startsWith('/')) return null;
          return posix.normalize(posix.join(posix.dirname(from), decode(clean)));
        };
        const queue = files.filter(p => p.endsWith('.html'));
        while (queue.length) {
          const p = queue.pop();
          if (reachable.has(p) || !files.includes(p)) continue;
          reachable.add(p);
          if (!/\.(html|css|js|mjs|webmanifest)$/.test(p)) continue;
          const text = await readFile(join(root, p), 'utf8');
          const refs = [];
          if (p.endsWith('.html')) for (const [, u] of text.matchAll(/\s(?:href|src)="([^"]+)"/g)) refs.push(u);
          if (p.endsWith('.css')) for (const [, u] of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) refs.push(u);
          if (/\.m?js$/.test(p)) {
            for (const [, u] of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+\.(?:m?js|css))["']/g)) refs.push(u);
            for (const [, u] of text.matchAll(/["'](\/[^"']*?_astro\/[^"']+)["']/g)) refs.push(u);
          }
          if (p.endsWith('.webmanifest')) for (const [, u] of text.matchAll(/"src"\s*:\s*"([^"]+)"/g)) refs.push(u);
          for (const r of refs) { const rel = toRel(r, p); if (rel) queue.push(rel); }
        }

        for (const p of files) {
          const full = join(root, p);
          hash.update(p);
          hash.update(await readFile(full));
          const size = (await stat(full)).size;
          const isIcon = p.startsWith('icons/');
          if (IMAGE_EXT.test(p) && !isIcon) {
            imageSizes.set(base + p, size);
          } else if (!isUnneededFont(p) && (reachable.has(p) || isIcon || p === 'manifest.webmanifest')) {
            // pagine: /via/x/index.html -> /via/x/
            core.push(base + p.replace(/(^|\/)index\.html$/, '$1'));
            coreBytes += size;
          }
        }

        // Foto scaricabili per l'offline: solo quelle usate davvero dalle pagine
        // (Astro copia in dist/ anche gli originali, che non servono). Le schede da
        // stampare hanno foto in JPEG per i PDF: non servono per consultare la guida.
        const used = new Set();
        for (const p of files.filter(f => f.endsWith('.html') && !/(^|\/)stampa\//.test(f))) {
          const html = await readFile(join(root, p), 'utf8');
          for (const [, u] of html.matchAll(/\s(?:src|data-lightbox)="([^"]+)"/g)) used.add(u);
        }
        for (const [u, size] of imageSizes) {
          if (used.has(u)) { images.push(u); imageBytes += size; }
        }

        // Le liste di foto e riquadri di mappa da scaricare servono anche senza rete
        // (per contare cosa è già salvato): entrano nella copia offline
        core.push(base + 'offline-images.json');
        if (files.includes('offline-tiles.json')) core.push(base + 'offline-tiles.json');
        // Un indirizzo ripetuto farebbe fallire l'installazione (cache.addAll)
        const coreList = [...new Set(core)];
        hash.update(JSON.stringify(images));

        // Anche una modifica al solo modello del service worker cambia la versione
        const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8');
        hash.update(template);
        const version = hash.digest('hex').slice(0, 12);
        // Funzioni al posto del testo: un «$» in un nome di file non viene interpretato
        const sw = template
          .replace('__VERSION__', () => version)
          .replace('__BASE__', () => JSON.stringify(base))
          .replace('__STORE__', () => JSON.stringify(storageId))
          .replace('__CORE_ASSETS__', () => JSON.stringify(coreList, null, 2));
        await writeFile(join(root, 'sw.js'), sw);
        await writeFile(join(root, 'offline-images.json'), JSON.stringify(images));

        const mb = b => (b / 1024 / 1024).toFixed(1) + ' MB';
        const tiles = files.includes('offline-tiles.json') ? JSON.parse(await readFile(join(root, 'offline-tiles.json'), 'utf8')).length : 0;
        logger.info(`sw.js v${version}: ${coreList.length} file in precache (${mb(coreBytes)}), ${images.length} foto scaricabili (${mb(imageBytes)}), ${tiles} riquadri di mappa`);
      },
    },
  };
}
