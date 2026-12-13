// Giornata condivisa con i compagni: le vie salite insieme in un giorno viaggiano dentro un
// link, senza account né server. Chi lo apre (pagina «Le mie salite», src/scripts/share-day.js)
// dice chi è fra i compagni e aggiunge al suo diario le vie che ha salito anche lui.
// Link: <sito>/salite/#giornata=<JSON in base64url>
//   { v: 1, d: 'AAAA-MM-GG', f: 'Anna', p: ['Marco', 'Sara'], l: 'Falesia della Rocca',
//     r: [[id, nome, grado], …] }
// Nome e grado delle vie viaggiano nel link: si vedono anche se la guida di chi riceve non
// ha (ancora) quella via. Funzioni senza pagina né browser: le usano il sito e i test.
import { isDay, cleanName, cleanPartners, nameKey, partnersText, longDay, localDay } from './ascents.js';

export const SHARE_KEY = 'giornata';
export const SHARE_VERSION = 1;
export const MAX_SHARED = 60;   // vie in un link (una giornata vera ne ha molte meno)
const MAX_CODE = 24000;         // caratteri del codice nel link

const cleanText = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();

// --- base64url di un testo UTF-8 (nel browser e in Node) --------------------------------
export function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(code) {
  const b64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

// --- Codice della giornata ---------------------------------------------------------------
/** day: { date, from, partners, place, routes: [{ id, name, grade }] } → codice per il link */
export function encodeDay(day) {
  const seen = new Set();
  const routes = (day.routes || []).filter(r => r?.id && !seen.has(r.id) && seen.add(r.id)).slice(0, MAX_SHARED);
  return toBase64Url(JSON.stringify({
    v: SHARE_VERSION,
    d: day.date,
    f: cleanName(day.from),
    p: cleanPartners(day.partners),
    l: cleanText(day.place, 80),
    r: routes.map(r => [r.id, cleanText(r.name, 80), cleanText(r.grade, 12)]),
  }));
}

/** Giornata letta da un codice: { date, from, partners, place, routes } oppure null se il
 *  codice è rotto (link tagliato, copiato a metà) o non ha vie */
export function decodeDay(code) {
  if (typeof code !== 'string' || !code || code.length > MAX_CODE || /[^A-Za-z0-9_-]/.test(code)) return null;
  let o;
  try { o = JSON.parse(fromBase64Url(code)); } catch { return null; }
  if (!o || typeof o !== 'object' || Array.isArray(o) || !(Number(o.v) >= 1) || !isDay(o.d)) return null;
  const seen = new Set();
  const routes = [];
  for (const r of Array.isArray(o.r) ? o.r : []) {
    if (!Array.isArray(r) || typeof r[0] !== 'string') continue;
    const id = r[0].trim();
    if (!id || id.length >= 300 || seen.has(id)) continue;
    seen.add(id);
    routes.push({ id, name: cleanText(r[1], 80) || id, grade: cleanText(r[2], 12) });
    if (routes.length >= MAX_SHARED) break;
  }
  if (!routes.length) return null;
  return { date: o.d, from: cleanName(o.f), partners: cleanPartners(o.p), place: cleanText(o.l, 80), routes };
}

/** Giornata da mandare: un luogo di una giornata del diario (buildDiary in lib/ascents.js),
 *  con le sue vie e i compagni (se cambiano da via a via, tutti quelli della giornata) */
export function dayFromGroup(date, group, from = '') {
  const partners = group.partners ?? group.items.flatMap(it => it.ascent.partners || []);
  return {
    date,
    from: cleanName(from),
    partners: cleanPartners(partners),
    place: cleanText(group.place, 80),
    routes: group.items.map(({ climb }) => ({ id: climb.id, name: climb.name, grade: /^n\.?\s*d\.?$/i.test(climb.grade || '') ? '' : climb.grade || '' })),
  };
}

/** Il codice della giornata in un indirizzo o in un testo incollato («…/salite/#giornata=…») */
export function dayCodeFrom(text) {
  const m = new RegExp(`[#&?]${SHARE_KEY}=([A-Za-z0-9_-]+)`).exec(String(text ?? ''));
  return m ? m[1] : null;
}

/** Link della giornata: pageUrl è l'indirizzo completo di «Le mie salite» */
export const dayLink = (pageUrl, day) => `${pageUrl.split('#')[0]}#${SHARE_KEY}=${encodeDay(day)}`;

/** «Assalto alla rocca, Olio bollente e Cactus»; con tante vie «A, B, C e altre 5» */
export function routesText(routes, max = 4) {
  const names = routes.map(r => r.name);
  if (names.length <= max) return partnersText(names);
  return `${names.slice(0, max - 1).join(', ')} e altre ${names.length - (max - 1)}`;
}

/** Testo del messaggio che accompagna il link: «Sabato 12 dicembre, Falesia della Rocca:
 *  Assalto alla rocca, Olio bollente e Cactus. Ho segnato la nostra giornata nel diario della
 *  guida: tocca il link per aggiungerla al tuo.» */
export function shareText(day, today = localDay()) {
  const when = longDay(day.date, today);
  const head = day.place ? `${when}, ${day.place}` : when;
  return `${head}: ${routesText(day.routes)}. Ho segnato la nostra giornata nel diario della guida: tocca il link per aggiungerla al tuo.`;
}

// --- Chi riceve ---------------------------------------------------------------------------
/** Compagni di chi riceve: chi ha mandato la giornata e gli altri compagni, tranne sé stesso */
export function companionsFor(day, me = '') {
  const k = nameKey(me);
  return cleanPartners([day.from, ...day.partners]).filter(n => !k || nameKey(n) !== k);
}

/**
 * Le vie della giornata rispetto al diario di chi riceve:
 *  'new'     da aggiungere (spuntata in partenza)
 *  'same'    già nel diario quel giorno: non si doppia (fill: senza compagni, si aggiungono)
 *  'other'   già nel diario in un altro giorno (date) o senza data: aggiungendola cambia la data
 *  'missing' non c'è in questa guida (via tolta o guida da aggiornare)
 * known: identificativi delle vie della guida; completed e ascents: il diario sul telefono
 */
export function importPlan(day, { known, completed = [], ascents = {} }) {
  const done = new Set(completed);
  return day.routes.map(r => {
    if (!known.has(r.id)) return { ...r, state: 'missing' };
    if (!done.has(r.id)) return { ...r, state: 'new' };
    const date = ascents[r.id]?.date || '';
    // Già segnata quel giorno ma senza compagni: si aggiungono quelli della giornata
    if (date === day.date) return { ...r, state: 'same', fill: !ascents[r.id]?.partners?.length };
    return { ...r, state: 'other', date };
  });
}

/**
 * Salite da salvare per le vie scelte: data della giornata e compagni; il ruolo in cordata
 * resta quello già scritto (chi riceve lo sceglie poi nel diario)
 */
export function importChanges(day, ids, { ascents = {}, me = '' } = {}) {
  const partners = companionsFor(day, me);
  const out = {};
  for (const id of ids) out[id] = { date: day.date, partners: [...partners], role: ascents[id]?.role || '' };
  return out;
}
