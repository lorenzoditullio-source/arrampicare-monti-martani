// Editor dello schizzo di una via: tracciato a mano libera, soste, foto di sfondo.
import { useRef, useState } from 'preact/hooks';
import { Button, DraftBanner, ErrorList, Icon, icons, LinkButton, MobileSaveBar } from './ui.jsx';
import { useAutosave, pendingDraft, clearDraft } from '../lib/drafts.js';
import { PhotoLibraryDialog, PhotoThumb } from './PhotoPicker.jsx';
import { buildRouteData, routePhotoNames } from './RouteEditor.jsx';
import { validateRoute } from '../lib/validate.js';
import { photoName, photoSrc, stringifyYaml } from '../lib/content.js';
import { photoChangesFor } from '../lib/photos.js';
import { SKETCH_H, SKETCH_W, nearestOnLine, simplify, sketchLine, sketchPhotoStyle, smoothPath } from '../../lib/sketch.js';

const TOOLS = [
  { key: 'draw', label: 'Disegna tracciato', icon: icons.pencil },
  { key: 'line', label: 'Ritocca tracciato', icon: 'M4 18c4-8 8 2 16-10M4 18h.01M12 13h.01M20 8h.01' },
  { key: 'move', label: 'Sposta sosta', icon: 'M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4' },
  { key: 'add', label: 'Aggiungi sosta', icon: icons.plus },
];

export function SketchEditor({ gh, store, save, setDirty, id }) {
  const entry = store.vie.find(r => r.id === id);
  const d0 = entry ? entry.data : {};
  const [route, setRoute] = useState(() => (d0.route || []).map(p => [p[0], p[1]]));
  const [stations, setStations] = useState(() => (d0.svgPath || []).map(s => ({ ...s })));
  const [photo, setPhoto] = useState(() => (d0.sketchPhoto ? { zoom: 1, x: 50, y: 50, ...d0.sketchPhoto } : null));
  const [mode, setMode] = useState(() => ((d0.route || []).length >= 2 ? 'move' : 'draw'));
  const [selStation, setSelStation] = useState(stations.length ? 0 : null);
  const [selVertex, setSelVertex] = useState(null);
  const [draft, setDraft] = useState(null);
  const [history, setHistory] = useState([]);
  const [snap, setSnap] = useState(true);
  const [library, setLibrary] = useState(false);
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const draftKey = `schizzo/${id}`;
  const sketchState = { route, stations, photo };
  const initial = useRef(JSON.stringify(sketchState));
  const [savedDraft, setSavedDraft] = useState(() => pendingDraft(draftKey, sketchState));
  useAutosave(draftKey, sketchState, !savedDraft && JSON.stringify(sketchState) !== initial.current);
  const area = useRef(null);

  if (!entry || entry.data.type !== 'multipitch') {
    return <div><p class="mb-4">Lo schizzo è disponibile solo per le vie multipitch.</p><LinkButton href="#/vie">Torna all'elenco</LinkButton></div>;
  }

  const pitches = entry.data.pitches || [];
  const remember = () => setHistory(h => h.concat([{ route, stations, photo }]).slice(-30));
  const changed = () => setDirty(true);

  const toSketch = e => {
    const r = area.current.getBoundingClientRect();
    return [
      Math.round(Math.min(SKETCH_W, Math.max(0, ((e.clientX - r.left) / r.width) * SKETCH_W))),
      Math.round(Math.min(SKETCH_H, Math.max(0, ((e.clientY - r.top) / r.height) * SKETCH_H))),
    ];
  };

  // --- Disegno a mano libera ------------------------------------------------------
  const onPointerDown = e => {
    if (mode !== 'draw') return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDraft([toSketch(e)]);
  };
  const onPointerMove = e => {
    if (mode !== 'draw' || !draft) return;
    const p = toSketch(e);
    const last = draft[draft.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 2) setDraft(draft.concat([p]));
  };
  const onPointerUp = () => {
    if (mode !== 'draw' || !draft) return;
    let pts = simplify(draft, 1.6);
    setDraft(null);
    if (pts.length < 2) return;
    if (pts[0][1] < pts[pts.length - 1][1]) pts = pts.slice().reverse(); // sempre dal basso verso l'alto
    remember();
    setRoute(pts);
    changed();
  };

  // --- Tocchi sullo schizzo ---------------------------------------------------------
  const onClick = e => {
    if (mode === 'draw') return;
    const [x, y] = toSketch(e);
    if (mode === 'frame' && photo) {
      remember();
      setPhoto({ ...photo, x: Math.round((x / SKETCH_W) * 100), y: Math.round((y / SKETCH_H) * 100) });
      changed();
      return;
    }
    if (mode === 'line') {
      if (selVertex === null) return;
      remember();
      setRoute(route.map((p, i) => (i === selVertex ? [x, y] : p)));
      changed();
      return;
    }
    const [sx, sy] = (snap && nearestOnLine(route, x, y)) || [x, y];
    remember();
    if (mode === 'add' || selStation === null) {
      const label = `S${stations.length}`;
      const next = stations.concat([{ x: sx, y: sy, label }]).sort((a, b) => b.y - a.y);
      setStations(next);
      setSelStation(next.findIndex(s => s.x === sx && s.y === sy && s.label === label));
      setMode('move');
    } else {
      setStations(stations.map((s, i) => (i === selStation ? { ...s, x: sx, y: sy } : s)));
    }
    changed();
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    setRoute(last.route);
    setStations(last.stations);
    setPhoto(last.photo);
    setHistory(history.slice(0, -1));
    changed();
  };

  const updateStation = (i, patch) => {
    remember();
    setStations(stations.map((s, k) => {
      if (k !== i) return s;
      const n = { ...s, ...patch };
      if (n.pitchIndex === undefined || n.pitchIndex === '' || n.pitchIndex === null) delete n.pitchIndex;
      return n;
    }));
    changed();
  };
  const removeStation = i => {
    remember();
    const next = stations.filter((_, k) => k !== i);
    setStations(next);
    setSelStation(next.length ? Math.max(0, i - 1) : null);
    changed();
  };
  const moveStationOrder = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= stations.length) return;
    remember();
    const next = stations.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setStations(next);
    setSelStation(j);
    changed();
  };

  async function doSave() {
    const svgPath = stations.map(s => {
      const o = { x: s.x, y: s.y, label: s.label || '' };
      if (typeof s.pitchIndex === 'number') o.pitchIndex = s.pitchIndex;
      return o;
    });
    const sketchPhoto = photo ? { src: photo.src, zoom: Math.round(photo.zoom * 100) / 100, x: photo.x, y: photo.y } : undefined;
    const data = buildRouteData({ ...entry.data, svgPath, route, sketchPhoto });
    const problems = validateRoute(data, store.settori.map(s => s.id));
    setErrors(problems);
    if (problems.length) return;
    const names = routePhotoNames(data);
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(data, entry.header) }, ...photoChangesFor(names)],
        message: `Schizzo aggiornato: ${data.name}`,
        photoNames: names,
        apply: s => ({ ...s, vie: s.vie.map(r => (r.id === entry.id ? { ...r, data } : r)) }),
      });
      clearDraft(draftKey);
      initial.current = JSON.stringify(sketchState);
    } catch (e) {
      setErrors([e.message || String(e)]);
    }
    setBusy(false);
  }

  const line = sketchLine(route, stations);
  const tools = photo ? TOOLS.concat([{ key: 'frame', label: 'Inquadra foto', icon: icons.search }]) : TOOLS;
  const hints = {
    draw: "Trascina con il dito o il mouse dall'attacco verso l'alto: la linea viene ammorbidita da sola. Un nuovo disegno sostituisce il precedente.",
    line: selVertex === null ? 'Tocca un quadratino del tracciato, poi tocca il punto dove spostarlo.' : 'Ora tocca lo schizzo nel punto dove spostare il quadratino selezionato.',
    move: selStation !== null && stations[selStation] ? `Tocca lo schizzo per spostare «${stations[selStation].label || 'sosta'}».` : "Scegli una sosta dall'elenco.",
    add: 'Tocca lo schizzo per aggiungere una sosta.',
    frame: 'Tocca il punto della foto da tenere fermo e regola lo zoom con il cursore.',
  };
  const pct = (v, max) => `${(v / max) * 100}%`;

  return (
    <div class="max-w-7xl flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <a href={`#/vie/${entry.id}`} class="text-sm font-semibold text-stone-600 no-underline inline-flex items-center gap-1"><Icon d={icons.back} size={16} />{entry.data.name}</a>
          <h1 class="text-2xl font-extrabold tracking-tight">Schizzo della via</h1>
        </div>
        <Button variant="primary" onClick={doSave} disabled={busy}>{busy ? 'Salvataggio…' : 'Salva e pubblica'}</Button>
      </div>
      <ErrorList errors={errors} />
      {savedDraft && (
        <DraftBanner
          draft={savedDraft}
          onResume={() => { const v = savedDraft.value; setRoute(v.route || []); setStations(v.stations || []); setPhoto(v.photo || null); setSavedDraft(null); changed(); }}
          onDiscard={() => { clearDraft(draftKey); setSavedDraft(null); }}
        />
      )}

      <div class="flex flex-wrap gap-6 items-start">
        <div class="flex-[999_1_520px] min-w-0 flex flex-col gap-3">
          <div class="flex flex-wrap gap-2 items-center justify-between">
            <div role="group" aria-label="Strumento" class="flex flex-wrap rounded-xl border border-stone-300 overflow-hidden bg-white">
              {tools.map(t => (
                <button type="button" aria-pressed={mode === t.key} onClick={() => { setMode(t.key); setSelVertex(null); }}
                  class={`min-h-[44px] px-3 text-sm font-bold border-r border-stone-200 last:border-r-0 inline-flex items-center gap-1.5 ${mode === t.key ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 hover:bg-stone-100'}`}>
                  <Icon d={t.icon} size={15} />{t.label}
                </button>
              ))}
            </div>
            <div class="flex flex-wrap gap-2">
              <Button onClick={() => setLibrary(true)}><Icon d={icons.photo} size={16} />{photo ? 'Cambia foto' : 'Usa una foto come sfondo'}</Button>
              {photo && <Button onClick={() => { remember(); setPhoto(null); setMode(m => (m === 'frame' ? 'move' : m)); changed(); }}>Parete stilizzata</Button>}
            </div>
          </div>

          <div class="flex flex-wrap gap-2 items-center justify-between">
            <p class="text-sm text-stone-700 flex-1 min-w-[260px]">{hints[mode]}</p>
            <div class="flex gap-2">
              <Button onClick={undo} disabled={!history.length}>Annulla</Button>
              <Button variant="danger" onClick={() => { remember(); setRoute([]); setMode('draw'); changed(); }} disabled={!route.length}>Cancella tracciato</Button>
            </div>
          </div>

          {mode === 'frame' && photo && (
            <label class="flex items-center gap-3 text-sm font-bold text-stone-700">
              Zoom
              <input type="range" min="1" max="5" step="0.05" value={photo.zoom} onInput={e => { setPhoto({ ...photo, zoom: Number(e.currentTarget.value) }); changed(); }} class="flex-1 accent-orange-700" />
              <span class="font-mono w-12 text-right">{photo.zoom.toFixed(1)}×</span>
            </label>
          )}

          <div class="relative w-full max-w-[760px] rounded-2xl overflow-hidden border border-stone-700 bg-stone-800 select-none" style="aspect-ratio: 240 / 230">
            {photo && (
              <span class="absolute inset-0 overflow-hidden">
                <PhotoThumb gh={gh} name={photoName(photo.src)} size="large" style={sketchPhotoStyle(photo)} />
                <span class="absolute inset-0 bg-stone-900/20" />
              </span>
            )}
            <svg viewBox="0 0 240 230" preserveAspectRatio="none" class="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
              {!photo && <polygon points="15,220 45,35 195,20 225,220" fill="#3a3532" stroke="#57534e" stroke-width="1" />}
              <path d={smoothPath(line)} fill="none" stroke="#000" stroke-opacity=".45" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
              <path d={smoothPath(line)} fill="none" stroke="#f97316" stroke-width="2.4" stroke-dasharray="5 3" stroke-linecap="round" stroke-linejoin="round" />
              {draft && <path d={'M' + draft.map(p => `${p[0]} ${p[1]}`).join(' L')} fill="none" stroke="#fde047" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />}
              {mode === 'frame' && photo && <circle cx={(photo.x / 100) * 240} cy={(photo.y / 100) * 230} r="6" fill="none" stroke="#fde047" stroke-width="2" />}
            </svg>

            <button
              ref={area}
              type="button"
              aria-label={`Schizzo della via. ${hints[mode]}`}
              onClick={onClick}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={() => setDraft(null)}
              class="absolute inset-0 w-full h-full bg-transparent"
              style={`cursor: crosshair; touch-action: ${mode === 'draw' ? 'none' : 'manipulation'}`}
            />

            {mode === 'line' && route.map((p, i) => (
              <button type="button" aria-label={`Punto ${i + 1} del tracciato`} onClick={() => setSelVertex(i)}
                class="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(p[0], 240)};top:${pct(p[1], 230)}`}>
                <span class={`rounded border-2 border-white shadow ${selVertex === i ? 'w-3.5 h-3.5 bg-yellow-300' : 'w-2.5 h-2.5 bg-orange-500'}`} />
              </button>
            ))}

            {stations.map((s, i) => (
              <button type="button" aria-label={`Seleziona la sosta ${s.label || i + 1}`} onClick={() => { setSelStation(i); setMode('move'); }}
                class={`absolute flex items-center gap-1.5 ${mode === 'draw' || mode === 'line' || mode === 'frame' ? 'opacity-75 pointer-events-none' : ''}`}
                style={`left:${pct(s.x, 240)};top:${pct(s.y, 230)};transform:translate(-11px,-11px)`}>
                <span class={`w-[22px] h-[22px] rounded-full border-[3px] border-orange-400 ${i === selStation ? 'bg-orange-600 ring-4 ring-orange-300/60' : 'bg-stone-900'}`} />
                <span class="text-[13px] font-extrabold text-white bg-stone-900/80 rounded-lg px-1.5 py-0.5 whitespace-nowrap">{s.label}</span>
              </button>
            ))}
          </div>

          <label class="inline-flex items-center gap-2.5 text-sm text-stone-700 min-h-[44px]">
            <input type="checkbox" checked={snap} onChange={() => setSnap(!snap)} class="w-5 h-5 accent-orange-700" />
            Aggancia le soste al tracciato
          </label>
        </div>

        <aside class="flex-[1_1_340px] max-w-md w-full flex flex-col gap-4">
          <section class="bg-white border border-stone-200 rounded-2xl p-4">
            <h2 class="text-base font-extrabold mb-1">Soste, dal basso verso l'alto</h2>
            <p class="text-[13px] text-stone-600 mb-3">Collega ogni sosta al tiro che finisce lì: nella guida, toccandola si apre quel tiro.</p>
            <div class="flex flex-col gap-2">
              {stations.length === 0 && <p class="text-sm text-stone-500">Nessuna sosta: usa «Aggiungi sosta» e tocca lo schizzo.</p>}
              {stations.map((s, i) => (
                <div class={`grid grid-cols-[22px_minmax(84px,1fr)_minmax(96px,110px)_auto] gap-1.5 items-center p-2 rounded-xl border ${i === selStation ? 'border-orange-300 bg-orange-50' : 'border-stone-200'}`}>
                  <button type="button" onClick={() => { setSelStation(i); setMode('move'); }} class="h-11 text-[13px] font-extrabold text-stone-500" aria-label={`Seleziona la sosta ${i + 1}`}>{i + 1}</button>
                  <label class="min-w-0"><span class="sr-only">Etichetta sosta {i + 1}</span>
                    <input type="text" value={s.label} onInput={e => updateStation(i, { label: e.currentTarget.value })} class="w-full rounded-lg border border-stone-300 px-2.5 py-2 min-h-[44px] text-sm font-bold" />
                  </label>
                  <label><span class="sr-only">Tiro collegato alla sosta {i + 1}</span>
                    <select value={s.pitchIndex ?? ''} onChange={e => updateStation(i, { pitchIndex: e.currentTarget.value === '' ? undefined : Number(e.currentTarget.value) })} class="w-full rounded-lg border border-stone-300 px-1.5 py-2 min-h-[44px] text-sm bg-white">
                      <option value="">Nessun tiro</option>
                      {pitches.map((p, k) => <option value={k}>Fine {p.num}</option>)}
                    </select>
                  </label>
                  <span class="flex gap-1">
                    <button type="button" aria-label="Sposta su nell'ordine" disabled={i === 0} onClick={() => moveStationOrder(i, -1)} class="w-9 h-11 rounded-lg border border-stone-200 text-stone-600 disabled:opacity-30 flex items-center justify-center"><Icon d={icons.up} size={14} /></button>
                    <button type="button" aria-label="Elimina sosta" onClick={() => removeStation(i)} class="w-9 h-11 rounded-lg border border-rose-200 text-rose-700 flex items-center justify-center"><Icon d={icons.x} size={14} /></button>
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section class="bg-stone-900 rounded-2xl p-4">
            <div class="flex justify-between items-baseline gap-2 mb-2.5">
              <h2 class="text-[13px] font-extrabold text-orange-400">Anteprima nella scheda</h2>
              <span class="text-xs text-stone-400">come la vede chi arrampica</span>
            </div>
            <div class="relative w-full max-w-[300px] mx-auto rounded-xl overflow-hidden bg-stone-800 border border-stone-700" style="aspect-ratio: 240 / 230">
              {photo && <span class="absolute inset-0 overflow-hidden"><PhotoThumb gh={gh} name={photoName(photo.src)} size="large" style={sketchPhotoStyle(photo)} /></span>}
              <svg viewBox="0 0 240 230" preserveAspectRatio="none" class="absolute inset-0 w-full h-full" aria-hidden="true">
                {!photo && <polygon points="15,220 45,35 195,20 225,220" fill="#3a3532" stroke="#57534e" stroke-width="1" />}
                <path d={smoothPath(line)} fill="none" stroke="#f97316" stroke-width="2.6" stroke-dasharray="5 3" stroke-linecap="round" />
                {stations.map(s => <circle cx={s.x} cy={s.y} r="5.5" fill="#1c1917" stroke="#fb923c" stroke-width="2" />)}
              </svg>
            </div>
          </section>
        </aside>
      </div>

      <MobileSaveBar onSave={doSave} busy={busy ? 'Salvataggio…' : ''} />

      {library && (
        <PhotoLibraryDialog
          gh={gh}
          photos={store.photos}
          onClose={() => setLibrary(false)}
          onPick={n => { remember(); setPhoto({ src: photoSrc(n), zoom: 1, x: 50, y: 50 }); setLibrary(false); setMode('frame'); changed(); }}
        />
      )}
    </div>
  );
}
