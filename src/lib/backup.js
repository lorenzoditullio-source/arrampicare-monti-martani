// Copia di sicurezza delle salite: formato del file, lettura e unione.
import { STORE } from './store.js';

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
export function backupFile({ completed, pitches }, date = new Date()) {
  return { app: BACKUP_APP, version: 1, exportedAt: date.toISOString(), completed: [...completed], pitches: { ...pitches } };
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
  return { completed, pitches };
}

/** Unisce senza togliere nulla: salite e tiri presenti in almeno uno dei due */
export function mergeProgress(current, incoming) {
  const pitches = { ...current.pitches };
  for (const [k, v] of Object.entries(incoming.pitches)) if (v) pitches[k] = true;
  return { completed: [...new Set([...current.completed, ...incoming.completed])], pitches };
}
