// Salite con data, compagni e ruolo in cordata: il «Diario» di «Le mie salite» e il suo PDF.
// Per ogni via spuntata si tiene una sola salita:
//   { date: 'AAAA-MM-GG' oppure '' (senza data), partners: ['Marco', 'Sara'], role: '' | 'primo' | 'alternato' | 'secondo' }
// Tutto resta sul telefono (localStorage) ed entra nella copia di sicurezza.
// Funzioni senza pagina né browser: le usano il sito, il PDF e i test.
import { localDay } from './alerts.js';

export { localDay };

/** Ruolo in cordata, come si scrive nei curriculum (corsi CAI e simili) */
export const ROLES = [
  { key: 'primo', label: 'Da primo', short: 'da primo' },
  { key: 'alternato', label: 'A comando alternato', short: 'a comando alternato' },
  { key: 'secondo', label: 'Da secondo', short: 'da secondo' },
];
const ROLE_KEYS = new Set(ROLES.map(r => r.key));

/** «da primo», «a comando alternato», «da secondo» oppure '' */
export const roleText = key => ROLES.find(r => r.key === key)?.short || '';

/** Ruoli sensati per il tipo di via: una via di falesia (un tiro) non si sale a comando alternato */
export const rolesFor = kind => (kind === 'falesia' ? ROLES.filter(r => r.key !== 'alternato') : ROLES);

export const MAX_PARTNERS = 12;
export const MAX_NAME = 40;

// --- Date ------------------------------------------------------------------------
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/** Giorno AAAA-MM-GG esistente (niente 31 febbraio) */
export function isDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
  if (!m) return false;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]);
}

const parts = iso => iso.split('-').map(Number);
const dateOf = iso => { const [y, m, d] = parts(iso); return new Date(y, m - 1, d); };

/** Il giorno n giorni dopo (o prima, con n negativo) */
export function addDays(iso, n) {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return localDay(d);
}

/** «sabato» */
export const weekday = iso => WEEKDAYS[dateOf(iso).getDay()];

/** «12/12/2026» */
export function numericDay(iso) {
  const [y, m, d] = parts(iso);
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

/** «Sabato 12 dicembre», con l'anno se non è quello di oggi: «Domenica 29 novembre 2025» */
export function longDay(iso, today = localDay()) {
  const [y, m, d] = parts(iso);
  const w = weekday(iso);
  const year = y !== parts(today)[0] ? ` ${y}` : '';
  return `${w[0].toUpperCase()}${w.slice(1)} ${d} ${MONTHS[m - 1]}${year}`;
}

/** «12 dicembre 2026» */
export function fullDay(iso) {
  const [y, m, d] = parts(iso);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** «il 12 dicembre 2026», «l’8 dicembre 2026» */
export const onFullDay = iso => `${elided(iso) ? 'l’' : 'il '}${fullDay(iso)}`;

/** «Sabato 12 dicembre 2026», sempre con l'anno */
export function dayWithYear(iso) {
  const w = weekday(iso);
  return `${w[0].toUpperCase()}${w.slice(1)} ${fullDay(iso)}`;
}

/** «oggi», «ieri», «29 nov», «29 nov 2025» */
export function shortDay(iso, today = localDay()) {
  if (iso === today) return 'oggi';
  if (iso === addDays(today, -1)) return 'ieri';
  const [y, m, d] = parts(iso);
  return `${d} ${MONTHS[m - 1].slice(0, 3)}${y !== parts(today)[0] ? ` ${y}` : ''}`;
}

/** «oggi», «ieri», «il 29 nov», «l’8 nov»: dopo «salita …» */
export function onDay(iso, today = localDay()) {
  const s = shortDay(iso, today);
  if (s === 'oggi' || s === 'ieri') return s;
  return `${elided(iso) ? 'l’' : 'il '}${s}`;
}

/** «di oggi», «di ieri», «del 29 nov», «dell’11 nov»: dopo «le vie …» */
export function ofDay(iso, today = localDay()) {
  const s = shortDay(iso, today);
  if (s === 'oggi' || s === 'ieri') return `di ${s}`;
  return `${elided(iso) ? 'dell’' : 'del '}${s}`;
}

// L'8 e l'11 vogliono l'apostrofo («l’8 dicembre», «dell’11 novembre»)
const elided = iso => [8, 11].includes(parts(iso)[2]);

// --- Compagni --------------------------------------------------------------------
/** Nome pulito: spazi in più tolti, al massimo 40 caratteri */
export const cleanName = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();

/** Chiave per confrontare due nomi: «Elena» e «elena » sono la stessa persona */
export const nameKey = s => cleanName(s).toLocaleLowerCase('it').normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Elenco di compagni senza vuoti né doppioni (al massimo 12) */
export function cleanPartners(list) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue;
    const name = cleanName(raw);
    const k = nameKey(name);
    if (!name || seen.has(k)) continue;
    seen.add(k);
    out.push(name);
    if (out.length >= MAX_PARTNERS) break;
  }
  return out;
}

/** «Marco», «Marco e Sara», «Marco, Sara e Luca», «Luca ed Elena» */
export function partnersText(list) {
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  const last = list[list.length - 1];
  return `${list.slice(0, -1).join(', ')}${/^[eèé]/i.test(last) ? ' ed ' : ' e '}${last}`;
}

/** Per i messaggi brevi: «Marco e Sara», «Marco, Sara e altri 3» */
export function partnersShort(list, max = 3) {
  if (list.length <= max) return partnersText(list);
  const rest = list.length - (max - 1);
  return `${list.slice(0, max - 1).join(', ')} e altri ${rest}`;
}

/** Stessi compagni, in qualunque ordine */
export const samePartners = (a, b) => a.length === b.length && a.map(nameKey).sort().join('\n') === b.map(nameKey).sort().join('\n');

// --- Salite ----------------------------------------------------------------------
/** Salita pulita, con i soli campi conosciuti */
export function cleanAscent(a) {
  const v = a && typeof a === 'object' && !Array.isArray(a) ? a : {};
  return {
    date: isDay(v.date) ? v.date : '',
    partners: cleanPartners(v.partners),
    role: ROLE_KEYS.has(v.role) ? v.role : '',
  };
}

export const emptyAscent = a => !a || (!a.date && !a.partners.length && !a.role);

/**
 * Salite lette dal telefono o da un file: solo quelle valide e, se si passa l'elenco
 * delle vie spuntate, solo di quelle vie
 */
export function cleanAscents(obj, completed = null) {
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  const allowed = completed ? new Set(completed) : null;
  for (const [id, a] of Object.entries(obj)) {
    if (typeof id !== 'string' || !id || id.length >= 300 || (allowed && !allowed.has(id))) continue;
    if (!a || typeof a !== 'object' || Array.isArray(a)) continue;
    out[id] = cleanAscent(a);
  }
  return out;
}

/** Falesia di una via di falesia («falesia-rocca/cactus» → «falesia-rocca»); null per le vie lunghe */
export function cragOf(id) {
  const i = id.indexOf('/');
  return i > 0 ? id.slice(0, i) : null;
}

/** Le altre vie della stessa falesia salite lo stesso giorno (le più vecchie prima) */
export function sameDayAtCrag(ascents, id, date) {
  const crag = cragOf(id);
  if (!crag || !date) return [];
  return Object.keys(ascents).filter(other => other !== id && cragOf(other) === crag && ascents[other].date === date);
}

/**
 * Salita di una via appena spuntata: la data è oggi; i compagni sono quelli delle altre vie
 * spuntate oggi nella stessa falesia (si arrampica di solito con le stesse persone)
 */
export function newAscent(ascents, id, today = localDay()) {
  const others = sameDayAtCrag(ascents, id, today);
  const withPartners = others.map(o => ascents[o]).filter(a => a.partners.length);
  return { date: today, partners: withPartners.length ? [...withPartners[withPartners.length - 1].partners] : [], role: '' };
}

/** Compagni già usati, dal più recente; a parità di giorno il più frequente */
export function recentPartners(ascents, exclude = []) {
  const skip = new Set(exclude.map(nameKey));
  const people = new Map();
  for (const a of Object.values(ascents)) {
    for (const name of a.partners) {
      const k = nameKey(name);
      if (skip.has(k)) continue;
      const p = people.get(k) || { name, last: '', count: 0 };
      p.count++;
      if (a.date >= p.last) { p.last = a.date; p.name = name; }
      people.set(k, p);
    }
  }
  return [...people.values()]
    .sort((a, b) => b.last.localeCompare(a.last) || b.count - a.count || a.name.localeCompare(b.name, 'it'))
    .map(p => p.name);
}

/**
 * Diario: le salite per giornata (dalla più recente) e, nella giornata, per luogo.
 * climbs: le vie della guida in ordine, con { id, place, placeKey, ... }
 * Restituisce { days: [{ date, groups: [{ key, place, items: [{ climb, ascent }], partners }] }],
 *               undated: [{ climb, ascent }], count }
 * partners del gruppo: i compagni se sono gli stessi per tutte le vie del gruppo, altrimenti null.
 */
export function buildDiary(climbs, completed, ascents) {
  const done = new Set(completed);
  const days = new Map();
  const undated = [];
  let count = 0;
  for (const climb of climbs) {
    if (!done.has(climb.id)) continue;
    count++;
    const ascent = ascents[climb.id] || cleanAscent(null);
    if (!ascent.date) { undated.push({ climb, ascent }); continue; }
    if (!days.has(ascent.date)) days.set(ascent.date, new Map());
    const groups = days.get(ascent.date);
    const key = climb.placeKey || climb.id;
    if (!groups.has(key)) groups.set(key, { key, place: climb.place || '', items: [] });
    groups.get(key).items.push({ climb, ascent });
  }
  return {
    count,
    undated,
    days: [...days.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, groups]) => ({
        date,
        groups: [...groups.values()].map(g => ({
          ...g,
          partners: g.items.every(it => samePartners(it.ascent.partners, g.items[0].ascent.partners)) ? g.items[0].ascent.partners : null,
        })),
      })),
  };
}
