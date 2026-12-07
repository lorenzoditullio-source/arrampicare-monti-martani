// Disegno delle vie sulla foto di un settore: si sceglie la via dall'elenco e si tocca
// la foto dal piede alla catena. I punti si spostano trascinandoli. Il numero della via
// è quello dell'elenco (da sinistra a destra). Stesso disegno del sito: src/lib/topo.js
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, Icon, icons } from './ui.jsx';
import { PhotoThumb } from './PhotoPicker.jsx';
import { photoName } from '../lib/content.js';
import { cragSectorList } from '../../lib/crag-sectors.js';
import { cragRouteBand } from '../../lib/crag.js';
import { TOPO_MAX, cleanTopo, renderTopoSvg, topoHeight, topoLines } from '../../lib/topo.js';

export function TopoEditorDialog({ gh, draft, sectorKey, onChange, onClose }) {
  const sector = cragSectorList(draft).find(s => s.key === sectorKey);
  const [aspect, setAspect] = useState(4 / 3);
  const first = sector?.routes.find(x => !cleanTopo(x.route.topo).length) || sector?.routes[0];
  const [sel, setSel] = useState(first ? first.index : null);
  const [drag, setDrag] = useState(null);
  const svgRef = useRef(null);
  const moved = useRef(false);

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.documentElement.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.documentElement.style.overflow = ''; };
  }, []);

  if (!sector || !sector.photo?.src) return null;
  const routes = draft.cragRoutes || [];
  const H = topoHeight(aspect);
  const sy = H / TOPO_MAX;
  const current = sel !== null ? routes[sel] : null;
  const pts = current ? (current.topo || []) : [];
  const setPts = next => onChange(routes.map((r, k) => (k === sel ? { ...r, topo: next.length ? next : undefined } : r)));

  // Punto della foto (in millesimi) sotto il dito
  const at = e => {
    const svg = svgRef.current;
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    const c = v => Math.min(TOPO_MAX, Math.max(0, Math.round(v)));
    return [c(q.x), c(q.y / sy)];
  };
  const onBackground = e => {
    if (sel === null || moved.current) return;
    setPts([...pts, at(e)]);
  };
  const onHandleDown = (e, i) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    moved.current = false;
    setDrag(i);
  };
  const onMove = e => {
    if (drag === null) return;
    moved.current = true;
    setPts(pts.map((p, k) => (k === drag ? at(e) : p)));
  };
  // Dopo un trascinamento il «clic» che segue non deve aggiungere un punto
  const onUp = () => { if (drag !== null) { setDrag(null); setTimeout(() => { moved.current = false; }, 0); } };

  const lines = topoLines(sector);
  const pos = sector.routes.findIndex(x => x.index === sel);
  const next = () => { const n = sector.routes[pos + 1]; if (n) setSel(n.index); };
  const drawn = lines.length;

  return (
    <div role="dialog" aria-modal="true" aria-label={`Vie sulla foto: ${sector.name}`} class="fixed inset-0 z-[1200] bg-stone-950 text-white flex flex-col">
      <div class="flex items-center justify-between gap-3 px-4 py-3 border-b border-stone-800">
        <div class="min-w-0">
          <h2 class="text-base font-extrabold truncate">Vie sulla foto · {sector.num ? `${sector.num} · ` : ''}{sector.name}</h2>
          <p class="text-xs text-stone-400">{drawn} di {sector.routes.length} vie disegnate</p>
        </div>
        <Button variant="primary" onClick={onClose}>Fatto</Button>
      </div>
      <div class="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div class="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4">
          <div class="relative" style={`width:min(100%, calc((100dvh - 230px) * ${aspect.toFixed(4)}));`} data-topo-canvas>
            <PhotoThumb gh={gh} name={photoName(sector.photo.src)} size="full" class="block w-full h-auto rounded-lg select-none" onAspect={setAspect} />
            <div class="absolute inset-0 pointer-events-none" dangerouslySetInnerHTML={{ __html: renderTopoSvg({ aspect, lines: lines.filter(l => l.index !== sel) }) }} />
            <svg
              ref={svgRef}
              viewBox={`0 0 ${TOPO_MAX} ${H}`}
              preserveAspectRatio="none"
              class="absolute inset-0 w-full h-full touch-none"
              style={sel === null ? '' : 'cursor:crosshair'}
              onClick={onBackground}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              data-topo-draw
            >
              {pts.length > 1 && (
                <>
                  <polyline points={pts.map(([x, y]) => `${x},${y * sy}`).join(' ')} fill="none" stroke="#1c1917" stroke-width="11" stroke-linecap="round" stroke-linejoin="round" />
                  <polyline points={pts.map(([x, y]) => `${x},${y * sy}`).join(' ')} fill="none" stroke="#fde047" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
                </>
              )}
              {pts.map(([x, y], i) => (
                <circle
                  key={i}
                  cx={x}
                  cy={y * sy}
                  r={i === 0 ? 16 : 13}
                  fill={i === 0 ? '#fde047' : '#fff'}
                  stroke="#1c1917"
                  stroke-width="4"
                  style="cursor:grab"
                  data-topo-point={i}
                  onPointerDown={e => onHandleDown(e, i)}
                  onClick={e => e.stopPropagation()}
                />
              ))}
            </svg>
          </div>
        </div>
        <aside class="lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-stone-800 flex flex-col max-h-[38vh] lg:max-h-none">
          <div class="p-3 flex flex-wrap gap-2 border-b border-stone-800">
            <p class="w-full text-xs text-stone-300">
              {current
                ? (pts.length ? 'Continua a toccare la foto fino alla catena; trascina un punto per spostarlo.' : 'Tocca la foto sul piede della via, poi sui punti fino alla catena.')
                : 'Scegli una via dall\'elenco.'}
            </p>
            <Button onClick={() => setPts(pts.slice(0, -1))} disabled={!pts.length}>Togli l'ultimo punto</Button>
            <Button variant="danger" onClick={() => setPts([])} disabled={!pts.length}><Icon d={icons.trash} size={15} />Cancella la linea</Button>
            <Button onClick={next} disabled={pos < 0 || pos >= sector.routes.length - 1}>Via successiva →</Button>
          </div>
          <ol class="flex-1 overflow-y-auto p-2 flex flex-col gap-1" aria-label="Vie del settore">
            {sector.routes.map(({ route, index, num }) => {
              const done = cleanTopo(route.topo).length > 0;
              const band = cragRouteBand(route.grade);
              return (
                <li>
                  <button
                    type="button"
                    data-topo-pick={index}
                    aria-pressed={sel === index ? 'true' : 'false'}
                    onClick={() => setSel(index)}
                    class={`w-full flex items-center gap-2.5 text-left rounded-xl px-2.5 py-2 text-sm ${sel === index ? 'bg-stone-700 ring-2 ring-yellow-300' : 'hover:bg-stone-800'}`}
                  >
                    <span class="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold text-stone-900" style={`background:${band?.color || '#a8a29e'}`}>{num}</span>
                    <span class="flex-1 min-w-0 truncate font-bold">{route.name || 'Senza nome'}</span>
                    <span class="font-mono text-xs text-stone-300">{route.grade}</span>
                    <span class={`text-xs font-extrabold ${done ? 'text-emerald-400' : 'text-stone-500'}`}>{done ? '✓' : '—'}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </aside>
      </div>
    </div>
  );
}
