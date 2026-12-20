// Home: mappa in alto con i bottoni del meteo, della pioggia e degli avvisi; linguette
// Oggi · Pareti · Guida; «Mappa grande» a tutto schermo; scheda del pin toccato. Sul computer
// la rotella ingrandisce la mappa e il bordo della mappa allarga o stringe il pannello.
// La linguetta aperta sta nell'indirizzo (#pareti, #guida): «indietro» torna a quella di prima.
import { initMap } from './map.js';
import { backCloses } from './back-close.js';
import { loadStored, storeJSON, isStandalone, canPromptInstall, installApp } from './app.js';
import { storeKey } from '../lib/store.js';
import { localDay } from '../lib/alerts.js';
import { weatherKind } from '../lib/weather.js';

const TABS = ['oggi', 'pareti', 'guida'];
const round = v => (v === null || v === undefined ? '–' : Math.round(v));

export function initHome() {
  const root = document.querySelector('[data-home]');
  if (!root) return;
  const tabs = [...root.querySelectorAll('[data-home-tab]')];
  const panels = Object.fromEntries(TABS.map(t => [t, root.querySelector(`[data-home-panel="${t}"]`)]));
  const tabBar = root.querySelector('[data-home-tabs]');
  const mapBox = root.querySelector('[data-home-map]');

  // --- Linguette -------------------------------------------------------------------------
  let current = 'oggi';
  // Le linguette ferme sotto la barra in alto: cambiando, il contenuto riparte da lì
  const tabsStuck = () => tabBar.getBoundingClientRect().top <= parseFloat(getComputedStyle(tabBar).top) + 1 && window.scrollY > 0;
  function show(tab, { focus = false } = {}) {
    if (!TABS.includes(tab)) tab = 'oggi';
    const stuck = tabsStuck();
    current = tab;
    tabs.forEach(a => {
      const on = a.dataset.homeTab === tab;
      a.setAttribute('aria-selected', String(on));
      a.tabIndex = on ? 0 : -1;
      if (on && focus) a.focus();
    });
    TABS.forEach(t => { panels[t].hidden = t !== tab; });
    if (stuck) window.scrollTo({ top: window.scrollY + panels[tab].getBoundingClientRect().top - tabBar.getBoundingClientRect().bottom, behavior: 'instant' });
  }
  const tabOf = hash => {
    const id = decodeURIComponent((hash || '').slice(1));
    if (!id) return { tab: 'oggi' };
    if (TABS.includes(id)) return { tab: id };
    const el = document.getElementById(id);
    const panel = el?.closest('[data-home-panel]');
    return panel ? { tab: panel.dataset.homePanel, el } : null;
  };
  function fromLocation({ scroll = false } = {}) {
    const t = tabOf(location.hash);
    if (!t) return;
    show(t.tab);
    if (scroll && t.el) t.el.scrollIntoView({ block: 'start' });
  }
  tabs.forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      const tab = a.dataset.homeTab;
      if (tab === current) return;
      const hash = tab === 'oggi' ? location.pathname + location.search : `#${tab}`;
      try { history.pushState({ homeTab: tab }, '', hash); } catch { /* cronologia non disponibile */ }
      show(tab);
    });
    // Frecce della tastiera fra le linguette
    a.addEventListener('keydown', e => {
      const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      const next = tabs[(tabs.indexOf(a) + k + tabs.length) % tabs.length];
      next.click();
      next.focus();
    });
  });
  // Un link interno (es. «2 avvisi» → #avvisi-title) apre la linguetta giusta e ci scorre
  root.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]:not([data-home-tab])');
    if (!a || e.defaultPrevented || !tabOf(a.getAttribute('href'))) return;
    e.preventDefault();
    if (location.hash !== a.getAttribute('href')) {
      try { history.pushState(null, '', a.getAttribute('href')); } catch { /* cronologia non disponibile */ }
    }
    fromLocation({ scroll: true });
  });
  window.addEventListener('hashchange', () => fromLocation({ scroll: true }));
  window.addEventListener('popstate', () => fromLocation());
  fromLocation({ scroll: true });

  // --- Avvisi: tolti quelli scaduti dopo la pubblicazione ---------------------------------
  const today = localDay();
  const alerts = [...root.querySelectorAll('[data-home-alert-list] [data-alert-until]')].filter(a => a.dataset.alertUntil < today);
  if (alerts.length) {
    const left = root.querySelectorAll('[data-home-alert-list] > a').length - alerts.length;
    const chip = root.querySelector('[data-home-alerts]');
    const badge = root.querySelector('[data-home-alerts-badge]');
    if (chip) {
      chip.hidden = left <= 0;
      chip.querySelector('[data-home-alerts-text]').textContent = left === 1 ? '1 avviso' : `${left} avvisi`;
    }
    if (badge) { badge.hidden = left <= 0; badge.textContent = String(left); badge.setAttribute('aria-label', `${left} avvisi`); }
  }

  // --- Novità: la riga si chiude e non torna fino alla prossima ---------------------------
  const news = root.querySelector('[data-home-news]');
  if (news) {
    const key = storeKey('home_news_closed');
    if (loadStored(key, '') === news.dataset.homeNews) news.hidden = true;
    news.querySelector('[data-home-news-close]').addEventListener('click', () => {
      news.hidden = true;
      storeJSON(key, news.dataset.homeNews);
    });
  }

  // --- Installa sul telefono: con un tocco dove il browser lo permette ---------------------
  const install = root.querySelector('[data-home-install]');
  if (install) {
    if (isStandalone()) install.hidden = true;
    install.addEventListener('click', e => {
      if (!canPromptInstall()) return;
      e.preventDefault();
      installApp();
    });
  }

  if (mapBox) initHomeMap(root, mapBox);
}

function initHomeMap(root, box) {
  const sheet = document.getElementById('pin-sheet');
  const canSheet = sheet && typeof sheet.showModal === 'function';
  const sheetBack = canSheet ? backCloses(() => sheet.close()) : null;
  let marked = null;

  function mark(marker) {
    marked?.getElement()?.classList.remove('home-pin-on');
    marked = marker;
    marker?.getElement()?.classList.add('home-pin-on');
  }

  function openPin(p, marker) {
    mark(marker);
    if (!canSheet) { location.href = p.routesHref || p.directionsHref; return; }
    const $ = s => sheet.querySelector(s);
    const sector = p.kind === 'settore';
    $('[data-pin-code]').textContent = p.code;
    $('[data-pin-kind]').textContent = sector ? 'Settore' : 'Parcheggio';
    $('[data-pin-title]').textContent = p.title;
    $('[data-pin-subtitle]').textContent = p.subtitle || '';
    $('[data-pin-subtitle]').hidden = !p.subtitle;
    const routes = $('[data-pin-routes]');
    routes.hidden = !p.routesHref;
    if (p.routesHref) {
      routes.href = p.routesHref;
      routes.textContent = p.routesCount ? `Vedi le ${p.routesCount} ${p.routesCount === 1 ? 'scheda' : 'schede'}` : 'Vedi le schede del settore';
    }
    $('[data-pin-nav]').href = p.directionsHref;
    sheet.showModal();
    sheetBack.opened();
  }
  if (canSheet) {
    sheet.addEventListener('close', () => { sheetBack.closed(); });
    sheet.querySelector('[data-pin-close]').addEventListener('click', () => sheet.close());
    sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  }

  const m = initMap({ onPoint: openPin });
  if (!m) return;
  const { map, markers, points, L, touch } = m;
  // Radar della pioggia sulla mappa quando piove sulle pareti (home-radar.js)
  import('./home-radar.js').then(r => r.initHomeRadar({ map, L, box, root, points })).catch(() => {});

  // --- Rotella ---------------------------------------------------------------------------
  // Con mappa e pannello affiancati (computer, da 1024 px) la mappa sta ferma e la pagina
  // scorre a destra: la rotella ingrandisce la mappa. Più stretto la mappa sta in cima alla
  // pagina e la rotella fa scorrere la pagina; in «Mappa grande» ingrandisce sempre.
  const wide = window.matchMedia('(min-width: 1024px)');
  function syncWheel() { map.scrollWheelZoom[wide.matches || box.classList.contains('is-full') ? 'enable' : 'disable'](); }
  syncWheel();
  wide.addEventListener?.('change', syncWheel);
  initSideResize(box, map, wide);

  // --- Mappa grande ----------------------------------------------------------------------
  const fullBack = backCloses(() => setFull(false));
  let locMarker = null;
  function setFull(on) {
    if (box.classList.contains('is-full') === on) return;
    box.classList.toggle('is-full', on);
    document.documentElement.classList.toggle('home-map-open', on);
    if (touch) { if (on) map.dragging.enable(); else map.dragging.disable(); }
    syncWheel();
    setTimeout(() => map.invalidateSize(), 0);
    if (on) { fullBack.opened(); box.querySelector('[data-map-full-close]').focus(); }
    else { fullBack.closed(); box.querySelector('[data-map-full-open]')?.focus({ preventScroll: true }); }
  }
  box.querySelector('[data-map-full-open]').addEventListener('click', () => setFull(true));
  box.querySelector('[data-map-full-close]').addEventListener('click', () => setFull(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && box.classList.contains('is-full') && !sheet?.open) setFull(false); });
  box.querySelector('[data-map-locate]').addEventListener('click', () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(pos => {
      const at = [pos.coords.latitude, pos.coords.longitude];
      locMarker?.remove();
      locMarker = L.circleMarker(at, { radius: 8, color: '#fff', weight: 3, fillColor: '#1d4ed8', fillOpacity: 1 }).addTo(map);
      map.setView(at, Math.max(map.getZoom(), 14));
    }, () => {}, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });

  // --- Pareti: l'area toccata si vede sulla mappa ----------------------------------------
  root.querySelectorAll('[data-home-area-show]').forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.homeAreaShow;
    root.querySelectorAll('[data-home-area-show]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
    const i = points.findIndex(p => p.kind === 'settore' && p.sector === id);
    if (i < 0) return;
    mark(markers[i]);
    map.setView([points[i].lat, points[i].lng], Math.max(map.getZoom(), 13), { animate: true });
    // Sul telefono la mappa sta sopra: ci si torna
    if (box.getBoundingClientRect().bottom < 80) window.scrollTo({ top: 0, behavior: 'smooth' });
  }));

  // --- Bottoni sulla mappa: meteo di oggi e pioggia misurata -----------------------------
  const chip = root.querySelector('[data-home-weather]');
  root.addEventListener('weather-ready', e => {
    const d = e.detail?.days?.find(x => x.date === localDay());
    if (!chip || !d) return;
    chip.querySelector('[data-home-weather-text]').textContent = `${round(d.tmax)}° / ${round(d.tmin)}°${d.rain === null ? '' : ` · pioggia ${d.rain}%`}`;
    chip.setAttribute('aria-label', `Meteo di oggi: ${weatherKind(d.code).label}, massima ${round(d.tmax)} gradi, minima ${round(d.tmin)}`);
    chip.hidden = false;
  });
  const rain = root.querySelector('[data-home-rain]');
  root.addEventListener('stations-ready', e => {
    if (!rain || !e.detail?.headline) return;
    rain.querySelector('[data-home-rain-text]').textContent = e.detail.headline;
    rain.hidden = false;
  });
  // «Pioggia misurata»: dal bottone si apre il dettaglio delle stazioni
  rain?.addEventListener('click', () => {
    const d = root.querySelector('[data-st-details]');
    if (d) d.open = true;
  });
}

// --- Computer: larghezza del pannello a destra -------------------------------------------
// Il bordo tra la mappa e il pannello si trascina col mouse (o si sposta con le frecce,
// arrivandoci con Tab): il pannello va da 352 px al 60% della pagina, al massimo 800 px.
// La misura resta sul dispositivo; il doppio clic torna a quella di partenza (30rem).
const SIDE_MIN = 352;
const SIDE_MAX = 800;
const SIDE_STEP = 32;

function initSideResize(box, map, wide) {
  const handle = box.querySelector('[data-home-resize]');
  const main = box.closest('.home-main');
  if (!handle || !main) return;
  const key = storeKey('home_side_w');
  let pref = Math.round(Number(loadStored(key, 0))) || 0;   // 0 = misura di partenza
  const max = () => Math.max(SIDE_MIN, Math.min(SIDE_MAX, Math.round(main.clientWidth * 0.6)));
  const clamp = px => Math.round(Math.min(max(), Math.max(SIDE_MIN, px)));
  const now = () => Math.round(main.getBoundingClientRect().right - box.getBoundingClientRect().right);
  let frame = 0;

  // La mappa cambia misura: Leaflet la ridisegna tenendo fermo il centro
  function apply(px) {
    if (px) main.style.setProperty('--home-side-w', `${clamp(px)}px`);
    else main.style.removeProperty('--home-side-w');
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      map.invalidateSize({ debounceMoveend: true });
      if (wide.matches) handle.setAttribute('aria-valuenow', String(now()));
    });
  }
  function save(px) {
    pref = px ? clamp(px) : 0;
    storeJSON(key, pref || null);
    apply(pref);
  }
  // Finestra più stretta: il pannello si stringe, ma la misura scelta resta per dopo
  function sync() {
    handle.setAttribute('aria-valuemin', String(SIDE_MIN));
    handle.setAttribute('aria-valuemax', String(max()));
    apply(pref);
  }
  sync();
  window.addEventListener('resize', sync);
  wide.addEventListener?.('change', sync);

  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !wide.matches) return;
    e.preventDefault();
    handle.setPointerCapture?.(e.pointerId);
    const right = main.getBoundingClientRect().right;
    const grab = right - e.clientX - now();   // quanto lontano dal bordo si è preso
    let last = 0;
    document.documentElement.classList.add('home-resizing');
    const move = ev => { last = Math.max(1, right - ev.clientX - grab); apply(last); };   // 0 vorrebbe dire «misura di partenza»
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      document.documentElement.classList.remove('home-resizing');
      if (last) save(last);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  handle.addEventListener('dblclick', () => save(0));
  handle.addEventListener('keydown', e => {
    const d = { ArrowLeft: SIDE_STEP, ArrowRight: -SIDE_STEP }[e.key];
    if (!d || !wide.matches) return;
    e.preventDefault();
    save(now() + d);
  });
}
