// Filtri dell'elenco vie: settore, ricerca, tipo, solo salite e filtri avanzati
// (grado da/a, esposizione, vie chiuse). Lo stato resta nell'indirizzo:
// ?settore=...&q=...&gmin=7&gmax=12&esp=E,S&nochiuse=1
import { progress } from './app.js';
import { localDay } from '../lib/alerts.js';

/** Via chiusa oggi: divieto senza fine o che finisce oggi o dopo (anche con la pagina salvata offline) */
export const isClosed = (card, today = localDay()) => {
  const until = card.dataset.closedUntil;
  return !!until && (until === 'sempre' || until >= today);
};

export function initRoutesList() {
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
  const advCount = document.getElementById('advanced-count');
  const advanced = document.getElementById('advanced-filters');

  const params = new URLSearchParams(location.search);
  const num = v => (v === null || v === '' || isNaN(Number(v)) ? null : Number(v));
  const state = {
    sector: [...select.options].some(o => o.value === params.get('settore')) ? params.get('settore') : 'all',
    q: params.get('q') || '',
    filter: 'all',
    onlyCompleted: false,
    gmin: num(params.get('gmin')),
    gmax: num(params.get('gmax')),
    exp: (params.get('esp') || '').split(',').filter(x => ['N', 'E', 'S', 'O'].includes(x)),
    noClosed: params.get('nochiuse') === '1',
  };
  select.value = state.sector;
  search.value = state.q;
  if (gradeMin) gradeMin.value = state.gmin ?? '';
  if (gradeMax) gradeMax.value = state.gmax ?? '';
  if (hideClosed) hideClosed.checked = state.noClosed;

  const advancedActive = () => (state.gmin !== null) + (state.gmax !== null) + (state.exp.length > 0) + state.noClosed;
  if (advanced && advancedActive()) advanced.open = true;

  const matchesAdvanced = card => {
    // Una falesia va bene se ha almeno una via nell'intervallo scelto
    const g = num(card.dataset.grade);
    const gLow = num(card.dataset.gradeMin) ?? g;
    if (state.gmin !== null && (g === null || g < state.gmin)) return false;
    if (state.gmax !== null && (gLow === null || gLow > state.gmax)) return false;
    if (state.exp.length) {
      const cardExp = (card.dataset.exposure || '').split(' ');
      if (!state.exp.some(e => cardExp.includes(e))) return false;
    }
    if (state.noClosed && isClosed(card)) return false;
    return true;
  };

  // Via lunga salita, oppure falesia con almeno una via salita
  const isClimbed = card => card.dataset.climbIds
    ? progress.countDone(card.dataset.climbIds.split(' ')) > 0
    : progress.isCompleted(card.dataset.routeId);

  const matchesFilter = card => {
    switch (state.filter) {
      case 'multipitch': return card.dataset.type === 'multipitch';
      case 'falesia': return card.dataset.type === 'falesia';
      case 'easy': return card.dataset.difficulty === 'facile';
      case 'trad': return card.dataset.protection === 'trad';
      default: return true;
    }
  };

  function syncUrl() {
    const p = new URLSearchParams();
    if (state.sector !== 'all') p.set('settore', state.sector);
    if (state.q.trim()) p.set('q', state.q.trim());
    if (state.gmin !== null) p.set('gmin', state.gmin);
    if (state.gmax !== null) p.set('gmax', state.gmax);
    if (state.exp.length) p.set('esp', state.exp.join(','));
    if (state.noClosed) p.set('nochiuse', '1');
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
  }

  function apply() {
    const q = state.q.trim().toLowerCase();
    let visible = 0;
    for (const card of cards) {
      const show =
        (state.sector === 'all' || card.dataset.sector === state.sector) &&
        (!state.onlyCompleted || isClimbed(card)) &&
        matchesFilter(card) &&
        matchesAdvanced(card) &&
        (!q || card.dataset.search.includes(q));
      card.toggleAttribute('data-hidden', !show);
      if (show) visible++;
    }
    countEl.textContent = String(visible);
    emptyEl.classList.toggle('hidden', visible > 0);

    filterBtns.forEach(b => {
      const on = b.dataset.filter === state.filter;
      b.setAttribute('aria-pressed', String(on));
      b.className = 'shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition ' +
        (on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400');
    });
    onlyBtn.setAttribute('aria-pressed', String(state.onlyCompleted));
    onlyBtn.className = 'shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition ' +
      (state.onlyCompleted ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-400');
    expBtns.forEach(b => {
      const on = state.exp.includes(b.dataset.exposureFilter);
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
    Object.assign(state, { sector: 'all', q: '', filter: 'all', onlyCompleted: false, gmin: null, gmax: null, exp: [], noClosed: false });
    if (gradeMin) gradeMin.value = '';
    if (gradeMax) gradeMax.value = '';
    if (hideClosed) hideClosed.checked = false;
    select.value = 'all';
    search.value = '';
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
  document.getElementById('advanced-reset')?.addEventListener('click', () => {
    Object.assign(state, { gmin: null, gmax: null, exp: [], noClosed: false });
    if (gradeMin) gradeMin.value = '';
    if (gradeMax) gradeMax.value = '';
    if (hideClosed) hideClosed.checked = false;
    apply();
  });
  document.addEventListener('progress-changed', () => { if (state.onlyCompleted) apply(); });

  apply();
}
