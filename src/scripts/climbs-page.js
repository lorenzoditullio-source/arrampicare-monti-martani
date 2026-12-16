// Pagina "Le mie salite": totali, avanzamento per falesia, vie lunghe e copia di sicurezza
import { progress, loadStored, storeJSON, showToast } from './app.js';
import { FRENCH_GRADES } from '../lib/grades.js';
import { backupFile, parseBackup, mergeProgress, replaceProgress, backupFileName } from '../lib/backup.js';
import { emptyAscent, onDay } from '../lib/ascents.js';
import { initDiary } from './diary.js';
import { initShareDay } from './share-day.js';
import { initTransfer } from './transfer.js';
import { storeKey } from '../lib/store.js';

const LAST_BACKUP = storeKey('last_backup');

export function initClimbsPage() {
  const dataEl = document.getElementById('climbs-data');
  if (!dataEl) return;
  const climbs = JSON.parse(dataEl.textContent || '[]');
  const known = new Set(climbs.map(c => c.id));

  const longTodo = document.querySelector('[data-long-todo]');
  let todoOnly = false;

  function render() {
    const done = climbs.filter(c => progress.isCompleted(c.id));
    document.querySelector('[data-total-done]').textContent = String(done.length);
    const totalLabel = document.querySelector('[data-total-label]');
    if (totalLabel) totalLabel.textContent = `${done.length === 1 ? 'via salita' : 'vie salite'} su ${climbs.length}`;
    for (const seg of document.querySelectorAll('[data-band-seg]')) {
      const n = done.filter(c => c.band === seg.dataset.bandSeg).length;
      seg.style.width = done.length ? `${(n / done.length) * 100}%` : '0%';
      document.querySelector(`[data-band-count="${seg.dataset.bandSeg}"]`).textContent = String(n);
    }
    const best = done.filter(c => c.index !== null).sort((a, b) => b.index - a.index)[0];
    const bestEl = document.querySelector('[data-best]');
    bestEl.hidden = !best;
    if (best) bestEl.innerHTML = `Grado più alto salito: <strong class="text-stone-900">${FRENCH_GRADES[best.index]}</strong> · ${escapeHtml(best.name)}`;

    for (const place of document.querySelectorAll('[data-place]')) {
      const ids = place.dataset.progressOf.split(' ').filter(Boolean);
      const n = progress.countDone(ids);
      place.querySelector('[data-place-bar]').style.width = ids.length ? `${(n / ids.length) * 100}%` : '0%';
    }

    let shown = 0;
    for (const row of document.querySelectorAll('[data-long-row]')) {
      const id = row.dataset.longRow;
      const isDone = progress.isCompleted(id);
      row.hidden = todoOnly && isDone;
      if (!row.hidden) shown++;
      const pt = row.querySelector('[data-pitch-text]');
      const total = Number(pt.dataset.pitches);
      const fatti = Array.from({ length: total }, (_, i) => progress.isPitchDone(id, i)).filter(Boolean).length;
      const tiri = `${total} ${total === 1 ? 'tiro' : 'tiri'}`;
      const date = isDone ? progress.ascentOf(id).date : '';
      pt.textContent = isDone ? `salita${date ? ` ${onDay(date)}` : ''} · ${tiri}` : fatti ? `${fatti} di ${total} tiri fatti` : tiri;
      pt.classList.toggle('font-bold', !isDone && fatti > 0);
      pt.classList.toggle('text-amber-800', !isDone && fatti > 0);
    }
    longTodo?.setAttribute('aria-pressed', String(todoOnly));
    const empty = document.querySelector('[data-long-empty]');
    if (empty) empty.hidden = shown > 0;
    renderBackupStatus(done.length);
  }

  function renderBackupStatus(doneCount) {
    const el = document.querySelector('[data-backup-status]');
    const card = document.getElementById('backup');
    const last = loadStored(LAST_BACKUP, null);
    const warn = !last && doneCount > 0;
    if (last) {
      el.textContent = `✓ Ultima copia: ${new Date(last).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' })}`;
    } else {
      el.textContent = doneCount > 0 ? '⚠ Non hai ancora salvato una copia' : 'Nessuna copia salvata.';
    }
    el.className = 'text-xs font-bold rounded-xl px-3 py-2 mb-3 ' +
      (last ? 'bg-emerald-50 text-emerald-700' : warn ? 'bg-amber-50 text-amber-800' : 'bg-stone-50 text-stone-600');
    card.classList.toggle('border-amber-300', warn);
    card.classList.toggle('border-stone-200', !warn);
  }

  longTodo?.addEventListener('click', () => { todoOnly = !todoOnly; render(); });
  document.addEventListener('progress-changed', render);

  // --- Esporta ----------------------------------------------------------------
  document.getElementById('backup-export')?.addEventListener('click', () => {
    const now = new Date();
    const blob = new Blob([JSON.stringify(backupFile(progress, now), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = backupFileName(now);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    storeJSON(LAST_BACKUP, now.toISOString());
    render();
    showToast(`File salvato: ${a.download}`);
  });

  // --- Importa ----------------------------------------------------------------
  const fileInput = document.getElementById('backup-file');
  const dialog = document.getElementById('import-dialog');
  let pending = null;
  document.getElementById('backup-import')?.addEventListener('click', () => fileInput.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      pending = parseBackup(await file.text());
    } catch (e) {
      showToast(e.message || 'File non valido');
      return;
    }
    const inGuide = pending.completed.filter(id => known.has(id));
    const nuove = inGuide.filter(id => !progress.isCompleted(id)).length;
    dialog.querySelector('[data-import-file]').textContent = file.name;
    dialog.querySelector('[data-import-summary]').innerHTML =
      `Contiene <strong>${inGuide.length} ${inGuide.length === 1 ? 'salita' : 'salite'}</strong>: <strong>${nuove} ${nuove === 1 ? 'nuova' : 'nuove'}</strong>, ${inGuide.length - nuove} già presenti qui.`;
    // Chiudendo con Esc o «indietro» la scelta resta quella dell'import precedente: si azzera
    dialog.returnValue = '';
    dialog.showModal();
  });
  dialog?.addEventListener('close', () => {
    if (!pending) return;
    if (dialog.returnValue === 'merge') {
      const before = progress.completed.length;
      const hadDetails = new Set(progress.completed.filter(id => !emptyAscent(progress.ascents[id])));
      const m = mergeProgress(progress, pending);
      progress.replaceAll(m.completed, m.pitches, m.ascents);
      const added = progress.completed.length - before;
      // Stesse salite, ma il file aveva date o compagni che qui mancavano
      const filled = progress.completed.filter(id => !hadDetails.has(id) && !emptyAscent(progress.ascents[id])).length;
      showToast(added === 0 && filled > 0
        ? `Date e compagni aggiunti a ${filled} ${filled === 1 ? 'salita' : 'salite'} ✓`
        : `${added} ${added === 1 ? 'salita aggiunta' : 'salite aggiunte'} ✓`);
    } else if (dialog.returnValue === 'replace') {
      const r = replaceProgress(progress, pending);
      progress.replaceAll(r.completed, r.pitches, r.ascents);
      showToast('Salite sostituite con quelle del file ✓');
    }
    pending = null;
  });

  render();
  initDiary(climbs);
  initShareDay(climbs);
  initTransfer(climbs);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
