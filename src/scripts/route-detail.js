// Scheda via: tiri spuntati e collegamento schizzo <-> relazione dei tiri
import { progress } from './app.js';

export function initRouteDetail() {
  const routeId = document.querySelector('[data-toggle-completed]')?.dataset.toggleCompleted;
  if (!routeId) return;
  const pitches = [...document.querySelectorAll('details[data-pitch]')];

  function refresh() {
    document.querySelectorAll('[data-pitch-toggle]').forEach(btn => {
      const idx = Number(btn.dataset.pitchToggle);
      const done = progress.isPitchDone(routeId, idx);
      btn.setAttribute('aria-pressed', String(done));
      btn.className = 'w-6 h-6 rounded-lg border flex items-center justify-center text-xs font-bold transition ' +
        (done ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-stone-300 text-transparent hover:border-emerald-500');
      const details = btn.closest('details');
      details?.classList.toggle('border-emerald-300', done);
      details?.classList.toggle('bg-emerald-50/20', done);
      details?.classList.toggle('border-stone-200', !done);
    });
    // Sosta evidenziata nello schizzo = tiro aperto
    document.querySelectorAll('[data-sketch-dot]').forEach(dot => {
      const d = pitches[Number(dot.dataset.sketchDot)];
      dot.setAttribute('fill', d && d.open ? '#ea580c' : '#1c1917');
    });
  }

  // Il pulsante ✓ è dentro <summary>: evita che apra/chiuda il tiro
  document.querySelectorAll('[data-pitch-toggle]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      progress.togglePitch(routeId, Number(btn.dataset.pitchToggle));
      refresh();
    });
  });

  pitches.forEach(d => d.addEventListener('toggle', refresh));

  document.querySelectorAll('[data-sketch-pitch]').forEach(g => {
    if (g.dataset.sketchPitch === undefined) return;
    g.addEventListener('click', () => {
      const d = pitches[Number(g.dataset.sketchPitch)];
      if (!d) return;
      d.open = true;
      d.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });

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
  let selected = null;
  let todoOnly = false;
  const isDone = row => progress.isCompleted(row.dataset.climbId);

  function apply() {
    let shown = 0;
    for (const row of rows) {
      const hide = (selected !== null && row.dataset.cragRow !== selected) || (todoOnly && isDone(row));
      row.hidden = hide;
      if (!hide) shown++;
    }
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
    if (title) title.textContent = selected === null ? title.dataset.titleAll : `${label} (${shown})`;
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
  todoBtn?.addEventListener('click', () => { todoOnly = !todoOnly; apply(); });
  document.addEventListener('progress-changed', apply);
  apply();
}
