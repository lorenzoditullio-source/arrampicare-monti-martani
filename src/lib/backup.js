// Copia di sicurezza delle salite: formato del file, lettura e unione.
// Versione 2: anche data, compagni e ruolo di ogni salita (ascents). I file della
// versione 1 (solo vie e tiri spuntati) restano validi.
import { STORE } from './store.js';
import { cleanAscents, emptyAscent } from './ascents.js';

// Il file dice di che guida è: non si caricano le salite di un'altra guida
export const BACKUP_APP = `guida-${STORE}`;
// Nome usato dalle prime versioni della guida dei Monti Martani: quei file restano validi
const OLD_APPS = { martani: 'arrampicare-monti-martani' };

/** Nome del file, es. salite-martani-2026-11-30.json */
export function backupFileName(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `salite-${STORE}-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}.json`;
}

/** Contenuto del file da salvare */
export function backupFile({ completed, pitches, ascents = {}, changes = {} }, date = new Date()) {
  return {
    app: BACKUP_APP, version: 2, exportedAt: date.toISOString(),
    completed: [...completed], pitches: { ...pitches }, ascents: cleanAscents(ascents, completed),
    // Quando è cambiata ogni via (secondi): serve a «Passa a un altro dispositivo» (lib/transfer.js)
    changes: { ...changes },
  };
}

/** Legge il testo di un file di copia; lancia un errore comprensibile se non è valido */
export function parseBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('Il file non è una copia delle salite'); }
  if (!data || typeof data !== 'object' || !(data.app === BACKUP_APP || (OLD_APPS[STORE] && data.app === OLD_APPS[STORE])) || !Array.isArray(data.completed)) {
    throw new Error('Il file non è una copia delle salite di questa guida');
  }
  const completed = data.completed.filter(id => typeof id === 'string' && id.length < 300);
  const pitches = {};
  if (data.pitches && typeof data.pitches === 'object' && !Array.isArray(data.pitches)) {
    for (const [k, v] of Object.entries(data.pitches)) if (typeof k === 'string' && v === true) pitches[k] = true;
  }
  // null: file della versione 1, senza date né compagni
  const ascents = data.ascents === undefined ? null : cleanAscents(data.ascents, completed);
  return { completed, pitches, ascents };
}

/**
 * Unisce senza togliere nulla: salite e tiri presenti in almeno uno dei due.
 * Data e compagni: restano quelli del telefono; quelli del file servono alle vie che qui
 * non li hanno.
 */
export function mergeProgress(current, incoming) {
  const pitches = { ...current.pitches };
  for (const [k, v] of Object.entries(incoming.pitches)) if (v) pitches[k] = true;
  const completed = [...new Set([...current.completed, ...incoming.completed])];
  const ascents = { ...(current.ascents || {}) };
  for (const [id, a] of Object.entries(incoming.ascents || {})) if (emptyAscent(ascents[id])) ascents[id] = a;
  return { completed, pitches, ascents: cleanAscents(ascents, completed) };
}

/**
 * Sostituisce con il file. Un file della versione 1 non ha date né compagni: per le vie
 * che restano spuntate si tengono quelli del telefono.
 */
export function replaceProgress(current, incoming) {
  const completed = [...new Set(incoming.completed)];
  const ascents = incoming.ascents ?? current.ascents ?? {};
  return { completed, pitches: { ...incoming.pitches }, ascents: cleanAscents(ascents, completed) };
}
