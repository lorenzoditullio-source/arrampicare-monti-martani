// Elenco vie: settore, ricerca, tipo, solo salite, filtri avanzati (grado da/a, esposizione,
// vie chiuse, difficoltà complessiva, bellezza) e ordinamento. Lo stato resta nell'indirizzo:
// ?settore=...&q=...&tipo=multipitch&gmin=7&gmax=12&esp=E,S&nochiuse=1&dc=AD,D&stelle=3&ordina=vicino
// e sul telefono (gli ultimi filtri tornano riaprendo l'elenco entro 12 ore).
// I filtri attivi sono etichette da togliere con un tocco; se nessuna scheda passa i filtri
// si propone di togliere quello che ne fa tornare di più.
import { progress, loadStored, storeJSON, showToast } from './app.js';
import { closedOn } from '../lib/alerts.js';
import { OVERALL_CLASSES, BEAUTY_MAX, matchesInfoFilter } from '../lib/route-info.js';
import { SORTS, sortBy, distanceKm, distanceText } from '../lib/sorting.js';
import { sunOnWall, sunText, sunLeft } from '../lib/sun.js';
import { parseProfile } from '../lib/horizon.js';
import { storeKey } from '../lib/store.js';
import { searchMatches, searchRank, searchText, searchNormalize } from '../lib/search.js';

const LAST = storeKey('list_state');
const LAST_MAX_AGE = 12 * 60 * 60 * 1000;
// Presentazione del settore chiusa dall'utente: resta chiusa anche le volte dopo
const INTRO_CLOSED = storeKey('sector_intro_closed');
const EXP_NAMES = { N: 'Nord', E: 'Est', S: 'Sud', O: 'Ovest' };

/** Via chiusa oggi (anche con la pagina salvata offline: si confronta con la data di oggi) */
const isClosed = card => closedOn(card.dataset.closedUntil);
const num = v => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));

export function initRoutesList() {
  const grid = document.getElementById('routes-grid');
  const cards = [...document.querySelectorAll('[data-route-card]')];
  const select = document.getElementById('sector-select');
  const search = document.getElementById('routes-search');
  const filterBtns = [...document.querySelectorAll('[data-filter]')];
  const onlyBtn = document.getElementById('only-completed');
  const countEl = document.getElementById('routes-count');
  const emptyEl = document.getElementById('routes-empty');
  if (!cards.length || !select || !search) return;

  const gradeMin = document.getElementById('grade-min');
  const gradeMax = document.getElementById('grade-max');
  const expBtns = [...document.querySelectorAll('[data-exposure-filter]')];
  const hideClosed = document.getElementById('hide-closed');
  const overallBtns = [...document.querySelectorAll('[data-overall-filter]')];
  const beautyMin = document.getElementById('beauty-min');
  const advCount = document.getElementById('advanced-count');
  const advanced = document.getElementById('advanced-filters');
  const sortSel = document.getElementById('routes-sort');
  const sortStatus = document.getElementById('sort-status');
  const chipsBox = document.getElementById('active-filters');
  const suggestBtn = document.getElementById('routes-suggest');
  const intros = [...document.querySelectorAll('[data-sector-intro]')];
  const introClosed = loadStored(INTRO_CLOSED, false) === true;
  for (const intro of intros) {
    intro.open = !introClosed;
    intro.addEventListener('toggle', () => {
      if (intro.hidden) return;
      storeJSON(INTRO_CLOSED, !intro.open);
      for (const other of intros) if (other !== intro) other.open = intro.open;
    });
  }

  // Senza filtri nell'indirizzo tornano gli ultimi usati (entro 12 ore)
  let params = new URLSearchParams(location.search);
  if (!location.search) {
    const last = loadStored(LAST, null);
    if (last && typeof last.qs === 'string' && last.qs && Date.now() - last.at < LAST_MAX_AGE) params = new URLSearchParams(last.qs);
  }
  const state = {
    sector: [...select.options].some(o => o.value === params.get('settore')) ? params.get('settore') : 'all',
    q: params.get('q') || '',
    filter: filterBtns.some(b => b.dataset.filter === params.get('tipo')) ? params.get('tipo') : 'all',
    onlyCompleted: false,
    gmin: num(params.get('gmin')),
    gmax: num(params.get('gmax')),
    exp: (params.get('esp') || '').split(',').filter(x => ['N', 'E', 'S', 'O'].includes(x)),
    noClosed: params.get('nochiuse') === '1',
    dc: (params.get('dc') || '').split(',').filter(x => OVERALL_CLASSES.includes(x)),
    stars: Math.min(BEAUTY_MAX, Math.max(0, parseInt(params.get('stelle'), 10) || 0)),
    sort: SORTS.some(([k]) => k === params.get('ordina')) ? params.get('ordina') : 'guida',
  };
  const EMPTY = { sector: 'all', q: '', filter: 'all', onlyCompleted: false, gmin: null, gmax: null, exp: [], noClosed: false, dc: [], stars: 0 };

  const syncControls = () => {
    select.value = state.sector;
    search.value = state.q;
    if (gradeMin) gradeMin.value = state.gmin ?? '';
    if (gradeMax) gradeMax.value = state.gmax ?? '';
    if (hideClosed) hideClosed.checked = state.noClosed;
    if (beautyMin) beautyMin.value = state.stars ? String(state.stars) : '';
    if (sortSel) sortSel.value = state.sort;
  };
  syncControls();

  const advancedActive = (st = state) => (st.gmin !== null) + (st.gmax !== null) + (st.exp.length > 0) + st.noClosed + (st.dc.length > 0) + (st.stars > 0);
  if (advanced && advancedActive()) advanced.open = true;

  // Via lunga salita, oppure falesia con almeno una via salita
  const isClimbed = card => card.dataset.climbIds
    ? progress.countDone(card.dataset.climbIds.split(' ')) > 0
    : progress.isCompleted(card.dataset.routeId);

  const matchesFilter = (card, f) => {
    switch (f) {
      case 'multipitch': return card.dataset.type === 'multipitch';
      case 'falesia': return card.dataset.type === 'falesia';
      case 'easy': return card.dataset.difficulty === 'facile';
      case 'trad': return card.dataset.protection === 'trad';
      default: return true;
    }
  };

  const matchesAdvanced = (card, st) => {
    // Una falesia va bene se ha almeno una via nell'intervallo scelto
    const g = num(card.dataset.grade);
    const gLow = num(card.dataset.gradeMin) ?? g;
    if (st.gmin !== null && (g === null || g < st.gmin)) return false;
    if (st.gmax !== null && (gLow === null || gLow > st.gmax)) return false;
    if (st.exp.length) {
      const cardExp = (card.dataset.exposure || '').split(' ');
      if (!st.exp.some(e => cardExp.includes(e))) return false;
    }
    if (st.noClosed && isClosed(card)) return false;
    // Difficoltà complessiva e bellezza: le schede senza questi dati non passano il filtro
    return matchesInfoFilter({ overall: card.dataset.overall, beauty: card.dataset.beauty }, { classes: st.dc, minStars: st.stars });
  };

  // La ricerca non guarda maiuscole, accenti, apostrofi (dritti o curvi) e punteggiatura
  const matches = (card, st) =>
    (st.sector === 'all' || card.dataset.sector === st.sector) &&
    (!st.onlyCompleted || isClimbed(card)) &&
    matchesFilter(card, st.filter) &&
    matchesAdvanced(card, st) &&
    searchMatches(card.dataset.search, st.q);

  // --- Filtri attivi come etichette -----------------------------------------------
  const optText = (sel, v) => [...(sel?.options || [])].find(o => o.value === String(v))?.textContent.trim() || String(v);
  function activeChips() {
    const chips = [];
    if (state.sector !== 'all') chips.push({ label: optText(select, state.sector), drop: st => { st.sector = 'all'; } });
    if (state.q.trim()) chips.push({ label: `«${state.q.trim()}»`, drop: st => { st.q = ''; } });
    if (state.filter !== 'all') chips.push({ label: filterBtns.find(b => b.dataset.filter === state.filter)?.textContent.trim() || state.filter, drop: st => { st.filter = 'all'; } });
    if (state.onlyCompleted) chips.push({ label: 'Solo salite', drop: st => { st.onlyCompleted = false; } });
    if (state.gmin !== null) chips.push({ label: optText(gradeMin, state.gmin), drop: st => { st.gmin = null; } });
    if (state.gmax !== null) chips.push({ label: optText(gradeMax, state.gmax).replace(/^a /, 'fino al '), drop: st => { st.gmax = null; } });
    state.exp.forEach(e => chips.push({ label: EXP_NAMES[e], drop: st => { st.exp = st.exp.filter(x => x !== e); } }));
    if (state.noClosed) chips.push({ label: 'Senza vie chiuse', drop: st => { st.noClosed = false; } });
    state.dc.forEach(d => chips.push({ label: `Difficoltà ${d}`, drop: st => { st.dc = st.dc.filter(x => x !== d); } }));
    if (state.stars) chips.push({ label: `${'★'.repeat(state.stars)}${state.stars < BEAUTY_MAX ? ' o più' : ''}`, drop: st => { st.stars = 0; } });
    return chips;
  }
  const copyState = () => ({ ...state, exp: [...state.exp], dc: [...state.dc] });
  const countWith = st => cards.filter(c => matches(c, st)).length;

  function renderChips(chips) {
    if (!chipsBox) return;
    chipsBox.hidden = !chips.length;
    chipsBox.replaceChildren(...chips.map(chip => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'filter-chip';
      b.setAttribute('aria-label', `Togli il filtro ${chip.label}`);
      b.textContent = `${chip.label} ✕`;
      b.addEventListener('click', () => { chip.drop(state); syncControls(); apply(); });
      return b;
    }));
    if (chips.length > 1) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'filter-chip filter-chip-clear';
      all.textContent = 'Togli tutti';
      all.addEventListener('click', () => { Object.assign(state, copyEmpty()); syncControls(); apply(); });
      chipsBox.append(all);
    }
  }
  const copyEmpty = () => ({ ...EMPTY, exp: [], dc: [] });

  // --- Ordinamento ------------------------------------------------------------------
  const original = cards.slice();
  let position = null;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const sunInfo = new Map();
  for (const card of cards) {
    const lat = num(card.dataset.lat), lng = num(card.dataset.lng), az = num(card.dataset.az);
    if (lat === null || lng === null || az === null) continue;
    const info = sunOnWall({ lat, lng, azimuth: az, day: now, step: 10, horizon: parseProfile(card.dataset.hz) });
    sunInfo.set(card, info);
    const el = card.querySelector('[data-card-sun]');
    if (el) { el.textContent = `☀️ ${sunText(info)}`; el.hidden = false; }
  }

  const sortKey = {
    guida: null,
    nome: c => c.dataset.name || '',
    grado: c => num(c.dataset.gradeMin) ?? num(c.dataset.grade),
    avvicinamento: c => num(c.dataset.approachMin),
    bellezza: c => num(c.dataset.beauty),
    sole: c => (sunInfo.has(c) ? sunLeft(sunInfo.get(c), nowMin) : null),
    vicino: c => (position && num(c.dataset.lat) !== null ? distanceKm(position, { lat: num(c.dataset.lat), lng: num(c.dataset.lng) }) : null),
  };
  const DESC = { bellezza: true, sole: true };

  function showDistances() {
    for (const card of cards) {
      const el = card.querySelector('[data-card-distance]');
      if (!el) continue;
      const lat = num(card.dataset.lat), lng = num(card.dataset.lng);
      if (position && lat !== null) { el.textContent = `📍 ${distanceText(distanceKm(position, { lat, lng }))}`; el.hidden = false; }
      else el.hidden = true;
    }
  }

  // Con una ricerca: prima le schede che hanno la parola nel nome, poi quelle del settore,
  // poi le altre; dentro ogni gruppo resta l'ordine scelto
  const names = new Map(cards.map(c => [c, searchText(c.dataset.name)]));
  let sortedFor = null;
  function applySort() {
    const key = sortKey[state.sort];
    let order = key ? sortBy(original, key, { desc: !!DESC[state.sort] }) : original;
    if (searchNormalize(state.q)) order = sortBy(order, c => searchRank({ name: names.get(c), sector: c.dataset.searchSector }, state.q));
    sortedFor = `${state.sort}|${searchNormalize(state.q)}`;
    grid?.append(...order);
  }

  function locate() {
    if (position) { showDistances(); applySort(); return; }
    if (!navigator.geolocation) { failLocate('questo dispositivo non dà la posizione'); return; }
    if (sortStatus) sortStatus.textContent = 'Cerco la tua posizione…';
    navigator.geolocation.getCurrentPosition(p => {
      position = { lat: p.coords.latitude, lng: p.coords.longitude };
      if (sortStatus) sortStatus.textContent = 'Distanze in linea d\'aria dalla tua posizione. La posizione resta sul telefono.';
      showDistances();
      applySort();
    }, err => failLocate(err.code === 1 ? 'permesso negato' : 'posizione non trovata'), { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60 * 1000 });
  }
  function failLocate(why) {
    if (sortStatus) sortStatus.textContent = '';
    showToast(`Posizione non disponibile (${why}): elenco nell'ordine della guida.`);
    state.sort = 'guida';
    if (sortSel) sortSel.value = 'guida';
    applySort();
    syncUrl();
  }

  function syncUrl() {
    const p = new URLSearchParams();
    if (state.sector !== 'all') p.set('settore', state.sector);
    if (state.q.trim()) p.set('q', state.q.trim());
    if (state.filter !== 'all') p.set('tipo', state.filter);
    if (state.gmin !== null) p.set('gmin', state.gmin);
    if (state.gmax !== null) p.set('gmax', state.gmax);
    if (state.exp.length) p.set('esp', state.exp.join(','));
    if (state.noClosed) p.set('nochiuse', '1');
    if (state.dc.length) p.set('dc', state.dc.join(','));
    if (state.stars) p.set('stelle', state.stars);
    if (state.sort !== 'guida') p.set('ordina', state.sort);
    const qs = p.toString();
    // history.state si tiene: con il pannello filtri aperto segna il passo che «indietro» toglie
    history.replaceState(history.state, '', location.pathname + (qs ? `?${qs}` : ''));
    storeJSON(LAST, { qs, at: Date.now() });
  }

  function apply() {
    if (sortedFor !== `${state.sort}|${searchNormalize(state.q)}`) applySort();
    for (const intro of intros) intro.hidden = intro.dataset.sectorIntro !== state.sector;
    let visible = 0;
    for (const card of cards) {
      const show = matches(card, state);
      card.toggleAttribute('data-hidden', !show);
      if (show) visible++;
    }
    countEl.textContent = String(visible);
    emptyEl.classList.toggle('hidden', visible > 0);

    const chips = activeChips();
    renderChips(chips);
    // Nessun risultato: il filtro che, tolto, fa tornare più schede
    if (suggestBtn) {
      let best = null;
      if (!visible) {
        for (const chip of chips) {
          const st = copyState();
          chip.drop(st);
          const n = countWith(st);
          if (n && (!best || n > best.n)) best = { chip, n };
        }
      }
      suggestBtn.hidden = !best;
      if (best) {
        // L'etichetta della ricerca ha già le virgolette («xyz»): non si raddoppiano
        const what = best.chip.label.startsWith('«') ? best.chip.label : `«${best.chip.label}»`;
        suggestBtn.textContent = `Prova senza ${what} (${best.n} ${best.n === 1 ? 'scheda' : 'schede'})`;
        suggestBtn.onclick = () => { best.chip.drop(state); syncControls(); apply(); };
      }
    }

    filterBtns.forEach(b => {
      const on = b.dataset.filter === state.filter;
      b.setAttribute('aria-pressed', String(on));
      b.className = 'shrink-0 px-3.5 py-1.5 min-h-[42px] rounded-xl text-xs font-bold border transition ' +
        (on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400');
    });
    onlyBtn.setAttribute('aria-pressed', String(state.onlyCompleted));
    onlyBtn.className = 'shrink-0 px-3.5 py-1.5 min-h-[42px] rounded-xl text-xs font-bold border transition ' +
      (state.onlyCompleted ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400');
    expBtns.forEach(b => {
      const on = state.exp.includes(b.dataset.exposureFilter);
      b.setAttribute('aria-pressed', String(on));
      b.className = 'px-3 py-2 min-h-[44px] rounded-xl text-xs font-bold border ' +
        (on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200');
    });
    overallBtns.forEach(b => {
      const on = state.dc.includes(b.dataset.overallFilter);
      b.setAttribute('aria-pressed', String(on));
      b.className = 'px-3 py-2 min-h-[44px] rounded-xl text-xs font-bold border ' +
        (on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200');
    });
    if (advCount) advCount.textContent = advancedActive() ? `(${advancedActive()} attivi)` : '';
    syncUrl();
  }

  select.addEventListener('change', () => { state.sector = select.value; apply(); });
  search.addEventListener('input', () => { state.q = search.value; apply(); });
  filterBtns.forEach(b => b.addEventListener('click', () => { state.filter = b.dataset.filter; apply(); }));
  onlyBtn.addEventListener('click', () => { state.onlyCompleted = !state.onlyCompleted; apply(); });
  document.getElementById('routes-reset')?.addEventListener('click', () => {
    Object.assign(state, copyEmpty());
    syncControls();
    apply();
  });
  gradeMin?.addEventListener('change', () => { state.gmin = num(gradeMin.value); apply(); });
  gradeMax?.addEventListener('change', () => { state.gmax = num(gradeMax.value); apply(); });
  hideClosed?.addEventListener('change', () => { state.noClosed = hideClosed.checked; apply(); });
  expBtns.forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.exposureFilter;
    state.exp = state.exp.includes(k) ? state.exp.filter(x => x !== k) : state.exp.concat([k]);
    apply();
  }));
  overallBtns.forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.overallFilter;
    state.dc = state.dc.includes(k) ? state.dc.filter(x => x !== k) : state.dc.concat([k]);
    apply();
  }));
  beautyMin?.addEventListener('change', () => { state.stars = parseInt(beautyMin.value, 10) || 0; apply(); });
  document.getElementById('advanced-reset')?.addEventListener('click', () => {
    Object.assign(state, { gmin: null, gmax: null, exp: [], noClosed: false, dc: [], stars: 0 });
    syncControls();
    apply();
  });
  sortSel?.addEventListener('change', () => {
    state.sort = sortSel.value;
    if (sortStatus) sortStatus.textContent = state.sort === 'sole' ? 'Prima le pareti con più ore di sole da adesso a sera (stima dall\'esposizione).' : '';
    if (state.sort === 'vicino') locate(); else applySort();
    syncUrl();
  });
  document.addEventListener('progress-changed', () => { if (state.onlyCompleted) apply(); });
  // Chiuso il pannello filtri (anche con «indietro») il browser rimette l'indirizzo di quando
  // si era aperto: si riscrive con i filtri scelti nel frattempo
  window.addEventListener('popstate', syncUrl);

  apply();
  if (state.sort === 'vicino') locate(); else applySort();
}
