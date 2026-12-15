// Cartolina della salita, nella scheda di una via (o della giornata, in una falesia): un'immagine
// con foto e linea della via, data, compagni e logo della guida, da mandare o mettere nelle
// storie. Si disegna qui sul telefono (src/lib/postcard.js) con foto, schizzo e logo già salvati
// per l'uso senza campo: nessuna rete. Si apre dal riquadro «Salita il…» della via, da «Oggi
// qui» della falesia e dal Diario di «Le mie salite» (link alla scheda con ?cartolina=<data>).
import { progress, showToast, isIOS } from './app.js';
import { backCloses } from './back-close.js';
import { storeKey } from '../lib/store.js';
import { SKETCH_W, SKETCH_H } from '../lib/sketch.js';
import { longDay, partnersShort, localDay } from '../lib/ascents.js';
import { FORMATS, drawPostcard, postcardText, postcardChoices, postcardFileName } from '../lib/postcard.js';

const FORMAT_KEY = storeKey('cartolina');
const FONT_FAMILY = '"Inter Variable"';
const lowerFirst = s => s.charAt(0).toLocaleLowerCase('it') + s.slice(1);

const readFormat = () => { try { const f = localStorage.getItem(FORMAT_KEY); return FORMATS[f] ? f : null; } catch { return null; } };
const saveFormat = f => { try { localStorage.setItem(FORMAT_KEY, f); } catch { /* memoria non disponibile */ } };

const loadImage = src => new Promise(resolve => {
  if (!src) { resolve(null); return; }
  const img = new Image();
  img.onload = () => resolve(img.naturalWidth ? img : null);
  img.onerror = () => resolve(null);
  img.src = src;
});

// Colore della guida da una variabile CSS («253 186 116»)
function cssColor(name, fallback) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).map(Number);
    if (v.length === 3 && v.every(n => Number.isFinite(n) && n >= 0 && n <= 255)) return `rgb(${v.join(', ')})`;
  } catch { /* colore di riserva */ }
  return fallback;
}

/**
 * Schizzo come immagine: copia dello SVG della scheda. Nella pagina le spunte dei tiri e lo
 * zoom a tutto schermo cambiano colori, spessori e misure (src/scripts/sketch-view.js): nella
 * cartolina si torna al disegno di partenza.
 */
function sketchImage(both) {
  const fig = document.querySelector('[data-sketch-part="0"]');
  const svg = both ? fig?.querySelector('[data-sketch-view="foto"] svg') : fig?.querySelector(':scope > svg');
  if (!svg) return Promise.resolve(null);
  const copy = svg.cloneNode(true);
  // linee invisibili per toccare i tiri: senza il CSS della pagina sarebbero macchie nere
  copy.querySelectorAll('.sketch-hit').forEach(el => el.remove());
  copy.querySelectorAll('[style]').forEach(el => el.removeAttribute('style'));
  copy.querySelectorAll('[data-t0]').forEach(el => {
    if (el.dataset.t0) el.setAttribute('transform', el.dataset.t0); else el.removeAttribute('transform');
  });
  copy.querySelectorAll('.sketch-station, [data-seg-label]').forEach(el => el.removeAttribute('transform'));
  copy.removeAttribute('class');
  copy.removeAttribute('style');
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  // Misura in pixel: senza, alcuni browser disegnano lo SVG piccolo e sgranato
  copy.setAttribute('width', String(SKETCH_W * 10));
  copy.setAttribute('height', String(SKETCH_H * 10));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  return loadImage(url).then(img => { URL.revokeObjectURL(url); return img; });
}

// Foto, schizzo e logo: si caricano alla prima apertura e restano pronti
async function loadAssets(data) {
  const sk = data.sketch;
  const [photo, sketchPhoto, svg, logo] = await Promise.all([
    loadImage(data.photo),
    loadImage(sk?.photo),
    sk ? sketchImage(sk.both) : null,
    loadImage(data.logo),
  ]);
  let area = { mode: 'none' };
  if (sk && svg && sketchPhoto && sk.rect) area = { mode: 'sketch', photo: sketchPhoto, svg, rect: sk.rect, box: sk.box };
  else if (sk && svg) area = { mode: 'drawing', svg, box: sk.box };
  else if (photo || sketchPhoto) area = { mode: 'photo', photo: photo || sketchPhoto };
  return { area, logo };
}

// Il testo della cartolina con il font della guida (anche lettere accentate e d'altri alfabeti)
function loadFonts(text) {
  if (!document.fonts?.load) return Promise.resolve();
  const wait = Promise.all([500, 600, 700, 800].map(w => document.fonts.load(`${w} 40px ${FONT_FAMILY}`, text || 'A'))).catch(() => {});
  // Senza il font (non ancora salvato e niente rete) dopo un attimo si disegna con quello di sistema
  return Promise.race([wait, new Promise(r => setTimeout(r, 1500))]);
}

export function initPostcard() {
  const dialog = document.getElementById('card-sheet');
  const dataEl = document.getElementById('card-data');
  if (!dialog || !dataEl || typeof dialog.showModal !== 'function') return;
  let data;
  try { data = JSON.parse(dataEl.textContent || ''); } catch { return; }
  const $ = sel => dialog.querySelector(sel);
  const canvas = $('[data-card-canvas]');
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;
  const wait = $('[data-card-wait]');
  const shareBtn = $('[data-card-share]');
  const saveBtn = $('[data-card-save]');
  const formatBtns = [...dialog.querySelectorAll('[data-card-format]')];
  const optInputs = [...dialog.querySelectorAll('[data-card-opt]')];
  const accent = { light: cssColor('--acc-300', '#fdba74'), dark: cssColor('--acc-700', '#c2410c'), deep: cssColor('--acc-800', '#9a3412') };

  // Condividere l'immagine: telefono con il menu di condivisione che accetta i file
  let canShare = false;
  try {
    const probe = new File([new Blob(['x'], { type: 'image/jpeg' })], 'cartolina.jpg', { type: 'image/jpeg' });
    canShare = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [probe] });
  } catch { /* niente condivisione di file */ }
  shareBtn.hidden = !canShare;
  saveBtn.classList.toggle('is-main', !canShare);
  $('[data-card-save-icon]').hidden = canShare;
  $('[data-card-save-label]').textContent = canShare ? 'Salva' : 'Scarica l’immagine';
  $('[data-card-hint]').textContent = canShare
    ? `Si crea sul telefono, anche senza campo. Condividi apre il menu del telefono: Instagram, WhatsApp o altre app.${isIOS() ? ' Per tenerla nelle Foto: Condividi, poi «Salva immagine».' : ''}`
    : 'Si crea qui, anche senza rete: un’immagine JPEG da mandare o pubblicare dove vuoi.';

  let assets = null;      // promessa: foto, schizzo e logo
  let state = null;       // giornata, formato e scelte della finestra aperta
  let token = 0;          // disegno più recente (le scelte cambiate in fretta non si accavallano)
  const back = backCloses(() => dialog.close());
  dialog.addEventListener('close', () => { back.closed(); token++; state = null; });
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.querySelectorAll('[data-card-close]').forEach(b => b.addEventListener('click', () => dialog.close()));

  // La giornata da mettere nella cartolina: la via (con la sua salita) o le vie della falesia salite quel giorno
  function dayFor(date) {
    if (data.kind === 'falesia') {
      const items = (data.routes || [])
        .filter(rt => progress.isCompleted(rt.id) && progress.ascentOf(rt.id).date === date)
        .map(rt => ({ ...rt, ...progress.ascentOf(rt.id) }));
      return items.length && date ? { date, items } : null;
    }
    if (!progress.isCompleted(data.id)) return null;
    const a = progress.ascentOf(data.id);
    return { date: a.date, items: [{ name: data.name, grade: data.grade, partners: a.partners, role: a.role }] };
  }

  function setBusy(busy) {
    wait.hidden = !busy;
    shareBtn.disabled = busy;
    saveBtn.disabled = busy;
  }

  async function render() {
    if (!state) return;
    const mine = ++token;
    setBusy(true);
    state.blob = null;
    const model = postcardText(data, state.day, state.show);
    const text = [model.chip, model.kicker, model.title, model.accent, model.meta, ...model.rows.map(r => `${r.name} ${r.grade} ${r.role}`), data.title, data.tagline].join(' ');
    const [{ area, logo }] = await Promise.all([assets, loadFonts(text)]);
    if (mine !== token || !state) return;
    const f = FORMATS[state.format];
    canvas.width = f.w;
    canvas.height = f.h;
    drawPostcard(ctx, {
      format: state.format,
      model,
      area,
      accent,
      guide: { title: data.title, tagline: data.tagline, logo },
      makeCanvas: (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }),
    });
    // L'immagine è pronta prima del tocco su «Condividi»: il menu del telefono si apre subito
    canvas.toBlob(blob => {
      if (mine !== token || !state) return;
      state.blob = blob;
      setBusy(false);
      if (!blob) showToast('Non riesco a creare l’immagine su questo telefono');
    }, 'image/jpeg', 0.92);
  }

  function open(date, opener) {
    const day = dayFor(date);
    if (!day) {
      showToast(data.kind === 'falesia' ? 'Nel diario non ci sono vie di questa falesia salite quel giorno' : 'Segna prima la via come salita');
      return;
    }
    if (!assets) assets = loadAssets(data);
    const choices = postcardChoices(day);
    state = { day, format: readFormat() || 'storia', show: { date: choices.date, partners: choices.partners.length > 0, role: false }, blob: null, opener };
    const isCrag = data.kind === 'falesia';
    $('#card-title').textContent = isCrag ? 'Cartolina della giornata' : 'Cartolina della salita';
    $('[data-card-subject]').textContent = isCrag ? `${data.name} · ${lowerFirst(longDay(day.date, localDay()))}` : data.name;
    $('[data-card-date-label]').textContent = isCrag ? 'Data della giornata' : 'Data della salita';
    $('[data-card-row="date"]').hidden = !choices.date;
    $('[data-card-row="partners"]').hidden = !choices.partners.length;
    $('[data-card-partners]').textContent = choices.partners.length ? `(${partnersShort(choices.partners)})` : '';
    $('[data-card-row="role"]').hidden = !choices.role;
    // Senza data, compagni e ruolo non c'è niente da scegliere
    $('[data-card-options]').hidden = !choices.date && !choices.partners.length && !choices.role;
    optInputs.forEach(inp => { inp.checked = !!state.show[inp.dataset.cardOpt]; });
    formatBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cardFormat === state.format)));
    dialog.showModal();
    back.opened();
    // Il fuoco sul titolo: niente cornice sul ✕ appena aperta
    $('#card-title').focus({ preventScroll: true });
    render();
  }

  formatBtns.forEach(b => b.addEventListener('click', () => {
    if (!state || state.format === b.dataset.cardFormat) return;
    state.format = b.dataset.cardFormat;
    saveFormat(state.format);
    formatBtns.forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));
  optInputs.forEach(inp => inp.addEventListener('change', () => {
    if (!state) return;
    state.show[inp.dataset.cardOpt] = inp.checked;
    render();
  }));

  const fileName = () => postcardFileName(data.name, state?.show.date ? state.day.date : '');

  function download(blob) {
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName() });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    showToast('Cartolina salvata ✓');
  }

  saveBtn.addEventListener('click', () => { if (state?.blob) download(state.blob); });
  shareBtn.addEventListener('click', async () => {
    const blob = state?.blob;
    if (!blob) return;
    const file = new File([blob], fileName(), { type: 'image/jpeg' });
    try {
      await navigator.share({ files: [file] });
    } catch (err) {
      // Menu chiuso senza scegliere: niente da fare. Altri errori: si salva il file
      if (err?.name !== 'AbortError') download(blob);
    }
  });

  // Pulsanti «Cartolina» nella scheda (riquadro della salita e «Oggi qui» della falesia)
  document.addEventListener('click', e => {
    const t = e.target instanceof Element ? e.target.closest('[data-card-open]') : null;
    if (!t) return;
    e.preventDefault();
    open(t.dataset.cardDate || '', t);
  });

  // Dal Diario: …/via/<id>/?cartolina=<data>. L'indirizzo torna pulito, così ricaricando non si riapre
  const params = new URLSearchParams(location.search);
  if (params.has('cartolina')) {
    const date = params.get('cartolina') || '';
    params.delete('cartolina');
    const rest = params.toString();
    try { history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`); } catch { /* indirizzo invariato */ }
    open(data.kind === 'falesia' ? date : '', null);
  }
}
