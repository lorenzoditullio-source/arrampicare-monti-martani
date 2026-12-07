// Segnalazioni di chi arrampica: modulo della scheda (src/components/ReportForm.astro)
// e coda sul telefono. Le foto si rimpiccioliscono qui (lato lungo 1280 px) prima di
// partire. Se manca la rete la segnalazione resta in coda e parte alla prossima apertura
// della guida con il campo, o appena torna la connessione.
import { loadStored, storeJSON, showToast } from './app.js';

const QUEUE = 'martani_report_queue';
const MAX_PHOTOS = 3;
const MAX_SIDE = 1280;

async function post(url, payload) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal });
    if (res.ok) return 'ok';
    // Rifiutata dal servizio (dati non validi, troppe segnalazioni): inutile riprovare
    return res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429 ? 'rejected' : 'retry';
  } catch {
    return 'retry';
  } finally {
    clearTimeout(timer);
  }
}

const queue = () => { const q = loadStored(QUEUE, []); return Array.isArray(q) ? q : []; };
function enqueue(item) {
  const q = queue();
  q.push(item);
  try { localStorage.setItem(QUEUE, JSON.stringify(q)); return true; } catch {
    // Spazio pieno (foto troppo grandi): si tiene senza foto
    q[q.length - 1] = { ...item, payload: { ...item.payload, photos: [] } };
    storeJSON(QUEUE, q);
    return false;
  }
}

let flushing = false;
/** Prova a inviare le segnalazioni rimaste in coda */
export async function flushReports() {
  if (!window.__reportOnline) {
    window.__reportOnline = true;
    window.addEventListener('online', () => flushReports());
  }
  if (flushing || navigator.onLine === false) return;
  const q = queue();
  if (!q.length) return;
  flushing = true;
  const left = [];
  let sent = 0;
  for (const item of q) {
    const r = await post(item.url, item.payload);
    if (r === 'ok') sent++;
    else if (r === 'retry' && Date.now() - (item.at || 0) < 30 * 86400000) left.push(item);
  }
  storeJSON(QUEUE, left);
  flushing = false;
  if (sent) showToast(sent === 1 ? 'La segnalazione salvata è stata inviata. Grazie!' : `${sent} segnalazioni salvate sono state inviate. Grazie!`);
}

/** Foto rimpicciolita in JPEG, come testo base64 (senza «data:…,») */
async function shrink(file) {
  let source = typeof createImageBitmap === 'function' ? await createImageBitmap(file).catch(() => null) : null;
  if (!source) {
    source = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  const w = source.naturalWidth || source.width, h = source.naturalHeight || source.height;
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72).split(',')[1];
}

export function initReportForm() {
  const dialog = document.getElementById('report-dialog');
  if (!dialog) return;
  const url = dialog.dataset.reportUrl;
  const form = dialog.querySelector('[data-report-form]');
  const done = dialog.querySelector('[data-report-done]');
  const error = dialog.querySelector('[data-report-error]');
  const submit = dialog.querySelector('[data-report-submit]');
  const thumbs = dialog.querySelector('[data-report-thumbs]');
  const photoInput = dialog.querySelector('[data-report-photos]');
  let photos = [];

  const open = e => {
    e?.preventDefault();
    form.hidden = false; done.hidden = true; error.hidden = true;
    dialog.showModal();
  };
  document.querySelectorAll('[data-report-open], [data-report-link]').forEach(b => b.addEventListener('click', open));
  dialog.querySelectorAll('[data-report-close]').forEach(b => b.addEventListener('click', () => dialog.close()));

  const drawThumbs = () => {
    thumbs.replaceChildren(...photos.map((b64, i) => {
      const wrap = document.createElement('div');
      wrap.className = 'relative';
      const img = document.createElement('img');
      img.src = `data:image/jpeg;base64,${b64}`;
      img.alt = `Foto ${i + 1}`;
      img.className = 'w-20 h-20 object-cover rounded-xl border border-stone-200';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'absolute -top-2 -right-2 w-7 h-7 rounded-full bg-stone-900 text-white text-xs font-bold';
      del.setAttribute('aria-label', `Togli la foto ${i + 1}`);
      del.textContent = '✕';
      del.addEventListener('click', () => { photos.splice(i, 1); drawThumbs(); });
      wrap.append(img, del);
      return wrap;
    }));
  };
  photoInput?.addEventListener('change', async () => {
    const files = [...photoInput.files].slice(0, MAX_PHOTOS - photos.length);
    if (photoInput.files.length > files.length) showToast(`Al massimo ${MAX_PHOTOS} foto.`);
    for (const f of files) {
      try { photos.push(await shrink(f)); } catch { showToast('Questa foto non si riesce a leggere.'); }
    }
    photoInput.value = '';
    drawThumbs();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = new FormData(form);
    const text = String(data.get('text') || '').trim();
    if (text.length < 5) {
      error.textContent = 'Scrivi in poche parole cosa hai trovato.';
      error.hidden = false;
      form.querySelector('textarea')?.focus();
      return;
    }
    error.hidden = true;
    const payload = {
      v: 1,
      route: data.get('route'),
      routeName: data.get('routeName'),
      page: location.origin + location.pathname,
      type: data.get('type') || 'altro',
      where: data.get('where') || '',
      text,
      name: String(data.get('name') || '').trim(),
      sito: data.get('sito') || '',
      photos,
    };
    submit.disabled = true;
    submit.textContent = 'Invio…';
    const r = navigator.onLine === false ? 'retry' : await post(url, payload);
    submit.disabled = false;
    submit.textContent = 'Invia segnalazione';
    const title = done.querySelector('[data-report-done-title]');
    const msg = done.querySelector('[data-report-done-text]');
    if (r === 'ok') {
      title.textContent = 'Grazie! La segnalazione è arrivata.';
      msg.textContent = 'Se è confermata, comparirà come avviso nella scheda.';
    } else if (r === 'retry') {
      const full = enqueue({ url, payload, at: Date.now() });
      title.textContent = 'Salvata sul telefono';
      msg.textContent = `Adesso non c'è connessione: la segnalazione partirà da sola appena torna il campo${full ? '' : ' (senza le foto, che non ci stavano)'}.`;
    } else {
      error.textContent = 'La segnalazione non è stata accettata. Controlla il testo e riprova, oppure usa «Segnala un errore» via email.';
      error.hidden = false;
      return;
    }
    form.reset();
    photos = [];
    drawThumbs();
    form.hidden = true;
    done.hidden = false;
  });
}
