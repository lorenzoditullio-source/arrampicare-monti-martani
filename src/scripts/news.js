// Avviso delle novità: dopo un aggiornamento, chi aveva già usato la guida vede una volta
// la sintesi delle modifiche. Chi la apre per la prima volta non lo vede (per lui è tutto nuovo).
import { storeKey } from '../lib/store.js';
import { INTRO_SEEN } from './intro.js';
const SEEN = storeKey('news_seen');

export function initNews() {
  const dialog = document.getElementById('news-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const version = dialog.dataset.news;
  let seen = null, returning = false;
  try {
    seen = localStorage.getItem(SEEN);
    // Ha già usato la guida: c'è qualcosa salvato da una versione precedente
    // oppure la pagina è già servita dalla copia offline di una visita precedente
    returning = Object.keys(localStorage).some(k => k.startsWith(storeKey('')) && k !== SEEN && k !== INTRO_SEEN)
      || !!navigator.serviceWorker?.controller;
  } catch { return; }
  if (seen === version) return;
  const markSeen = () => { try { localStorage.setItem(SEEN, version); } catch { /* storage non disponibile */ } };
  if (!seen && !returning) { markSeen(); return; }
  // Non sopra la scheda da stampare o mentre si apre un'altra finestra
  if (location.pathname.includes('/stampa/')) return;
  dialog.addEventListener('close', markSeen, { once: true });
  dialog.querySelector('[data-news-help]')?.addEventListener('click', markSeen);
  setTimeout(() => { if (!document.querySelector('dialog[open]')) dialog.showModal(); }, 1200);
}
