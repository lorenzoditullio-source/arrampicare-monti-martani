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
