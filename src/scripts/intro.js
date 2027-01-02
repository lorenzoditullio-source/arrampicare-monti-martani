// Benvenuto: si apre sulla Home finché non lo si legge, poi non torna più.
// Viene prima delle novità (news.js), che in quel caso compaiono alla visita dopo.
import { storeKey } from '../lib/store.js';

export const INTRO_SEEN = storeKey('intro_seen');

export function initIntro() {
  const dialog = document.getElementById('intro-dialog');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  const version = dialog.dataset.intro;
  try { if (localStorage.getItem(INTRO_SEEN) === version) return; } catch { return; }
  const seen = () => { try { localStorage.setItem(INTRO_SEEN, version); } catch { /* storage non disponibile */ } };
  dialog.addEventListener('close', seen);
  dialog.querySelectorAll('[data-intro-help]').forEach(a => a.addEventListener('click', seen));
  if (!document.querySelector('dialog[open]')) dialog.showModal();
}
