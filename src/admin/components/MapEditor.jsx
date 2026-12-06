// Editor dei punti della mappa: tutti i pin su una mappa, spostabili a mano.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { Button, ErrorList, Field, Icon, icons, NumberInput, Segmented, Select, TextArea, TextInput } from './ui.jsx';
import { TILE_LAYERS, useGeolocation } from './GpsPicker.jsx';
import { validatePoint } from '../lib/validate.js';
import { PATHS, slugify, stringifyYaml } from '../lib/content.js';

const r4 = n => Math.round(n * 10000) / 10000;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function pinIcon(p, selected) {
  const sector = p.data.kind === 'settore';
  const size = selected ? 40 : 30;
  const ring = selected ? 'box-shadow:0 0 0 5px rgba(234,88,12,.4),0 4px 12px rgba(0,0,0,.4);' : 'box-shadow:0 3px 8px rgba(0,0,0,.35);';
  const html = `<div style="min-width:${size}px;height:${size}px;padding:0 4px;box-sizing:border-box;border-radius:${sector ? '999px' : '9px'};background:${sector ? '#ea580c' : '#1d4ed8'};color:#fff;border:3px solid #fff;${ring}display:flex;align-items:center;justify-content:center;font:800 ${selected ? 13 : 11}px Inter,sans-serif">${esc(p.data.code || '?')}</div>`;
  return L.divIcon({ html, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

function buildPointData(d) {
  const out = { ordine: d.ordine, kind: d.kind, code: d.code, title: d.title, subtitle: d.subtitle || '', lat: d.lat, lng: d.lng };
  if (d.kind === 'settore' && d.sector) out.sector = d.sector;
  if (d.kind === 'settore' && d.filterQuery && d.filterQuery.trim()) out.filterQuery = d.filterQuery.trim();
  return out;
}

export function MapEditor({ store, save, setDirty }) {
  const original = useMemo(() => new Map(store.punti.map(p => [p.id, JSON.stringify(buildPointData(p.data))])), [store.punti]);
  const [points, setPoints] = useState(() => store.punti.map(p => ({ key: p.id, id: p.id, path: p.path, header: p.header, data: { ...p.data } })));
  const [deleted, setDeleted] = useState([]);
  const [selected, setSelected] = useState(() => (store.punti[0] ? store.punti[0].id : null));
  const [layer, setLayer] = useState('topo');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [geo, locate] = useGeolocation();
  const mapEl = useRef(null);
  const map = useRef(null);
  const tiles = useRef(null);
  const markers = useRef(new Map());
  const selRef = useRef(selected);
  selRef.current = selected;

  const sel = points.find(p => p.key === selected);
  const sectorIds = store.settori.map(s => s.id);
  const isChanged = p => !p.id || original.get(p.id) !== JSON.stringify(buildPointData(p.data));
  const changedCount = points.filter(isChanged).length + deleted.length;

  const update = (key, patch) => {
    setPoints(ps => ps.map(p => (p.key === key ? { ...p, data: { ...p.data, ...patch } } : p)));
    setDirty(true);
  };

  // --- Mappa -------------------------------------------------------------------
  useEffect(() => {
    const c = store.guida?.data.mapCenter || { lat: 42.6075, lng: 12.6065, zoom: 14 };
    map.current = L.map(mapEl.current, { center: [c.lat, c.lng], zoom: c.zoom });
    map.current.on('click', e => {
      if (!selRef.current) return;
      update(selRef.current, { lat: r4(e.latlng.lat), lng: r4(e.latlng.lng) });
    });
    if (points.length > 1) map.current.fitBounds(L.latLngBounds(points.map(p => [p.data.lat, p.data.lng])), { padding: [40, 40], maxZoom: c.zoom });
    setTimeout(() => map.current && map.current.invalidateSize(), 60);
    return () => { map.current.stop(); map.current.remove(); map.current = null; markers.current.clear(); };
  }, []);

  useEffect(() => {
    if (!map.current) return;
    if (tiles.current) tiles.current.remove();
    tiles.current = L.tileLayer(TILE_LAYERS[layer].url, TILE_LAYERS[layer].options).addTo(map.current);
  }, [layer]);

  useEffect(() => {
    if (!map.current) return;
    const keys = new Set(points.map(p => p.key));
    for (const [k, m] of markers.current) if (!keys.has(k)) { m.remove(); markers.current.delete(k); }
    for (const p of points) {
      if (typeof p.data.lat !== 'number' || typeof p.data.lng !== 'number') continue;
      let m = markers.current.get(p.key);
      if (!m) {
        m = L.marker([p.data.lat, p.data.lng], { draggable: true, keyboard: true, title: p.data.title }).addTo(map.current);
        m.on('click', () => setSelected(p.key));
        m.on('dragstart', () => setSelected(p.key));
        m.on('dragend', e => { const ll = e.target.getLatLng(); update(p.key, { lat: r4(ll.lat), lng: r4(ll.lng) }); });
        markers.current.set(p.key, m);
      }
      m.setLatLng([p.data.lat, p.data.lng]);
      m.setIcon(pinIcon(p, p.key === selected));
      m.setZIndexOffset(p.key === selected ? 1000 : 0);
    }
  }, [points, selected]);

  // --- Azioni ------------------------------------------------------------------
  function addPoint() {
    const c = map.current ? map.current.getCenter() : { lat: 42.607, lng: 12.6065 };
    const maxOrder = Math.max(0, ...points.map(p => p.data.ordine || 0));
    const key = `nuovo-${Date.now()}`;
    const n = points.filter(p => p.data.kind === 'parcheggio').length + 1;
    setPoints(ps => ps.concat([{ key, id: null, data: { ordine: maxOrder + 10, kind: 'parcheggio', code: `P${n}`, title: 'Nuovo punto', subtitle: '', lat: r4(c.lat), lng: r4(c.lng) } }]));
    setSelected(key);
    setDirty(true);
  }

  // Vie che partono da un parcheggio (route.parking = id del punto): finché ce ne sono,
  // il parcheggio non si elimina né diventa settore, altrimenti la pubblicazione fallisce
  const routesUsing = p => (p && p.id ? store.vie.filter(r => r.data.parking === p.id) : []);
  const usedBy = routesUsing(sel);
  const usedNote = usedBy.length ? `Lo usano come parcheggio: ${usedBy.map(r => r.data.name || r.id).join(', ')}. Prima scegli un altro parcheggio in quelle schede (Avvicinamento).` : '';

  function removePoint() {
    if (!sel) return;
    if (usedBy.length) { alert(`Non si può eliminare "${sel.data.title}". ${usedNote}`); return; }
    if (!confirm(`Eliminare il punto "${sel.data.title}"?`)) return;
    if (sel.id) setDeleted(d => d.concat([sel]));
    const rest = points.filter(p => p.key !== sel.key);
    setPoints(rest);
    setSelected(rest[0] ? rest[0].key : null);
    setDirty(true);
  }

  function resetPoint() {
    if (!sel || !sel.id) return;
    const orig = store.punti.find(p => p.id === sel.id);
    setPoints(ps => ps.map(p => (p.key === sel.key ? { ...p, data: { ...orig.data } } : p)));
  }

  function useMyPosition() {
    if (!sel) return;
    locate((lat, lng) => {
      update(sel.key, { lat, lng });
      if (map.current) map.current.setView([lat, lng], 17);
    });
  }

  async function doSave() {
    const problems = [];
    points.forEach(p => validatePoint(buildPointData(p.data), sectorIds).forEach(e => problems.push(`${p.data.title || p.data.code || 'Punto'}: ${e}`)));
    setErrors(problems);
    if (problems.length) return;
    const taken = store.punti.map(p => p.id);
    const changes = [];
    const finalPoints = points.map(p => {
      const data = buildPointData(p.data);
      if (p.id && !isChanged(p)) return { ...p, data };
      const id = p.id || slugify(`punto-${p.data.code}-${p.data.title}`, taken.concat(changes.map(c => c.id)));
      const path = p.path || `${PATHS.punti}/${id}.yaml`;
      const header = p.header || '# Pin sulla mappa della home. Coordinate in gradi decimali (WGS84).';
      changes.push({ id, path, text: stringifyYaml(data, header) });
      return { ...p, oldKey: p.key, key: id, id, path, header, data };
    });
    deleted.forEach(p => changes.push({ path: p.path, delete: true }));
    if (!changes.length) return;
    setBusy(true);
    try {
      await save({
        changes: changes.map(({ id, ...c }) => c),
        message: `Mappa: aggiornati ${changes.length} punti`,
        apply: s => ({ ...s, punti: finalPoints.map(p => ({ id: p.id, path: p.path, header: p.header, data: p.data })).sort((a, b) => a.data.ordine - b.data.ordine) }),
      });
      const renamed = finalPoints.find(p => p.oldKey === selected);
      setPoints(finalPoints.map(({ oldKey, ...p }) => p));
      setDeleted([]);
      if (renamed) setSelected(renamed.key);
    } catch (e) {
      setErrors([e.message || String(e)]);
    }
    setBusy(false);
  }

  const sectorOptions = [{ value: '', label: 'Nessuno' }, ...store.settori.map(s => ({ value: s.id, label: `${s.data.code}. ${s.data.shortName}` }))];
  const orig = sel && sel.id ? store.punti.find(p => p.id === sel.id) : null;
  const moved = sel && orig && (orig.data.lat !== sel.data.lat || orig.data.lng !== sel.data.lng);

  return (
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Punti della mappa</h1>
          <p class="text-sm text-stone-500 mt-1">Trascina un pin o seleziona un punto e tocca la mappa per spostarlo.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button variant="soft" onClick={addPoint}><Icon d={icons.plus} size={16} />Nuovo punto</Button>
          <Button variant="primary" onClick={doSave} disabled={busy || !changedCount}>{busy ? 'Salvataggio…' : changedCount ? `Salva ${changedCount} modific${changedCount === 1 ? 'a' : 'he'}` : 'Nessuna modifica'}</Button>
        </div>
      </div>
      <ErrorList errors={errors} />

      <div class="flex flex-wrap gap-4 items-start">
        <nav aria-label="Elenco dei punti" class="flex-[1_1_220px] lg:max-w-[250px] w-full flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1">
          {points.map(p => {
            const on = p.key === selected;
            const sector = p.data.kind === 'settore';
            return (
              <button type="button" onClick={() => { setSelected(p.key); if (map.current) map.current.panTo([p.data.lat, p.data.lng]); }} aria-pressed={on}
                class={`shrink-0 lg:shrink text-left flex items-center gap-2.5 p-2.5 rounded-2xl border min-h-[56px] ${on ? 'bg-orange-50 border-orange-300' : 'bg-white border-stone-200'}`}>
                <span class={`shrink-0 min-w-[30px] h-[30px] px-1 text-white text-[11px] font-extrabold flex items-center justify-center border-2 border-white shadow ${sector ? 'bg-orange-600 rounded-full' : 'bg-blue-700 rounded-lg'}`}>{p.data.code}</span>
                <span class="min-w-0 hidden sm:block">
                  <span class="block text-[13px] font-bold truncate max-w-[180px]">{p.data.title}</span>
                  <span class="block font-mono text-[11px] text-stone-500">{Number(p.data.lat).toFixed(4)}, {Number(p.data.lng).toFixed(4)}</span>
                </span>
                {isChanged(p) && <span class="hidden sm:inline text-[10px] font-bold text-amber-900 bg-amber-100 rounded px-1.5 py-0.5">{p.id ? 'modificato' : 'nuovo'}</span>}
              </button>
            );
          })}
        </nav>

        <div class="flex-[999_1_420px] min-w-0 flex flex-col gap-2">
          <div class="flex justify-end">
            <Segmented label="Tipo di mappa" value={layer} onChange={setLayer} options={[{ value: 'topo', label: 'Sentieri' }, { value: 'sat', label: 'Satellite' }]} />
          </div>
          <div ref={mapEl} class="w-full h-[460px] lg:h-[620px] rounded-2xl border border-stone-300 bg-[#efeae1] overflow-hidden" style="cursor: crosshair" />
        </div>

        {sel && (
          <aside aria-label="Dati del punto selezionato" class="flex-[1_1_280px] lg:max-w-[320px] w-full bg-white border border-stone-200 rounded-2xl p-4 flex flex-col gap-4">
            <div>
              <div class="text-[11px] font-bold tracking-wider uppercase text-stone-500">Punto selezionato</div>
              <h2 class="text-lg font-extrabold">{sel.data.title || 'Senza titolo'}</h2>
            </div>
            <div class="flex flex-col gap-1.5">
              <span class="text-[13px] font-bold text-stone-700">Tipo</span>
              <Segmented label="Tipo di punto" value={sel.data.kind} onChange={v => { if (v !== 'parcheggio' && usedBy.length) { alert(`"${sel.data.title}" non può diventare un settore. ${usedNote}`); return; } update(sel.key, { kind: v }); }} options={[{ value: 'settore', label: 'Settore' }, { value: 'parcheggio', label: 'Parcheggio' }]} />
            </div>
            <div class="grid grid-cols-[90px_minmax(0,1fr)] gap-3">
              <Field label="Codice" required><TextInput value={sel.data.code} onInput={v => update(sel.key, { code: v })} /></Field>
              <Field label="Titolo" required><TextInput value={sel.data.title} onInput={v => update(sel.key, { title: v })} /></Field>
            </div>
            <Field label="Descrizione nel fumetto"><TextArea rows={2} value={sel.data.subtitle} onInput={v => update(sel.key, { subtitle: v })} /></Field>
            {sel.data.kind === 'settore' && (
              <>
                <Field label="Vie collegate" hint="Il fumetto mostrerà «Vedi schede vie del settore»"><Select value={sel.data.sector || ''} onChange={v => update(sel.key, { sector: v || undefined })} options={sectorOptions} /></Field>
                <Field label="Filtro dell'elenco (facoltativo)" hint="Es. Sant’Andrea: mostra solo le vie che contengono questa parola"><TextInput value={sel.data.filterQuery} onInput={v => update(sel.key, { filterQuery: v })} /></Field>
              </>
            )}
            <div class="grid grid-cols-2 gap-3">
              <Field label="Latitudine" required><NumberInput value={sel.data.lat} onChange={v => update(sel.key, { lat: v })} /></Field>
              <Field label="Longitudine" required><NumberInput value={sel.data.lng} onChange={v => update(sel.key, { lng: v })} /></Field>
            </div>
            <Button variant="blue" onClick={useMyPosition} disabled={geo.busy}><Icon d={icons.locate} size={16} />{geo.busy ? 'Cerco la posizione…' : 'Usa la mia posizione attuale'}</Button>
            {geo.accuracy && !geo.error && <p class="text-xs text-blue-800">Posizione dal GPS, precisione circa ±{geo.accuracy} m.</p>}
            {geo.error && <p role="alert" class="text-sm text-rose-800">{geo.error}</p>}
            {moved && (
              <p class="text-[13px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                Spostato da <span class="font-mono">{orig.data.lat}, {orig.data.lng}</span>. <button type="button" onClick={resetPoint} class="font-bold underline">Annulla</button>
              </p>
            )}
            <Button variant="danger" onClick={removePoint} disabled={usedBy.length > 0}><Icon d={icons.trash} size={16} />Elimina questo punto</Button>
            {usedNote && <p class="text-xs text-stone-500" data-parking-in-use>{usedNote}</p>}
          </aside>
        )}
      </div>
    </div>
  );
}
