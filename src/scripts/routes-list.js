// Filtri dell'elenco vie: settore, ricerca, tipo, solo salite.
// Lo stato di settore e ricerca resta nell'indirizzo (?settore=...&q=...)
import { progress } from './app.js';

export function initRoutesList() {
  const cards = [...document.querySelectorAll('[data-route-card]')];
  const select = document.getElementById('sector-select');
  const search = document.getElementById('routes-search');
  const filterBtns = [...document.querySelectorAll('[data-filter]')];
  const onlyBtn = document.getElementById('only-completed');
  const countEl = document.getElementById('routes-count');
  const emptyEl = document.getElementById('routes-empty');
  if (!cards.length || !select || !search) return;

  const params = new URLSearchParams(location.search);
  const state = {
    sector: [...select.options].some(o => o.value === params.get('settore')) ? params.get('settore') : 'all',
    q: params.get('q') || '',
    filter: 'all',
    onlyCompleted: false,
  };
  select.value = state.sector;
  search.value = state.q;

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
    const qs = p.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
  }

  function apply() {
    const q = state.q.trim().toLowerCase();
    let visible = 0;
    for (const card of cards) {
      const show =
        (state.sector === 'all' || card.dataset.sector === state.sector) &&
        (!state.onlyCompleted || progress.isCompleted(card.dataset.routeId)) &&
        matchesFilter(card) &&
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
    syncUrl();
  }

  select.addEventListener('change', () => { state.sector = select.value; apply(); });
  search.addEventListener('input', () => { state.q = search.value; apply(); });
  filterBtns.forEach(b => b.addEventListener('click', () => { state.filter = b.dataset.filter; apply(); }));
  onlyBtn.addEventListener('click', () => { state.onlyCompleted = !state.onlyCompleted; apply(); });
  document.getElementById('routes-reset')?.addEventListener('click', () => {
    Object.assign(state, { sector: 'all', q: '', filter: 'all', onlyCompleted: false });
    select.value = 'all';
    search.value = '';
    apply();
  });
  document.addEventListener('progress-changed', () => { if (state.onlyCompleted) apply(); });

  apply();
}
