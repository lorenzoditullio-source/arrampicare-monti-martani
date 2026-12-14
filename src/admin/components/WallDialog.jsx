// Finestra «Disegna la parete dalla foto»: ricava dalla foto (inquadrata come nello schizzo)
// roccia al sole e in ombra, vegetazione e cespugli e le linee principali, con anteprima, dettaglio e stile.
// Sotto l'anteprima, gli strumenti per correggerlo (pennelli, riquadro, linea calamitata, bosco a
// spruzzo, gomma): il calcolo è in src/lib/wall-trace.js e src/lib/wall-tools.js e gira nel
// browser, la foto non esce dal dispositivo.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Button } from './ui.jsx';
import { PhotoThumb } from './PhotoPicker.jsx';
import { photoName } from '../lib/content.js';
import { photoUrl, ensurePhotoUrl } from '../lib/photos.js';
import { SKETCH_W, SKETCH_H, photoBox, photoFrame, sketchPhotoStyle } from '../../lib/sketch.js';
import { renderSketchSvg } from '../../lib/sketch-render.js';
import { HINT, hintsFromSteps, traceWithHints, traceKey, applySteps, sketchWall, blurredLum, snapPoint, tidyLine } from '../../lib/wall-tools.js';

// Misura del calcolo: lato lungo ~420 px, con le proporzioni della cornice dello schizzo
const CW = 420;
const CH = Math.round((CW * SKETCH_H) / SKETCH_W);

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!url.startsWith('blob:') && !url.startsWith('data:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Foto non leggibile'));
    img.src = url;
  });
}

/** Pixel della foto come si vede nella cornice (stesso zoom e spostamento dello schizzo) */
export function framedPixels(img, photo) {
  const canvas = document.createElement('canvas');
  canvas.width = CW;
  canvas.height = CH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const b = photoBox(img.naturalWidth / img.naturalHeight);
  const { z, ox, oy } = photoFrame(photo);
  ctx.translate(CW / 2 + (ox / 100) * CW, CH / 2 + (oy / 100) * CH);
  ctx.scale(z, z);
  ctx.drawImage(img, (-b.w * CW) / 2, (-b.h * CH) / 2, b.w * CW, b.h * CH);
  return ctx.getImageData(0, 0, CW, CH);
}

/** Disegno della parete (unità dello schizzo) dai pixel della cornice, senza correzioni */
export function wallFromPixels(pixels, opts) {
  return sketchWall(traceWithHints(pixels, opts, null), pixels, opts);
}

// Strumenti per correggere il disegno, con la spiegazione che compare sotto
const TOOLS = [
  ['rock', 'È roccia', 'background:#a8a29e', "Passa il dito dove il disegno ha messo bosco o cielo ma c'è roccia: quando stacchi, il disegno si rifà rispettando la pennellata."],
  ['veg', 'È bosco', 'background:#4d7c32', 'Passa il dito sulla roccia che in realtà è bosco: diventa vegetazione e il disegno si rifà.'],
  ['sky', 'È cielo', 'background:#60a5fa', 'Per un pezzo di cielo preso per roccia o bosco (nuvole, foschia): passaci sopra il dito.'],
  ['rect', 'Ricalcola qui', 'border:1.5px dashed currentColor', 'Trascina un riquadro: lì dentro le linee si calcolano con il dettaglio «Molto», fuori restano come sono.'],
  ['snap', 'Linea calamitata', 'background:currentColor;height:3px', 'Traccia una linea vicino a una fessura o a una cengia: si aggancia alla parte più scura della foto.'],
  ['spray', 'Bosco a spruzzo', 'background:radial-gradient(circle,#4d7c32 0 2px,transparent 2.5px) 0 0/7px 7px', 'Tieni premuto e trascina: semina alberelli dove passi.'],
  ['erase', 'Gomma tratto', 'background:#fff;border:1.5px solid currentColor', "Un tocco su una linea, sul profilo o su un alberello lo toglie tutto."],
];
const BRUSH_COLOR = { 1: '#78716c', 2: '#2e7d32', 3: '#1e6fd0' };
const BRUSH_R = 9; // pixel del calcolo: circa 5 unità dello schizzo
const KX = SKETCH_W / CW, KY = SKETCH_H / CH;
const f1 = v => v.toFixed(1);
const poly = pts => pts.map(([x, y]) => `${f1(x * KX)},${f1(y * KY)}`).join(' ');

/** Segni degli strumenti sopra l'anteprima (unità dello schizzo) */
function stepSvg(s) {
  if (s.t === 'brush') return `<polyline points="${poly(s.pts)}" fill="none" stroke="${BRUSH_COLOR[s.k]}" stroke-opacity=".45" stroke-width="${f1(s.r * 2 * KX)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (s.t === 'rect') return `<rect x="${f1(s.x0 * KX)}" y="${f1(s.y0 * KY)}" width="${f1((s.x1 - s.x0) * KX)}" height="${f1((s.y1 - s.y0) * KY)}" fill="none" stroke="#c62828" stroke-width=".8" stroke-dasharray="3 2"/>`;
  if (s.t === 'line') return `<polyline points="${poly(s.pts)}" fill="none" stroke="#c62828" stroke-width="1.2" stroke-linecap="round"/>`;
  if (s.t === 'trees') return s.list.map(([x, y, r]) => `<circle cx="${f1(x * KX)}" cy="${f1(y * KY)}" r="${f1(r * KX)}" fill="#6aaa4f" stroke="#1c1917" stroke-width=".5"/>`).join('');
  return '';
}
const rectOf = (a, b) => ({ t: 'rect', x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) });

const DETAILS = [[1, 'Poco'], [2, 'Medio'], [3, 'Molto']];
const TREES = [[0, 'Nessuno'], [1, 'Pochi'], [2, 'Medi'], [3, 'Molti']];
const STYLES = [
  ['classico', 'Classico', 'background:#e4e4e2;border:1.5px solid #1c1917;box-shadow:inset -7px -7px 0 #8e8e8a'],
  ['scuro', 'Scuro', 'background:#78716c;border:1.5px solid #e7e5e4;box-shadow:inset -7px -7px 0 #3a4532'],
  ['china', 'China', 'background:#fff repeating-linear-gradient(45deg,#1c1917 0 1px,transparent 1px 4px);border:1.5px solid #1c1917'],
];

export function WallDialog({ gh, part, pitches, style, calataStart, aspect, onUse, onClose }) {
  const [detail, setDetail] = useState(part.wall?.detail || 2);
  const [trees, setTrees] = useState([0, 1, 2, 3].includes(part.wall?.trees) ? part.wall.trees : part.wall?.detail || 2);
  const [wallStyle, setWallStyle] = useState(part.wall?.style || 'classico');
  const [overlays, setOverlays] = useState(true);
  const [fade, setFade] = useState(part.wall?.style === 'china' ? !!part.wall.fade : true);
  const china = wallStyle === 'china';
  const [status, setStatus] = useState('working');
  const [busy, setBusy] = useState(false);
  const [wall, setWall] = useState(null);
  // correzioni: passi in ordine, strumento scelto, passo in corso (mentre il dito è giù)
  const [steps, setSteps] = useState([]);
  const [tool, setTool] = useState(null);
  const [cur, setCur] = useState(null);
  const [under, setUnder] = useState(0);
  const [showSteps, setShowSteps] = useState(true);
  const [note, setNote] = useState('');
  const pixels = useRef(null);
  const lum = useRef(null);
  const cache = useRef({ key: '', base: null, hi: null, drawn: null });
  const board = useRef(null);
  const seed = useRef(7);
  const name = photoName(part.photo.src);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Calcolo: la prima volta legge la foto; poi rifà il disegno solo se cambiano regolazioni o
  // pennellate, e applica gli altri passi (veloci) sopra
  useEffect(() => {
    let alive = true;
    const opts = { detail, trees, style: china ? 'china' : 'classico', overlays };
    const key = traceKey(opts, steps);
    const needHi = detail !== 3 && steps.some(s => s.t === 'rect');
    const slow = !pixels.current || cache.current.key !== key || (needHi && !cache.current.hi);
    if (!wall) setStatus('working');
    setBusy(!!wall && slow);
    (async () => {
      try {
        if (!pixels.current) {
          const url = photoUrl(gh, name, 'large') || await ensurePhotoUrl(gh, name);
          pixels.current = framedPixels(await loadImage(url), part.photo);
        }
        // un attimo di respiro: compare «Preparo il disegno…» prima del calcolo
        if (slow) await new Promise(r => setTimeout(r, 30));
        const c = cache.current;
        if (c.key !== key) {
          const hints = hintsFromSteps(steps, CW, CH);
          cache.current = { key, base: traceWithHints(pixels.current, opts, hints), hi: null, hints };
        }
        if (needHi && !cache.current.hi) cache.current.hi = traceWithHints(pixels.current, { ...opts, detail: 3 }, cache.current.hints);
        const { base, hi } = cache.current;
        const drawn = applySteps(base, detail === 3 ? base : hi, steps);
        cache.current.drawn = drawn;
        if (!alive) return;
        const w = sketchWall(drawn, pixels.current, { ...opts, fade });
        setWall(w);
        setStatus(w.zones.length || w.lines.length ? 'ready' : 'empty');
      } catch (e) {
        if (alive) setStatus('error');
      }
      if (alive) setBusy(false);
    })();
    return () => { alive = false; };
    // classico e scuro hanno lo stesso disegno; la china si calcola a parte
  }, [detail, trees, overlays, china, steps]);

  const shown = wall ? (china ? { ...wall, style: wallStyle, fade: fade || undefined } : { ...wall, style: wallStyle, ridge: undefined, fade: undefined }) : null;
  const preview = useMemo(
    () => (shown ? renderSketchSvg({ part: { ...part, wall: shown }, pitches, style, hasPhoto: false, calataStart, className: 'absolute inset-0 w-full h-full', ariaLabel: 'Anteprima del disegno della parete' }) : ''),
    [wall, wallStyle, fade],
  );
  const btn = on => `min-h-[44px] rounded-xl border text-sm font-bold ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`;

  // --- Strumenti sulla tavola ---------------------------------------------------------------
  const pick = k => { setTool(t => (t === k ? null : k)); setNote(''); };
  const ready = status === 'ready' || status === 'empty';
  /** Puntatore → pixel della foto del calcolo */
  function px(e) {
    const r = board.current.getBoundingClientRect();
    return [Math.max(0, Math.min(CW - 1, ((e.clientX - r.left) / r.width) * CW)), Math.max(0, Math.min(CH - 1, ((e.clientY - r.top) / r.height) * CH))];
  }
  const rnd = () => ((seed.current = (seed.current * 16807) % 2147483647) / 2147483647);
  const snap = p => {
    lum.current ||= blurredLum(pixels.current);
    return snapPoint(lum.current, CW, CH, p);
  };
  const push = (s, msg) => { setSteps(list => list.concat([s])); setNote(msg); };
  function down(e) {
    if (!tool || !ready || !pixels.current || busy) return;
    e.preventDefault();
    board.current.setPointerCapture?.(e.pointerId);
    const p = px(e);
    if (tool === 'erase') {
      const before = cache.current.drawn;
      const after = before && applySteps(before, null, [{ t: 'erase', p }]);
      if (!after || (after.lines.length === before.lines.length && after.ridge.length === before.ridge.length && after.regions.length === before.regions.length)) {
        setNote('Qui non c\'è niente da togliere: tocca proprio sopra una linea o un alberello.');
        return;
      }
      const what = after.lines.length < before.lines.length ? 'la linea' : after.ridge.length < before.ridge.length ? 'il tratto di profilo' : "l'alberello";
      push({ t: 'erase', p: p.map(Math.round) }, `Tolto ${what}.`);
      return;
    }
    if (HINT[tool]) setCur({ t: 'brush', k: HINT[tool], r: BRUSH_R, pts: [p.map(Math.round)] });
    else if (tool === 'rect') setCur({ t: 'rect', a: p, b: p });
    else if (tool === 'snap') setCur({ t: 'line', pts: [snap(p)] });
    else if (tool === 'spray') setCur({ t: 'trees', list: [[p[0], p[1], 5 + rnd() * 2]], last: p });
  }
  function move(e) {
    if (!cur) return;
    const p = px(e);
    if (cur.t === 'brush') {
      const l = cur.pts[cur.pts.length - 1];
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) > 3) setCur({ ...cur, pts: cur.pts.concat([p.map(Math.round)]) });
    } else if (cur.t === 'rect') setCur({ ...cur, b: p });
    else if (cur.t === 'line') {
      const q = snap(p), l = cur.pts[cur.pts.length - 1];
      if (Math.hypot(q[0] - l[0], q[1] - l[1]) > 3) setCur({ ...cur, pts: cur.pts.concat([q]) });
    } else if (cur.t === 'trees' && Math.hypot(p[0] - cur.last[0], p[1] - cur.last[1]) > 9) {
      setCur({ ...cur, last: p, list: cur.list.concat([[p[0] + (rnd() - 0.5) * 14, p[1] + (rnd() - 0.5) * 14, 5 + rnd() * 2]]) });
    }
  }
  function up() {
    if (!cur) return;
    const c = cur;
    setCur(null);
    if (c.t === 'brush') push({ t: 'brush', k: c.k, r: c.r, pts: c.pts }, { 1: 'Pennellata «È roccia»: disegno rifatto.', 2: 'Pennellata «È bosco»: disegno rifatto.', 3: 'Pennellata «È cielo»: disegno rifatto.' }[c.k]);
    else if (c.t === 'rect') {
      const r = rectOf(c.a, c.b);
      if (r.x1 - r.x0 < 8 || r.y1 - r.y0 < 8) setNote('Riquadro troppo piccolo: trascina il dito per allargarlo.');
      else if (detail === 3) setNote('Il dettaglio è già «Molto»: il riquadro non cambierebbe niente.');
      else push({ ...r, x0: Math.round(r.x0), y0: Math.round(r.y0), x1: Math.round(r.x1), y1: Math.round(r.y1) }, 'Zona ricalcolata con più dettaglio.');
    } else if (c.t === 'line') {
      if (c.pts.length > 2) push({ t: 'line', pts: tidyLine(c.pts) }, 'Linea agganciata alla foto.');
      else setNote('Linea troppo corta: trascina il dito lungo la fessura.');
    } else if (c.t === 'trees') {
      const list = c.list.map(([x, y, r]) => [Math.round(x), Math.round(y), Math.round(r * 10) / 10]);
      push({ t: 'trees', list }, list.length === 1 ? 'Seminato un alberello.' : `Seminati ${list.length} alberelli.`);
    }
  }
  const undo = () => { if (!steps.length) return; setSteps(steps.slice(0, -1)); setNote("Annullata l'ultima correzione."); };
  const restart = () => { if (!steps.length) return; setSteps([]); setNote('Si riparte dal disegno automatico.'); };
  // gli alberelli seminati si vedono già nel disegno: dopo il gesto non si ripassano
  const overlay = (showSteps ? steps.filter(s => s.t !== 'trees').map(stepSvg).join('') : '') + (cur ? stepSvg(cur.t === 'rect' ? rectOf(cur.a, cur.b) : cur) : '');
  const help = TOOLS.find(t => t[0] === tool)?.[3];
  const u = under / 100;

  return (
    <div class="fixed inset-0 z-[1200] bg-stone-900/50 flex items-center justify-center p-3" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="wall-title" data-wall-dialog class="bg-white rounded-3xl shadow-xl w-full max-w-5xl max-h-[95vh] overflow-auto p-4 sm:p-5 flex flex-col gap-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 id="wall-title" class="text-lg sm:text-xl font-extrabold tracking-tight">Disegna la parete dalla foto</h2>
            <p class="text-sm text-stone-600 mt-0.5">Profilo della parete, roccia al sole e in ombra, vegetazione, cespugli isolati e fessure principali; con lo stile «China», a righe come nelle vecchie guide. Se il calcolo sbaglia, correggilo con gli strumenti sotto l'anteprima. Dopo puoi ritoccarlo con la Gomma, e tornare alla foto quando vuoi.</p>
          </div>
          <button type="button" aria-label="Chiudi" onClick={onClose} class="w-11 h-11 shrink-0 rounded-xl border border-stone-200 text-lg text-stone-700">✕</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_250px] gap-4">
          <figure class="m-0 flex flex-col gap-1.5">
            <div class="relative w-full overflow-hidden rounded-2xl border border-stone-300 bg-stone-800" style="aspect-ratio: 240 / 230">
              <span class="absolute inset-0 overflow-hidden"><PhotoThumb gh={gh} name={name} size="large" style={sketchPhotoStyle(part.photo, aspect)} /></span>
            </div>
            <figcaption class="text-xs font-bold text-stone-600">Foto, inquadrata come nello schizzo</figcaption>
          </figure>
          <figure class="m-0 flex flex-col gap-1.5">
            <div
              ref={board}
              data-wall-preview={status}
              data-wall-tool={tool || undefined}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              class={`relative w-full overflow-hidden rounded-2xl border bg-white select-none ${tool && ready ? 'border-stone-900 cursor-crosshair' : 'border-stone-300'}`}
              style={`aspect-ratio: 240 / 230; touch-action: ${tool ? 'none' : 'auto'}`}
            >
              {u > 0 && <span aria-hidden="true" class="absolute inset-0 overflow-hidden pointer-events-none"><PhotoThumb gh={gh} name={name} size="large" style={sketchPhotoStyle(part.photo, aspect)} /></span>}
              {status === 'ready' && <div class="absolute inset-0 pointer-events-none" style={`opacity:${1 - u * 0.7}`} dangerouslySetInnerHTML={{ __html: preview }} />}
              {ready && overlay && <svg data-wall-steps aria-hidden="true" viewBox={`0 0 ${SKETCH_W} ${SKETCH_H}`} class="absolute inset-0 w-full h-full pointer-events-none" dangerouslySetInnerHTML={{ __html: overlay }} />}
              {busy && <span role="status" class="absolute right-2 top-2 rounded-full bg-stone-900 text-white text-xs font-bold px-2.5 py-1">Ridisegno…</span>}
              {status === 'working' && <p role="status" class="absolute inset-0 flex items-center justify-center text-sm font-bold text-stone-600">Preparo il disegno…</p>}
              {status === 'empty' && <p role="status" class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-stone-600 pointer-events-none">Non ho trovato la parete in questa inquadratura: prova un altro dettaglio, sposta la foto o segna la roccia con «È roccia».</p>}
              {status === 'error' && <p role="alert" class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-rose-700">Non riesco a leggere la foto. Riprova tra poco.</p>}
            </div>
            <figcaption class="text-xs font-bold text-stone-600">Anteprima del disegno</figcaption>
            <div class="flex flex-col gap-2 mt-1" data-wall-tools>
              <span class="text-xs font-bold uppercase tracking-wide text-stone-500">Correggi il disegno</span>
              <div role="group" aria-label="Strumenti per correggere il disegno" class="grid grid-cols-4 gap-1">
                {TOOLS.map(([k, label, sw]) => (
                  <button type="button" aria-pressed={tool === k} disabled={!ready} onClick={() => pick(k)} class={`${btn(tool === k)} inline-flex flex-col items-center justify-center gap-1 py-1.5 px-1 text-xs leading-tight disabled:opacity-50`}>
                    <span aria-hidden="true" class="w-5 h-2 rounded-sm" style={sw} />{label}
                  </button>
                ))}
              </div>
              <p class="text-sm text-stone-700 border-l-[3px] border-orange-700 pl-2.5 min-h-[40px]">{help || 'Scegli uno strumento, poi usalo sull\'anteprima. Ritocca di nuovo lo strumento per tornare a scorrere la pagina.'}</p>
              <p role="status" aria-live="polite" data-wall-tool-status class="text-sm font-bold text-stone-700 min-h-[20px]">{note}</p>
              <div class="grid grid-cols-2 gap-1">
                <button type="button" disabled={!steps.length || busy} onClick={undo} class={`${btn(false)} disabled:opacity-50`}>↶ Annulla l'ultima</button>
                <button type="button" disabled={!steps.length || busy} onClick={restart} class={`${btn(false)} disabled:opacity-50`}>Ricomincia</button>
              </div>
              <label class="grid grid-cols-[auto_minmax(0,1fr)_40px] items-center gap-2 text-sm text-stone-800 min-h-[44px]">
                Foto sotto
                <input type="range" min="0" max="100" step="10" value={under} onInput={e => setUnder(Number(e.currentTarget.value))} data-wall-under class="w-full accent-orange-700" />
                <span class="text-right tabular-nums">{under}%</span>
              </label>
              <label class="flex items-center gap-2.5 text-sm text-stone-800 min-h-[44px]">
                <input type="checkbox" checked={showSteps} onChange={e => setShowSteps(e.currentTarget.checked)} class="w-5 h-5 accent-orange-700" />
                Mostra le correzioni fatte
              </label>
            </div>
          </figure>
          <div class="flex flex-col gap-4 sm:col-span-2 lg:col-span-1">
            <div class="flex flex-col gap-1.5">
              <span class="text-xs font-bold uppercase tracking-wide text-stone-500">Dettaglio della roccia</span>
              <div role="group" aria-label="Dettaglio della roccia" class="grid grid-cols-3 gap-1">
                {DETAILS.map(([n, label]) => <button type="button" aria-pressed={detail === n} onClick={() => setDetail(n)} class={btn(detail === n)}>{label}</button>)}
              </div>
              <span class="text-xs text-stone-500">{china ? 'Quante linee nel verso della roccia: bancate, fessure, spigoli.' : "Zone d'ombra e linee: fessure, cenge, diedri."}</span>
            </div>
            <div class="flex flex-col gap-1.5">
              <span class="text-xs font-bold uppercase tracking-wide text-stone-500">{china ? 'Alberi e cespugli' : 'Cespugli sulla roccia'}</span>
              <div role="group" aria-label={china ? 'Alberi e cespugli' : 'Cespugli sulla roccia'} class="grid grid-cols-4 gap-1">
                {TREES.map(([n, label]) => <button type="button" aria-pressed={trees === n} onClick={() => setTrees(n)} class={`${btn(trees === n)} px-1`}>{label}</button>)}
              </div>
            </div>
            <div class="flex flex-col gap-1.5">
              <span class="text-xs font-bold uppercase tracking-wide text-stone-500">Stile</span>
              <div role="group" aria-label="Stile" class="grid grid-cols-3 gap-1">
                {STYLES.map(([k, label, sw]) => (
                  <button type="button" aria-pressed={wallStyle === k} onClick={() => setWallStyle(k)} class={`${btn(wallStyle === k)} inline-flex flex-col items-center justify-center gap-1 py-1.5 px-1`}>
                    <span aria-hidden="true" class="w-5 h-5 rounded-md" style={sw} />{label}
                  </button>
                ))}
              </div>
            </div>
            {china && (
              <label class="flex items-center gap-2.5 text-sm text-stone-800 min-h-[44px]">
                <input type="checkbox" data-wall-fade checked={fade} onChange={e => setFade(e.currentTarget.checked)} class="w-5 h-5 accent-orange-700" />
                Primo piano sfumato (in basso e ai lati)
              </label>
            )}
            <label class="flex items-center gap-2.5 text-sm text-stone-800 min-h-[44px]">
              <input type="checkbox" checked={overlays} onChange={e => setOverlays(e.currentTarget.checked)} class="w-5 h-5 accent-orange-700" />
              Ignora i tracciati già disegnati sulla foto
            </label>
            <div class="mt-auto flex flex-col gap-2">
              <Button variant="primary" disabled={status !== 'ready' || busy} onClick={() => onUse(shown)}>Usa questo disegno</Button>
              <Button onClick={onClose}>Annulla</Button>
              <p class="text-xs text-stone-500">La foto resta salvata: con «Mostra la foto» lo schizzo la riprende quando vuoi. Le correzioni fatte qui finiscono nel disegno; se lo rifai dalla foto, si riparte da capo.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
