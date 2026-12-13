// Editor dell'avvicinamento di una via: parcheggio, sentiero disegnato sulla mappa,
// punto di attacco (= coordinate gps della scheda), tempo e dislivello; per le vie lunghe
// anche il sentiero di discesa, dall'uscita della via in giù.
// Tracce GPX da ricalcare: le tracce del catalogo (su GitHub in `tracce/`, per tutte le schede) si
// vedono in viola sotto il disegno; con «Prendi un tratto» due tocchi ne scelgono il pezzo che
// serve, e i punti disegnati a mano vicino alla linea viola si agganciano a lei.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { Button, DraftBanner, ErrorList, Field, HiddenBadge, Icon, icons, LinkButton, MobileSaveBar, Segmented, Select, TextInput } from './ui.jsx';
import { TILE_LAYERS, useGeolocation } from './GpsPicker.jsx';
import { buildRouteData } from './RouteEditor.jsx';
import { validateRoute } from '../lib/validate.js';
import { stringifyYaml } from '../lib/content.js';
import { useAutosave, pendingDraft, clearDraft } from '../lib/drafts.js';
import { approachInfo, buildGpx, formatDistance, haversine, mapyGpxUrl, mapyRouteUrl, nearbyOnTrack, nearestOnTrack, parseGpx, simplifyTrack, sliceOptions, trackMeters } from '../../lib/approach.js';
import { trackFromGpx, useTracce } from '../lib/tracce.js';
import { GpxCatalog, GpxChoice, trackName, VIOLET } from './GpxCatalog.jsx';

const r5 = n => Math.round(n * 1e5) / 1e5;
const pt = ll => [r5(ll.lat), r5(ll.lng)];
const div = html => L.divIcon({ className: '', html, iconSize: [0, 0], iconAnchor: [0, 0] });
const vertexIcon = (n, selected, color = '#ea580c') => div(`<div style="transform:translate(-50%,-50%);width:${selected ? 20 : 16}px;height:${selected ? 20 : 16}px;border-radius:99px;background:${selected ? color : '#fff'};border:3px solid ${color};box-shadow:0 1px 4px rgba(0,0,0,.35);cursor:grab" title="Punto ${n}"></div>`);
const DESCENT_COLOR = '#2563eb';
const ACCESS_COLOR = '#ea580c';
// Tocco sulla linea viola: tolleranza in pixel dello schermo (un dito non è preciso)
const PICK_PX = 30;
const SNAP_PX = 18;

/** Quanti metri sono `px` pixel sulla mappa, nel punto `latlng` (dipende dallo zoom) */
function pxToMeters(map, latlng, px) {
  const c = map.latLngToContainerPoint(latlng);
  return map.distance(latlng, map.containerPointToLatLng(L.point(c.x + px, c.y)));
}

/** Punto del sentiero disegnato a mano: vicino a una traccia viola si aggancia a lei */
function snapToTracks(map, latlng, tracks) {
  if (!tracks.length) return pt(latlng);
  const p = [latlng.lat, latlng.lng];
  const tol = pxToMeters(map, latlng, SNAP_PX);
  let best = null;
  for (const t of tracks) {
    const n = nearestOnTrack(t.points, p);
    if (n && n.d <= tol && (!best || n.d < best.d)) best = n;
  }
  return best ? [r5(best.at[0]), r5(best.at[1])] : pt(latlng);
}

/** Tratto preso dalla traccia, alleggerito come un GPX importato e con i numeri arrotondati */
function lighten(points) {
  let simple = simplifyTrack(points, 8);
  if (simple.length > 150) simple = simplifyTrack(points, 20);
  return simple.map(([a, b]) => [r5(a), r5(b)]);
}
const flagIcon = (label, color) => div(`<div style="transform:translate(-50%,-50%);position:relative;width:16px;height:16px;border-radius:99px;background:#fff;border:3px solid ${color};box-shadow:0 1px 4px rgba(0,0,0,.35)"><span style="position:absolute;left:18px;top:-6px;background:${color};color:#fff;font:800 12px/1 Inter,system-ui,sans-serif;padding:5px 8px;border-radius:99px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.3)">${label}</span></div>`);

/** Nuovo punto della discesa: dentro il tratto più vicino (25 px), altrimenti in fondo */
function insertDescentPoint(map, descent, p) {
  const c = map.latLngToContainerPoint(p);
  let best = -1, bestD = 25;
  for (let k = 0; k < descent.length - 1; k++) {
    const a = map.latLngToContainerPoint(descent[k]), b = map.latLngToContainerPoint(descent[k + 1]);
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
    const d = Math.hypot(c.x - (a.x + t * dx), c.y - (a.y + t * dy));
    if (d < bestD && t > 0.05 && t < 0.95) { bestD = d; best = k; }
  }
  const out = descent.slice();
  if (best === -1) out.push(p);
  else out.splice(best + 1, 0, p);
  return out;
}
const attaccoIcon = precise => div(`<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;width:max-content;cursor:grab"><span style="background:${precise ? '#c2410c' : '#78716c'};color:#fff;font-size:12px;font-weight:800;padding:5px 9px;border-radius:9px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);white-space:nowrap">🧗 Attacco${precise ? '' : ' (da segnare)'}</span><span style="width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:9px solid ${precise ? '#c2410c' : '#78716c'}"></span></div>`);
// Il codice del parcheggio è testo scritto a mano: si mostra com'è, senza diventare codice della pagina
const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const parkingIcon = code => div(`<div style="transform:translate(-50%,-50%);background:#1d4ed8;color:#fff;min-width:32px;height:32px;padding:0 4px;box-sizing:border-box;border-radius:9px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;border:3px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.35)">${escHtml(code)}</div>`);

/**
 * Nuovo punto del sentiero: se il tocco è vicino (25 px) a un tratto della linea,
 * il punto si inserisce in quel tratto; altrimenti si aggiunge in fondo.
 */
function insertPoint(map, s, p, parkingAt) {
  const park = parkingAt;
  const line = [...(park ? [park] : []), ...s.track, ...(s.attacco ? [s.attacco] : [])];
  const c = map.latLngToContainerPoint(p);
  let best = -1, bestD = 25;
  for (let k = 0; k < line.length - 1; k++) {
    const a = map.latLngToContainerPoint(line[k]), b = map.latLngToContainerPoint(line[k + 1]);
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
    const d = Math.hypot(c.x - (a.x + t * dx), c.y - (a.y + t * dy));
    if (d < bestD && t > 0.05 && t < 0.95) { bestD = d; best = k; }
  }
  const out = s.track.slice();
  if (best === -1) out.push(p);
  else out.splice(best + (park ? 0 : 1), 0, p);
  return out;
}

export function ApproachEditor({ gh, store, setStore, save, setDirty, id, setToast, config }) {
  const entry = store.vie.find(r => r.id === id);
  const d0 = entry ? entry.data : {};
  const parkings = store.punti.filter(p => p.data.kind === 'parcheggio');
  const points = store.punti.map(p => ({ lat: p.data.lat, lng: p.data.lng }));
  const center = store.guida?.data.mapCenter || { lat: 42.6075, lng: 12.6065, zoom: 14 };
  const longRoute = d0.type === 'multipitch';

  const startState = () => ({
    parking: d0.parking || '',
    track: (d0.approachTrack || []).map(p => [p[0], p[1]]),
    descent: (d0.descentTrack || []).map(p => [p[0], p[1]]),
    attacco: typeof d0.gps?.lat === 'number' && typeof d0.gps?.lng === 'number' ? [d0.gps.lat, d0.gps.lng] : null,
    time: d0.approachTime || '',
    gain: d0.approachGain || '',
  });
  const [st, setSt] = useState(startState);
  const [tool, setTool] = useState(() => ((d0.approachTrack || []).length ? 'track' : 'attacco'));
  const [selected, setSelected] = useState(null);
  const [history, setHistory] = useState([]);
  const [layer, setLayer] = useState('topo');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [geo, locate] = useGeolocation();
  // Tracce GPX da ricalcare: catalogo su GitHub e tracce mostrate su questa scheda
  const tracce = useTracce(id, { gh, store, setStore });
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [choice, setChoice] = useState(null); // file GPX appena scelto: { rec, text }
  // Tratto da prendere: null, oppure { trackId, starts, ends, options, k, attaccoAtEnd, miss }
  const [pick, setPick] = useState(null);
  const draftKey = `avvicinamento/${id}`;
  const initial = useRef(JSON.stringify(st));
  const [savedDraft, setSavedDraft] = useState(() => pendingDraft(draftKey, st));
  useAutosave(draftKey, st, !savedDraft && JSON.stringify(st) !== initial.current);

  const mapEl = useRef(null);
  const helpEl = useRef(null);
  const map = useRef(null);
  const tiles = useRef(null);
  const layerGroup = useRef(null);
  const refGroup = useRef(null);
  const pickGroup = useRef(null);
  const live = useRef({ st, tool });
  live.current = { st, tool, pick, shown: tracce.shown };
  const parkAtOf = s => { const p = parkings.find(x => x.id === s.parking); return p ? [p.data.lat, p.data.lng] : null; };

  const update = (patch, remember = true) => {
    if (remember) setHistory(h => h.concat([live.current.st]).slice(-40));
    setSt(s => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }));
    setDirty(true);
  };

  // Mappa: creata una volta; i clic usano lo stato più recente (live)
  useEffect(() => {
    if (!mapEl.current) return undefined;
    const m = L.map(mapEl.current, { zoomControl: true });
    map.current = m;
    // Le tracce viola stanno sotto il disegno (overlayPane = 400) e non rispondono ai tocchi
    m.createPane('ricalco');
    m.getPane('ricalco').style.zIndex = 350;
    m.createPane('tratto');
    m.getPane('tratto').style.zIndex = 450;
    refGroup.current = L.layerGroup().addTo(m);
    layerGroup.current = L.layerGroup().addTo(m);
    pickGroup.current = L.layerGroup().addTo(m);
    const s = live.current.st;
    const park = parkings.find(p => p.id === s.parking);
    const all = [...s.track, ...(s.descent || []), ...(s.attacco ? [s.attacco] : []), ...(park ? [[park.data.lat, park.data.lng]] : [])];
    if (all.length > 1) m.fitBounds(L.latLngBounds(all), { padding: [50, 50], maxZoom: 17, animate: false });
    else if (all.length === 1) m.setView(all[0], 16, { animate: false });
    else m.setView([center.lat, center.lng], center.zoom, { animate: false });
    m.on('click', e => {
      const { tool: t, pick: pk, shown } = live.current;
      if (pk) { live.current.onPick(e.latlng); return; }
      if (t === 'track') { const p = snapToTracks(m, e.latlng, shown); update(s2 => ({ track: insertPoint(m, s2, p, parkAtOf(s2)) })); }
      else if (t === 'descent') { const p = snapToTracks(m, e.latlng, shown); update(s2 => ({ descent: insertDescentPoint(m, s2.descent || [], p) })); }
      else update({ attacco: pt(e.latlng) });
      setSelected(null);
    });
    const resize = setTimeout(() => m.invalidateSize(), 50);
    // stop() e clearTimeout(): un'animazione di zoom o il ridimensionamento ancora in sospeso non
    // devono girare su una mappa già tolta (uscendo subito dalla pagina)
    return () => { clearTimeout(resize); m.stop(); m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!map.current) return;
    if (tiles.current) tiles.current.remove();
    tiles.current = L.tileLayer(TILE_LAYERS[layer].url, TILE_LAYERS[layer].options).addTo(map.current);
  }, [layer]);

  const park = parkings.find(p => p.id === st.parking);
  const parkAt = park ? [park.data.lat, park.data.lng] : null;
  const info = approachInfo({
    gps: st.attacco ? { lat: st.attacco[0], lng: st.attacco[1] } : {},
    parking: park ? { lat: park.data.lat, lng: park.data.lng, code: park.data.code, title: park.data.title } : null,
    track: st.track,
    points,
  });
  // Nell'editor la linea si disegna sempre fino all'attacco, anche se non ancora preciso
  const line = [...(parkAt ? [parkAt] : []), ...st.track, ...(st.attacco ? [st.attacco] : [])];

  // Disegno: linea, punti trascinabili, parcheggio, attacco
  useEffect(() => {
    const g = layerGroup.current;
    if (!g) return;
    g.clearLayers();
    if (line.length > 1) {
      L.polyline(line, { color: '#fff', weight: 9, opacity: 0.95, interactive: false }).addTo(g);
      L.polyline(line, { color: '#ea580c', weight: 5, interactive: false }).addTo(g);
    }
    const descent = st.descent || [];
    if (descent.length > 1) {
      L.polyline(descent, { color: '#fff', weight: 9, opacity: 0.95, interactive: false }).addTo(g);
      L.polyline(descent, { color: DESCENT_COLOR, weight: 5, dashArray: '10 8', interactive: false }).addTo(g);
    }
    if (parkAt) L.marker(parkAt, { icon: parkingIcon(park.data.code), interactive: false, keyboard: false }).addTo(g);
    st.track.forEach((p, i) => {
      const mk = L.marker(p, { icon: vertexIcon(i + 1, selected?.k === 'track' && selected.i === i), draggable: true, title: `Punto ${i + 1} del sentiero di accesso`, keyboard: true }).addTo(g);
      mk.on('click', e => { L.DomEvent.stopPropagation(e); setSelected({ k: 'track', i }); });
      mk.on('dragend', e => { const p = snapToTracks(map.current, e.target.getLatLng(), live.current.shown); update(s => ({ track: s.track.map((q, j) => (j === i ? p : q)) })); });
    });
    descent.forEach((p, i) => {
      const mk = L.marker(p, { icon: vertexIcon(i + 1, selected?.k === 'descent' && selected.i === i, DESCENT_COLOR), draggable: true, title: `Punto ${i + 1} del sentiero di discesa`, keyboard: true }).addTo(g);
      mk.on('click', e => { L.DomEvent.stopPropagation(e); setSelected({ k: 'descent', i }); });
      mk.on('dragend', e => { const p = snapToTracks(map.current, e.target.getLatLng(), live.current.shown); update(s => ({ descent: s.descent.map((q, j) => (j === i ? p : q)) })); });
    });
    if (st.attacco) {
      const mk = L.marker(st.attacco, { icon: attaccoIcon(info.precise), draggable: true, title: 'Attacco', zIndexOffset: 500 }).addTo(g);
      mk.on('click', e => L.DomEvent.stopPropagation(e));
      mk.on('dragend', e => update({ attacco: pt(e.target.getLatLng()) }));
    }
  }, [st, selected, info.precise]);

  // Tracce viola del catalogo mostrate su questa scheda (sotto il disegno)
  const shownKey = tracce.shown.map(t => `${t.id}:${t.points.length}`).join('|');
  useEffect(() => {
    const g = refGroup.current;
    if (!g) return;
    g.clearLayers();
    for (const t of tracce.shown) {
      L.polyline(t.points, { pane: 'ricalco', color: '#fff', weight: 9, opacity: 0.85, interactive: false }).addTo(g);
      L.polyline(t.points, { pane: 'ricalco', color: VIOLET, weight: 5, opacity: 0.8, interactive: false, className: 'traccia-ricalco' }).addTo(g);
    }
  }, [shownKey]);

  // Traccia appena mostrata (dal catalogo o da un file): la mappa la inquadra insieme alla scheda.
  // All'apertura si inquadra solo se la scheda non ha ancora niente sulla mappa.
  const seenShown = useRef(null);
  useEffect(() => {
    if (!tracce.tracks || !map.current) return;
    const first = seenShown.current === null;
    const fresh = first ? [] : tracce.shown.filter(t => !seenShown.current.has(t.id));
    seenShown.current = new Set(tracce.shownIds);
    const s = live.current.st;
    const own = [...s.track, ...(s.descent || []), ...(s.attacco ? [s.attacco] : []), ...(parkAt ? [parkAt] : [])];
    const target = first ? (own.length ? [] : tracce.shown) : fresh;
    if (!target.length) return;
    map.current.fitBounds(L.latLngBounds([...target.flatMap(t => t.points), ...own]), { padding: [40, 40], maxZoom: 17, animate: false });
  }, [tracce.tracks, tracce.shownIds.join('|')]);

  // Tratto da prendere: «Inizio» e, scelta la fine, il tratto in arancione sopra tutto
  useEffect(() => {
    const g = pickGroup.current;
    if (!g) return;
    g.clearLayers();
    if (!pick?.starts) return;
    const opt = pick.options?.[pick.k];
    if (opt) {
      L.polyline(opt.points, { pane: 'tratto', color: '#fff', weight: 11, opacity: 0.95, interactive: false }).addTo(g);
      L.polyline(opt.points, { pane: 'tratto', color: ACCESS_COLOR, weight: 6, interactive: false, className: 'tratto-scelto' }).addTo(g);
      L.marker(opt.points[opt.points.length - 1], { icon: flagIcon(pick.attaccoAtEnd ? 'Attacco' : 'Fine', ACCESS_COLOR), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(g);
    }
    L.marker(opt ? opt.points[0] : pick.starts[0].at, { icon: flagIcon('Inizio', '#6d28d9'), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(g);
  }, [pick]);

  // Esc annulla il tratto; senza tracce mostrate non c'è niente da prendere
  useEffect(() => {
    if (!pick) return undefined;
    if (!tracce.shown.length) { setPick(null); return undefined; }
    const onKey = e => { if (e.key === 'Escape' && !catalogOpen && !choice) setPick(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [!!pick, tracce.shown.length, catalogOpen, !!choice]);

  // Riferimenti per dire quanto passa vicino ogni traccia del catalogo (all'apertura della finestra)
  const catalogRefs = useMemo(() => {
    const refs = [];
    if (st.attacco) refs.push({ label: info.precise ? 'dall\'attacco' : 'dalla zona della via', points: [st.attacco] });
    if (parkAt) refs.push({ label: 'dal parcheggio', points: [parkAt] });
    const drawn = [...st.track, ...(st.descent || [])];
    if (drawn.length) refs.push({ label: 'dal sentiero disegnato', points: drawn.filter((_, i) => i % Math.ceil(drawn.length / 12) === 0) });
    return refs;
  }, [catalogOpen]);

  // Tocco sulla mappa mentre si prende un tratto: prima l'inizio, poi la fine (anche più volte)
  live.current.onPick = latlng => {
    const m = map.current;
    const pk = live.current.pick;
    if (!m || !pk) return;
    const p = [latlng.lat, latlng.lng];
    const tol = pxToMeters(m, latlng, PICK_PX);
    const shown = live.current.shown;
    if (!pk.starts) {
      let best = null;
      for (const t of shown) {
        const c = nearbyOnTrack(t.points, p, tol);
        if (c.length && (!best || c[0].d < best.c[0].d)) best = { t, c };
      }
      setPick(best ? { trackId: best.t.id, starts: best.c } : { ...pk, miss: true });
      return;
    }
    const t = shown.find(x => x.id === pk.trackId);
    if (!t) { setPick({}); return; }
    const cum = trackMeters(t.points);
    const ends = nearbyOnTrack(t.points, p, tol, cum);
    const options = ends.length ? sliceOptions(t.points, pk.starts, ends, cum) : [];
    if (!options.length) { setPick({ ...pk, miss: ends.length ? 'short' : true }); return; }
    setPick({ ...pk, ends, options, k: 0, miss: false, attaccoAtEnd: pk.attaccoAtEnd ?? !info.precise });
  };

  if (!entry) return <div><p class="mb-4">Scheda non trovata.</p><LinkButton href="#/vie">Torna all'elenco</LinkButton></div>;

  // Annulla riguarda solo la mappa: tempo e dislivello restano come scritti
  const undo = () => {
    if (!history.length) return;
    const prev = history[history.length - 1];
    setSt(s => ({ ...s, parking: prev.parking, track: prev.track, descent: prev.descent || [], attacco: prev.attacco }));
    setHistory(h => h.slice(0, -1));
    setSelected(null);
    setDirty(true);
  };
  const removeSelected = () => {
    if (selected === null) return;
    update(s => ({ [selected.k]: s[selected.k].filter((_, j) => j !== selected.i) }));
    setSelected(null);
  };
  const useMyPosition = () => locate((la, ln) => {
    const p = [r5(la), r5(ln)];
    if (tool === 'track') update(s => ({ track: s.track.concat([p]) }));
    else if (tool === 'descent') update(s => ({ descent: (s.descent || []).concat([p]) }));
    else update({ attacco: p });
    map.current?.setView(p, Math.max(map.current.getZoom(), 16), { animate: false });
  });

  /** File GPX scelto: si legge e si chiede se ricalcarlo o usarlo tutto */
  async function chooseGpx(file) {
    try {
      const text = await file.text();
      setChoice({ rec: trackFromGpx(text, file.name), text });
    } catch (e) {
      setErrors([e.message || String(e)]);
    }
  }

  async function onChoice(mode) {
    const { rec, text } = choice;
    if (mode !== 'ricalca') importWhole(text);
    // In ogni caso la traccia entra nel catalogo su GitHub, per le altre schede
    let saved;
    try {
      const { added, duplicates } = await tracce.addTracks([rec]);
      saved = added[0] || duplicates[0];
    } catch (e) {
      setToast(`La traccia non è entrata nel catalogo: ${e.message || e}`);
      return;
    } finally {
      setChoice(c => (c && c.rec === rec ? null : c)); // non chiude un file scelto nel frattempo
    }
    if (mode !== 'ricalca') return;
    tracce.show(saved.id, true);
    if (tool === 'attacco') setTool('track');
    setSelected(null);
    setPick({});
    // Sul telefono la mappa è più in basso: la si porta in vista, con le istruzioni sopra
    setTimeout(() => {
      if (mapEl.current && mapEl.current.getBoundingClientRect().bottom > window.innerHeight - 80) helpEl.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 80);
  }

  /** Tutta la traccia, semplificata, diventa il sentiero (o la discesa) */
  function importWhole(text) {
    try {
      const raw = parseGpx(text);
      let simple = simplifyTrack(raw, 8);
      if (simple.length > 150) simple = simplifyTrack(raw, 20);
      // Con lo strumento «discesa» la traccia diventa il sentiero di discesa
      if (tool === 'descent') {
        update({ descent: simple });
        map.current?.fitBounds(L.latLngBounds(simple), { padding: [50, 50], maxZoom: 17, animate: false });
        setToast?.(`Discesa importata: ${raw.length} punti, semplificati a ${simple.length}`);
        return;
      }
      // Senza un attacco preciso, l'ultimo punto della traccia diventa l'attacco
      const takeEnd = !info.precise;
      const patch = takeEnd ? { track: simple.slice(0, -1), attacco: simple[simple.length - 1] } : { track: simple };
      update(patch);
      map.current?.fitBounds(L.latLngBounds([...simple, ...(parkAt ? [parkAt] : [])]), { padding: [50, 50], maxZoom: 17, animate: false });
      setToast?.(`Traccia importata: ${raw.length} punti, semplificati a ${simple.length}${takeEnd ? '. L\'ultimo punto è ora l\'attacco' : ''}`);
    } catch (e) {
      setErrors([e.message || String(e)]);
    }
  }

  function applySlice(as) {
    const opt = pick?.options?.[pick.k];
    if (!opt) return;
    const simple = lighten(opt.points);
    const len = formatDistance(opt.meters);
    if (as === 'descent') {
      update({ descent: simple });
      setToast?.(`Discesa presa dalla traccia: ${len}, ${simple.length} punti`);
    } else if (pick.attaccoAtEnd && simple.length > 1) {
      update({ track: simple.slice(0, -1), attacco: simple[simple.length - 1] });
      setToast?.(`Sentiero di accesso preso dalla traccia: ${len}. La fine del tratto è ora l'attacco`);
    } else {
      update({ track: simple });
      setToast?.(`Sentiero di accesso preso dalla traccia: ${len}`);
    }
    setTool(as === 'descent' ? 'descent' : 'track');
    setSelected(null);
    setPick(null);
  }

  function downloadGpx() {
    const text = buildGpx({ name: d0.name, parking: parkAt, parkingName: park ? `${park.data.code} — ${park.data.title}` : undefined, track: st.track, attacco: st.attacco, descent: st.descent || [], creator: store.guida?.data?.title });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/gpx+xml' }));
    a.download = `${entry.id}-avvicinamento.gpx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function doSave() {
    const gps = { ...(d0.gps || {}) };
    if (st.attacco) { gps.lat = st.attacco[0]; gps.lng = st.attacco[1]; }
    const data = buildRouteData({ ...d0, gps, parking: st.parking || undefined, approachTrack: st.track, descentTrack: st.descent || [], approachTime: st.time, approachGain: st.gain });
    const problems = validateRoute(data, store.settori.map(s => s.id), parkings.map(p => p.id));
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(data, entry.header) }],
        message: `${(st.descent || []).length > 1 ? 'Avvicinamento e discesa aggiornati' : 'Avvicinamento aggiornato'}: ${data.name}`,
        apply: s => ({ ...s, vie: s.vie.map(r => (r.id === entry.id ? { ...r, data } : r)) }),
      });
      clearDraft(draftKey);
      initial.current = JSON.stringify(st);
      setHistory([]);
    } catch (e) {
      setErrors([e.message || String(e)]);
    }
    setBusy(false);
  }

  const hint = tool === 'track'
    ? 'Tocca la mappa per aggiungere i punti del sentiero, dal parcheggio verso l\'attacco: la linea si collega da sola ai due estremi. Tocca vicino alla linea per aggiungere un punto in mezzo; trascina un punto per correggerlo.'
    : tool === 'descent'
      ? 'Tocca la mappa per disegnare la discesa, dall\'uscita della via (in cima) fino alla base o al parcheggio: è la linea azzurra tratteggiata. Tocca vicino alla linea per aggiungere un punto in mezzo; trascina un punto per correggerlo.'
      : 'Tocca la mappa nel punto esatto dell\'attacco della via, oppure trascina il segnaposto.';
  const descentLen = (st.descent || []).length;
  const descentDistance = descentLen > 1 ? formatDistance(st.descent.slice(1).reduce((m, p, i) => m + haversine(st.descent[i], p), 0)) : null;
  const distToParking = parkAt && st.attacco ? formatDistance(haversine(parkAt, st.attacco)) : null;
  const mapyUrl = parkAt && st.attacco ? mapyRouteUrl({ start: parkAt, end: st.attacco, track: st.track }) : null;
  // Traccia esatta: Mapy.cz importa il file GPX pubblicato sul sito (solo se non ci sono modifiche da salvare)
  // Scheda nascosta: sul sito il file GPX non c'è finché non la si pubblica nella guida
  const hidden = entry.data.hidden === true;
  const saveLabel = hidden ? 'Salva · resta nascosta' : 'Salva e pubblica';
  const published = !hidden && (st.track.length > 0 || descentLen > 1) && JSON.stringify(st) === initial.current && config?.siteUrl;
  const mapyTrackUrl = published ? mapyGpxUrl(`${config.siteUrl}gpx/${entry.id}.gpx`) : null;

  const catalogCount = tracce.tracks?.length ?? 0;
  const violetOutline = 'shrink-0 inline-flex items-center min-h-[44px] px-3.5 rounded-xl border border-violet-300 bg-white hover:bg-violet-100 text-violet-900 font-bold text-sm';
  const opt = pick?.options?.[pick.k];
  const pickPanel = pick && (opt ? (
    <div data-tratto class="rounded-2xl border border-orange-200 bg-orange-50 p-3 flex flex-col gap-2.5">
      <div>
        <div class="font-extrabold text-stone-900">Tratto scelto: <span data-tratto-length>{formatDistance(opt.meters)}</span></div>
        <div class="text-xs text-stone-600">Tocca ancora la linea viola per cambiare la fine{pick.options.length > 1 ? '; su un giro ad anello puoi prendere l\'altra strada' : ''}.</div>
      </div>
      <label class="flex items-center gap-2 text-sm font-bold text-stone-800 cursor-pointer">
        <input type="checkbox" checked={!!pick.attaccoAtEnd} onChange={e => setPick({ ...pick, attaccoAtEnd: e.currentTarget.checked })} class="w-5 h-5 shrink-0 accent-orange-700" />
        Metti l'attacco alla fine del tratto
      </label>
      <div class={`grid gap-2 ${longRoute ? 'sm:grid-cols-2' : ''}`}>
        <Button variant="primary" onClick={() => applySlice('track')}>Usalo come sentiero di accesso</Button>
        {longRoute && <Button variant="blue" onClick={() => applySlice('descent')}>Usalo come discesa</Button>}
      </div>
      <div class="flex flex-wrap gap-2">
        {pick.options.length > 1 && <Button onClick={() => setPick({ ...pick, k: (pick.k + 1) % pick.options.length })}>Prendi l'altra strada</Button>}
        <Button onClick={() => setPick({})}>Scegli di nuovo</Button>
        <Button onClick={() => setPick(null)}>Annulla</Button>
      </div>
      {(st.track.length > 0 || descentLen > 0) && <p class="text-xs text-stone-600">Il tratto prende il posto del sentiero già disegnato: puoi sempre tornare indietro con «↶ Annulla».</p>}
    </div>
  ) : (
    <div role="status" data-tratto-hint class="rounded-xl bg-violet-100 px-3 py-2 text-sm text-violet-950 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span class="flex-1 min-w-[200px]">
        {pick.starts
          ? <><strong>Inizio scelto.</strong> Ora tocca la linea viola dove finisce il tratto (es. all'attacco).</>
          : 'Tocca la linea viola dove inizia il tratto che ti serve (es. al parcheggio).'}
        {pick.miss === 'short' ? ' Il tratto è troppo corto: tocca un punto più lontano.' : pick.miss ? ' Tocca proprio sulla linea viola: se serve, ingrandisci la mappa.' : ''}
      </span>
      <button type="button" onClick={() => setPick(null)} class="min-h-[36px] font-bold underline underline-offset-2">Annulla</button>
    </div>
  ));

  return (
    <div class="max-w-7xl flex flex-col gap-4 pb-24 lg:pb-0">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <a href={`#/vie/${entry.id}`} class="text-sm font-semibold text-stone-600 no-underline inline-flex items-center gap-1"><Icon d={icons.back} size={16} />{d0.name}</a>
          <h1 class="text-2xl font-extrabold tracking-tight flex flex-wrap items-center gap-2">{longRoute ? 'Avvicinamento e discesa sulla mappa' : 'Avvicinamento sulla mappa'}{hidden && <HiddenBadge class="text-xs" />}</h1>
        </div>
        <Button variant={hidden ? 'dark' : 'primary'} onClick={doSave} disabled={busy} class="hidden lg:inline-flex">{busy ? 'Salvataggio…' : saveLabel}</Button>
      </div>
      <ErrorList errors={errors} />
      {savedDraft && (
        <DraftBanner
          draft={savedDraft}
          onResume={() => { setSt({ descent: [], ...savedDraft.value }); setSavedDraft(null); setDirty(true); }}
          onDiscard={() => { clearDraft(draftKey); setSavedDraft(null); }}
        />
      )}

      <div class="flex flex-wrap gap-6 items-start">
        <div class="flex-[999_1_520px] min-w-0 flex flex-col gap-3">
          <div class="flex flex-wrap gap-2 items-center justify-between">
            <Segmented label="Strumento" value={tool} onChange={v => { setTool(v); setSelected(null); setPick(null); }} options={[
              { value: 'track', label: longRoute ? '〰 Sentiero di accesso' : '〰 Disegna sentiero' },
              ...(longRoute ? [{ value: 'descent', label: '⤵ Sentiero di discesa' }] : []),
              { value: 'attacco', label: '🧗 Sposta attacco' },
            ]} />
            <div class="flex flex-wrap gap-2">
              <Button onClick={undo} disabled={!history.length}>↶ Annulla</Button>
              {tool === 'descent'
                ? <Button variant="danger" onClick={() => { update({ descent: [] }); setSelected(null); }} disabled={!descentLen}>Cancella discesa</Button>
                : <Button variant="danger" onClick={() => { update({ track: [] }); setSelected(null); }} disabled={!st.track.length}>Cancella sentiero</Button>}
            </div>
          </div>
          <section aria-label="Tracce GPX da ricalcare" data-ricalco class="rounded-2xl border border-violet-200 bg-violet-50 p-2.5 flex flex-col gap-2.5">
            {tracce.shown.length === 0 ? (
              <div class="flex items-center gap-2.5">
                <span aria-hidden="true" class="w-6 h-[5px] rounded bg-violet-600 shrink-0" />
                <p class="flex-1 min-w-0 text-sm text-violet-950"><strong>Tracce GPX da ricalcare</strong><span class="text-violet-800"> · {catalogCount === 0 ? 'nessuna ancora' : catalogCount === 1 ? '1 nel catalogo' : `${catalogCount} nel catalogo`}</span></p>
                <button type="button" onClick={() => setCatalogOpen(true)} class={violetOutline}>Catalogo</button>
              </div>
            ) : (
              <>
                {tracce.shown.map(t => (
                  <div key={t.id} class="flex items-center gap-2.5" data-ricalco-traccia={trackName(t)}>
                    <span aria-hidden="true" class="w-6 h-[5px] rounded bg-violet-600 shrink-0" />
                    <div class="flex-1 min-w-0">
                      <div class="font-extrabold text-sm text-violet-950 truncate">{trackName(t)}</div>
                      <div class="text-xs text-violet-800">{formatDistance(t.meters)} · solo nell'editor</div>
                    </div>
                    <button type="button" aria-label={`Non mostrare «${trackName(t)}» su questa mappa`} title="Non mostrarla su questa mappa"
                      onClick={() => { tracce.show(t.id, false); if (pick?.trackId === t.id) setPick({}); }}
                      class="w-10 h-10 shrink-0 rounded-xl border border-violet-200 bg-white hover:bg-violet-100 text-violet-800 flex items-center justify-center"><Icon d={icons.x} size={16} /></button>
                  </div>
                ))}
                <div class="flex gap-2">
                  <button type="button" aria-pressed={!!pick} onClick={() => { setPick(pick ? null : {}); setSelected(null); }}
                    class={`flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl font-extrabold text-sm text-white ${pick ? 'bg-violet-950 ring-2 ring-violet-400' : 'bg-violet-700 hover:bg-violet-800'}`}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" /></svg>
                    Prendi un tratto
                  </button>
                  <button type="button" onClick={() => setCatalogOpen(true)} class={violetOutline}>Catalogo ({catalogCount})</button>
                </div>
              </>
            )}
          </section>
          {/* Contenitore fisso: cambiando ciò che c'è dentro, la mappa sotto non va ricreata */}
          <div ref={helpEl} class="scroll-mt-28 lg:scroll-mt-20">{pick ? pickPanel : <p class="text-sm text-stone-700">{hint}{tracce.shown.length > 0 && tool !== 'attacco' && ' I punti che metti vicino alla linea viola si agganciano a lei.'}</p>}</div>
          <div class="relative" key="mappa">
            <div ref={mapEl} data-approach-editor-map class="h-[60vh] min-h-[420px] rounded-2xl border border-stone-300 bg-[#efeae1] overflow-hidden" />
            <div role="group" aria-label="Tipo di mappa" class="absolute right-3 top-3 z-[500] flex rounded-xl overflow-hidden border border-stone-300 bg-white">
              {[['topo', 'Sentieri'], ['sat', 'Satellite']].map(([k, label]) => (
                <button type="button" aria-pressed={layer === k} onClick={() => setLayer(k)} class={`px-3 min-h-[40px] text-sm font-bold ${layer === k ? 'bg-stone-900 text-white' : 'bg-white text-stone-700'}`}>{label}</button>
              ))}
            </div>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <Button variant="blue" onClick={useMyPosition} disabled={geo.busy}><Icon d={icons.locate} size={16} />{geo.busy ? 'Cerco…' : tool === 'attacco' ? 'Attacco qui dove sono' : 'Aggiungi la mia posizione'}</Button>
            {selected !== null && <Button variant="danger" onClick={removeSelected}>Elimina il punto {selected.i + 1} {selected.k === 'descent' ? 'della discesa' : 'del sentiero'}</Button>}
            {geo.error && <span role="alert" class="text-sm text-rose-800">{geo.error}</span>}
          </div>
          <p class="text-xs text-stone-500">Sul posto: con «Aggiungi la mia posizione» puoi segnare il sentiero camminando, un punto alla volta.</p>
          {longRoute && (
            <ul aria-label="Legenda della mappa" class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-700">
              <li class="inline-flex items-center gap-1.5"><span class="w-5 h-1 rounded bg-orange-600" aria-hidden="true" />Sentiero di accesso</li>
              <li class="inline-flex items-center gap-1.5"><span class="w-5 border-t-[3px] border-dashed border-blue-600" aria-hidden="true" />Sentiero di discesa</li>
            </ul>
          )}
        </div>

        <aside class="flex-[1_1_320px] max-w-md w-full flex flex-col gap-4">
          <div class="bg-white border border-stone-200 rounded-2xl p-4 flex flex-col gap-3">
            <Field label="Parcheggio di partenza" hint="I parcheggi sono quelli della mappa generale (Punti mappa)">
              <Select value={st.parking} onChange={v => update({ parking: v })} options={[{ value: '', label: 'Nessun parcheggio' }, ...parkings.map(p => ({ value: p.id, label: `${p.data.code} — ${p.data.title}` }))]} />
            </Field>
            {distToParking && <p class="text-xs text-stone-600 -mt-1">{distToParking} in linea d'aria dall'attacco</p>}
            <div>
              <div class="text-[13px] font-bold text-stone-700 mb-1">Punto di attacco</div>
              <div class="font-mono text-sm bg-stone-50 border border-stone-200 rounded-xl px-3 py-2" data-attacco-coords>{st.attacco ? `${st.attacco[0].toFixed(5)}, ${st.attacco[1].toFixed(5)}` : 'Non segnato'}</div>
              {st.attacco && !info.precise
                ? <p class="text-xs text-amber-800 bg-amber-50 rounded-lg px-2 py-1.5 mt-1.5">Queste coordinate coincidono con un punto della mappa generale (settore o parcheggio): sul sito compaiono come «zona indicativa». Sposta l'attacco nel punto esatto.</p>
                : <p class="text-xs text-stone-500 mt-1">Sono le coordinate GPS della scheda: spostandolo qui si aggiornano anche quelle.</p>}
            </div>
          </div>

          <div class="bg-white border border-stone-200 rounded-2xl p-4 flex flex-col gap-3">
            <div class="grid grid-cols-2 gap-2">
              <div class="bg-stone-50 border border-stone-200 rounded-xl px-3 py-2"><div class="text-[10px] font-bold uppercase text-stone-500">Punti</div><div class="font-extrabold" data-track-count>{st.track.length}</div></div>
              <div class="bg-stone-50 border border-stone-200 rounded-xl px-3 py-2"><div class="text-[10px] font-bold uppercase text-stone-500">Distanza</div><div class="font-extrabold" data-track-distance>{st.track.length && line.length > 1 ? formatDistance(line.slice(1).reduce((m, p, i) => m + haversine(line[i], p), 0)) : '—'}</div></div>
            </div>
            {longRoute && (
              <div class="grid grid-cols-2 gap-2">
                <div class="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2"><div class="text-[10px] font-bold uppercase text-blue-800">Punti discesa</div><div class="font-extrabold text-blue-950" data-descent-count>{descentLen}</div></div>
                <div class="bg-blue-50 border border-blue-200 rounded-xl px-3 py-2"><div class="text-[10px] font-bold uppercase text-blue-800">Discesa</div><div class="font-extrabold text-blue-950" data-descent-distance>{descentDistance || '—'}</div></div>
              </div>
            )}
            <div class="grid grid-cols-2 gap-2">
              <Field label="Tempo" hint="Es. 15 min"><TextInput value={st.time} onInput={v => update({ time: v }, false)} /></Field>
              <Field label="Dislivello" hint="Facoltativo, es. +110 m"><TextInput value={st.gain} onInput={v => update({ gain: v }, false)} /></Field>
            </div>
            <label class="flex items-center justify-center gap-2 rounded-xl border border-dashed border-stone-400 px-3 py-3 text-sm font-bold text-stone-800 cursor-pointer hover:border-stone-600">
              <Icon d={icons.upload} size={16} />{tool === 'descent' ? 'Importa la discesa da un GPX' : 'Importa una traccia GPX registrata'}
              <input type="file" accept=".gpx,application/gpx+xml,application/xml,text/xml" class="sr-only" data-gpx-input onChange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) chooseGpx(f); }} />
            </label>
            <p class="text-xs text-stone-500 -mt-1">Es. registrata camminando con Mapy.cz: puoi ricalcarne solo il tratto che serve o usarla tutta, semplificata, e poi ritoccarla.</p>
          </div>

          <div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col gap-2">
            <div class="text-sm font-extrabold text-emerald-900">Prova la navigazione</div>
            {mapyTrackUrl && (
              <a href={mapyTrackUrl} target="_blank" rel="noopener noreferrer" data-try-mapy-track class="text-center rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm px-3 py-2.5 no-underline">🥾 Sentiero esatto in Mapy.cz</a>
            )}
            <div class="flex gap-2">
              {mapyUrl
                ? <a href={mapyUrl} target="_blank" rel="noopener noreferrer" data-try-mapy class={`flex-1 text-center rounded-xl font-bold text-sm px-3 py-2.5 no-underline ${mapyTrackUrl ? 'bg-white border border-emerald-300 text-emerald-900' : 'bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold'}`}>Percorso calcolato da Mapy.cz</a>
                : <span class="flex-1 text-xs text-emerald-900">Scegli il parcheggio e l'attacco per provare il percorso in Mapy.cz.</span>}
              <Button onClick={downloadGpx} disabled={!st.track.length && descentLen < 2}>⬇ GPX</Button>
            </div>
            <p class="text-xs text-emerald-900">
              {st.track.length === 0
                ? 'Con il sentiero disegnato, sul sito Mapy.cz apre la traccia esatta.'
                : hidden
                  ? 'La scheda è nascosta: il sentiero esatto si aprirà in Mapy.cz quando la pubblichi nella guida. Il «percorso calcolato» invece segue i sentieri di Mapy.cz.'
                  : mapyTrackUrl
                  ? 'Il sentiero esatto si apre dal file pubblicato sul sito: se hai appena salvato, aspetta che il sito si aggiorni (indicatore verde in alto). Serve l\'accesso con un account Mapy.cz.'
                  : 'Salva e pubblica: poi qui e sul sito Mapy.cz aprirà il sentiero esatto. Il «percorso calcolato» invece segue i sentieri di Mapy.cz.'}
            </p>
          </div>
        </aside>
      </div>
      <MobileSaveBar onSave={doSave} busy={busy && 'Salvataggio…'} label={saveLabel} variant={hidden ? 'dark' : 'primary'} />
      {catalogOpen && <GpxCatalog tracce={tracce} refs={catalogRefs} onClose={() => setCatalogOpen(false)} />}
      {choice && <GpxChoice key={choice.rec.id} track={choice.rec} descent={tool === 'descent'} onChoose={onChoice} onClose={() => setChoice(null)} />}
    </div>
  );
}
