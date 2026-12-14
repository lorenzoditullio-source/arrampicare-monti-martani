// «Passa a un altro dispositivo»: le salite viaggiano da un telefono a un computer (o al
// contrario) senza account né server, in tre modi:
//  - un link: <sito>/salite/#salite=<codice>, il codice è dopo il «#» e non arriva al sito;
//  - uno o più codici QR che l'altro dispositivo legge con la fotocamera;
//  - il file della copia di sicurezza (src/lib/backup.js), quando le salite sono troppe.
// L'unione tiene conto di quando è cambiata ogni via: una via tolta resta tolta, e per data e
// compagni vince la modifica più recente. Funzioni senza pagina né browser: le usano il sito
// (src/scripts/transfer.js) e i test.
import { BACKUP_APP, parseBackup } from './backup.js';
import { cleanAscent, cleanAscents, emptyAscent } from './ascents.js';

export const TRANSFER_KEY = 'salite';
export const TRANSFER_VERSION = 1;
export const MAX_LINK_CODE = 7000;   // oltre, il link diventa troppo lungo per alcune app: si usa il file
export const QR_PART = 320;          // caratteri del codice in ogni QR (leggibili da una webcam)
export const MAX_QR_PARTS = 40;
const QR_TAG = 'SALITE';

/** Ora in secondi (le modifiche si contano al secondo: bastano e il codice è più corto) */
export const nowSecs = (ms = Date.now()) => Math.floor(ms / 1000);

/** Chiave del registro delle modifiche per un tiro (le vie usano il loro identificativo) */
export const pitchChangeKey = key => `p:${key}`;

/** Registro delle modifiche letto dal telefono o da un file: { chiave: secondi } */
export function cleanChanges(obj) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (typeof k === 'string' && k && k.length < 320 && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  return out;
}

// --- Contenuto ----------------------------------------------------------------------
/** Salite da mandare, in forma compatta: vie, tiri fatti, data/compagni/ruolo, modifiche */
export function transferData({ completed, pitches, ascents = {}, changes = {} }, ms = Date.now()) {
  const x = {};
  for (const [id, a] of Object.entries(cleanAscents(ascents, completed))) {
    if (emptyAscent(a)) continue;
    x[id] = [a.date, a.partners, a.role].slice(0, a.role ? 3 : a.partners.length ? 2 : 1);
  }
  return {
    a: BACKUP_APP, v: TRANSFER_VERSION, t: nowSecs(ms),
    c: [...new Set(completed)],
    p: Object.keys(pitches).filter(k => pitches[k]),
    x, h: cleanChanges(changes),
  };
}

/** Salite ricevute, nella stessa forma del telefono: { completed, pitches, ascents, changes, at } */
export function readTransferData(data) {
  if (!data || typeof data !== 'object' || data.a !== BACKUP_APP || !Array.isArray(data.c)) {
    throw new Error('Questo link non contiene salite di questa guida');
  }
  if (data.v > TRANSFER_VERSION) throw new Error('Le salite vengono da una versione più nuova della guida: aggiorna la pagina e riprova');
  const completed = [...new Set(data.c.filter(id => typeof id === 'string' && id && id.length < 300))];
  const pitches = {};
  for (const k of Array.isArray(data.p) ? data.p : []) if (typeof k === 'string' && k.length < 320) pitches[k] = true;
  const raw = {};
  for (const [id, v] of Object.entries(data.x && typeof data.x === 'object' ? data.x : {})) {
    if (Array.isArray(v)) raw[id] = { date: v[0], partners: v[1] || [], role: v[2] || '' };
  }
  return {
    completed, pitches, ascents: cleanAscents(raw, completed), changes: cleanChanges(data.h),
    at: Number.isFinite(data.t) ? data.t * 1000 : null,
  };
}

/** Salite di un file della copia di sicurezza, nella stessa forma */
export function readTransferFile(text) {
  const b = parseBackup(text);
  let changes = {}, at = null;
  try {
    const raw = JSON.parse(text);
    changes = cleanChanges(raw.changes);
    at = Date.parse(raw.exportedAt) || null;
  } catch { /* già controllato da parseBackup */ }
  return { completed: b.completed, pitches: b.pitches, ascents: b.ascents || {}, changes, at };
}

// --- Codice del link e dei QR ---------------------------------------------------------
function toB64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64Url(code) {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
async function pipe(bytes, stream) {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}
const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

/** Codice delle salite: «z» + compresso, oppure «j» + testo semplice (browser senza compressione) */
export async function encodeTransfer(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (canZip()) {
    try { return `z${toB64Url(await pipe(bytes, new CompressionStream('deflate-raw')))}`; } catch { /* sotto */ }
  }
  return `j${toB64Url(bytes)}`;
}

/** Dal codice alle salite; lancia un errore comprensibile se il codice è rovinato */
export async function decodeTransfer(code) {
  const c = String(code || '').trim();
  if (!/^[zj][A-Za-z0-9_-]+$/.test(c)) throw new Error('Il link è incompleto: prova a copiarlo di nuovo per intero');
  let text;
  try {
    let bytes = fromB64Url(c.slice(1));
    if (c[0] === 'z') {
      if (!canZip()) throw new Error('old');
      bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    }
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    throw new Error(e.message === 'old' ? 'Questo browser è troppo vecchio per leggere il link: aggiornalo o usa il file' : 'Il link è incompleto: prova a copiarlo di nuovo per intero');
  }
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Il link è incompleto: prova a copiarlo di nuovo per intero'); }
  return readTransferData(data);
}

/** Il codice dall'indirizzo della pagina (…#salite=…), oppure null */
export function transferCodeFrom(hash) {
  const m = /[#&]salite=([A-Za-z0-9_-]+)/.exec(String(hash || ''));
  return m ? m[1] : null;
}

/** Il codice da un testo incollato (link intero o solo codice), oppure null */
export function transferCodeFromText(text) {
  const s = String(text || '').trim();
  return transferCodeFrom(s) || (/^[zj][A-Za-z0-9_-]{8,}$/.test(s) ? s : null);
}

// --- QR in più parti -----------------------------------------------------------------
/** Divide il codice in parti per i QR: «SALITE:<id>:<n° parte>:<totale>:<pezzo>» */
export function qrParts(code, size = QR_PART, id = Math.random().toString(36).slice(2, 6)) {
  const n = Math.max(1, Math.ceil(code.length / size));
  return Array.from({ length: n }, (_, i) => `${QR_TAG}:${id}:${i + 1}:${n}:${code.slice(i * size, (i + 1) * size)}`);
}

/** Raccoglie le parti lette: { id, total, parts: Map } → aggiornato; null se non è un nostro QR */
export function addQrPart(state, text) {
  const m = /^SALITE:([a-z0-9]{1,8}):(\d{1,3}):(\d{1,3}):([A-Za-z0-9_-]*)$/.exec(String(text || ''));
  if (!m) return null;
  const [, id, i, n, piece] = m;
  const total = Number(n), index = Number(i);
  if (!total || index < 1 || index > total) return null;
  // Un altro gruppo di QR (il telefono ha ricominciato): si riparte
  const s = state && state.id === id && state.total === total ? state : { id, total, parts: new Map() };
  s.parts.set(index, piece);
  return s;
}

/** Il codice intero quando tutte le parti sono state lette, altrimenti null */
export function qrCode(state) {
  if (!state || state.parts.size < state.total) return null;
  return Array.from({ length: state.total }, (_, i) => state.parts.get(i + 1)).join('');
}

// --- Unione --------------------------------------------------------------------------
const same = (a, b) => JSON.stringify(cleanAscent(a)) === JSON.stringify(cleanAscent(b));

/**
 * Cosa cambia unendo le salite ricevute a quelle di qui.
 * Per ogni via conta chi l'ha cambiata per ultimo: se qui è stata tolta dopo, non torna; se
 * di là è stata tolta dopo, si propone di toglierla anche qui. Senza date di modifica (file
 * vecchi) si aggiunge e basta, come «Unisci».
 */
export function transferPlan(local, incoming) {
  const lc = new Set(local.completed), ic = new Set(incoming.completed);
  const lh = local.changes || {}, ih = incoming.changes || {};
  const add = [], update = [], remove = [];
  for (const id of ic) {
    const ti = ih[id] || 0, tl = lh[id] || 0;
    if (!lc.has(id)) { if (ti >= tl) add.push(id); continue; }
    const a = incoming.ascents[id], b = local.ascents?.[id];
    if (emptyAscent(a) || same(a, b)) continue;
    if (ti > tl || (emptyAscent(b) && ti >= tl)) update.push(id);
  }
  for (const id of lc) if (!ic.has(id) && (ih[id] || 0) > (lh[id] || 0)) remove.push(id);
  // Tiri: stessa regola, senza chiedere
  const pitchOn = [], pitchOff = [];
  const keys = new Set([...Object.keys(incoming.pitches), ...Object.keys(ih).filter(k => k.startsWith('p:')).map(k => k.slice(2))]);
  for (const k of keys) {
    const on = !!incoming.pitches[k], here = !!local.pitches?.[k];
    const ti = ih[pitchChangeKey(k)] || 0, tl = lh[pitchChangeKey(k)] || 0;
    if (on && !here && ti >= tl) pitchOn.push(k);
    else if (!on && here && ti > tl) pitchOff.push(k);
  }
  return { add, update, remove, pitchOn, pitchOff, empty: !add.length && !update.length && !remove.length && !pitchOn.length && !pitchOff.length };
}

/** Le salite unite secondo il piano; con removals:false le vie tolte di là restano qui */
export function applyTransfer(local, incoming, plan, { removals = true } = {}) {
  const drop = new Set(removals ? plan.remove : []);
  const completed = [...local.completed.filter(id => !drop.has(id)), ...plan.add];
  const ascents = { ...(local.ascents || {}) };
  for (const id of [...plan.add, ...plan.update]) if (incoming.ascents[id]) ascents[id] = incoming.ascents[id];
  const pitches = { ...(local.pitches || {}) };
  for (const k of plan.pitchOn) pitches[k] = true;
  for (const k of plan.pitchOff) delete pitches[k];
  // Il registro tiene la modifica più recente di ogni via e tiro (una via tenuta qui conta ora)
  const changes = { ...(local.changes || {}) };
  for (const [k, t] of Object.entries(incoming.changes || {})) if (t > (changes[k] || 0)) changes[k] = t;
  if (!removals) for (const id of plan.remove) changes[id] = Math.max(changes[id] || 0, (incoming.changes?.[id] || 0) + 1);
  return { completed, pitches, ascents: cleanAscents(ascents, completed), changes };
}
