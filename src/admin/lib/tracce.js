// Catalogo delle tracce GPX da ricalcare nell'editor dell'avvicinamento.
// Le tracce restano su questo dispositivo (IndexedDB) e valgono per tutte le schede: non
// finiscono nella guida né su GitHub (il repository può essere pubblico, e una registrazione
// ha date e orari). Quali tracce mostrare sulla mappa si sceglie scheda per scheda (localStorage).
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { storeCache, storeKey } from '../../lib/store.js';
import { gpxInfo, parseGpx, pathLength, simplifyTrack } from '../../lib/approach.js';

const DB_NAME = storeCache('tracce'); // es. «martani-tracce»: due guide sullo stesso indirizzo restano separate
const STORE = 'tracce';
const MAX_POINTS = 5000;

const r5 = n => Math.round(n * 1e5) / 1e5;
const newId = () => (globalThis.crypto?.randomUUID?.() || `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

/**
 * Traccia del catalogo da un file GPX: punti arrotondati (~1 m) e alleggeriti senza perdere
 * le curve del sentiero (tolleranza 2 m, di più solo per registrazioni lunghissime).
 */
export function trackFromGpx(text, fileName = '') {
  const raw = parseGpx(text);
  let points = simplifyTrack(raw, 2);
  for (const tol of [4, 8, 16]) if (points.length > MAX_POINTS) points = simplifyTrack(raw, tol);
  points = points.map(([a, b]) => [r5(a), r5(b)]);
  const { name, recordedAt } = gpxInfo(text, fileName);
  const meters = Math.round(pathLength(points));
  return {
    id: newId(),
    name,
    points,
    meters,
    recordedAt,
    addedAt: new Date().toISOString(),
    // stesso file caricato due volte → stessa impronta
    key: `${points.length}|${points[0]}|${points[points.length - 1]}|${meters}`,
  };
}

// --- Archivio: IndexedDB, con una riserva in memoria se non è disponibile ---------------
let dbPromise = null;
const memory = new Map();

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB non disponibile')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB non disponibile'));
      req.onblocked = () => reject(new Error('IndexedDB bloccato'));
    });
    dbPromise.catch(() => {}); // senza IndexedDB si usa la riserva in memoria
  }
  return dbPromise;
}

const run = (db, mode, fn) => new Promise((resolve, reject) => {
  const tx = db.transaction(STORE, mode);
  const req = fn(tx.objectStore(STORE));
  tx.oncomplete = () => resolve(req?.result);
  tx.onerror = () => reject(tx.error || new Error('Archivio delle tracce non disponibile'));
  tx.onabort = () => reject(tx.error || new Error('Spazio sul dispositivo esaurito'));
});

/** { items, persistent }: le tracce del catalogo, dalla più recente */
export async function listTracks() {
  let items, persistent = true;
  try {
    items = await run(await openDb(), 'readonly', s => s.getAll());
  } catch {
    items = [...memory.values()];
    persistent = false;
  }
  return { items: (items || []).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt))), persistent };
}

async function putTrack(rec) {
  try { await run(await openDb(), 'readwrite', s => s.put(rec)); return true; } catch (e) {
    if (e?.name === 'QuotaExceededError' || /esaurito/.test(e?.message)) throw new Error('Non c\'è più spazio sul dispositivo per le tracce: togline qualcuna dal catalogo.');
    memory.set(rec.id, rec);
    return false;
  }
}

async function deleteTrack(id) {
  memory.delete(id);
  try { await run(await openDb(), 'readwrite', s => s.delete(id)); } catch { /* solo in memoria */ }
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

/**
 * Il catalogo nell'editor di una scheda.
 * - tracks: tutte le tracce (null finché non sono lette); shown: quelle mostrate su questa scheda
 * - persistent: false se il browser non conserva le tracce (si perdono chiudendo la pagina)
 * - add(files): { added, duplicates, errors }; addTracks(tracce già lette): { added, duplicates }
 * - show(id, on); rename(id, name); remove(id)
 */
export function useTracce(routeId) {
  const [tracks, setTracks] = useState(null);
  const [persistent, setPersistent] = useState(true);
  const [shownIds, setShownIds] = useState(() => readShown(routeId));
  const latest = useRef([]);
  latest.current = tracks || [];

  useEffect(() => {
    let alive = true;
    listTracks().then(({ items, persistent: p }) => { if (alive) { setTracks(items); setPersistent(p); } });
    return () => { alive = false; };
  }, []);

  const show = useCallback((id, on = true) => {
    setShownIds(ids => {
      const next = on ? (ids.includes(id) ? ids : ids.concat(id)) : ids.filter(x => x !== id);
      writeShown(routeId, next);
      return next;
    });
  }, [routeId]);

  /** Tracce già lette da aggiungere: { added, duplicates } (stesso file già nel catalogo) */
  const addTracks = useCallback(async recs => {
    const added = [], duplicates = [];
    const known = new Map(latest.current.map(t => [t.key, t]));
    for (const rec of recs) {
      const same = known.get(rec.key);
      if (same) { duplicates.push(same); continue; }
      if (!(await putTrack(rec))) setPersistent(false);
      known.set(rec.key, rec);
      added.push(rec);
    }
    if (added.length) setTracks(list => [...added.slice().reverse(), ...(list || [])]);
    return { added, duplicates };
  }, []);

  /** File GPX scelti dal dispositivo: { added, duplicates, errors } */
  const add = useCallback(async files => {
    const recs = [], errors = [];
    for (const file of files) {
      try {
        recs.push(trackFromGpx(await file.text(), file.name));
      } catch (e) {
        errors.push(`${file.name}: ${e.message || e}`);
      }
    }
    return { ...(await addTracks(recs)), errors };
  }, [addTracks]);

  const rename = useCallback((id, name) => {
    const t = latest.current.find(x => x.id === id);
    if (!t) return;
    const next = { ...t, name: String(name).slice(0, 80) };
    setTracks(list => (list || []).map(x => (x.id === id ? next : x)));
    putTrack(next).catch(() => {});
  }, []);

  const remove = useCallback(async id => {
    await deleteTrack(id);
    setTracks(list => (list || []).filter(t => t.id !== id));
    show(id, false);
  }, [show]);

  const all = tracks || [];
  const shown = shownIds.map(id => all.find(t => t.id === id)).filter(Boolean);
  return { tracks, persistent, shown, shownIds: shown.map(t => t.id), add, addTracks, show, rename, remove };
}
