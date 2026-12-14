// Finestra «Disegna la parete dalla foto»: ricava dalla foto (inquadrata come nello schizzo)
// roccia al sole e in ombra, vegetazione e cespugli e le linee principali, con anteprima, dettaglio e stile.
// Il calcolo è in src/lib/wall-trace.js e gira nel browser: la foto non esce dal dispositivo.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button } from './ui.jsx';
import { PhotoThumb } from './PhotoPicker.jsx';
import { photoName } from '../lib/content.js';
import { photoUrl, ensurePhotoUrl } from '../lib/photos.js';
import { SKETCH_W, SKETCH_H, photoBox, photoFrame, sketchPhotoStyle, ptsString } from '../../lib/sketch.js';
import { renderSketchSvg } from '../../lib/sketch-render.js';
import { traceWall, inkWall } from '../../lib/wall-trace.js';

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

/** Disegno della parete (unità dello schizzo) dai pixel della cornice */
export function wallFromPixels(pixels, { detail, trees, style, overlays, fade = true }) {
  // «China»: tante linee nel verso della roccia e il profilo contro il cielo
  const china = style === 'china';
  const t = china ? inkWall(pixels, { detail, bushes: trees, overlays }) : traceWall(pixels, { detail, bushes: trees, overlays, smooth: false });
  const kx = SKETCH_W / pixels.width, ky = SKETCH_H / pixels.height;
  const conv = pts => ptsString(pts.map(([x, y]) => [x * kx, y * ky]));
  return {
    style,
    detail,
    trees,
    zones: t.regions.map(r => ({ kind: r.cls, pts: conv(r.loop) })),
    lines: t.lines.map(conv),
    ...(china ? { ridge: t.ridge.map(conv), ...(fade ? { fade: true } : {}) } : {}),
  };
}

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
  const [wall, setWall] = useState(null);
  const pixels = useRef(null);
  const name = photoName(part.photo.src);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Calcolo: la prima volta legge la foto, poi rifà solo il disegno
  useEffect(() => {
    let alive = true;
    setStatus('working');
    (async () => {
      try {
        if (!pixels.current) {
          const url = photoUrl(gh, name, 'large') || await ensurePhotoUrl(gh, name);
          pixels.current = framedPixels(await loadImage(url), part.photo);
        }
        // un attimo di respiro: compare «Preparo il disegno…» prima del calcolo
        await new Promise(r => setTimeout(r, 30));
        const w = wallFromPixels(pixels.current, { detail, trees, style: wallStyle, overlays, fade });
        if (!alive) return;
        setWall(w);
        setStatus(w.zones.length || w.lines.length ? 'ready' : 'empty');
      } catch (e) {
        if (alive) setStatus('error');
      }
    })();
    return () => { alive = false; };
    // classico e scuro hanno lo stesso disegno; la china si calcola a parte
  }, [detail, trees, overlays, china]);

  const shown = wall ? (china ? { ...wall, style: wallStyle, fade: fade || undefined } : { ...wall, style: wallStyle, ridge: undefined, fade: undefined }) : null;
  const preview = shown ? renderSketchSvg({ part: { ...part, wall: shown }, pitches, style, hasPhoto: false, calataStart, className: 'absolute inset-0 w-full h-full', ariaLabel: 'Anteprima del disegno della parete' }) : '';
  const btn = on => `min-h-[44px] rounded-xl border text-sm font-bold ${on ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'}`;

  return (
    <div class="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-3" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="wall-title" data-wall-dialog class="bg-white rounded-3xl shadow-xl w-full max-w-5xl max-h-[95vh] overflow-auto p-4 sm:p-5 flex flex-col gap-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 id="wall-title" class="text-lg sm:text-xl font-extrabold tracking-tight">Disegna la parete dalla foto</h2>
            <p class="text-sm text-stone-600 mt-0.5">Profilo della parete, roccia al sole e in ombra, vegetazione, cespugli isolati e fessure principali; con lo stile «China», a righe come nelle vecchie guide. Dopo puoi ritoccarlo con la Gomma, e tornare alla foto quando vuoi.</p>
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
            <div data-wall-preview={status} class="relative w-full overflow-hidden rounded-2xl border border-stone-300 bg-white" style="aspect-ratio: 240 / 230">
              {status === 'ready' && <div class="absolute inset-0" dangerouslySetInnerHTML={{ __html: preview }} />}
              {status === 'working' && <p role="status" class="absolute inset-0 flex items-center justify-center text-sm font-bold text-stone-600">Preparo il disegno…</p>}
              {status === 'empty' && <p role="status" class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-stone-600">Non ho trovato la parete in questa inquadratura: prova un altro dettaglio o sposta la foto.</p>}
              {status === 'error' && <p role="alert" class="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-rose-700">Non riesco a leggere la foto. Riprova tra poco.</p>}
            </div>
            <figcaption class="text-xs font-bold text-stone-600">Anteprima del disegno</figcaption>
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
              <Button variant="primary" disabled={status !== 'ready'} onClick={() => onUse(shown)}>Usa questo disegno</Button>
              <Button onClick={onClose}>Annulla</Button>
              <p class="text-xs text-stone-500">La foto resta salvata: con «Mostra la foto» lo schizzo la riprende quando vuoi.</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
