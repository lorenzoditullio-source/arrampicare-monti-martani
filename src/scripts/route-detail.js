// Scheda via: tiri spuntati e collegamento schizzo <-> relazione dei tiri
import { progress } from './app.js';
import { initSketchView } from './sketch-view.js';

export function initRouteDetail() {
  const routeId = document.querySelector('[data-toggle-completed]')?.dataset.toggleCompleted;
  if (!routeId) return;
  // Relazione a percorso: ogni tiro è una scheda; quella scelta si evidenzia sullo schizzo
  const cards = [...document.querySelectorAll('[data-pitch]')];
  let selected = -1;

  // Sosta toccata nello schizzo → sceglie il tiro e lo porta in vista
  const openPitch = i => {
    if (!cards[i]) return;
    selected = i;
    sketch.clearVariant?.();
    refresh();
    cards[i].scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  // Resta scelto solo l'ultimo elemento toccato: accesa una variante si spegne il tiro scelto
  const onVariant = () => { if (selected >= 0) { selected = -1; refresh(); } };
  const sketch = initSketchView({ routeId, pitchCount: cards.length, isOpen: i => i === selected, openPitch, onVariant });
  const progressText = document.querySelector('[data-pitch-progress]');

  function refresh() {
    let done = 0;
    cards.forEach((card, idx) => {
      const isDone = progress.isPitchDone(routeId, idx);
      if (isDone) done++;
      const btn = card.querySelector('[data-pitch-toggle]');
      btn?.setAttribute('aria-pressed', String(isDone));
      if (btn) {
        btn.className = 'pitch-tick h-8 px-2 shrink-0 rounded-lg border inline-flex items-center gap-1 text-xs font-bold transition ' +
          (isDone ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-stone-300 text-stone-400 hover:border-emerald-500');
        const lbl = btn.querySelector('[data-pitch-tick-label]');
        if (lbl) lbl.textContent = isDone ? 'Salito' : 'Salito?';
      }
      card.classList.toggle('is-done', isDone);
      card.classList.toggle('is-selected', idx === selected);
      card.querySelector('[data-pitch-select]')?.setAttribute('aria-pressed', String(idx === selected));
      const dot = document.querySelector(`[data-pitch-dot="${idx}"]`);
      dot?.classList.toggle('is-done', isDone);
      dot?.classList.toggle('is-selected', idx === selected);
    });
    if (progressText) progressText.textContent = `${done} di ${cards.length}`;
    // Schizzo: tiri saliti, "sei qui", tiro scelto
    sketch.refresh();
  }

  // Tocco sul titolo di un tiro: lo evidenzia sullo schizzo (di nuovo: lo toglie)
  document.querySelectorAll('[data-pitch-select]').forEach(btn => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.pitchSelect);
      selected = selected === i ? -1 : i;
      if (selected >= 0) { sketch.clearVariant?.(); sketch.showPitch?.(i); }
      refresh();
    });
  });

  // Tutta la scheda del tiro (e della variante) si tocca come il suo titolo: anche la
  // descrizione evidenzia il tiro sullo schizzo. Pulsanti e link restano per conto loro;
  // se si sta selezionando del testo non succede niente.
  document.querySelectorAll('[data-pitch], [data-variant-card]').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('button, a, input, select, textarea, summary')) return;
      if (String(window.getSelection?.() || '').trim()) return;
      card.querySelector('[data-pitch-select], [data-variant-select]')?.click();
    });
  });

  document.querySelectorAll('[data-pitch-toggle]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      progress.togglePitch(routeId, Number(btn.dataset.pitchToggle));
    });
  });
  // Spunte cambiate qui, dallo schizzo a tutto schermo o da un'importazione
  document.addEventListener('progress-changed', refresh);

  refresh();
}

// Falesia: grafico "Vie per grado" (salite / da fare), filtro per grado,
// interruttore "Solo vie da fare" e riepilogo delle salite
export function initGradeChart() {
  const chart = document.querySelector('[data-grade-chart]');
  const rows = [...document.querySelectorAll('[data-crag-row]')];
  if (!chart && !rows.length) return;
  const bars = chart ? [...chart.querySelectorAll('[data-grade-bar]')] : [];
  const title = document.querySelector('[data-crag-title]');
  const clear = document.querySelector('[data-crag-clear]');
  const todoBtn = document.querySelector('[data-crag-todo]');
  const empty = document.querySelector('[data-crag-empty]');
  const summary = document.querySelector('[data-crag-summary]');
  // Settori: pulsanti, scheda del settore scelto, titoli nell'elenco, segnaposto sulla mappa
  const sectorBtns = [...document.querySelectorAll('[data-sector-btn]')];
  const sectorCards = [...document.querySelectorAll('[data-sector-card]')];
  const sectorHeads = [...document.querySelectorAll('[data-sector-head]')];
  const sectorClear = document.querySelector('[data-sector-clear]');
  let selected = null;
  let sector = null;
  let todoOnly = false;
  const isDone = row => progress.isCompleted(row.dataset.climbId);

  function apply() {
    let shown = 0;
    for (const row of rows) {
      const hide = (selected !== null && row.dataset.cragRow !== selected) || (todoOnly && isDone(row))
        || (sector !== null && row.dataset.sector !== sector);
      row.hidden = hide;
      if (!hide) shown++;
    }
    // Titolo di un settore: nascosto se non resta nessuna sua via
    for (const head of sectorHeads) head.hidden = !rows.some(r => !r.hidden && r.dataset.sector === head.dataset.sectorHead);
    for (const btn of sectorBtns) btn.setAttribute('aria-pressed', String(btn.dataset.sectorBtn === sector));
    for (const card of sectorCards) card.hidden = card.dataset.sectorCard !== sector;
    if (sectorClear) sectorClear.hidden = sector === null;
    for (const bar of bars) {
      const on = bar.dataset.gradeBar === selected;
      bar.setAttribute('aria-pressed', String(on));
      bar.style.opacity = selected !== null && !on ? '0.35' : '';
      // Parte piena = vie salite
      const of = rows.filter(r => r.dataset.cragRow === bar.dataset.gradeBar);
      if (!of.length) continue;
      const done = of.filter(isDone).length;
      const label = bar.querySelector('[data-bar-label]');
      if (label) label.textContent = `${done}/${of.length}`;
      const doneEl = bar.querySelector('[data-bar-done]');
      if (doneEl) doneEl.style.height = `${(done / of.length) * 100}%`;
      const base = bar.getAttribute('aria-label').split(':')[0];
      bar.setAttribute('aria-label', `${base}: ${done} salite su ${of.length}`);
    }
    const label = bars.find(b => b.dataset.gradeBar === selected)?.dataset.gradeLabel;
    const sectorName = sectorBtns.find(b => b.dataset.sectorBtn === sector)?.dataset.sectorName;
    const parts = [sectorName, label].filter(Boolean);
    if (title) title.textContent = parts.length ? `${parts.join(' · ')} (${shown})` : title.dataset.titleAll;
    if (clear) clear.hidden = selected === null;
    if (todoBtn) todoBtn.setAttribute('aria-pressed', String(todoOnly));
    if (empty) empty.hidden = shown > 0 || !rows.length;

    if (summary) {
      const done = rows.filter(isDone).length;
      summary.querySelector('[data-crag-summary-bar]').style.width = `${rows.length ? (done / rows.length) * 100 : 0}%`;
      const next = rows.filter(r => !isDone(r) && r.dataset.cragRow !== '' && r.dataset.cragRow !== 'progetto')
        .sort((a, b) => Number(a.dataset.cragRow) - Number(b.dataset.cragRow))[0];
      const text = summary.querySelector('[data-crag-next]');
      if (done === 0) text.textContent = 'Spunta le vie che hai salito nell\'elenco qui sotto.';
      else if (next) text.textContent = `La più facile che ti manca: ${next.dataset.name} (${next.dataset.grade})`;
      else text.textContent = 'Le hai salite tutte! 🎉';
    }
  }

  bars.forEach(bar => bar.addEventListener('click', () => {
    if (bar.disabled) return;
    selected = selected === bar.dataset.gradeBar ? null : bar.dataset.gradeBar;
    apply();
  }));
  clear?.addEventListener('click', () => { selected = null; apply(); });
  const pickSector = key => {
    sector = key;
    apply();
    document.dispatchEvent(new CustomEvent('crag-sector-shown', { detail: sector }));
  };
  sectorBtns.forEach(btn => btn.addEventListener('click', () => pickSector(sector === btn.dataset.sectorBtn ? null : btn.dataset.sectorBtn)));
  sectorClear?.addEventListener('click', () => pickSector(null));
  // Segnaposto toccato sulla mappa: si mostra il settore e la pagina sale fino alla sua scheda
  document.addEventListener('crag-sector-pick', e => {
    pickSector(e.detail);
    const card = sectorCards.find(c => c.dataset.sectorCard === e.detail);
    card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
  // «Sulla mappa»: la pagina scende fino alla mappa dell'avvicinamento
  document.querySelectorAll('[data-sector-map]').forEach(b => b.addEventListener('click', () => {
    document.querySelector('[data-approach]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
  todoBtn?.addEventListener('click', () => { todoOnly = !todoOnly; apply(); });
  document.addEventListener('progress-changed', apply);
  apply();
}

// Falesia: foto dei settori con le vie numerate. Toccando una via sulla foto si accende
// la sua riga nell'elenco (e viceversa); le vie salite diventano grigie; «Ingrandisci»
// mostra la foto a tutto schermo.
export function initTopo() {
  const figures = [...document.querySelectorAll('[data-topo]')];
  if (!figures.length) return;
  const routes = [...document.querySelectorAll('[data-topo-route]')];
  const rows = [...document.querySelectorAll('[data-crag-index]')];
  let on = null;

  const paintDone = () => routes.forEach(g => g.classList.toggle('is-done', !!g.dataset.climbId && progress.isCompleted(g.dataset.climbId)));
  const select = (index, from) => {
    on = on === index ? null : index;
    routes.forEach(g => g.classList.toggle('is-on', g.dataset.topoRoute === on));
    document.querySelectorAll('.topo-svg').forEach(svg => svg.classList.toggle('has-sel', on !== null && !!svg.querySelector(`[data-topo-route="${on}"]`)));
    rows.forEach(r => r.classList.toggle('is-topo-on', r.dataset.cragIndex === on));
    if (on === null) return;
    if (from === 'topo') {
      const row = rows.find(r => r.dataset.cragIndex === on && !r.hidden);
      if (row && !document.querySelector('.topo-figure.is-full')) row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      const fig = figures.find(f => !f.closest('[hidden]') && f.querySelector(`[data-topo-route="${on}"]`));
      fig?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };
  routes.forEach(g => {
    g.addEventListener('click', () => select(g.dataset.topoRoute, 'topo'));
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(g.dataset.topoRoute, 'topo'); } });
  });
  // Riga dell'elenco toccata (non la spunta): si accende la via sulla foto, se la foto è aperta
  rows.forEach(r => r.addEventListener('click', e => {
    if (e.target.closest('button, a')) return;
    const visible = routes.some(g => g.dataset.topoRoute === r.dataset.cragIndex && !g.closest('[hidden]'));
    if (visible) select(r.dataset.cragIndex, 'row');
  }));

  // Tutto schermo
  // La foto passa in fondo alla pagina mentre è a tutto schermo (la pagina ha un'animazione
  // che altrimenti la terrebbe dentro la scheda) e poi torna al suo posto
  const spots = new Map();
  const close = fig => {
    spots.get(fig)?.replaceWith(fig);
    spots.delete(fig);
    fig.classList.remove('is-full');
    document.documentElement.classList.remove('topo-lock');
    const btn = fig.querySelector('[data-topo-full]');
    btn.setAttribute('aria-pressed', 'false');
    btn.querySelector('[data-topo-full-label]').textContent = '⤢ Ingrandisci';
  };
  figures.forEach(fig => fig.querySelector('[data-topo-full]')?.addEventListener('click', () => {
    if (fig.classList.contains('is-full')) { close(fig); return; }
    const spot = document.createComment('topo');
    fig.replaceWith(spot);
    spots.set(fig, spot);
    document.body.append(fig);
    fig.classList.add('is-full');
    document.documentElement.classList.add('topo-lock');
    // A tutto schermo, con la rete, la foto alla piena risoluzione sostituisce quella normale
    const img = fig.querySelector('img[data-hires]');
    if (img && navigator.onLine !== false) {
      const big = new Image();
      big.decoding = 'async';
      big.onload = () => { if (img.isConnected) img.src = big.src; };
      big.src = img.dataset.hires;
      delete img.dataset.hires;
    }
    const btn = fig.querySelector('[data-topo-full]');
    btn.setAttribute('aria-pressed', 'true');
    btn.querySelector('[data-topo-full-label]').textContent = '✕ Chiudi';
  }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') figures.filter(f => f.classList.contains('is-full')).forEach(close); });

  document.addEventListener('progress-changed', paintDone);
  paintDone();
}

