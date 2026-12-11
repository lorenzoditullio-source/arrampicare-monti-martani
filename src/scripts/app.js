// =====================================================================
// Script comune a tutte le pagine
//  - progressi utente (vie salite, tiri spuntati) in localStorage
//  - messaggi (toast), lightbox foto, copia e condivisione
//  - PWA: service worker, stato offline, installazione, foto per l'offline
// =====================================================================

import { initVisitCounts } from './visit-count.js';
import { initNews } from './news.js';
import { flushReports } from './report.js';
import { localDay } from '../lib/alerts.js';
import { storeKey, storeCache } from '../lib/store.js';
import { backCloses } from './back-close.js';

export const BASE = import.meta.env.BASE_URL.replace(/\/?$/, '/');

// --- Storage sicuro ---------------------------------------------------------
export function loadStored(key, fallback, legacyKeys = []) {
  for (const k of [key, ...legacyKeys]) {
    try {
      const raw = localStorage.getItem(k);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) { /* storage non disponibile o corrotto */ }
  }
  return fallback;
}

export function storeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage non disponibile */ }
}

// Stesse chiavi della versione 2.2: i progressi già salvati restano validi
const readCompleted = () => {
  const v = loadStored(storeKey('completed'), [], [storeKey('v21_completed')]);
  return Array.isArray(v) ? v : [];
};
const readPitches = () => {
  const v = loadStored(storeKey('pitches'), {}, [storeKey('v21_pitches')]);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};
export const progress = {
  completed: readCompleted(),
  pitches: readPitches(),
  isCompleted(id) { return this.completed.includes(id); },
  toggleCompleted(id) {
    const i = this.completed.indexOf(id);
    if (i === -1) this.completed.push(id); else this.completed.splice(i, 1);
    this.save();
    return i === -1;
  },
  isPitchDone(id, idx) { return !!this.pitches[`${id}_${idx}`]; },
  togglePitch(id, idx) {
    const k = `${id}_${idx}`;
    this.pitches[k] = !this.pitches[k];
    this.save();
    return this.pitches[k];
  },
  /** Quante vie di un elenco di identificativi sono salite */
  countDone(ids) { return ids.filter(id => this.completed.includes(id)).length; },
  /** Sostituisce tutti i progressi (importazione della copia di sicurezza) */
  replaceAll(completed, pitches) {
    this.completed = [...new Set(completed)];
    this.pitches = { ...pitches };
    this.save();
  },
  save() {
    storeJSON(storeKey('completed'), this.completed);
    storeJSON(storeKey('pitches'), this.pitches);
    updateCompletedCounters();
    document.dispatchEvent(new CustomEvent('progress-changed'));
  },
};

// Vie e tiri segnati altrove: nella guida aperta in un'altra scheda o finestra, oppure in
// un'altra pagina mentre questa restava in memoria (tasto «indietro», soprattutto su iPhone).
// Si rileggono e si aggiorna anche questa pagina (contatore «Salite», spunte, schizzo).
function reloadProgress() {
  const completed = readCompleted();
  const pitches = readPitches();
  if (JSON.stringify([completed, pitches]) === JSON.stringify([progress.completed, progress.pitches])) return;
  progress.completed = completed;
  progress.pitches = pitches;
  updateCompletedCounters();
  document.dispatchEvent(new CustomEvent('progress-changed'));
}
window.addEventListener('storage', e => {
  if (e.key === null || e.key === storeKey('completed') || e.key === storeKey('pitches')) reloadProgress();
});
window.addEventListener('pageshow', e => { if (e.persisted) reloadProgress(); });

export function updateCompletedCounters() {
  // Conta solo le vie che esistono ancora nella guida
  const valid = new Set((document.body.dataset.routeIds || '').split(' ').filter(Boolean));
  const count = progress.completed.filter(id => valid.has(id)).length;
  document.querySelectorAll('[data-completed-count]').forEach(el => { el.textContent = String(count); });
}

// --- Toast ------------------------------------------------------------------
let toastTimeout = null;
export function showToast(msg) {
  const box = document.getElementById('toast-box');
  const label = document.getElementById('toast-message');
  if (!box || !label) return;
  label.textContent = msg;
  box.classList.remove('opacity-0');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => box.classList.add('opacity-0'), 2800);
}

// --- Copia e condivisione -----------------------------------------------------
export function copyToClipboard(text, successMsg) {
  const ok = () => showToast(successMsg || 'Copiato negli appunti!');
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(ok).catch(() => legacyCopy(text) ? ok() : showToast('Impossibile copiare automaticamente'));
  } else if (legacyCopy(text)) {
    ok();
  } else {
    showToast('Impossibile copiare automaticamente');
  }
}

function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}

function share(title, text, url) {
  // url: link fisso (la guida intera dall'intestazione), altrimenti la pagina aperta
  const shareUrl = url || location.href.split('#')[0];
  if (navigator.share) {
    navigator.share({ title, text, url: shareUrl }).catch(() => { /* annullata */ });
  } else {
    copyToClipboard(shareUrl, 'Link copiato negli appunti!');
  }
}

// --- Lightbox -----------------------------------------------------------------
// full: la stessa foto alla piena risoluzione (solo con la rete). Si mostra subito quella
// normale e la si sostituisce appena la grande è arrivata, se la foto aperta è ancora quella.
function openLightbox(src, caption, full) {
  const lb = document.getElementById('photo-lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  if (!lb || !img) return;
  img.src = src;
  img.dataset.base = src;
  if (full && navigator.onLine !== false) {
    const big = new Image();
    big.decoding = 'async';
    big.onload = () => { if (img.dataset.base === src && !lb.classList.contains('hidden')) img.src = big.src; };
    big.src = full;
  }
  img.alt = caption || 'Foto';
  if (cap) cap.textContent = caption || '';
  lb.classList.remove('hidden');
  lightboxBack.opened();
}

function closeLightbox() {
  document.getElementById('photo-lightbox')?.classList.add('hidden');
  lightboxBack.closed();
}
// «indietro» con la foto aperta chiude la foto
const lightboxBack = backCloses(closeLightbox);

// --- Azioni dichiarate nell'HTML con attributi data-* ---------------------------
document.addEventListener('click', e => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;

  const lightboxTrigger = t.closest('[data-lightbox]');
  if (lightboxTrigger) {
    e.preventDefault();
    openLightbox(lightboxTrigger.dataset.lightbox, lightboxTrigger.dataset.caption, lightboxTrigger.dataset.lightboxFull);
    return;
  }
  if (t.closest('[data-lightbox-close]') || t.id === 'photo-lightbox') {
    closeLightbox();
    return;
  }
  const copyBtn = t.closest('[data-copy]');
  if (copyBtn) {
    copyToClipboard(copyBtn.dataset.copy, copyBtn.dataset.copyMessage);
    return;
  }
  const shareBtn = t.closest('[data-share]');
  if (shareBtn) {
    share(shareBtn.dataset.shareTitle || document.title, shareBtn.dataset.shareText || document.title, shareBtn.dataset.shareUrl);
    return;
  }
  const completeBtn = t.closest('[data-toggle-completed]');
  if (completeBtn) {
    e.preventDefault();
    e.stopPropagation();
    const done = progress.toggleCompleted(completeBtn.dataset.toggleCompleted);
    showToast(done ? 'Segnata come salita! ✓' : 'Rimossa dalle vie salite');
  }
});

// Salti dentro la stessa pagina (Schizzo · Tiri · Discesa…, «Come arrivare ↓», gli avvisi
// in prima pagina): il browser ci va come prima, ma senza aggiungere un passo alla
// cronologia, così «indietro» torna alla pagina di prima e non al punto di prima
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target instanceof Element ? e.target.closest('a[href*="#"]') : null;
  if (!(a instanceof HTMLAnchorElement) || a.target || a.hasAttribute('download')) return;
  if (a.origin !== location.origin || a.pathname !== location.pathname || a.search !== location.search || a.hash.length < 2) return;
  e.preventDefault();
  location.replace(a.href);
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeLightbox();
  const t = e.target instanceof Element ? e.target : null;
  if ((e.key === 'Enter' || e.key === ' ') && t?.matches('[data-lightbox]')) {
    e.preventDefault();
    openLightbox(t.dataset.lightbox, t.dataset.caption, t.dataset.lightboxFull);
  }
});

// Pulsanti "Segna come salita": aspetto coerente con lo stato salvato
function refreshCompletedButtons() {
  document.querySelectorAll('[data-toggle-completed]').forEach(btn => {
    const done = progress.isCompleted(btn.dataset.toggleCompleted);
    btn.setAttribute('aria-pressed', String(done));
    const label = btn.querySelector('[data-label]');
    if (label) label.textContent = done ? (btn.dataset.labelOn || '✓ Salita') : (btn.dataset.labelOff || 'Segna');
    (btn.dataset.classOn || '').split(' ').filter(Boolean).forEach(c => btn.classList.toggle(c, done));
    (btn.dataset.classOff || '').split(' ').filter(Boolean).forEach(c => btn.classList.toggle(c, !done));
  });
  // Avanzamento "salite / totale" (es. la scheda di una falesia nell'elenco)
  document.querySelectorAll('[data-progress-of]').forEach(el => {
    const ids = el.dataset.progressOf.split(' ').filter(Boolean);
    const done = progress.countDone(ids);
    const text = el.querySelector('[data-progress-text]') || el;
    text.textContent = `${done}/${ids.length}`;
    el.toggleAttribute('data-some-done', done > 0);
  });
  document.querySelectorAll('[data-route-card][data-type="multipitch"]').forEach(card => {
    const done = progress.isCompleted(card.dataset.routeId);
    card.classList.toggle('border-emerald-300', done);
    card.classList.toggle('bg-emerald-50/20', done);
    card.classList.toggle('border-stone-200', !done);
  });
}
document.addEventListener('progress-changed', refreshCompletedButtons);

// =====================================================================
// PWA
// =====================================================================
const IMAGE_CACHE = storeCache('images-v2'); // deve coincidere con integrations/sw-template.js
const OFFLINE_TILE_CACHE = storeCache('tiles-offline-v1'); // idem
const pwa = { swReady: false, photos: [], photosCached: 0, tiles: [], tilesCached: 0, listsLoaded: false, downloading: false, installPrompt: null, persisted: null, usageMB: null };

// Liste di foto e riquadri di mappa da scaricare (salvate anche nella copia offline).
// listsLoaded: vero solo se sono arrivate davvero (una guida può non avere foto)
async function loadOfflineLists() {
  const get = async name => { try { const r = await fetch(`${BASE}${name}`); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const [photos, tiles] = await Promise.all([get('offline-images.json'), get('offline-tiles.json')]);
  pwa.photos = photos || [];
  pwa.tiles = tiles || [];
  pwa.listsLoaded = photos !== null && tiles !== null;
}

const offlineComplete = () => pwa.listsLoaded && pwa.photos.length + pwa.tiles.length > 0
  && pwa.photosCached >= pwa.photos.length && pwa.tilesCached >= pwa.tiles.length;

function downloadLabel() {
  if (!('caches' in window)) return '📥 Copia offline non supportata da questo browser';
  if (pwa.downloading) return `⏳ Scarico… foto ${pwa.photosCached}/${pwa.photos.length} · mappe ${pwa.tilesCached}/${pwa.tiles.length}`;
  if (offlineComplete()) return '✓ Foto e mappe disponibili offline';
  const missing = (pwa.photos.length - pwa.photosCached) + (pwa.tiles.length - pwa.tilesCached);
  const partial = pwa.photosCached + pwa.tilesCached > 0;
  return partial ? `📥 Completa la copia offline (${missing} file mancanti)` : `📥 Scarica tutto per l'offline (${pwa.photos.length} foto e ${pwa.tiles.length} mappe)`;
}

function refreshOfflineUi() {
  document.querySelectorAll('[data-offline-download-label], #offline-photos-label').forEach(el => { el.textContent = downloadLabel(); });
  document.querySelectorAll('[data-offline-download]').forEach(b => { b.disabled = pwa.downloading; });
  const set = (sel, text, ok) => document.querySelectorAll(sel).forEach(el => {
    el.textContent = text;
    if (ok !== undefined) el.dataset.ok = String(ok);
  });
  set('[data-offline-pages]', pwa.swReady ? '✓ Salvate' : navigator.onLine ? '⏳ In preparazione' : '—', pwa.swReady);
  set('[data-offline-photos]', `${pwa.photosCached}/${pwa.photos.length}`, pwa.listsLoaded && pwa.photosCached >= pwa.photos.length);
  set('[data-offline-tiles]', `${pwa.tilesCached}/${pwa.tiles.length}`, pwa.listsLoaded && pwa.tilesCached >= pwa.tiles.length);
  set('[data-offline-persist]', pwa.persisted === null ? '—' : pwa.persisted ? '✓ Sì' : 'No', !!pwa.persisted);
  set('[data-offline-usage]', pwa.usageMB === null ? '—' : `${pwa.usageMB} MB`);
  document.querySelectorAll('[data-offline-ios-hint]').forEach(el => { el.hidden = !(isIOS() && !isStandalone()); });
  updateOnlineIndicator();
}

// Ogni conteggio (e ogni download) ha un numero: un conteggio superato da uno più nuovo
// o da un download partito nel frattempo non sovrascrive i numeri
let countRun = 0;
async function countCachedOffline() {
  if (!('caches' in window)) return refreshOfflineUi();
  // Durante un download i numeri li tiene il download stesso: contarli qui li sommerebbe due volte
  if (pwa.downloading) return refreshOfflineUi();
  const run = ++countRun;
  try {
    const count = async (name, list) => {
      const cache = await caches.open(name);
      const hits = await Promise.all(list.map(u => cache.match(new URL(u, location.href).href)));
      return hits.filter(Boolean).length;
    };
    const counts = await Promise.all([count(IMAGE_CACHE, pwa.photos), count(OFFLINE_TILE_CACHE, pwa.tiles)]);
    if (run !== countRun || pwa.downloading) return refreshOfflineUi();
    [pwa.photosCached, pwa.tilesCached] = counts;
  } catch (e) { /* Cache API non disponibile */ }
  await refreshStorageInfo();
  refreshOfflineUi();
}

async function refreshStorageInfo() {
  try {
    if (navigator.storage?.persisted) pwa.persisted = await navigator.storage.persisted();
    if (navigator.storage?.estimate) pwa.usageMB = ((await navigator.storage.estimate()).usage / 1e6).toFixed(1);
  } catch (e) { /* non disponibile */ }
}

/** Chiede al browser di non cancellare la copia offline quando manca spazio */
async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch (e) { /* non disponibile */ }
  await refreshStorageInfo();
  refreshOfflineUi();
}

// Scarica le foto e i riquadri della mappa dei sentieri (solo quelli che mancano).
// I riquadri vanno a due alla volta, per non pesare sul server gratuito di OpenTopoMap.
async function downloadAll() {
  if (!('caches' in window) || location.protocol === 'file:') {
    showToast('Apri la guida dal sito web per salvarla offline');
    return;
  }
  if (pwa.downloading) return;
  if (!navigator.onLine) { showToast('Serve una connessione: riprova quando sei online'); return; }
  // Subito «occupato», prima di ogni attesa: un doppio tocco non fa partire due download
  pwa.downloading = true;
  countRun++; // un conteggio già in corso non tocca più i numeri del download
  refreshOfflineUi();
  let failed = 0;
  let full = false; // memoria del telefono piena
  let broken = false; // copia offline non disponibile (navigazione privata, spazio bloccato)
  const fetchInto = async (cache, url, init) => {
    const abs = new URL(url, location.href).href;
    if (await cache.match(abs)) return true;
    const resp = await fetch(abs, init);
    if (!resp.ok) throw new Error(String(resp.status));
    try {
      await cache.put(abs, resp);
    } catch (e) {
      if (e && e.name === 'QuotaExceededError') full = true;
      throw e;
    }
    return true;
  };
  try {
    if (!pwa.listsLoaded) await loadOfflineLists();
    if (!pwa.listsLoaded) {
      // Elenco di foto o mappe non arrivato: niente «tutto salvato» falso (il finally riconta)
      showToast('Elenco dei file da scaricare non disponibile: riprova con una connessione migliore');
      return;
    }
    const photoCache = await caches.open(IMAGE_CACHE);
    pwa.photosCached = 0;
    for (const u of pwa.photos) {
      if (full) break; // memoria piena: inutile scaricare il resto
      try { await fetchInto(photoCache, u); pwa.photosCached++; } catch (e) { failed++; }
      refreshOfflineUi();
    }
    const tileCache = await caches.open(OFFLINE_TILE_CACHE);
    pwa.tilesCached = 0;
    const queue = pwa.tiles.slice();
    const worker = async () => {
      while (queue.length && !full) {
        const u = queue.shift();
        try { await fetchInto(tileCache, u, { mode: 'cors' }); pwa.tilesCached++; } catch (e) { failed++; }
        refreshOfflineUi();
      }
    };
    await Promise.all([worker(), worker()]);
  } catch (e) {
    broken = true;
  } finally {
    pwa.downloading = false;
    await requestPersistence();
    // Numeri veri, contati nella copia salvata
    await countCachedOffline();
  }
  if (broken) showToast('Questo browser non permette di salvare la guida (navigazione privata o spazio bloccato)');
  else if (full) showToast('Memoria del telefono piena: libera spazio e riprova');
  else if (failed) showToast(`Salvati ${pwa.photosCached + pwa.tilesCached} file, ${failed} non riusciti: riprova con una connessione migliore`);
  else showToast('Foto e mappe disponibili offline ✓');
}

function updateOnlineIndicator() {
  const badge = document.getElementById('offline-status-badge');
  const label = document.getElementById('offline-label');
  const dot = document.getElementById('offline-dot');
  if (!badge || !label || !dot) return;
  const base = 'whitespace-nowrap inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-[11px] font-semibold px-2 sm:px-2.5 py-1 rounded-full bg-stone-800 border border-stone-700 hover:border-stone-500 ';
  if (!navigator.onLine) {
    label.textContent = 'Offline';
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    badge.className = base + 'text-amber-300';
    badge.title = pwa.swReady ? 'Stai usando la copia salvata sul dispositivo (tocca per i dettagli)' : 'Connessione assente: alcune parti potrebbero non caricarsi';
  } else if (pwa.swReady && offlineComplete()) {
    label.textContent = 'Pronta offline';
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    badge.className = base + 'text-emerald-400';
    badge.title = 'Pagine, foto e mappe sono salvate sul dispositivo (tocca per i dettagli)';
  } else if (pwa.swReady) {
    label.textContent = 'Offline parziale';
    dot.className = 'w-2 h-2 rounded-full bg-orange-400';
    badge.className = base + 'text-orange-300';
    badge.title = 'Le pagine sono salvate; foto e mappe vanno scaricate (tocca per i dettagli)';
  } else {
    label.textContent = 'Online';
    dot.className = 'w-2 h-2 rounded-full bg-stone-500';
    badge.className = base + 'text-stone-300';
    badge.title = 'Copia offline non ancora disponibile';
  }
}

// Pannello "Copia offline" (si apre toccando il bollino in alto)
function initOfflineDialog() {
  const dialog = document.getElementById('offline-dialog');
  const badge = document.getElementById('offline-status-badge');
  if (!dialog || !badge) return;
  badge.addEventListener('click', async () => {
    await countCachedOffline();
    dialog.showModal();
  });
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
}

export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const showInstallButton = show => document.getElementById('install-app-btn')?.classList.toggle('hidden', !show);

/** Vero se il browser permette di installare con un tocco (Chrome, Edge su Android e computer) */
export const canPromptInstall = () => !!pwa.installPrompt;

export async function installApp() {
  if (pwa.installPrompt) {
    pwa.installPrompt.prompt();
    const { outcome } = await pwa.installPrompt.userChoice;
    pwa.installPrompt = null;
    if (outcome === 'accepted') showInstallButton(false);
    document.dispatchEvent(new CustomEvent('install-changed'));
  } else {
    // iPhone e browser senza installazione automatica: istruzioni passo passo
    const target = `${BASE}aiuto/#installa`;
    if (location.pathname === `${BASE}aiuto/`) document.getElementById('installa')?.scrollIntoView({ behavior: 'smooth' });
    else location.href = target;
  }
}

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  pwa.installPrompt = e;
  showInstallButton(!isStandalone());
  document.dispatchEvent(new CustomEvent('install-changed'));
});
window.addEventListener('appinstalled', () => {
  showInstallButton(false);
  requestPersistence();
  document.dispatchEvent(new CustomEvent('install-changed'));
  showToast('Guida installata! La trovi tra le app ⛰️');
});

// --- Compatibilità con i vecchi link della versione 2.2 (#/via/<id>, #/vie...) ---
function redirectLegacyHash() {
  const m = /^#\/(via\/[^/?]+|vie|introduzione)(?:\/([^?]+))?(\?.*)?$/.exec(location.hash);
  if (!m) return false;
  let target = `${BASE}${m[1]}/`;
  if (m[1] === 'introduzione' && m[2]) target += `#${m[2]}`;
  if (m[1] === 'vie' && m[3]) target += m[3];
  location.replace(target);
  return true;
}

// --- Tema chiaro / scuro ----------------------------------------------------------
// Preferenza: auto (segue il telefono) → scuro → chiaro. Salvata sul dispositivo.
const THEME_KEY = storeKey('theme');
const THEME_LABEL = { auto: 'automatico', dark: 'scuro', light: 'chiaro' };
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(pref) {
  const dark = pref === 'dark' || (pref === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.themePref = pref;
  document.querySelectorAll('[data-theme-icon]').forEach(el => el.classList.toggle('hidden', el.dataset.themeIcon !== pref));
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.title = `Tema ${THEME_LABEL[pref]} (tocca per cambiare)`;
  const lbl = document.querySelector('[data-more-theme-label]');
  if (lbl) lbl.textContent = `${THEME_LABEL[pref][0].toUpperCase()}${THEME_LABEL[pref].slice(1)}`;
}

// Menu «⋯» del telefono: condividi, tema, guida d'uso, copia offline
function initMoreMenu() {
  const btn = document.getElementById('more-menu-btn');
  const menu = document.getElementById('more-menu');
  if (!btn || !menu) return;
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', e => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    btn.setAttribute('aria-expanded', String(!menu.hidden));
  });
  // (il tocco su «Tema» clicca il pulsante del tema, fuori dal menu: il menu resta aperto)
  document.addEventListener('click', e => { if (!menu.hidden && !e.target.closest?.('[data-more], #theme-toggle')) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { close(); btn.focus(); } });
  menu.querySelector('[data-more-theme]')?.addEventListener('click', () => document.getElementById('theme-toggle')?.click());
  menu.querySelector('[data-more-offline]')?.addEventListener('click', () => { close(); document.getElementById('offline-status-badge')?.click(); });
  menu.querySelector('[data-share]')?.addEventListener('click', () => setTimeout(close));
}

function initTheme() {
  let pref = document.documentElement.dataset.themePref || 'auto';
  applyTheme(pref);
  darkQuery.addEventListener?.('change', () => { if (pref === 'auto') applyTheme(pref); });
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    pref = pref === 'auto' ? 'dark' : pref === 'dark' ? 'light' : 'auto';
    try { localStorage.setItem(THEME_KEY, pref); } catch (e) { /* storage non disponibile */ }
    applyTheme(pref);
    showToast(`Tema ${THEME_LABEL[pref]}`);
  });
}

// --- Avvio ----------------------------------------------------------------------
function init() {
  if (redirectLegacyHash()) return;
  initTheme();
  initMoreMenu();
  initNews();
  flushReports();

  // Avvisi scaduti dopo l'ultima pubblicazione: nascosti senza aspettare una nuova build
  const today = localDay();
  document.querySelectorAll('[data-alert-until]').forEach(el => {
    if (el.dataset.alertUntil < today) el.hidden = true;
  });
  // Scheda di una via: chiusura scaduta, si vede l'avviso di riserva (se ancora valido)
  document.querySelectorAll('[data-alert-fallback]').forEach(el => {
    const main = el.parentElement.querySelector('[data-alert-badge]');
    if (main?.hidden && !(el.dataset.alertUntil < today)) el.hidden = false;
  });
  // Se in un riquadro di avvisi sono scaduti tutti, sparisce anche il titolo
  document.querySelectorAll('[aria-labelledby="avvisi-title"], section[aria-label="Avvisi sulle condizioni"]').forEach(box => {
    const items = box.querySelectorAll('a, [role="note"]');
    if (items.length && [...items].every(el => el.hidden)) box.hidden = true;
  });

  updateCompletedCounters();
  refreshCompletedButtons();
  initVisitCounts();

  document.getElementById('install-app-btn')?.addEventListener('click', installApp);
  document.querySelectorAll('#offline-photos-btn, [data-offline-download]').forEach(b => b.addEventListener('click', downloadAll));
  initOfflineDialog();
  // Guida installata: si chiede subito di conservare la copia offline
  if (isStandalone()) requestPersistence();
  // "Installa" sempre visibile finché la guida non è installata: con un tocco dove il browser lo
  // permette, altrimenti porta alle istruzioni passo passo
  if (!isStandalone()) showInstallButton(true);

  // Invito a installare nella Home (chiudibile, non torna più)
  const banner = document.getElementById('install-banner');
  if (banner && !isStandalone() && !loadStored(storeKey('install_banner_closed'), false)) {
    banner.hidden = false;
    banner.querySelector('[data-install-banner-close]')?.addEventListener('click', () => {
      banner.hidden = true;
      storeJSON(storeKey('install_banner_closed'), true);
    });
  }

  window.addEventListener('online', updateOnlineIndicator);
  window.addEventListener('offline', updateOnlineIndicator);
  updateOnlineIndicator();

  loadOfflineLists().then(countCachedOffline);

  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  // In sviluppo (astro dev) niente service worker: uno rimasto da «astro preview» sullo
  // stesso indirizzo servirebbe file vecchi
  if (import.meta.env.DEV) {
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    return;
  }
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE })
    .then(reg => reg.update().catch(() => {}))
    .catch(err => console.warn('Service worker non registrato:', err));
  navigator.serviceWorker.ready.then(() => {
    pwa.swReady = true;
    refreshOfflineUi();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // La pagina già aperta resta quella di prima: la nuova versione si vede da quella successiva
    if (hadController) showToast('Nuova versione della guida pronta: la vedi dalla prossima pagina che apri');
  });
}

init();
