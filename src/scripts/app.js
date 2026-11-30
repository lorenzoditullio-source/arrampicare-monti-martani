// =====================================================================
// Script comune a tutte le pagine
//  - progressi utente (vie salite, tiri spuntati) in localStorage
//  - messaggi (toast), lightbox foto, copia e condivisione
//  - PWA: service worker, stato offline, installazione, foto per l'offline
// =====================================================================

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
export const progress = {
  completed: (() => {
    const v = loadStored('martani_completed', [], ['martani_v21_completed']);
    return Array.isArray(v) ? v : [];
  })(),
  pitches: (() => {
    const v = loadStored('martani_pitches', {}, ['martani_v21_pitches']);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  })(),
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
    storeJSON('martani_completed', this.completed);
    storeJSON('martani_pitches', this.pitches);
    updateCompletedCounters();
    document.dispatchEvent(new CustomEvent('progress-changed'));
  },
};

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

function share(title, text) {
  const shareUrl = location.href.split('#')[0];
  if (navigator.share) {
    navigator.share({ title, text, url: shareUrl }).catch(() => { /* annullata */ });
  } else {
    copyToClipboard(shareUrl, 'Link copiato negli appunti!');
  }
}

// --- Lightbox -----------------------------------------------------------------
function openLightbox(src, caption) {
  const lb = document.getElementById('photo-lightbox');
  const img = document.getElementById('lightbox-img');
  const cap = document.getElementById('lightbox-caption');
  if (!lb || !img) return;
  img.src = src;
  img.alt = caption || 'Foto';
  if (cap) cap.textContent = caption || '';
  lb.classList.remove('hidden');
}

function closeLightbox() {
  document.getElementById('photo-lightbox')?.classList.add('hidden');
}

// --- Azioni dichiarate nell'HTML con attributi data-* ---------------------------
document.addEventListener('click', e => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;

  const lightboxTrigger = t.closest('[data-lightbox]');
  if (lightboxTrigger) {
    e.preventDefault();
    openLightbox(lightboxTrigger.dataset.lightbox, lightboxTrigger.dataset.caption);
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
    share(shareBtn.dataset.shareTitle || document.title, shareBtn.dataset.shareText || document.title);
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

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') closeLightbox();
  const t = e.target instanceof Element ? e.target : null;
  if ((e.key === 'Enter' || e.key === ' ') && t?.matches('[data-lightbox]')) {
    e.preventDefault();
    openLightbox(t.dataset.lightbox, t.dataset.caption);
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
const IMAGE_CACHE = 'martani-images-v2'; // deve coincidere con integrations/service-worker.mjs
const pwa = { swReady: false, photos: [], photosCached: 0, downloading: false, installPrompt: null };

async function loadPhotoList() {
  try {
    const r = await fetch(`${BASE}offline-images.json`);
    if (r.ok) pwa.photos = await r.json();
  } catch (e) { /* offline e lista non in cache */ }
}

function photosLabel() {
  if (!('caches' in window)) return '📥 Foto offline non supportate';
  if (pwa.downloading) return `⏳ Scarico foto… ${pwa.photosCached}/${pwa.photos.length}`;
  if (pwa.photos.length && pwa.photosCached >= pwa.photos.length) return '✓ Foto disponibili offline';
  return `📥 Scarica foto per l'offline${pwa.photos.length ? ` (${pwa.photos.length} immagini)` : ''}`;
}

function refreshPhotosButton() {
  const label = document.getElementById('offline-photos-label');
  if (label) label.textContent = photosLabel();
}

async function countCachedPhotos() {
  if (!('caches' in window) || !pwa.photos.length) return refreshPhotosButton();
  try {
    const cache = await caches.open(IMAGE_CACHE);
    const hits = await Promise.all(pwa.photos.map(u => cache.match(new URL(u, location.href).href)));
    pwa.photosCached = hits.filter(Boolean).length;
  } catch (e) { /* Cache API non disponibile */ }
  refreshPhotosButton();
}

async function downloadPhotos() {
  if (!('caches' in window) || location.protocol === 'file:') {
    showToast('Apri la guida dal sito web per salvarla offline');
    return;
  }
  if (pwa.downloading) return;
  if (!pwa.photos.length) await loadPhotoList();
  pwa.downloading = true;
  pwa.photosCached = 0;
  let failed = 0;
  try {
    const cache = await caches.open(IMAGE_CACHE);
    for (const u of pwa.photos) {
      const abs = new URL(u, location.href).href;
      try {
        if (!(await cache.match(abs))) {
          const resp = await fetch(abs);
          if (!resp.ok) throw new Error(String(resp.status));
          await cache.put(abs, resp);
        }
        pwa.photosCached++;
      } catch (e) { failed++; }
      refreshPhotosButton();
    }
  } finally {
    pwa.downloading = false;
    refreshPhotosButton();
  }
  showToast(failed
    ? `Scaricate ${pwa.photosCached} foto, ${failed} non riuscite: riprova con una connessione migliore`
    : 'Tutte le foto sono disponibili offline ✓');
}

function updateOnlineIndicator() {
  const badge = document.getElementById('offline-status-badge');
  const label = document.getElementById('offline-label');
  const dot = document.getElementById('offline-dot');
  if (!badge || !label || !dot) return;
  const base = 'whitespace-nowrap inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-semibold px-2.5 py-1 rounded-full bg-stone-800 border border-stone-700 ';
  if (!navigator.onLine) {
    label.textContent = 'Offline';
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    badge.className = base + 'text-amber-300';
    badge.title = pwa.swReady ? 'Stai usando la copia salvata sul dispositivo' : 'Connessione assente: alcune parti potrebbero non caricarsi';
  } else if (pwa.swReady) {
    label.textContent = 'Pronta offline';
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    badge.className = base + 'text-emerald-400';
    badge.title = 'La guida è salvata sul dispositivo e funziona anche senza connessione';
  } else {
    label.textContent = 'Online';
    dot.className = 'w-2 h-2 rounded-full bg-stone-500';
    badge.className = base + 'text-stone-300';
    badge.title = 'Copia offline non ancora disponibile';
  }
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
const THEME_KEY = 'martani_theme';
const THEME_LABEL = { auto: 'automatico', dark: 'scuro', light: 'chiaro' };
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(pref) {
  const dark = pref === 'dark' || (pref === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.themePref = pref;
  document.querySelectorAll('[data-theme-icon]').forEach(el => el.classList.toggle('hidden', el.dataset.themeIcon !== pref));
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.title = `Tema ${THEME_LABEL[pref]} (tocca per cambiare)`;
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

  // Avvisi scaduti dopo l'ultima pubblicazione: nascosti senza aspettare una nuova build
  const today = new Date().toISOString().slice(0, 10);
  document.querySelectorAll('[data-alert-until]').forEach(el => {
    if (el.dataset.alertUntil < today) el.hidden = true;
  });

  updateCompletedCounters();
  refreshCompletedButtons();

  document.getElementById('install-app-btn')?.addEventListener('click', installApp);
  document.getElementById('offline-photos-btn')?.addEventListener('click', downloadPhotos);
  // "Installa" sempre visibile finché la guida non è installata: con un tocco dove il browser lo
  // permette, altrimenti porta alle istruzioni passo passo
  if (!isStandalone()) showInstallButton(true);

  // Invito a installare nella Home (chiudibile, non torna più)
  const banner = document.getElementById('install-banner');
  if (banner && !isStandalone() && !loadStored('martani_install_banner_closed', false)) {
    banner.hidden = false;
    banner.querySelector('[data-install-banner-close]')?.addEventListener('click', () => {
      banner.hidden = true;
      storeJSON('martani_install_banner_closed', true);
    });
  }

  window.addEventListener('online', updateOnlineIndicator);
  window.addEventListener('offline', updateOnlineIndicator);
  updateOnlineIndicator();

  loadPhotoList().then(countCachedPhotos);

  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE })
    .then(reg => reg.update().catch(() => {}))
    .catch(err => console.warn('Service worker non registrato:', err));
  navigator.serviceWorker.ready.then(() => {
    pwa.swReady = true;
    updateOnlineIndicator();
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) showToast('Guida aggiornata alla nuova versione ✓');
  });
}

init();
