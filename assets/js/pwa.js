// =====================================================================
// PWA: service worker, stato offline, installazione, foto per l'offline
// Usa le variabili globali di index.html: routesData, introChapters, showToast
// =====================================================================

// Deve coincidere con IMAGE_CACHE in sw.js
const PWA_IMAGE_CACHE = 'martani-images-v1';

const pwa = {
    swReady: false,          // il service worker controlla la pagina (testi e app offline)
    photosTotal: 0,
    photosCached: 0,
    downloading: false,
    deferredInstallPrompt: null,
};

// Elenco di tutte le immagini usate dalla guida (letto dai dati, nessuna lista da mantenere a mano)
function collectGuideImages() {
    const urls = new Set();
    introChapters.forEach(ch => (ch.images || []).forEach(img => img.url && urls.add(img.url)));
    routesData.forEach(r => {
        if (r.photoUrl) urls.add(r.photoUrl);
        (r.gallery || []).forEach(g => g.url && urls.add(g.url));
    });
    return [...urls];
}

function offlinePhotosLabel() {
    if (!('caches' in window)) return '📥 Foto offline non supportate';
    if (pwa.downloading) return `⏳ Scarico foto… ${pwa.photosCached}/${pwa.photosTotal}`;
    if (pwa.photosTotal && pwa.photosCached >= pwa.photosTotal) return '✓ Foto disponibili offline';
    return `📥 Scarica foto per l'offline (${pwa.photosTotal || '…'} foto, ~13 MB)`;
}

function refreshPhotosButton() {
    const label = document.getElementById('offline-photos-label');
    if (label) label.textContent = offlinePhotosLabel();
}

async function countCachedPhotos() {
    const urls = collectGuideImages();
    pwa.photosTotal = urls.length;
    if (!('caches' in window)) return;
    try {
        const cache = await caches.open(PWA_IMAGE_CACHE);
        const hits = await Promise.all(urls.map(u => cache.match(new URL(u, location.href).href)));
        pwa.photosCached = hits.filter(Boolean).length;
    } catch (e) { /* Cache API non disponibile (es. file://) */ }
    refreshPhotosButton();
}

async function downloadPhotosForOffline() {
    if (!('caches' in window) || location.protocol === 'file:') {
        showToast('Apri la guida dal sito web per salvarla offline');
        return;
    }
    if (pwa.downloading) return;
    const urls = collectGuideImages();
    pwa.photosTotal = urls.length;
    pwa.downloading = true;
    let failed = 0;
    try {
        const cache = await caches.open(PWA_IMAGE_CACHE);
        pwa.photosCached = 0;
        for (const u of urls) {
            const abs = new URL(u, location.href).href;
            try {
                if (!(await cache.match(abs))) {
                    const resp = await fetch(abs, { cache: 'no-cache' });
                    if (!resp.ok) throw new Error(resp.status);
                    await cache.put(abs, resp);
                }
                pwa.photosCached++;
            } catch (e) {
                failed++;
            }
            refreshPhotosButton();
        }
    } finally {
        pwa.downloading = false;
        refreshPhotosButton();
    }
    showToast(failed ? `Scaricate ${pwa.photosCached} foto, ${failed} non riuscite: riprova con una connessione migliore` : 'Tutte le foto sono disponibili offline ✓');
}

function updateOnlineIndicator() {
    const badge = document.getElementById('offline-status-badge');
    const label = document.getElementById('offline-label');
    const dot = document.getElementById('offline-dot');
    if (!label || !dot || !badge) return;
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

// --- Installazione come app --------------------------------------------
function isStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isIOS() {
    return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function showInstallButton(show) {
    const btn = document.getElementById('install-app-btn');
    if (btn) btn.classList.toggle('hidden', !show);
}

async function installApp() {
    if (pwa.deferredInstallPrompt) {
        pwa.deferredInstallPrompt.prompt();
        const { outcome } = await pwa.deferredInstallPrompt.userChoice;
        pwa.deferredInstallPrompt = null;
        if (outcome === 'accepted') showInstallButton(false);
        return;
    }
    if (isIOS()) {
        showToast('Su iPhone: tocca Condividi ⬆️ e poi "Aggiungi alla schermata Home"');
    } else {
        showToast('Usa il menu del browser → "Installa app" o "Aggiungi a schermata Home"');
    }
}

window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    pwa.deferredInstallPrompt = e;
    showInstallButton(!isStandalone());
});

window.addEventListener('appinstalled', () => {
    showInstallButton(false);
    showToast('Guida installata! La trovi tra le app ⛰️');
});

// --- Avvio ----------------------------------------------------------------
function setupOfflineSupport() {
    window.addEventListener('online', updateOnlineIndicator);
    window.addEventListener('offline', updateOnlineIndicator);
    updateOnlineIndicator();

    // Su iPhone non esiste il prompt automatico: mostriamo il pulsante con le istruzioni
    if (isIOS() && !isStandalone()) showInstallButton(true);

    countCachedPhotos();

    if (!('serviceWorker' in navigator) || !window.isSecureContext || location.protocol === 'file:') return;

    navigator.serviceWorker.register('sw.js').then(reg => {
        // Controlla aggiornamenti della guida a ogni apertura
        reg.update().catch(() => {});
    }).catch(err => console.warn('Service worker non registrato:', err));

    navigator.serviceWorker.ready.then(() => {
        pwa.swReady = true;
        updateOnlineIndicator();
    });

    // Quando arriva una nuova versione della guida, avvisa l'utente
    let reloading = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        reloading = true;
        showToast('Guida aggiornata alla nuova versione ✓');
    });
}
