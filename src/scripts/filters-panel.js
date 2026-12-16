// Elenco: sul telefono settore, ordine e filtri avanzati stanno in un pannello che sale dal
// basso. Il pulsante «Filtri e ordine» lo apre e mostra quanti filtri sono attivi; sopra
// l'elenco una riga riassume settore e ordine. Da tablet e computer il pannello è sempre
// visibile al suo posto (vedi .filters-panel in global.css) e questo codice non cambia nulla.
import { backCloses } from './back-close.js';

export function initFiltersPanel() {
  const panel = document.getElementById('filters-panel');
  const openBtn = document.getElementById('filters-open');
  if (!panel || !openBtn) return;
  const badge = document.getElementById('filters-badge');
  const summary = document.getElementById('filters-summary');
  const sector = document.getElementById('sector-select');
  const sort = document.getElementById('routes-sort');
  const advCount = document.getElementById('advanced-count');
  const count = document.getElementById('routes-count');
  const showCount = panel.querySelector('[data-filters-count]');

  const label = sel => sel?.selectedOptions[0]?.textContent.trim() || '';
  const refresh = () => {
    const adv = parseInt(advCount?.textContent.replace(/\D/g, '') || '0', 10) || 0;
    const n = (sector && sector.value !== 'all' ? 1 : 0) + (sort && sort.value !== 'guida' ? 1 : 0) + adv;
    if (badge) { badge.hidden = n === 0; badge.textContent = String(n); }
    const total = count?.textContent.trim() || '';
    if (showCount) showCount.textContent = total;
    if (summary) {
      const where = sector && sector.value !== 'all' ? label(sector) : '';
      // Il numero delle schede è già scritto sopra («27 schede trovate»): qui solo settore e ordine
      summary.textContent = [where, label(sort)].filter(Boolean).join(' · ');
    }
  };

  let lastFocus = null;
  // Aperto, il pannello va in fondo alla pagina (fuori dal contenitore animato, che lo
  // terrebbe sotto la barra in basso) e poi torna al suo posto
  const spot = document.createComment('filtri');
  const open = () => {
    lastFocus = document.activeElement;
    panel.replaceWith(spot);
    document.body.append(panel);
    panel.classList.add('is-open');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    openBtn.setAttribute('aria-expanded', 'true');
    document.documentElement.classList.add('filters-lock');
    panel.querySelector('[data-filters-close]')?.focus();
    back.opened();
  };
  const close = () => {
    if (!panel.classList.contains('is-open')) return;
    panel.classList.remove('is-open');
    spot.replaceWith(panel);
    panel.removeAttribute('role');
    panel.removeAttribute('aria-modal');
    openBtn.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('filters-lock');
    (lastFocus || openBtn).focus?.();
    back.closed();
  };
  // «indietro» chiude il pannello e resta sull'elenco
  const back = backCloses(close);

  openBtn.addEventListener('click', open);
  panel.addEventListener('click', e => {
    // tocco sullo sfondo scuro o su un pulsante di chiusura
    if (e.target === panel || e.target.closest?.('[data-filters-close]')) close();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  // Se lo schermo si allarga (telefono girato, finestra ridimensionata) il pannello torna al suo posto
  matchMedia('(min-width: 640px)').addEventListener?.('change', e => { if (e.matches) close(); });

  panel.addEventListener('change', refresh);
  panel.addEventListener('click', () => setTimeout(refresh));
  const obs = new MutationObserver(refresh);
  [count, advCount].forEach(el => el && obs.observe(el, { childList: true, characterData: true, subtree: true }));
  refresh();
}
