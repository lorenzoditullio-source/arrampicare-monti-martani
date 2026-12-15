// Schizzo nella scheda di una via lunga: parti, tiri saliti colorati, "sei qui" e
// schizzo a tutto schermo (due dita per ingrandire, trascina per spostare).
import { progress } from './app.js';
import { backCloses } from './back-close.js';
import { storeCache } from '../lib/store.js';   // nome storico con il trattino

const DONE_COLOR = '#d6d3d1';
const SELECTED_COLOR = '#facc15';
const MAX_ZOOM = 5;

const scaleDash = (dash, k) => dash.split(/[\s,]+/).filter(Boolean).map(n => Math.round(Number(n) * k * 100) / 100).join(' ');

/** Tiri saliti, prossimo tiro (−1 = via finita) e tiro appena finito ("sei qui") */
export function pitchState(done, count) {
  let next = 0;
  while (next < count && done.has(next)) next++;
  const finished = count > 0 && next >= count;
  return { done, next: finished ? -1 : next, here: finished ? -1 : next - 1, finished };
}

/**
 * Colora lo schizzo dentro root: tiri saliti grigi e pieni, prossimo tiro più spesso,
 * soste salite con la spunta, "sei qui" che pulsa, tiro aperto in arancione.
 * k = fattore per linee e simboli (a tutto schermo restano leggibili quando si ingrandisce).
 */
export function paintSketch(root, st, open = new Set(), k = 1) {
  root.querySelectorAll('path[data-seg]').forEach(p => {
    const i = Number(p.dataset.seg);
    const w = Number(p.dataset.w) || 2.6;
    const done = st.done.has(i);
    const cur = i === st.next;
    const sel = open.has(i); // tiro scelto nella relazione: giallo e più spesso
    const f = sel ? 1.8 : done ? 0.8 : cur ? 1.35 : 1;
    p.style.stroke = sel ? SELECTED_COLOR : done ? DONE_COLOR : '';
    p.style.strokeWidth = String(Math.round(w * f * k * 100) / 100);
    p.style.strokeDasharray = !sel && !done && p.dataset.dash ? scaleDash(p.dataset.dash, f * k) : 'none';
  });
  root.querySelectorAll('[data-seg-label]').forEach(g => g.classList.toggle('is-done', st.done.has(Number(g.dataset.segLabel))));
  root.querySelectorAll('.sketch-station[data-sketch-pitch]').forEach(g => {
    const i = Number(g.dataset.sketchPitch);
    g.classList.toggle('is-done', st.done.has(i));
    g.classList.toggle('is-here', i === st.here);
    g.classList.toggle('is-open', open.has(i));
  });
}

/**
 * Linee e simboli più sottili/piccoli quando si ingrandisce (k = 1/√zoom): a 4× appaiono
 * grandi il doppio, non quattro volte. I valori di partenza restano negli attributi.
 */
function scaleDrawing(root, k) {
  // Con foto e disegno insieme ci sono due SVG (uno per vista): si sistemano entrambi
  for (const svg of root.querySelectorAll('svg')) scaleSvg(svg, k);
}
function scaleSvg(svg, k) {
  for (const el of svg.children) {
    if (el.classList.contains('sketch-hit')) { el.style.strokeWidth = String(9 * k); continue; }
    if (el.tagName === 'path' && !el.hasAttribute('data-seg')) {
      const w = Number(el.getAttribute('stroke-width'));
      if (w) el.style.strokeWidth = String(w * k);
      const d = el.getAttribute('stroke-dasharray');
      if (d) el.style.strokeDasharray = scaleDash(d, k);
      continue;
    }
    if (el.tagName !== 'g') continue;
    let x = null, y = null, s0 = 1;
    if (el.classList.contains('sketch-station')) {
      const dot = el.querySelector('.sketch-dot');
      x = Number(dot?.getAttribute('cx')); y = Number(dot?.getAttribute('cy'));
    } else if (el.classList.contains('sketch-mark') || el.classList.contains('sketch-crux') || el.classList.contains('sketch-variant')) {
      if (!el.dataset.t0) el.dataset.t0 = el.getAttribute('transform') || '';
      const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)(?:\s*scale\(([-\d.]+)\))?/.exec(el.dataset.t0);
      if (m) { el.setAttribute('transform', `translate(${m[1]} ${m[2]}) scale(${(Number(m[3]) || 1) * k})`); }
      continue;
    } else if (el.hasAttribute('data-seg-label')) {
      const t = el.querySelector('text');
      x = Number(t?.getAttribute('x')); y = Number(t?.getAttribute('y'));
    }
    if (x !== null && Number.isFinite(x) && Number.isFinite(y)) el.setAttribute('transform', `translate(${x} ${y}) scale(${k}) translate(${-x} ${-y})`);
  }
}

/**
 * Sopra la linea di ogni tiro (data-seg) e di ogni variante (data-variant) una copia
 * trasparente e più larga: un tocco vicino alla linea la prende anche col dito.
 * Sta subito dopo la sua linea, quindi soste, bollini e scritte restano sopra.
 */
function addTouchLines(root) {
  root.querySelectorAll('path[data-seg], path[data-variant]').forEach(p => {
    if (p.nextElementSibling?.classList.contains('sketch-hit')) return;
    const hit = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    hit.setAttribute('d', p.getAttribute('d'));
    hit.setAttribute('class', 'sketch-hit');
    // trasparente anche fuori dalla pagina (copia dello schizzo nella cartolina, senza CSS)
    hit.setAttribute('fill', 'none');
    hit.setAttribute('stroke', 'none');
    if (p.hasAttribute('data-seg')) hit.dataset.hitSeg = p.dataset.seg;
    else hit.dataset.hitVariant = p.dataset.variant;
    p.after(hit);
  });
}

/** Fascia toccata: se ce n'è più d'una sotto il dito (linee vicine) vale la linea più vicina */
function pickLine(target, x, y) {
  if (!target?.classList?.contains('sketch-hit')) return target;
  const hits = document.elementsFromPoint(x, y).filter(el => el.classList?.contains('sketch-hit') && el.ownerSVGElement === target.ownerSVGElement);
  if (hits.length < 2) return target;
  const m = target.ownerSVGElement.getScreenCTM()?.inverse();
  if (!m) return target;
  const px = m.a * x + m.c * y + m.e, py = m.b * x + m.d * y + m.f;
  const dist = el => {
    const len = el.getTotalLength();
    let best = Infinity;
    for (let t = 0; t <= len; t += 0.5) { const q = el.getPointAtLength(t); best = Math.min(best, Math.hypot(q.x - px, q.y - py)); }
    return best;
  };
  return hits.reduce((a, b) => (dist(b) < dist(a) ? b : a));
}

// Foto e disegno insieme: la vista scelta resta per le altre vie (solo su questo dispositivo)
const VIEW_KEY = storeCache('sketch-view');
const readView = () => { try { const v = localStorage.getItem(VIEW_KEY); return v === 'foto' || v === 'disegno' ? v : null; } catch { return null; } };
const saveView = v => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* memoria non disponibile */ } };

/** Mostra la vista scelta (foto o disegno) nelle parti dello schizzo dentro root che le hanno tutte e due */
export function showView(root, view) {
  root.querySelectorAll('[data-sketch-view]').forEach(l => { l.hidden = l.dataset.sketchView !== view; });
}
const pressView = (sw, view) => sw?.querySelectorAll('[data-sketch-view-btn]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sketchViewBtn === view)));

/** Foto alla massima risoluzione (a tutto schermo): si scarica e poi sostituisce quella normale */
function loadHires(root) {
  root.querySelectorAll('img[data-hires]').forEach(img => {
    const big = new Image();
    big.decoding = 'async';
    big.onload = () => { if (img.isConnected) img.src = big.src; };
    big.src = img.dataset.hires;
  });
}

export function initSketchView({ routeId, pitchCount, isOpen, openPitch, onVariant }) {
  const section = document.querySelector('[data-sketch]');
  if (!section) return { refresh() {} };
  const pitchData = JSON.parse(section.dataset.routePitches || '[]');
  const parts = [...section.querySelectorAll('[data-sketch-part]')];
  const tabs = [...section.querySelectorAll('[data-sketch-tab]')];
  const hereText = section.querySelector('[data-sketch-here]');
  const legendDone = section.querySelector('[data-legend="saliti"]');
  const viewSwitch = section.querySelector('[data-sketch-view-switch]');
  const viewRow = section.querySelector('[data-sketch-view-row]');
  let active = 0;
  // Vista scelta da chi legge (ricordata); senza scelta ogni parte si apre come deciso nell'editor
  let pref = readView();
  if (pref) showView(section, pref);
  const viewOf = fig => (fig?.dataset.sketchBoth ? pref || fig.dataset.sketchBoth : null);
  const syncSwitch = () => {
    const fig = parts[active];
    if (viewRow) viewRow.hidden = !fig?.dataset.sketchBoth;
    pressView(viewSwitch, viewOf(fig));
  };
  function setView(v) {
    pref = v;
    saveView(v);
    showView(section, v);
    syncSwitch();
    full.setView(v);
  }
  viewSwitch?.querySelectorAll('[data-sketch-view-btn]').forEach(b => b.addEventListener('click', () => setView(b.dataset.sketchViewBtn)));

  const state = () => {
    const done = new Set();
    for (let i = 0; i < pitchCount; i++) if (progress.isPitchDone(routeId, i)) done.add(i);
    return pitchState(done, pitchCount);
  };
  const openSet = () => new Set([...Array(pitchCount).keys()].filter(isOpen));
  const pitchText = i => [pitchData[i]?.num, pitchData[i]?.grade, pitchData[i]?.length].filter(Boolean).join(' · ');
  const partOf = i => parts.findIndex(p => (p.dataset.sketchPitches || '').split(' ').includes(String(i)));
  const stationName = i => section.querySelector(`.sketch-station[data-sketch-pitch="${i}"] text`)?.textContent?.trim();

  // --- Parti dello schizzo (schede) ----------------------------------------
  function select(k, focus = false) {
    active = k;
    parts.forEach((p, i) => { p.hidden = i !== k; });
    tabs.forEach((t, i) => {
      t.setAttribute('aria-selected', String(i === k));
      t.tabIndex = i === k ? 0 : -1;
      if (i === k && focus) t.focus();
    });
    syncSwitch();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(i));
    t.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: tabs.length - 1 - i }[e.key];
      if (step === undefined) return;
      e.preventDefault();
      select((i + step + tabs.length) % tabs.length, true);
    });
  });

  // Varianti con nome: toccata nell'elenco si evidenzia sullo schizzo (di nuovo: si spegne);
  // toccato il bollino sullo schizzo si porta in vista la sua scheda
  const variantCards = [...document.querySelectorAll('[data-variant-card]')];
  let variantOn = -1;
  function showVariant(n) {
    variantOn = n;
    document.querySelectorAll('path[data-variant], [data-variant-badge]').forEach(el => {
      el.classList.toggle('is-on', Number(el.dataset.variant ?? el.dataset.variantBadge) === n);
    });
    variantCards.forEach(c => {
      const on = Number(c.dataset.variantCard) === n;
      c.classList.toggle('is-selected', on);
      c.querySelector('[data-variant-select]')?.setAttribute('aria-pressed', String(on));
    });
    if (n < 0) return;
    // Resta scelto solo l'ultimo elemento toccato: accesa la variante si spegne il tiro
    onVariant?.(n);
    // la variante può stare in un'altra parte dello schizzo: si apre quella
    const k = parts.findIndex(p => p.querySelector(`[data-variant="${n}"]`));
    if (k >= 0 && k !== active) select(k);
  }
  document.querySelectorAll('[data-variant-select]').forEach(btn => btn.addEventListener('click', () => {
    const n = Number(btn.dataset.variantSelect);
    showVariant(variantOn === n ? -1 : n);
  }));

  // Linee sottili: sopra ogni tiro e ogni variante una fascia invisibile più larga, facile da toccare
  addTouchLines(section);

  // Sosta o linea di un tiro toccata nello schizzo → apre il tiro nella relazione
  section.addEventListener('click', e => {
    const target = pickLine(e.target, e.clientX, e.clientY);
    const g = target?.closest?.('[data-sketch-pitch], [data-hit-seg], [data-seg-label]');
    if (g) openPitch(Number(g.dataset.sketchPitch ?? g.dataset.hitSeg ?? g.dataset.segLabel));
    const b = target?.closest?.('[data-variant-badge], [data-hit-variant]');
    if (b) {
      const n = Number(b.dataset.variantBadge ?? b.dataset.hitVariant);
      showVariant(n);
      variantCards.find(c => Number(c.dataset.variantCard) === n)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  // Tiro scelto nella relazione: se sta in un'altra parte dello schizzo si apre quella
  function showPitch(i) {
    const k = partOf(i);
    if (k >= 0 && k !== active) select(k);
  }

  function refresh() {
    const st = state();
    paintSketch(section, st, openSet());
    if (legendDone) legendDone.hidden = st.done.size === 0;
    if (hereText) {
      let text = '';
      if (st.finished) text = '✓ Via salita: tutti i tiri spuntati';
      else if (st.here >= 0) {
        const name = stationName(st.here);
        text = `${name ? `📍 Sei alla sosta ${name}` : `📍 Hai salito ${pitchData[st.here]?.num || `il tiro ${st.here + 1}`}`}: prossimo tiro ${pitchText(st.next)}`;
      }
      hereText.textContent = text;
      hereText.hidden = !text;
    }
    full.refresh(st);
  }

  // All'apertura mostra la parte con il prossimo tiro da salire
  const st0 = state();
  if (parts.length > 1 && st0.done.size) {
    const k = partOf(st0.next >= 0 ? st0.next : st0.here);
    if (k > 0) select(k);
  }

  const full = initFullscreen({ section, parts: () => parts[active], pitchData, pitchText, routeId, state, openPitch, viewOf, setView });
  syncSwitch();
  // Tiro scelto: la variante accesa si spegne
  const clearVariant = () => { if (variantOn >= 0) showVariant(-1); };
  return { refresh, showPitch, clearVariant };
}

// ---------------------------------------------------------------------------
// Tutto schermo

// Mentre lo schizzo è a tutto schermo la pagina non si ingrandisce; se lo era già, torna
// alla misura normale (altrimenti su iPhone una parte dei pulsanti resta fuori dallo schermo)
const VIEWPORT = 'width=device-width, initial-scale=1.0, viewport-fit=cover';
function lockPageZoom(on) {
  const meta = document.querySelector('meta[name="viewport"]');
  if (meta) meta.setAttribute('content', on ? `${VIEWPORT}, maximum-scale=1.0, user-scalable=no` : VIEWPORT);
}
// ---------------------------------------------------------------------------
function initFullscreen({ section, parts, pitchData, pitchText, routeId, state, openPitch, viewOf, setView: chooseView }) {
  const dialog = document.querySelector('[data-sketch-full]');
  const openBtn = section.querySelector('[data-sketch-full-open]');
  if (!dialog || !openBtn) return { refresh() {}, setView() {} };
  const fullView = dialog.querySelector('[data-sketch-full-view]');
  fullView?.querySelectorAll('[data-sketch-view-btn]').forEach(b => b.addEventListener('click', () => chooseView(b.dataset.sketchViewBtn)));
  const stage = dialog.querySelector('[data-sketch-full-stage]');
  const canvas = dialog.querySelector('[data-sketch-full-canvas]');
  const title = dialog.querySelector('[data-sketch-full-title]');
  const chips = dialog.querySelector('[data-sketch-full-chips]');
  const info = dialog.querySelector('[data-sketch-full-info]');
  const zoomIn = dialog.querySelector('[data-sketch-zoom="in"]');
  const zoomOut = dialog.querySelector('[data-sketch-zoom="out"]');

  const view = { s: 1, tx: 0, ty: 0, w: 0, h: 0, W: 0, H: 0 };
  let selected = -1, ownPitches = [], frame = 0, lastK = 0;

  // Dimensione dello schizzo adattata allo schermo; mantiene il punto al centro
  function layout(keep) {
    const c = keep && view.w ? [(view.W / 2 - view.tx) / (view.w * view.s), (view.H / 2 - view.ty) / (view.h * view.s)] : [0.5, 0.5];
    view.W = stage.clientWidth; view.H = stage.clientHeight;
    view.w = Math.min(view.W, (view.H * 240) / 230);
    view.h = (view.w * 230) / 240;
    canvas.style.width = `${view.w}px`;
    canvas.style.height = `${view.h}px`;
    if (!keep) view.s = 1;
    view.tx = view.W / 2 - c[0] * view.w * view.s;
    view.ty = view.H / 2 - c[1] * view.h * view.s;
    clamp(); render();
  }
  function clamp() {
    view.s = Math.min(MAX_ZOOM, Math.max(1, view.s));
    const fit = (t, size, space) => (size <= space ? (space - size) / 2 : Math.min(0, Math.max(space - size, t)));
    view.tx = fit(view.tx, view.w * view.s, view.W);
    view.ty = fit(view.ty, view.h * view.s, view.H);
  }
  function zoomAt([px, py], s) {
    const ns = Math.min(MAX_ZOOM, Math.max(1, s));
    view.tx = px - ((px - view.tx) * ns) / view.s;
    view.ty = py - ((py - view.ty) * ns) / view.s;
    view.s = ns;
    clamp();
  }
  function render() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      canvas.style.transform = `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`;
      const k = Math.round((1 / Math.sqrt(view.s)) * 100) / 100;
      if (k !== lastK) { lastK = k; scaleDrawing(canvas, k); paint(); }
      zoomIn.disabled = view.s >= MAX_ZOOM - 0.01;
      zoomOut.disabled = view.s <= 1.01;
    });
  }
  const paint = (st = state()) => paintSketch(canvas, st, new Set(selected >= 0 ? [selected] : []), lastK || 1);

  // Tiri della parte: pulsanti in basso; un tocco mostra la relazione del tiro
  function renderChips(st) {
    chips.replaceChildren(...ownPitches.map(i => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.fullPitch = i;
      b.dataset.state = st.done.has(i) ? 'done' : i === st.next ? 'next' : '';
      b.setAttribute('aria-pressed', String(i === selected));
      b.textContent = `${st.done.has(i) ? '✓ ' : i === st.next ? '▶ ' : ''}${pitchText(i)}`;
      b.addEventListener('click', () => choose(i === selected ? -1 : i));
      return b;
    }));
  }
  function renderInfo(st) {
    const p = pitchData[selected];
    info.hidden = !p;
    if (!p) { info.replaceChildren(); return; }
    const head = document.createElement('div');
    head.className = 'flex items-start justify-between gap-2';
    const name = document.createElement('strong');
    name.textContent = [pitchText(selected), p.bolts].filter(Boolean).join(' · ');
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'shrink-0 -mt-1 -mr-1 w-8 h-8 rounded-lg text-stone-300 hover:text-white';
    x.setAttribute('aria-label', 'Chiudi la relazione del tiro');
    x.textContent = '✕';
    x.addEventListener('click', () => choose(-1));
    head.append(name, x);
    const desc = document.createElement('p');
    desc.className = 'mt-1 text-stone-200';
    desc.textContent = p.desc || '';
    const row = document.createElement('div');
    row.className = 'mt-2 flex flex-wrap gap-2';
    const done = st.done.has(selected);
    const tick = document.createElement('button');
    tick.type = 'button';
    tick.dataset.fullTick = selected;
    tick.setAttribute('aria-pressed', String(done));
    tick.className = `text-xs font-extrabold rounded-lg px-3 py-2 ${done ? 'bg-emerald-600 text-white' : 'bg-white text-stone-900'}`;
    tick.textContent = done ? '✓ Tiro salito' : 'Segna il tiro come salito';
    tick.addEventListener('click', () => progress.togglePitch(routeId, selected));
    const go = document.createElement('button');
    go.type = 'button';
    go.className = 'text-xs font-bold rounded-lg px-3 py-2 border border-stone-600 text-white';
    go.textContent = 'Apri nella relazione';
    go.addEventListener('click', () => { const i = selected; dialog.close(); openPitch(i); });
    row.append(tick, go);
    info.replaceChildren(head, ...(p.desc ? [desc] : []), row);
  }
  // Tiro o variante: resta scelto solo l'ultimo toccato
  const variantOff = () => canvas.querySelectorAll('path[data-variant].is-on, [data-variant-badge].is-on').forEach(x => x.classList.remove('is-on'));
  function choose(i) {
    selected = i;
    if (i >= 0) variantOff();
    refresh();
  }
  function refresh(st = state()) {
    if (!dialog.open) return;
    paint(st);
    renderChips(st);
    renderInfo(st);
  }

  openBtn.addEventListener('click', () => {
    const fig = parts();
    if (!fig) return;
    canvas.replaceChildren(...[...fig.children].map(n => n.cloneNode(true)));
    canvas.querySelectorAll('img').forEach(img => { img.loading = 'eager'; });
    canvas.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
    loadHires(canvas);
    if (fullView) {
      fullView.hidden = !fig.dataset.sketchBoth;
      if (fig.dataset.sketchBoth) { showView(canvas, viewOf(fig)); pressView(fullView, viewOf(fig)); }
    }
    title.textContent = fig.dataset.sketchTitle || '';
    ownPitches = (fig.dataset.sketchPitches || '').split(' ').filter(Boolean).map(Number).filter(i => pitchData[i]);
    selected = -1; lastK = 0;
    lockPageZoom(true);
    dialog.showModal();
    back.opened();
    // All'apertura il fuoco va sul riquadro, non su «Chiudi» (niente bordo blu attorno al pulsante)
    stage.focus({ preventScroll: true });
    document.documentElement.style.overflow = 'hidden';
    layout(false);
    refresh();
    setTimeout(sharpen, 400);
  });
  // Safari su iPhone: quando la pagina torna alla misura normale i pulsanti sopra lo
  // schizzo possono restare disegnati alla misura di prima, cioè sfocati: si ridisegnano
  const sharpen = () => {
    if (!dialog.open) return;
    dialog.classList.add('is-redraw');
    requestAnimationFrame(() => requestAnimationFrame(() => dialog.classList.remove('is-redraw')));
  };
  window.visualViewport?.addEventListener('resize', () => { sharpen(); if (dialog.open) layout(true); });
  // «indietro» chiude lo schizzo a tutto schermo e resta sulla scheda
  const back = backCloses(() => dialog.close());
  dialog.addEventListener('close', () => {
    back.closed();
    lockPageZoom(false);
    document.documentElement.style.overflow = '';
    canvas.replaceChildren();
    openBtn.focus({ preventScroll: true });
  });
  dialog.querySelector('[data-sketch-full-close]').addEventListener('click', () => dialog.close());
  const center = () => [view.W / 2, view.H / 2];
  zoomIn.addEventListener('click', () => { zoomAt(center(), view.s * 1.5); render(); });
  zoomOut.addEventListener('click', () => { zoomAt(center(), view.s / 1.5); render(); });
  window.addEventListener('resize', () => { if (dialog.open) layout(true); });
  dialog.addEventListener('keydown', e => {
    if (e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
    const pan = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key];
    if (pan) { view.tx += pan[0]; view.ty += pan[1]; }
    else if (e.key === '+' || e.key === '=') zoomAt(center(), view.s * 1.5);
    else if (e.key === '-') zoomAt(center(), view.s / 1.5);
    else if (e.key === '0') { view.s = 1; }
    else return;
    e.preventDefault();
    clamp(); render();
  });

  // Safari su iPhone: il pizzico non deve ingrandire la pagina (i pulsanti uscirebbero
  // dallo schermo), solo lo schizzo
  const stopZoom = e => e.preventDefault();
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) dialog.addEventListener(t, stopZoom, { passive: false });
  dialog.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });

  // --- Dita e mouse ----------------------------------------------------------
  const pts = new Map();
  let prev = null, gesture = null, lastTap = null;
  const local = (x, y) => { const r = stage.getBoundingClientRect(); return [x - r.left, y - r.top]; };
  const measure = () => {
    const list = [...pts.values()].slice(0, 2);
    const mid = [list.reduce((a, p) => a + p[0], 0) / list.length, list.reduce((a, p) => a + p[1], 0) / list.length];
    return { n: list.length, mid, dist: list.length === 2 ? Math.hypot(list[0][0] - list[1][0], list[0][1] - list[1][1]) : 0 };
  };
  stage.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    stage.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, local(e.clientX, e.clientY));
    if (pts.size === 1) gesture = { moved: 0, tap: true };
    else if (gesture) gesture.tap = false;
    stage.classList.add('is-dragging');
    prev = measure();
  });
  stage.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, local(e.clientX, e.clientY));
    const cur = measure();
    if (prev && cur.n === prev.n) {
      const dx = cur.mid[0] - prev.mid[0], dy = cur.mid[1] - prev.mid[1];
      view.tx += dx; view.ty += dy;
      if (cur.n === 2 && prev.dist > 0) zoomAt(cur.mid, (view.s * cur.dist) / prev.dist);
      if (gesture) { gesture.moved += Math.hypot(dx, dy); if (gesture.moved > 8) gesture.tap = false; }
      clamp(); render();
    }
    prev = cur;
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (e.type === 'pointerup' && gesture?.tap && pts.size === 0) tap(e.clientX, e.clientY);
    prev = pts.size ? measure() : null;
    if (!pts.size) { gesture = null; stage.classList.remove('is-dragging'); }
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    zoomAt(local(e.clientX, e.clientY), view.s * Math.exp(-e.deltaY * 0.0015));
    render();
  }, { passive: false });

  // Tocco: su una sosta mostra il tiro; doppio tocco ingrandisce (o torna all'inizio)
  function tap(x, y) {
    const el = pickLine(document.elementFromPoint(x, y), x, y);
    const g = el?.closest?.('[data-sketch-pitch], [data-hit-seg], [data-seg-label]');
    if (g && canvas.contains(g)) {
      const i = Number(g.dataset.sketchPitch ?? g.dataset.hitSeg ?? g.dataset.segLabel);
      choose(g.dataset.hitSeg !== undefined && i === selected ? -1 : i);
      lastTap = null; return;
    }
    // Variante (linea o bollino): si accende sullo schizzo grande (di nuovo: si spegne)
    const v = el?.closest?.('[data-hit-variant], [data-variant-badge]');
    if (v && canvas.contains(v)) {
      const n = v.dataset.hitVariant ?? v.dataset.variantBadge;
      const on = !canvas.querySelector(`path[data-variant="${n}"].is-on`);
      canvas.querySelectorAll('path[data-variant], [data-variant-badge]').forEach(x2 => x2.classList.toggle('is-on', on && (x2.dataset.variant ?? x2.dataset.variantBadge) === n));
      if (on && selected >= 0) choose(-1);
      lastTap = null; return;
    }
    const now = Date.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
      if (view.s > 1.2) view.s = 1; else zoomAt(local(x, y), 2.5);
      clamp(); render();
      lastTap = null;
    } else lastTap = { t: now, x, y };
  }

  return {
    refresh,
    setView(v) {
      if (!dialog.open) return;
      showView(canvas, v);
      pressView(fullView, v);
      lastK = 0; render();
    },
  };
}
