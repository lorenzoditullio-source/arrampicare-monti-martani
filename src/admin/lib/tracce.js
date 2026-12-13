// Catalogo delle tracce GPX da ricalcare nell'editor dell'avvicinamento.
// Ogni traccia è un file GPX nella cartella `tracce/` del repository: vale per tutte le schede
// e per ogni dispositivo, ma non fa parte della guida (il sito non la pubblica). Il repository
// può essere pubblico: nel file vanno solo il percorso, il nome e il giorno della
// registrazione, mai gli orari. Una copia dei file già letti resta sul dispositivo (IndexedDB),
// così il catalogo si apre senza rileggerli da GitHub. Quali tracce mostrare sulla mappa si
// sceglie scheda per scheda (localStorage).
import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { storeCache, storeKey } from '../../lib/store.js';
import { gpxInfo, parseGpx, pathLength, simplifyTrack } from '../../lib/approach.js';

export const TRACKS_DIR = 'tracce/';
const MAX_POINTS = 5000;

const r5 = n => Math.round(n * 1e5) / 1e5;
const pad2 = n => String(n).padStart(2, '0');
/** Giorno (AAAA-MM-GG, ora locale) di una data ISO, o '' */
const dayOf = iso => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const today = () => dayOf(new Date().toISOString());

/** Nome del file: «giro-delle-penne-k3f9» */
export function trackSlug(name) {
  const base = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'traccia';
  return `${base}-${Math.random().toString(36).slice(2, 6).padEnd(4, '0')}`;
}

const keyOf = (points, meters) => `${points.length}|${points[0]}|${points[points.length - 1]}|${meters}`;

/**
 * Traccia del catalogo da un file GPX: punti arrotondati (~1 m) e alleggeriti senza perdere
 * le curve del sentiero (tolleranza 2 m, di più solo per registrazioni lunghissime).
 * Della registrazione si tiene solo il giorno.
 */
export function trackFromGpx(text, fileName = '') {
  const raw = parseGpx(text);
  let points = simplifyTrack(raw, 2);
  for (const tol of [4, 8, 16]) if (points.length > MAX_POINTS) points = simplifyTrack(raw, tol);
  points = points.map(([a, b]) => [r5(a), r5(b)]);
  const { name, recordedAt } = gpxInfo(text, fileName);
  const meters = Math.round(pathLength(points));
  const id = trackSlug(name);
  return {
    id,
    path: `${TRACKS_DIR}${id}.gpx`,
    name,
    points,
    meters,
    recordedAt: recordedAt ? dayOf(recordedAt) : null,
    addedAt: today(),
    // stesso file caricato due volte → stessa impronta
    key: keyOf(points, meters),
  };
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Il file GPX salvato su GitHub: nome, giorno della registrazione e punti, senza orari */
export function trackToGpx(t) {
  const name = esc(t.name || 'Traccia GPX');
  // A mezzogiorno UTC: il giorno resta lo stesso in ogni fuso orario
  const time = t.recordedAt ? `<time>${t.recordedAt}T12:00:00Z</time>` : '';
  const added = t.addedAt ? `<extensions><guida:aggiunta>${esc(t.addedAt)}</guida:aggiunta></extensions>` : '';
  const pts = t.points.map(([a, b]) => `<trkpt lat="${a}" lon="${b}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Editor della guida" xmlns="http://www.topografix.com/GPX/1/1" xmlns:guida="https://example.org/guida">
<metadata><name>${name}</name>${time}${added}</metadata>
<trk><name>${name}</name><trkseg>
${pts}
</trkseg></trk>
</gpx>
`;
}

/** Traccia del catalogo da un file della cartella `tracce/` */
export function trackFromStored(text, path) {
  const points = parseGpx(text).map(([a, b]) => [r5(a), r5(b)]);
  const { name, recordedAt } = gpxInfo(text, path.split('/').pop());
  const added = /<guida:aggiunta>\s*(\d{4}-\d\d-\d\d)/.exec(text);
  const meters = Math.round(pathLength(points));
  return {
    id: path.slice(TRACKS_DIR.length).replace(/\.gpx$/i, ''),
    path,
    name,
    points,
    meters,
    recordedAt: recordedAt ? dayOf(recordedAt) : null,
    addedAt: added ? added[1] : null,
    key: keyOf(points, meters),
  };
}

/** I file del catalogo nel repository: Map(percorso → sha) */
export function trackFiles(shas) {
  const out = new Map();
  for (const [path, sha] of shas || []) if (path.startsWith(TRACKS_DIR) && /\.gpx$/i.test(path)) out.set(path, sha);
  return out;
}

// --- Copia sul dispositivo dei file già letti (IndexedDB, con riserva in memoria) --------
const DB_NAME = storeCache('tracce'); // es. «martani-tracce»: due guide sullo stesso indirizzo restano separate
const STORE = 'copie';
const memory = new Map();
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB non disponibile')); return; }
      const req = indexedDB.open(DB_NAME, 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (db.objectStoreNames.contains('tracce')) db.deleteObjectStore('tracce');
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'path' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB non disponibile'));
      req.onblocked = () => reject(new Error('IndexedDB bloccato'));
    });
    dbPromise.catch(() => {}); // senza IndexedDB basta la copia in memoria
  }
  return dbPromise;
}

const run = (db, mode, fn) => new Promise((resolve, reject) => {
  const tx = db.transaction(STORE, mode);
  const req = fn(tx.objectStore(STORE));
  tx.oncomplete = () => resolve(req?.result);
  tx.onerror = () => reject(tx.error || new Error('Copia delle tracce non disponibile'));
  tx.onabort = () => reject(tx.error || new Error('Copia delle tracce non disponibile'));
});

async function cached(path, sha) {
  const m = memory.get(path);
  if (m && m.sha === sha) return m.track;
  try {
    const c = await run(await openDb(), 'readonly', s => s.get(path));
    if (c && c.sha === sha) { memory.set(path, c); return c.track; }
  } catch { /* nessuna copia */ }
  return null;
}

async function remember(path, sha, track) {
  const rec = { path, sha, track };
  memory.set(path, rec);
  try { await run(await openDb(), 'readwrite', s => s.put(rec)); } catch { /* solo in memoria */ }
}

async function forget(paths) {
  for (const p of paths) memory.delete(p);
  try { await run(await openDb(), 'readwrite', s => { let r; for (const p of paths) r = s.delete(p); return r; }); } catch { /* solo in memoria */ }
}

async function cachedPaths() {
  try { return await run(await openDb(), 'readonly', s => s.getAllKeys()); } catch { return [...memory.keys()]; }
}

const sortTracks = items => items.sort((a, b) => String(b.addedAt || '').localeCompare(String(a.addedAt || '')) || String(a.name).localeCompare(String(b.name), 'it'));

/** Legge le tracce del repository (dalla copia sul dispositivo quando il file non è cambiato) */
export async function loadTracks(gh, files) {
  const items = [];
  const errors = [];
  for (const [path, sha] of files) {
    let t = await cached(path, sha);
    if (!t) {
      try {
        t = trackFromStored(await gh.readText(path), path);
        await remember(path, sha, t);
      } catch (e) {
        errors.push(`${path.slice(TRACKS_DIR.length)}: ${e.message || e}`);
        continue;
      }
    }
    items.push(t);
  }
  const gone = (await cachedPaths()).filter(p => !files.has(p));
  if (gone.length) forget(gone);
  return { items: sortTracks(items), errors };
}

// --- Tracce mostrate su ogni scheda -----------------------------------------------------
const shownKey = routeId => storeKey(`tracce-mostrate:${routeId}`);

export function readShown(routeId) {
  try {
    const v = JSON.parse(localStorage.getItem(shownKey(routeId)) || '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeShown(routeId, ids) {
  try {
    if (ids.length) localStorage.setItem(shownKey(routeId), JSON.stringify(ids));
    else localStorage.removeItem(shownKey(routeId));
  } catch { /* storage non disponibile: la scelta vale finché la pagina resta aperta */ }
}

// I salvataggi del catalogo uno dopo l'altro: due commit insieme si scontrerebbero
let queue = Promise.resolve();
const inTurn = fn => {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
};

const names = list => list.map(t => `«${t.name}»`).join(', ');

/**
 * Il catalogo nell'editor di una scheda.
 * - tracks: tutte le tracce (null finché non sono lette); shown: quelle mostrate su questa scheda
 * - loadErrors: file del catalogo che non si sono potuti leggere
 * - add(files): { added, duplicates, errors }; addTracks(tracce già lette): { added, duplicates }
 * - show(id, on); rename(id, name); remove(id). add, rename e remove salvano su GitHub
 *   (un commit ciascuno, fuori dalla guida: il sito non si ripubblica) e, se il salvataggio
 *   non riesce, lanciano un errore con un messaggio da mostrare.
 */
export function useTracce(routeId, { gh, store, setStore }) {
  const files = useMemo(() => trackFiles(store?.shas), [store?.shas]);
  const filesKey = [...files].map(([p, s]) => `${p}@${s}`).sort().join('|');
  const [tracks, setTracks] = useState(null);
  const [loadErrors, setLoadErrors] = useState([]);
  const [shownIds, setShownIds] = useState(() => readShown(routeId));
  const latest = useRef(null);
  latest.current = { tracks: tracks || [], store };

  useEffect(() => {
    if (!gh) return undefined;
    let alive = true;
    loadTracks(gh, files).then(({ items, errors }) => { if (alive) { setTracks(items); setLoadErrors(errors); } });
    return () => { alive = false; };
  }, [gh, filesKey]);

  const show = useCallback((id, on = true) => {
    setShownIds(ids => {
      const next = on ? (ids.includes(id) ? ids : ids.concat(id)) : ids.filter(x => x !== id);
      writeShown(routeId, next);
      return next;
    });
  }, [routeId]);

  /** Un commit con i file del catalogo; aggiorna l'elenco dei file dell'editor */
  const commit = useCallback(async (changes, message) => {
    const shas = latest.current.store?.shas || new Map();
    const expected = new Map(changes.map(c => [c.path, shas.get(c.path) || null]));
    const written = new Map();
    await gh.commit(changes, message, expected, written);
    // la copia sul dispositivo prima dell'elenco dei file: così il catalogo non rilegge da GitHub
    for (const c of changes) { const sha = written.get(c.path); if (sha && c.track) await remember(c.path, sha, c.track); }
    setStore(prev => {
      const next = new Map(prev.shas);
      for (const [path, sha] of written) { if (sha) next.set(path, sha); else next.delete(path); }
      return { ...prev, shas: next };
    });
    return written;
  }, [gh, setStore]);

  const save = useCallback(async (list, message) => {
    await commit(list.map(t => ({ path: t.path, text: trackToGpx(t), track: t })), message);
  }, [commit]);

  /** Tracce già lette da aggiungere: { added, duplicates } (stesso file già nel catalogo) */
  const addTracks = useCallback(recs => inTurn(async () => {
    const added = [], duplicates = [];
    const known = new Map(latest.current.tracks.map(t => [t.key, t]));
    for (const rec of recs) {
      const same = known.get(rec.key);
      if (same) { duplicates.push(same); continue; }
      known.set(rec.key, rec);
      added.push(rec);
    }
    if (added.length) {
      await save(added, added.length === 1 ? `Traccia GPX aggiunta: ${names(added)}` : `${added.length} tracce GPX aggiunte: ${names(added)}`);
      latest.current.tracks = sortTracks([...added, ...latest.current.tracks]);
      setTracks(list => sortTracks([...added, ...(list || [])]));
    }
    return { added, duplicates };
  }), [save]);

  /** File GPX scelti dal dispositivo: { added, duplicates, errors } */
  const add = useCallback(async fileList => {
    const recs = [], errors = [];
    for (const file of fileList) {
      try {
        recs.push(trackFromGpx(await file.text(), file.name));
      } catch (e) {
        errors.push(`${file.name}: ${e.message || e}`);
      }
    }
    if (!recs.length) return { added: [], duplicates: [], errors };
    return { ...(await addTracks(recs)), errors };
  }, [addTracks]);

  const rename = useCallback((id, name) => inTurn(async () => {
    const t = latest.current.tracks.find(x => x.id === id);
    const clean = String(name).trim().slice(0, 80);
    if (!t || !clean || clean === t.name) return;
    const next = { ...t, name: clean };
    await save([next], `Traccia GPX rinominata: «${t.name}» → «${clean}»`);
    latest.current.tracks = latest.current.tracks.map(x => (x.id === id ? next : x));
    setTracks(list => (list || []).map(x => (x.id === id ? next : x)));
  }), [save]);

  const remove = useCallback(id => inTurn(async () => {
    const t = latest.current.tracks.find(x => x.id === id);
    if (!t) return;
    await commit([{ path: t.path, delete: true }], `Traccia GPX tolta dal catalogo: «${t.name}»`);
    forget([t.path]);
    latest.current.tracks = latest.current.tracks.filter(x => x.id !== id);
    setTracks(list => (list || []).filter(x => x.id !== id));
    show(id, false);
  }), [commit, show]);

  const all = tracks || [];
  const shown = shownIds.map(id => all.find(t => t.id === id)).filter(Boolean);
  return { tracks, loadErrors, shown, shownIds: shown.map(t => t.id), add, addTracks, show, rename, remove };
}
