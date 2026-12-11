// Modalità «In parete» delle vie lunghe: un tiro alla volta, scritto grande, con lo
// schermo che resta acceso. Le spunte sono le stesse della scheda (si appoggia ai pulsanti
// [data-pitch-toggle] dell'elenco tiri), così restano in sincrono con schizzo e progressi.
import { backCloses } from './back-close.js';

export function initWallMode() {
  const dialog = document.getElementById('wall-dialog');
  const openBtn = document.querySelector('[data-wall-open]');
  if (!dialog || !openBtn) return;
  let pitches = [];
  try { pitches = JSON.parse(dialog.dataset.pitches || '[]'); } catch { return; }
  if (!pitches.length) return;
  const $ = s => dialog.querySelector(s);
  const el = {
    count: $('[data-wall-count]'), num: $('[data-wall-num]'), grade: $('[data-wall-grade]'),
    meta: $('[data-wall-meta]'), desc: $('[data-wall-desc]'), sosta: $('[data-wall-sosta]'),
    prev: $('[data-wall-prev]'), next: $('[data-wall-next]'), done: $('[data-wall-done]'),
    awake: $('[data-wall-awake]'), sketch: $('[data-wall-sketch]'),
  };
  let i = 0;
  let lock = null;

  const isDone = idx => document.querySelector(`[data-pitch-toggle="${idx}"]`)?.getAttribute('aria-pressed') === 'true';
  // Si riparte dal primo tiro non ancora spuntato
  const firstOpen = () => { const k = pitches.findIndex((_, idx) => !isDone(idx)); return k < 0 ? pitches.length - 1 : k; };

  function draw() {
    const p = pitches[i];
    el.count.textContent = `Tiro ${i + 1} di ${pitches.length}`;
    el.num.textContent = p.num;
    el.grade.textContent = p.grade;
    el.meta.textContent = [p.length, p.bolts].filter(Boolean).join(' · ');
    el.desc.textContent = p.desc || '';
    el.desc.hidden = !p.desc;
    el.sosta.textContent = p.sosta ? `Poi: sosta ${p.sosta}` : 'Ultimo tiro: poi la discesa.';
    el.prev.disabled = i === 0;
    el.next.textContent = i === pitches.length - 1 ? 'Discesa ↓' : 'Tiro dopo →';
    const done = isDone(i);
    el.done.setAttribute('aria-pressed', String(done));
    el.done.textContent = done ? '✓ Tiro salito' : 'Segna il tiro come salito';
    el.done.classList.toggle('is-done', done);
  }

  async function keepAwake() {
    if (!('wakeLock' in navigator)) {
      el.awake.textContent = 'Questo telefono non permette di tenere lo schermo acceso: allunga lo spegnimento automatico nelle impostazioni.';
      return;
    }
    try {
      lock = await navigator.wakeLock.request('screen');
      el.awake.textContent = 'Lo schermo resta acceso finché questa vista è aperta.';
      lock.addEventListener('release', () => { lock = null; });
    } catch {
      el.awake.textContent = 'Non si riesce a tenere lo schermo acceso (batteria bassa o risparmio energetico).';
    }
  }
  // Tornando alla guida da un'altra app il blocco va richiesto di nuovo
  document.addEventListener('visibilitychange', () => {
    if (dialog.open && document.visibilityState === 'visible' && !lock) keepAwake();
  });

  // «indietro» chiude la vista e resta sulla scheda
  const back = backCloses(() => dialog.close());
  openBtn.addEventListener('click', () => {
    i = firstOpen();
    draw();
    dialog.showModal();
    back.opened();
    keepAwake();
  });
  dialog.addEventListener('close', () => { back.closed(); lock?.release().catch(() => {}); lock = null; });
  $('[data-wall-close]').addEventListener('click', () => dialog.close());
  el.prev.addEventListener('click', () => { if (i > 0) { i--; draw(); } });
  el.next.addEventListener('click', () => {
    if (i < pitches.length - 1) { i++; draw(); return; }
    dialog.close();
    document.getElementById('discesa')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  el.done.addEventListener('click', () => {
    const wasDone = isDone(i);
    document.querySelector(`[data-pitch-toggle="${i}"]`)?.click();
    // Appena spuntato, si passa da solo al tiro dopo
    if (!wasDone && i < pitches.length - 1) i++;
    draw();
  });
  document.addEventListener('progress-changed', () => { if (dialog.open) draw(); });
  // «Sullo schizzo»: chiude, evidenzia il tiro e porta allo schizzo
  el.sketch?.addEventListener('click', () => {
    dialog.close();
    const btn = document.querySelector(`[data-pitch-select="${i}"]`);
    if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click();
    document.getElementById('schizzo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}
