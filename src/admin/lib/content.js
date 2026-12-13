// Lettura e scrittura dei file di contenuto (src/content/**) tramite GitHub.
import YAML from 'yaml';

export const PATHS = {
  vie: 'src/content/vie',
  capitoli: 'src/content/capitoli',
  settori: 'src/content/settori',
  punti: 'src/content/punti',
  guida: 'src/content/guida/info.yaml',
  foto: 'src/assets/foto',
  accesso: 'public/admin/accesso.json',
};
export const PHOTO_PREFIX = '../../assets/foto/';

const YAML_OPTS = { lineWidth: 0 };

/** Commenti iniziali (righe che iniziano con #) da conservare quando si riscrive il file. */
function headerOf(text) {
  const lines = [];
  for (const line of text.split('\n')) {
    if (/^\s*#/.test(line)) lines.push(line); else break;
  }
  return lines.join('\n');
}

export function parseYamlFile(text) {
  return { data: YAML.parse(text) || {}, header: headerOf(text) };
}

export function stringifyYaml(data, header = '') {
  return (header ? header + '\n' : '') + YAML.stringify(clean(data), YAML_OPTS);
}

export function parseMarkdownFile(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { data: {}, body: text };
  return { data: YAML.parse(m[1]) || {}, body: m[2].replace(/^\n/, '') };
}

export function stringifyMarkdown(data, body) {
  return `---\n${YAML.stringify(clean(data), YAML_OPTS)}---\n\n${(body || '').trim()}\n`;
}

/** Rimuove campi vuoti facoltativi (undefined, null, stringhe vuote dove non servono). */
function clean(value) {
  if (Array.isArray(value)) return value.map(clean);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined || v === null) continue;
      out[k] = clean(v);
    }
    return out;
  }
  return value;
}

const idFromPath = p => p.split('/').pop().replace(/\.(ya?ml|md)$/, '');

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Carica tutti i contenuti. Restituisce anche gli sha per evitare sovrascritture. */
export async function loadAll(gh, onProgress = () => {}) {
  const { files } = await gh.tree();
  const inDir = (dir, ext) => [...files.keys()].filter(p => p.startsWith(dir + '/') && ext.test(p) && !p.slice(dir.length + 1).includes('/'));

  const jobs = [
    ...inDir(PATHS.vie, /\.ya?ml$/).map(path => ({ kind: 'vie', path })),
    ...inDir(PATHS.settori, /\.ya?ml$/).map(path => ({ kind: 'settori', path })),
    ...inDir(PATHS.punti, /\.ya?ml$/).map(path => ({ kind: 'punti', path })),
    ...inDir(PATHS.capitoli, /\.md$/).map(path => ({ kind: 'capitoli', path })),
    ...(files.has(PATHS.guida) ? [{ kind: 'guida', path: PATHS.guida }] : []),
  ];

  let done = 0;
  const loaded = await mapLimit(jobs, 6, async job => {
    const text = await gh.readText(job.path);
    onProgress(++done, jobs.length);
    return { ...job, text };
  });

  const store = { vie: [], settori: [], punti: [], capitoli: [], guida: null, shas: files, photos: [] };
  for (const f of loaded) {
    const id = idFromPath(f.path);
    if (f.kind === 'capitoli') {
      const { data, body } = parseMarkdownFile(f.text);
      store.capitoli.push({ id, path: f.path, data, body });
    } else if (f.kind === 'guida') {
      const { data, header } = parseYamlFile(f.text);
      store.guida = { id: 'info', path: f.path, data, header };
    } else {
      const { data, header } = parseYamlFile(f.text);
      store[f.kind].push({ id, path: f.path, data, header });
    }
  }
  const byOrder = (a, b) => (a.data.ordine ?? 0) - (b.data.ordine ?? 0) || a.id.localeCompare(b.id);
  ['vie', 'settori', 'punti', 'capitoli'].forEach(k => store[k].sort(byOrder));
  store.photos = [...files.keys()]
    .filter(p => p.startsWith(PATHS.foto + '/') && /\.(jpe?g|png|webp)$/i.test(p))
    .map(p => p.split('/').pop())
    .sort();
  return store;
}

const RESERVED_IDS = ['nuova', 'nuovo'];

/** Identificativo valido per un nuovo file (minuscole, trattini, unico). */
export function slugify(text, taken = []) {
  const base = (text || 'nuovo')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[’'"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'nuovo';
  // «nuova» e «nuovo» nell'indirizzo dell'editor vogliono dire «crea»: mai come identificativo
  const set = new Set([...taken, ...RESERVED_IDS]);
  if (!set.has(base)) return base;
  let n = 2;
  while (set.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export const photoName = src => (src || '').replace(PHOTO_PREFIX, '').split('/').pop();
export const photoSrc = name => PHOTO_PREFIX + name;

/**
 * Dove è usata ogni foto: il nome del file cercato in tutti i contenuti (schede, schizzi,
 * galleria, capitoli anche nel testo, settori, punti della mappa, copertina).
 * Restituisce Map(nome → [dove]); una foto assente dalla mappa non è usata da nessuna parte.
 */
export function photoUsage(store) {
  const usage = new Map();
  const items = [
    ...store.vie.map(r => [r.data.name || r.id, JSON.stringify(r.data)]),
    ...store.capitoli.map(c => [c.data.title || c.id, JSON.stringify(c.data) + (c.body || '')]),
    ...store.settori.map(s => [s.data.name || s.id, JSON.stringify(s.data)]),
    ...store.punti.map(p => [p.data.title || p.data.name || p.id, JSON.stringify(p.data)]),
    ...(store.guida ? [['Copertina della guida', JSON.stringify(store.guida.data)]] : []),
  ];
  for (const name of store.photos) {
    // Il nome intero del file, non un pezzo di un altro nome (via.jpg non è in lavia.jpg):
    // prima e dopo, niente che possa far parte di un nome di file
    const re = new RegExp(`(^|[^A-Za-z0-9._-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9._-])`);
    for (const [where, text] of items) {
      if (re.test(text)) {
        if (!usage.has(name)) usage.set(name, []);
        usage.get(name).push(where);
      }
    }
  }
  return usage;
}

/** Foto che nessun contenuto usa (candidate alla pulizia). */
export const unusedPhotos = store => {
  const used = photoUsage(store);
  return store.photos.filter(n => !used.has(n));
};

// --- Schede nascoste -------------------------------------------------------------------------
// Una scheda nascosta (hidden: true) non ha la pagina nel sito: un collegamento a …/via/<id>/
// porterebbe a «pagina non trovata» (e il controllo del sito fermerebbe la pubblicazione).

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Collegamento alla pagina della scheda: «via/<id>» intero (non via/<id>-2) */
const linkTo = id => new RegExp(`(^|[^A-Za-z0-9_-])via/${escapeRe(id)}(?![A-Za-z0-9_-])`);

/**
 * Dove i contenuti hanno un collegamento alla pagina della scheda: capitoli (anche nel
 * testo), altre schede, settori, punti della mappa e dati della guida.
 * Restituisce l'elenco dei posti, es. ['il capitolo «Accesso»'].
 */
export function routeLinks(store, id) {
  const re = linkTo(id);
  const items = [
    ...store.capitoli.map(c => [`il capitolo «${c.data.title || c.id}»`, JSON.stringify(c.data) + (c.body || '')]),
    ...store.vie.filter(r => r.id !== id).map(r => [`la scheda «${r.data.name || r.id}»`, JSON.stringify(r.data)]),
    ...store.settori.map(s => [`il settore «${s.data.name || s.id}»`, JSON.stringify(s.data)]),
    ...store.punti.map(p => [`il punto della mappa «${p.data.title || p.data.name || p.id}»`, JSON.stringify(p.data)]),
    ...(store.guida ? [['le informazioni della guida', JSON.stringify(store.guida.data)]] : []),
  ];
  return items.filter(([, text]) => re.test(text)).map(([where]) => where);
}

/** Nomi delle schede nascoste a cui il testo rimanda (per chi salva un capitolo) */
export function hiddenRoutesLinked(store, text) {
  return store.vie.filter(r => r.data.hidden === true && linkTo(r.id).test(text || '')).map(r => r.data.name || r.id);
}

/** «A», «A e B», «A, B e C» */
export const listWords = list => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`);
