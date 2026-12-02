// Editor dello schizzo di una via: parti (vie lunghe), linee (via, variante, discesa, via di
// fuga), soste collegate ai tiri della relazione, calate in corda doppia, simboli, passi
// chiave, foto di sfondo da spostare e ingrandire, aspetto della linea.
// Il disegno è lo stesso SVG della guida (src/lib/sketch-render.js): quello che si vede qui
// è esattamente quello che compare nella scheda.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, DraftBanner, ErrorList, Icon, icons, LinkButton, MobileSaveBar } from './ui.jsx';
import { useAutosave, pendingDraft, clearDraft } from '../lib/drafts.js';
import { PhotoLibraryDialog, PhotoThumb } from './PhotoPicker.jsx';
import { WallDialog } from './WallDialog.jsx';
import { buildRouteData, routePhotoNames } from './RouteEditor.jsx';
import { validateRoute } from '../lib/validate.js';
import { photoName, photoSrc, stringifyYaml } from '../lib/content.js';
import { photoChangesFor } from '../lib/photos.js';
import {
  SKETCH_H, SKETCH_W, LINE_KINDS, LINE_COLORS, MARK_TYPES, clampFrame, photoFrame, minPhotoZoom, reframePart, nearestOnLine,
  simplify, smoothPath, sketchParts, sketchStyleOf, sketchPhotoStyle, stationLabel, calataStartOf, normalizePart, dotScale, sizeValue,
  markScale, lineWidth, curveMidpoints, nearestSegment, glueRoute, isGlued, vertexAt,
  wallShown, parsePts, WALL_ZONE_NAMES,
} from '../../lib/sketch.js';
import { renderSketchSvg, legendItems, markSvg, pitchColor, layoutSketchLabels } from '../../lib/sketch-render.js';
import { meters, pitchesTotal, remapStations } from '../lib/sketch-data.js';

const clone = v => JSON.parse(JSON.stringify(v ?? null));
const r1 = n => Math.round(n * 10) / 10;
const pct = (v, max) => `${(v / max) * 100}%`;
const emptyPart = () => normalizePart({});
const newPitch = n => ({ num: `L${n + 1}`, grade: '', length: '', bolts: '', desc: '' });

const TOOLS = [
  { key: 'select', label: 'Seleziona', glyph: '☝' },
  { key: 'draw', label: 'Linee', glyph: '✏' },
  { key: 'station', label: 'Sosta + tiro', glyph: '●' },
  { key: 'rappel', label: 'Calata', glyph: '⬇' },
  { key: 'mark', label: 'Simboli', glyph: '◎' },
  { key: 'crux', label: 'Passo chiave', glyph: '⚡' },
  { key: 'frame', label: 'Sposta foto', glyph: '✋' },
  { key: 'erase', label: 'Gomma', glyph: '⌫' },
];
const WIDTH_PX = [2, 3, 5, 7, 10];
// Misure di testo, pallini e simboli: da -1 (minima) a 5, 3 = normale
const SIZES = [-1, 0, 1, 2, 3, 4, 5];
const TEXT_PX = { '-1': 8, 0: 9.5, 1: 11, 2: 13, 3: 15, 4: 18, 5: 22 };
const DOT_PX = { '-1': 5, 0: 6.5, 1: 8, 2: 11, 3: 14, 4: 18, 5: 22 };
const SIZE_NAMES = { '-1': 'minimo', 0: 'piccolissimo', 1: 'molto piccolo', 2: 'piccolo', 3: 'normale', 4: 'grande', 5: 'molto grande' };
const MARK_PREVIEW = { '-1': 0.3, 0: 0.4, 1: 0.55, 2: 0.75, 3: 1, 4: 1.25, 5: 1.55 };
// «Come si usa»: i passi di ogni strumento (sotto i pulsanti degli strumenti)
const TOOL_HELP = {
  select: {
    steps: [
      'Tocca un elemento per selezionarlo: sosta, simbolo, passo chiave, linea o etichetta.',
      'Trascinalo per spostarlo. Per eliminarlo tienilo premuto, oppure premi «Elimina».',
      'Linea selezionata: trascina i quadratini per spostare i punti, un cerchietto per aggiungerne uno; «Allunga la linea» la continua da un\'estremità.',
      'Sosta o etichetta selezionata: scegli il lato dell\'etichetta con le frecce, oppure trascina l\'etichetta dove vuoi. «Auto» la rimette dove c\'è posto.',
    ],
    tip: 'Sul computer: frecce della tastiera per spostare di un punto (con Maiusc di cinque), Canc per eliminare, Esc per deselezionare.',
  },
  draw: {
    steps: [
      'Scegli il tipo di linea: Via, Variante, Discesa o Via di fuga.',
      'Trascina il dito (o il mouse) lungo la parete, dal basso verso l\'alto: la linea si ammorbidisce da sola.',
      'Un nuovo disegno della «Via» sostituisce quello di prima; varianti, discese e vie di fuga invece si aggiungono.',
    ],
    tip: 'Per correggere non serve ridisegnare: passa a «Seleziona» e sposta i punti della linea.',
  },
  station: {
    steps: [
      'Scegli «Sosta + tiro», oppure «Attacco» per il punto di partenza.',
      'Tocca dove finisce il tiro: nasce la sosta, collegata al tiro della relazione con lo stesso numero (se il tiro non c\'è ancora, viene creato).',
      'Vicino alla linea la sosta si aggancia: la linea passa esattamente dal pallino e lo segue quando lo sposti.',
    ],
    tip: 'Grado, lunghezza e protezioni del tiro si scrivono nell\'elenco «Tiri e soste», qui accanto.',
  },
  rappel: {
    steps: [
      'Tocca il punto della sosta di calata, anche fuori dalla linea di salita.',
      'Nell\'elenco «Calate» scrivi la lunghezza della doppia e com\'è attrezzata la sosta.',
    ],
    tip: 'Le calate si numerano da sole (D1, D2…) e compaiono nella legenda e nella discesa della scheda.',
  },
  mark: {
    steps: [
      'Scegli il simbolo: fix, chiodo, clessidra, tetto, cengia…',
      'Tocca lo schizzo dove vuoi metterlo: puoi metterne quanti vuoi.',
      'Per spostarlo, cambiarlo o eliminarlo passa a «Seleziona».',
    ],
    tip: 'La grandezza di tutti i simboli si cambia in «Aspetto dello schizzo» → «Simboli».',
  },
  crux: {
    steps: [
      'Scrivi il grado del passo (facoltativo) oppure sceglilo tra i pulsanti.',
      'Tocca il punto del passo chiave: compare il riquadro giallo con il fulmine.',
    ],
    tip: 'Il passo chiave compare anche nella legenda della scheda.',
  },
  erase: {
    steps: [
      'Tocca una zona del disegno della parete (roccia, ombra, vegetazione, un cespuglio) oppure una linea: sparisce.',
      'Un\'ombra tolta diventa roccia chiara; un cespuglio o una macchia di vegetazione dentro la roccia diventa roccia.',
      'Hai tolto troppo? «↶ Annulla» la rimette.',
    ],
    tip: 'Per ripartire da capo usa «Rifai il disegno della parete», con un altro dettaglio se serve.',
  },
  frame: {
    steps: [
      'Trascina la foto per inquadrare la parete; + e − (o la rotellina del mouse) per lo zoom.',
      '«Foto intera» la mostra tutta nella cornice; «Riempi la cornice» la allarga fino ai bordi.',
      'Con «Il disegno segue la foto» il disegno resta agganciato alla parete mentre sposti la foto. Disattivalo per allineare la foto sotto un disegno già fatto.',
    ],
    tip: 'Ogni parte di una via lunga ha la sua inquadratura, anche con una foto diversa.',
  },
};
const HELP_KEY = 'martani_sketch_help';
// Gomma: zona che contiene il punto (pari-dispari) e sua area
function inPolygon(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polyArea = pts => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

// Posizione delle etichette: griglia 3×3 con «automatica» al centro
const LABEL_GRID = ['nw', 'n', 'ne', 'w', null, 'e', 'sw', 's', 'se'];
const DIR_ARROW = { nw: '↖', n: '↑', ne: '↗', w: '←', e: '→', sw: '↙', s: '↓', se: '↘' };
const DIR_NAME = { nw: 'in alto a sinistra', n: 'sopra', ne: 'in alto a destra', w: 'a sinistra', e: 'a destra', sw: 'in basso a sinistra', s: 'sotto', se: 'in basso a destra' };
/** Etichetta di una sosta (kind 'station', i = sosta) o scritta di un tiro (kind 'seg', i = tiro): v = null (automatica), { pos } o { at } */
function withLabel(p, t, v) {
  if (t.kind === 'station') {
    return { ...p, stations: p.stations.map((st, i) => {
      if (i !== t.i) return st;
      const n = { ...st };
      delete n.labelPos; delete n.labelAt;
      if (v?.at) n.labelAt = v.at; else if (v?.pos) n.labelPos = v.pos;
      return n;
    }) };
  }
  const rest = (p.segLabels || []).filter(l => l.pitchIndex !== t.i);
  return { ...p, segLabels: v ? rest.concat([{ pitchIndex: t.i, ...(v.at ? { at: v.at } : { pos: v.pos }) }]) : rest };
}
const swatch = (color, dash, w = 3) => `<svg viewBox="0 0 26 10" width="26" height="10" aria-hidden="true"><path d="M2 5 H24" stroke="${color}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''} stroke-linecap="round"/></svg>`;
const kindSwatch = (k, style) => (k === 'via' ? swatch(style.color, style.dashed ? '5 3' : '') : swatch(LINE_KINDS[k].color, { variante: '1.5 3', discesa: '5 4', fuga: '3 3' }[k], 2.6));

/** Soste "sosta" collegate a ogni tiro, in tutte le parti */
function sosteOf(parts, i) {
  const out = [];
  parts.forEach((p, k) => p.stations.forEach((s, j) => { if (s.kind === 'sosta' && s.pitchIndex === i) out.push({ k, j, s }); }));
  return out;
}

export function SketchEditor({ gh, store, save, setDirty, id }) {
  const entry = store.vie.find(r => r.id === id);
  const d0 = entry ? entry.data : {};
  const [sk, setSk] = useState(() => {
    const parts = sketchParts(d0);
    return { parts: parts.length ? parts : [emptyPart()], style: sketchStyleOf(d0), pitches: clone(d0.pitches || []), length: d0.length || '' };
  });
  const [pi, setPi] = useState(0);
  const [tool, setTool] = useState(() => (sketchParts(d0).length ? 'select' : 'draw'));
  const [lineKind, setLineKind] = useState('via');
  const [stationKind, setStationKind] = useState('sosta');
  const [markType, setMarkType] = useState('fix');
  const [cruxGrade, setCruxGrade] = useState('');
  const [follow, setFollow] = useState(true);
  const [snap, setSnap] = useState(true);
  const [sel, setSel] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const [openPitch, setOpenPitch] = useState(null);
  const [addMenu, setAddMenu] = useState(false);
  const [extend, setExtend] = useState(false);
  // «Allunga la linea» vale solo finché è selezionata una linea
  useEffect(() => { if (!sel || (sel.t !== 'line' && sel.t !== 'vertex')) setExtend(false); }, [sel]);
  const [library, setLibrary] = useState(null);
  const [draft, setDraft] = useState(null);
  const [history, setHistory] = useState([]);
  const [status, setStatus] = useState('');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  // Proporzioni vere delle foto (larghezza / altezza), lette quando l'immagine si carica
  const [aspects, setAspects] = useState({});
  // Disegno della parete: finestra di creazione, foto sotto (solo nell'editor) e trasparenza
  const [wallDialog, setWallDialog] = useState(false);
  const [photoUnder, setPhotoUnder] = useState(false);
  const [wallAlpha, setWallAlpha] = useState(0.7);
  // Riquadro «Come si usa» aperto o chiuso (ricordato sul dispositivo)
  const [showHelp, setShowHelp] = useState(() => { try { return localStorage.getItem(HELP_KEY) !== '0'; } catch { return true; } });
  const toggleHelp = () => setShowHelp(v => { try { localStorage.setItem(HELP_KEY, v ? '0' : '1'); } catch { /* storage non disponibile */ } return !v; });
  const area = useRef(null);
  const gesture = useRef(null);

  // Bozza automatica sul dispositivo (le bozze del formato precedente si scartano)
  const draftKey = `schizzo/${id}`;
  const initial = useRef(JSON.stringify(sk));
  const [savedDraft, setSavedDraft] = useState(() => {
    const d = pendingDraft(draftKey, sk);
    if (d && !Array.isArray(d.value?.parts)) { clearDraft(draftKey); return null; }
    return d;
  });
  useAutosave(draftKey, sk, !savedDraft && JSON.stringify(sk) !== initial.current);

  const sliderStart = useRef(null);
  const wheelStart = useRef(null);
  const editSnap = useRef(null);
  const suppressClick = useRef(false);

  // Tastiera: Canc elimina, frecce spostano, Ctrl+Z annulla, Esc deseleziona (vedi più sotto)
  const keyRef = useRef(null);
  useEffect(() => {
    const h = e => keyRef.current?.(e);
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, []);

  if (!entry || entry.data.type !== 'multipitch') {
    return <div><p class="mb-4">Lo schizzo è disponibile solo per le vie multipitch.</p><LinkButton href="#/vie">Torna all'elenco</LinkButton></div>;
  }

  const part = sk.parts[pi] || sk.parts[0];
  const pitches = sk.pitches;
  const style = sk.style;
  const many = sk.parts.length > 1;
  const partName = k => sk.parts[k].label || `Parte ${k + 1}`;

  // --- Stato e cronologia ------------------------------------------------------------
  function commit(next, message) {
    setHistory(h => h.concat([sk]).slice(-60));
    setSk(next);
    setDirty(true);
    if (message) setStatus(message);
  }
  // Etichette: quella di una sosta (kind 'station') o la scritta di un tiro (kind 'seg')
  function labelOf(t) { return labelBoxes.find(l => l.type === t.kind && l.index === t.i); }
  function setLabel(t, v, message) { commit(withPart(sk, pi, withLabel(part, t, v)), message); }
  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setSk(last);
    setHistory(history.slice(0, -1));
    setSel(null);
    setConfirmDel(null);
    if (pi >= last.parts.length) setPi(last.parts.length - 1);
    setDirty(true);
    setStatus('Ultima modifica annullata');
  }
  const withPart = (s, k, p) => ({ ...s, parts: s.parts.map((x, i) => (i === k ? p : x)) });
  const setStyle = patch => commit({ ...sk, style: { ...style, ...patch } });

  // --- Coordinate ----------------------------------------------------------------------
  const toSketch = (e, clamp = true) => {
    const r = area.current.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * SKETCH_W;
    let y = ((e.clientY - r.top) / r.height) * SKETCH_H;
    if (clamp) { x = Math.min(SKETCH_W, Math.max(0, x)); y = Math.min(SKETCH_H, Math.max(0, y)); }
    return [r1(x), r1(y)];
  };
  const snapToRoute = (p, kind) => (snap && kind !== 'calata' && part.route.length >= 2 && nearestOnLine(part.route, p[0], p[1], 12)) || p;

  // Punto selezionato (sosta, simbolo, passo chiave, punto di una linea)
  function pointOf(p, s) {
    if (s.t === 'station') return p.stations[s.i] && [p.stations[s.i].x, p.stations[s.i].y];
    if (s.t === 'mark') return p.marks[s.i] && [p.marks[s.i].x, p.marks[s.i].y];
    if (s.t === 'crux') return p.crux[s.i] && [p.crux[s.i].x, p.crux[s.i].y];
    if (s.t === 'vertex') return (s.line === 'route' ? p.route : p.lines[s.line]?.points)?.[s.i];
    return null;
  }
  function movePoint(p, s, [x, y], snapIt = true) {
    const xy = { x: r1(x), y: r1(y) };
    if (s.t === 'station') {
      const st = p.stations[s.i];
      // Sosta agganciata alla linea della via: la linea la segue
      const j = st.kind !== 'calata' && p.route.length >= 2 ? vertexAt(p.route, st.x, st.y) : -1;
      if (j !== -1) {
        return { ...p, route: p.route.map((q, k) => (k === j ? [xy.x, xy.y] : q)), stations: p.stations.map((q, i) => (i === s.i ? { ...q, ...xy } : q)) };
      }
      const [sx, sy] = snapIt ? snapToRoute([x, y], st.kind) : [x, y];
      return { ...p, stations: p.stations.map((q, i) => (i === s.i ? { ...q, x: r1(sx), y: r1(sy) } : q)) };
    }
    if (s.t === 'mark') return { ...p, marks: p.marks.map((q, i) => (i === s.i ? { ...q, ...xy } : q)) };
    if (s.t === 'crux') return { ...p, crux: p.crux.map((q, i) => (i === s.i ? { ...q, ...xy } : q)) };
    if (s.t === 'vertex') {
      const mv = pts => pts.map((q, i) => (i === s.i ? [xy.x, xy.y] : q));
      if (s.line === 'route') {
        // Le soste agganciate a questo punto lo seguono
        const [ox, oy] = p.route[s.i];
        const stations = p.stations.map(q => (q.kind !== 'calata' && Math.hypot(q.x - ox, q.y - oy) <= 0.6 ? { ...q, ...xy } : q));
        return { ...p, route: mv(p.route), stations };
      }
      return { ...p, lines: p.lines.map((l, k) => (k === s.line ? { ...l, points: mv(l.points) } : l)) };
    }
    return p;
  }

  // --- Punti delle linee e aggancio alle soste ---------------------------------------------
  const linePoints = (p, line) => (line === 'route' ? p.route : p.lines[line]?.points || []);
  const withLinePoints = (p, line, pts) => (line === 'route' ? { ...p, route: pts } : { ...p, lines: p.lines.map((l, k) => (k === line ? { ...l, points: pts } : l)) });
  /** Sosta appena messa sulla linea della via: diventa un punto della linea (agganciata) */
  const glueIfOnLine = (p, st) => (snap && st.kind !== 'calata' && p.route.length >= 2 && nearestSegment(p.route, [st.x, st.y]).d <= 0.6
    ? { ...p, route: glueRoute(p.route, [st], 1).route } : p);
  function insertPoint(line, idx, pt, message = 'Punto aggiunto: trascinalo dove serve') {
    const pts = linePoints(part, line).slice();
    pts.splice(idx, 0, [r1(pt[0]), r1(pt[1])]);
    const next = withPart(sk, pi, withLinePoints(part, line, pts));
    commit(next, message);
    setSel({ t: 'vertex', line, i: idx });
    return next;
  }
  /** «Allunga la linea»: il punto toccato si aggiunge all'estremità più vicina */
  function appendPoint(line, p) {
    const pts = linePoints(part, line);
    const first = pts[0], last = pts[pts.length - 1];
    const atStart = Math.hypot(p[0] - first[0], p[1] - first[1]) < Math.hypot(p[0] - last[0], p[1] - last[1]);
    insertPoint(line, atStart ? 0 : pts.length, p, 'Linea allungata: tocca ancora per continuare');
  }
  // Cerchietto a metà di un tratto: lo trascini e diventa un punto nuovo
  function midDown(e, line, i, mid) {
    e.stopPropagation();
    e.preventDefault();
    const next = insertPoint(line, i + 1, mid);
    gesture.current = { target: { t: 'vertex', line, i: i + 1 }, start: toSketch(e), moved: false, state: next, part: pi, inserted: true };
    // Il cerchietto può sparire appena nasce il punto: il trascinamento si segue sulla finestra
    const move = ev => handleMove(ev);
    const up = ev => {
      handleUp(ev);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }
  function glueAll() {
    const { route, glued, far } = glueRoute(part.route, part.stations, 25);
    const names = far.map(i => stationLabel(part.stations[i], part, calataStart)).join(', ');
    commit(withPart(sk, pi, { ...part, route }),
      far.length ? `Linea agganciata a ${glued.length} ${glued.length === 1 ? 'punto' : 'punti'}; ${names} ${far.length === 1 ? 'è troppo lontana' : 'sono troppo lontane'}: spostale sulla linea o ridisegnala` : 'Linea agganciata: passa esattamente per l\'attacco e per tutte le soste');
  }

  // --- Tiri e soste --------------------------------------------------------------------
  /** Primo tiro senza sosta sullo schizzo (in nessuna parte); altrimenti un tiro nuovo */
  const freePitch = (parts = sk.parts, list = pitches) => {
    for (let i = 0; i < list.length; i++) if (!sosteOf(parts, i).length) return i;
    return list.length;
  };
  function addStation([x, y]) {
    if (stationKind === 'attacco') {
      const [sx, sy] = snapToRoute([x, y], 'attacco');
      const rest = part.stations.filter(s => s.kind !== 'attacco');
      const placed = { x: sx, y: sy, label: '', kind: 'attacco' };
      const stations = [placed, ...rest];
      commit(withPart(sk, pi, glueIfOnLine({ ...part, stations }, placed)), 'Attacco segnato');
      setSel({ t: 'station', i: 0 });
      return;
    }
    const i = freePitch();
    const list = i < pitches.length ? pitches : pitches.concat([newPitch(i)]);
    const [sx, sy] = snapToRoute([x, y], 'sosta');
    const placed = { x: sx, y: sy, label: '', kind: 'sosta', pitchIndex: i };
    const stations = part.stations.concat([placed]);
    commit({ ...withPart(sk, pi, glueIfOnLine({ ...part, stations }, placed)), pitches: list },
      i < pitches.length ? `Sosta S${i + 1} collegata al tiro ${pitches[i].num || `L${i + 1}`}` : `Aggiunti la sosta S${i + 1} e il tiro L${i + 1} nella relazione: scrivi grado e lunghezza qui a destra`);
    setSel({ t: 'station', i: stations.length - 1 });
    setOpenPitch(i);
  }
  function addRappel([x, y]) {
    const stations = part.stations.concat([{ x, y, label: '', kind: 'calata', rappel: '', anchor: '' }]);
    const n = calataStartOf(sk.parts, pi) + stations.filter(s => s.kind === 'calata').length;
    commit(withPart(sk, pi, { ...part, stations }), `Aggiunta la calata D${n}: scrivi la lunghezza della doppia qui a destra`);
    setSel({ t: 'station', i: stations.length - 1 });
  }
  function linkStation(k, j, to) {
    const p = sk.parts[k];
    const s = p.stations[j];
    const n = { ...s };
    if (s.label === `S${(s.pitchIndex ?? -9) + 1}`) n.label = '';
    if (to === null) delete n.pitchIndex; else n.pitchIndex = to;
    commit(withPart(sk, k, { ...p, stations: p.stations.map((q, i) => (i === j ? n : q)) }));
  }
  function convertStation(k, j, kind) {
    const p = sk.parts[k];
    const s = p.stations[j];
    let list = pitches;
    let n;
    if (kind === 'calata') n = { x: s.x, y: s.y, label: '', kind: 'calata', rappel: '', anchor: '' };
    else {
      const i = freePitch(sk.parts, pitches);
      if (i >= pitches.length) list = pitches.concat([newPitch(i)]);
      n = { x: s.x, y: s.y, label: '', kind: 'sosta', pitchIndex: i };
      setOpenPitch(i);
    }
    commit({ ...withPart(sk, k, { ...p, stations: p.stations.map((q, i) => (i === j ? n : q)) }), pitches: list },
      kind === 'calata' ? 'La sosta ora è una calata in doppia' : 'La calata ora è una sosta di salita');
  }
  /** Elimina un tiro dalla relazione; le soste degli altri tiri seguono il nuovo numero */
  function withoutPitch(state, i) {
    const mapping = {};
    state.pitches.forEach((_, k) => { if (k < i) mapping[k] = k; else if (k > i) mapping[k] = k - 1; });
    return { ...state, pitches: state.pitches.filter((_, k) => k !== i), parts: remapStations(state.parts, mapping) };
  }
  function removePitch(i) {
    const p = pitches[i];
    const linked = sosteOf(sk.parts, i).length;
    if (!confirm(`Eliminare il tiro ${p.num || i + 1}${p.grade ? ` (${p.grade})` : ''} dalla relazione?${linked ? ' La sua sosta resta sullo schizzo, senza tiro.' : ''}`)) return;
    commit(withoutPitch(sk, i), `Tiro ${p.num || i + 1} eliminato`);
    setOpenPitch(null);
  }

  // --- Eliminazione ------------------------------------------------------------------------
  function requestDelete(s) {
    if (!s) return;
    if (s.t === 'label') { setLabel(s, null, 'Etichetta di nuovo automatica'); return; }
    if (s.t === 'station') {
      const st = part.stations[s.i];
      // Sosta che chiude un tiro: chiedi se eliminare anche il tiro (se non ha altre soste)
      if (st && st.kind === 'sosta' && Number.isInteger(st.pitchIndex) && pitches[st.pitchIndex] && sosteOf(sk.parts, st.pitchIndex).length === 1) {
        setConfirmDel({ i: s.i, pitch: st.pitchIndex });
        return;
      }
    }
    doDelete(s, false);
  }
  function doDelete(s, alsoPitch) {
    let next = sk;
    let message = '';
    if (s.t === 'station') {
      const st = part.stations[s.i];
      next = withPart(sk, pi, { ...part, stations: part.stations.filter((_, i) => i !== s.i) });
      message = `${stationLabel(st, part, calataStartOf(sk.parts, pi))} eliminata`;
      if (alsoPitch) { next = withoutPitch(next, st.pitchIndex); message = `Sosta e tiro ${pitches[st.pitchIndex]?.num || ''} eliminati`; }
    } else if (s.t === 'mark') { next = withPart(sk, pi, { ...part, marks: part.marks.filter((_, i) => i !== s.i) }); message = 'Simbolo eliminato'; }
    else if (s.t === 'crux') { next = withPart(sk, pi, { ...part, crux: part.crux.filter((_, i) => i !== s.i) }); message = 'Passo chiave eliminato'; }
    else if (s.t === 'line') {
      next = withPart(sk, pi, s.line === 'route' ? { ...part, route: [] } : { ...part, lines: part.lines.filter((_, k) => k !== s.line) });
      message = s.line === 'route' ? 'Linea della via eliminata' : `${LINE_KINDS[part.lines[s.line].kind].label} eliminata`;
    } else if (s.t === 'vertex') {
      const pts = s.line === 'route' ? part.route : part.lines[s.line].points;
      const left = pts.filter((_, i) => i !== s.i);
      if (left.length < 2) return doDelete({ t: 'line', line: s.line }, false);
      next = withPart(sk, pi, s.line === 'route' ? { ...part, route: left } : { ...part, lines: part.lines.map((l, k) => (k === s.line ? { ...l, points: left } : l)) });
      message = 'Punto della linea eliminato';
    }
    commit(next, message);
    // Dopo aver tolto un punto la linea resta selezionata, per continuare a modificarla
    setSel(s.t === 'vertex' ? { t: 'line', line: s.line } : null);
    setConfirmDel(null);
  }

  // --- Foto: spostamento e zoom --------------------------------------------------------------
  const frame = part.photo ? photoFrame(part.photo) : null;
  const aspectOf = ph => (ph ? aspects[photoName(ph.src)] : undefined);
  const aspect = aspectOf(part.photo);
  const minZoom = minPhotoZoom(aspect);
  const noteAspect = name => a => setAspects(m => (Math.abs((m[name] || 0) - a) < 1e-6 ? m : { ...m, [name]: a }));
  /** Nuova inquadratura; con «il disegno segue la foto» il disegno resta agganciato alla parete */
  function framed(start, f) {
    const c = clampFrame(f, aspectOf(start.photo));
    const photo = { src: start.photo.src, zoom: c.z, ox: c.ox, oy: c.oy };
    const p = follow ? reframePart(start, start.photo, photo) : start;
    return { ...p, photo };
  }
  function zoomTo(z) {
    if (!frame) return;
    const nz = Math.min(6, Math.max(minZoom, z));
    commit(withPart(sk, pi, framed(part, { z: nz, ox: (frame.ox * nz) / frame.z, oy: (frame.oy * nz) / frame.z })));
  }
  // Rotella del mouse: zoom continuo, una sola voce in «Annulla»
  function wheelZoom(e) {
    e.preventDefault();
    if (!wheelStart.current) wheelStart.current = { state: sk };
    const w = wheelStart.current;
    clearTimeout(w.timer);
    w.timer = setTimeout(() => { setHistory(h => h.concat([w.state]).slice(-60)); setDirty(true); wheelStart.current = null; }, 500);
    const f = photoFrame(part.photo);
    const z = Math.min(6, Math.max(minZoom, f.z * Math.exp(-e.deltaY * 0.0015)));
    setSk(withPart(sk, pi, framed(part, { z, ox: (f.ox * z) / f.z, oy: (f.oy * z) / f.z })));
  }

  // Campi di testo: si scrive senza riempire «Annulla», che torna al testo di prima in un colpo
  const field = (value, apply) => ({
    value: value ?? '',
    onFocus: () => { editSnap.current = sk; },
    onInput: e => { setSk(apply(e.currentTarget.value)); setDirty(true); },
    onBlur: () => { const s0 = editSnap.current; editSnap.current = null; if (s0 && s0 !== sk) setHistory(h => h.concat([s0]).slice(-60)); },
  });
  const patchPitch = (i, patch) => ({ ...sk, pitches: pitches.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const patchStation = (k, j, patch) => withPart(sk, k, { ...sk.parts[k], stations: sk.parts[k].stations.map((q, i) => (i === j ? { ...q, ...patch } : q)) });

  // --- Gesti sull'area di disegno ------------------------------------------------------------
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = toSketch(e);
    gesture.current = { start: p, moved: false, state: sk };
    if (tool === 'draw' || (tool === 'frame' && part.photo)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (tool === 'draw') setDraft([p]);
    }
  }
  function onMove(e) {
    const g = gesture.current;
    if (!g) return;
    const p = toSketch(e, tool !== 'frame');
    if (!g.moved && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) > 2) g.moved = true;
    if (tool === 'draw' && draft) {
      const last = draft[draft.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 1.5) setDraft(draft.concat([p]));
    } else if (tool === 'frame' && part.photo && g.moved) {
      const f0 = photoFrame(g.state.parts[pi].photo);
      const dx = ((p[0] - g.start[0]) / SKETCH_W) * 100, dy = ((p[1] - g.start[1]) / SKETCH_H) * 100;
      setSk(withPart(g.state, pi, framed(g.state.parts[pi], { z: f0.z, ox: f0.ox + dx, oy: f0.oy + dy })));
    }
  }
  function onUp(e) {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (tool === 'draw') return finishDraft();
    if (tool === 'frame') {
      if (g.moved) { setHistory(h => h.concat([g.state]).slice(-60)); setDirty(true); }
      return;
    }
    if (g.moved) return;
    const p = toSketch(e);
    if (tool === 'erase') eraseAt(p);
    else if (tool === 'station') addStation(p);
    else if (tool === 'rappel') addRappel(p);
    else if (tool === 'mark') {
      commit(withPart(sk, pi, { ...part, marks: part.marks.concat([{ x: p[0], y: p[1], type: markType }]) }), `${MARK_TYPES[markType]} aggiunto`);
      setSel({ t: 'mark', i: part.marks.length });
    } else if (tool === 'crux') {
      commit(withPart(sk, pi, { ...part, crux: part.crux.concat([{ x: p[0], y: p[1], grade: cruxGrade.trim() }]) }), `Passo chiave${cruxGrade.trim() ? ` ${cruxGrade.trim()}` : ''} segnato`);
      setSel({ t: 'crux', i: part.crux.length });
    } else if (tool === 'select') {
      const current = sel && (sel.t === 'line' || sel.t === 'vertex') ? sel.line : null;
      if (extend && current !== null) { appendPoint(current, p); return; }
      const line = hitLine(p);
      // Tocco sulla linea già selezionata: nuovo punto lì
      if (line !== null && line === current) {
        const n = nearestSegment(linePoints(part, line), p);
        insertPoint(line, n.i + 1, n.p);
        return;
      }
      setSel(line === null ? null : { t: 'line', line });
      setConfirmDel(null);
    }
  }
  function finishDraft() {
    if (!draft) return;
    let pts = simplify(draft, 1.4).map(q => [r1(q[0]), r1(q[1])]);
    setDraft(null);
    if (pts.length < 2 || Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 4) return;
    // Via e varianti si leggono dal basso verso l'alto
    if ((lineKind === 'via' || lineKind === 'variante') && pts[0][1] < pts[pts.length - 1][1]) pts = pts.slice().reverse();
    if (lineKind === 'via') {
      // Con l'aggancio attivo la linea passa esattamente per le soste vicine
      const g = snap ? glueRoute(pts, part.stations, 12) : { route: pts, glued: [] };
      const done = part.route.length ? 'Linea della via ridisegnata' : 'Linea della via disegnata';
      commit(withPart(sk, pi, { ...part, route: g.route }), g.glued.length ? `${done} e agganciata a ${g.glued.length} ${g.glued.length === 1 ? 'sosta' : 'soste'}` : done);
      setSel({ t: 'line', line: 'route' });
    } else {
      commit(withPart(sk, pi, { ...part, lines: part.lines.concat([{ kind: lineKind, points: pts }]) }), `${LINE_KINDS[lineKind].label} disegnata`);
      setSel({ t: 'line', line: part.lines.length });
    }
  }
  function hitLine([x, y]) {
    let best = null, bd = 8;
    const test = (pts, key) => {
      const q = nearestOnLine(pts, x, y, 8);
      if (!q) return;
      const d = Math.hypot(q[0] - x, q[1] - y);
      if (d <= bd) { bd = d; best = key; }
    };
    part.lines.forEach((l, k) => test(l.points, k));
    if (part.route.length >= 2) test(part.route, 'route');
    return best;
  }

  // Trascinamento di soste, simboli, passi chiave e punti delle linee (tieni premuto = elimina)
  function handleDown(e, target) {
    if (tool !== 'select' && tool !== 'frame') return;
    if (tool === 'frame') return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setSel(target);
    setConfirmDel(null);
    const g = { target, start: toSketch(e), moved: false, state: sk, part: pi };
    if (target.t === 'label') {
      // Si trascina il centro dell'etichetta, tenendo il punto dove la si è presa
      const l = labelOf(target);
      if (l) { g.anchor = [l.px, l.py]; g.grab = [(l.box[0] + l.box[2]) / 2 - g.start[0], (l.box[1] + l.box[3]) / 2 - g.start[1]]; }
    }
    g.timer = setTimeout(() => { if (!g.moved) { g.done = true; suppressClick.current = true; navigator.vibrate?.(25); requestDelete(target); } }, 650);
    gesture.current = g;
  }
  function handleMove(e) {
    const g = gesture.current;
    if (!g || !g.target || g.done) return;
    const p = toSketch(e);
    if (!g.moved && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) < 1.5) return;
    g.moved = true;
    clearTimeout(g.timer);
    if (g.target.t === 'label') {
      if (!g.anchor) return;
      const at = [r1(p[0] + g.grab[0] - g.anchor[0]), r1(p[1] + g.grab[1] - g.anchor[1])];
      setSk(withPart(g.state, g.part, withLabel(g.state.parts[g.part], g.target, { at })));
      return;
    }
    setSk(withPart(g.state, g.part, movePoint(g.state.parts[g.part], g.target, p)));
  }
  function handleUp() {
    const g = gesture.current;
    gesture.current = null;
    if (!g || !g.target) return;
    clearTimeout(g.timer);
    if (g.moved && !g.inserted) { setHistory(h => h.concat([g.state]).slice(-60)); setDirty(true); }
    // Sosta trascinata sulla linea della via: si aggancia
    if (g.moved && g.target.t === 'station') {
      setSk(cur => {
        const p = cur.parts[g.part];
        const st = p?.stations[g.target.i];
        return st ? withPart(cur, g.part, glueIfOnLine(p, st)) : cur;
      });
    }
  }
  const handleProps = target => ({
    onPointerDown: e => handleDown(e, target),
    onPointerMove: handleMove,
    onPointerUp: handleUp,
    onPointerCancel: handleUp,
    onContextMenu: e => e.preventDefault(),
    onClick: () => { if (suppressClick.current) { suppressClick.current = false; return; } if (tool === 'select') setSel(target); },
  });

  // --- Parti -------------------------------------------------------------------------------
  function addPart(mode) {
    setAddMenu(false);
    if (mode === 'photo') { setLibrary({ mode: 'newPart' }); return; }
    const p = mode === 'copy' ? { ...clone(part), label: '' } : emptyPart();
    commit({ ...sk, parts: sk.parts.concat([p]) }, mode === 'copy' ? 'Nuova parte con la stessa foto e lo stesso disegno: spostala con «Sposta foto» e togli quello che non serve' : 'Nuova parte vuota');
    setPi(sk.parts.length);
    setSel(null);
    setTool(mode === 'copy' && p.photo ? 'frame' : 'draw');
  }
  function removePart() {
    if (!many || !confirm(`Eliminare «${partName(pi)}» con tutto il suo disegno? I tiri della relazione restano.`)) return;
    commit({ ...sk, parts: sk.parts.filter((_, k) => k !== pi) }, `${partName(pi)} eliminata`);
    setPi(Math.max(0, pi - 1));
    setSel(null);
  }
  function movePart(dir) {
    const j = pi + dir;
    if (j < 0 || j >= sk.parts.length) return;
    const parts = sk.parts.slice();
    [parts[pi], parts[j]] = [parts[j], parts[pi]];
    commit({ ...sk, parts });
    setPi(j);
  }
  // --- Disegno della parete ------------------------------------------------------------------
  function useWall(wall) {
    commit(withPart(sk, pi, { ...part, wall }), 'Disegno della parete pronto: toglie quello che non serve con la Gomma, oppure torna alla foto');
    setWallDialog(false);
    setPhotoUnder(false);
  }
  function toggleWall() {
    const off = wallShown(part);
    commit(withPart(sk, pi, { ...part, wall: { ...part.wall, off } }), off ? (part.photo ? 'Lo schizzo mostra la foto (il disegno resta salvato)' : 'Disegno della parete nascosto') : 'Lo schizzo mostra il disegno della parete');
    if (off && tool === 'erase') setTool('select');
  }
  /** Gomma: toglie la linea della parete più vicina, oppure la zona più piccola sotto il dito */
  function eraseAt([x, y]) {
    if (!wallShown(part)) return;
    const w = part.wall;
    let best = -1, bd = 4;
    w.lines.forEach((l, i) => {
      const q = nearestOnLine(parsePts(l), x, y, 4);
      if (q) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = i; } }
    });
    if (best !== -1) {
      commit(withPart(sk, pi, { ...part, wall: { ...w, lines: w.lines.filter((_, i) => i !== best) } }), 'Linea della parete tolta');
      return;
    }
    const hits = w.zones.map((z, i) => ({ i, pts: parsePts(z.pts) })).filter(o => o.pts.length >= 3 && inPolygon(o.pts, x, y))
      .map(o => ({ ...o, area: polyArea(o.pts) })).sort((a, b) => a.area - b.area);
    if (!hits.length) { setStatus('Tocca una zona o una linea del disegno della parete'); return; }
    // Con la zona tolgo anche quelle che la ricalcano (es. il «buco» nella roccia della stessa macchia)
    const a0 = hits[0].area;
    const drop = new Set(hits.filter(o => o.area <= a0 * 1.08).map(o => o.i));
    commit(withPart(sk, pi, { ...part, wall: { ...w, zones: w.zones.filter((_, i) => !drop.has(i)) } }), `Zona tolta: ${WALL_ZONE_NAMES[w.zones[hits[0].i].kind].toLowerCase()}`);
  }

  function pickPhoto(n) {
    const photo = { src: photoSrc(n), zoom: 1, ox: 0, oy: 0 };
    if (library?.mode === 'newPart') {
      commit({ ...sk, parts: sk.parts.concat([{ ...emptyPart(), photo }]) }, 'Nuova parte con un\'altra foto');
      setPi(sk.parts.length);
      setTool('draw');
    } else {
      // Il disegno della parete veniva dalla foto di prima: non vale più
      commit(withPart(sk, pi, { ...part, photo, wall: undefined }), part.wall ? 'Foto cambiata: il disegno della parete di prima è stato tolto (rifallo dalla nuova foto)' : 'Foto di sfondo scelta: inquadrala con «Sposta foto»');
      setTool('frame');
    }
    setLibrary(null);
    setSel(null);
  }

  // --- Salvataggio ---------------------------------------------------------------------------
  async function doSave() {
    const data = buildRouteData({
      ...entry.data, pitches, length: sk.length, sketchParts: sk.parts, sketchStyle: style,
      route: undefined, svgPath: undefined, sketchPhoto: undefined,
    });
    const problems = validateRoute(data, store.settori.map(s => s.id));
    setErrors(problems);
    if (problems.length) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const names = routePhotoNames(data);
    const pitchesChanged = JSON.stringify(data.pitches) !== JSON.stringify(buildRouteData(entry.data).pitches);
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(data, entry.header) }, ...photoChangesFor(names)],
        message: `${pitchesChanged ? 'Schizzo e tiri aggiornati' : 'Schizzo aggiornato'}: ${data.name}`,
        photoNames: names,
        apply: s => ({ ...s, vie: s.vie.map(r => (r.id === entry.id ? { ...r, data } : r)) }),
      });
      clearDraft(draftKey);
      initial.current = JSON.stringify(sk);
      setStatus('Pubblicato: schizzo e relazione dei tiri aggiornati insieme');
    } catch (e) {
      setErrors([e.message || String(e)]);
    }
    setBusy(false);
  }

  keyRef.current = e => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || library) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    if (e.key === 'Escape') { setSel(null); setConfirmDel(null); setDraft(null); setAddMenu(false); return; }
    if (!sel) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); requestDelete(sel); return; }
    const step = e.shiftKey ? 5 : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d && sel.t === 'label') {
      e.preventDefault();
      const l = labelOf(sel);
      if (l) setLabel(sel, { at: [r1((l.box[0] + l.box[2]) / 2 - l.px + d[0]), r1((l.box[1] + l.box[3]) / 2 - l.py + d[1])] });
      return;
    }
    if (d && sel.t !== 'line') {
      e.preventDefault();
      const p = pointOf(part, sel);
      if (p) commit(withPart(sk, pi, movePoint(part, sel, [p[0] + d[0], p[1] + d[1]], false)));
    }
  };

  // --- Vista ---------------------------------------------------------------------------------
  const calataStart = calataStartOf(sk.parts, pi);
  const showWall = wallShown(part);
  const svg = renderSketchSvg({ part, pitches, style, hasPhoto: !!part.photo && !showWall, calataStart, className: 'absolute inset-0 w-full h-full', ariaLabel: '', wallOpacity: showWall && photoUnder && part.photo ? wallAlpha : 1 });
  const legend = legendItems(sk.parts, style);
  // Etichette come le disegna la guida: per selezionarle, trascinarle e sceglierne il lato
  const labelBoxes = layoutSketchLabels({ part, pitches, style, calataStart });
  const nextFree = freePitch();
  const nextD = calataStart + part.stations.filter(s => s.kind === 'calata').length + 1;
  const hints = {
    select: 'Tocca una sosta, un simbolo o una linea per selezionarli; trascinali per spostarli. Tieni premuto per eliminare. Con una linea selezionata puoi aggiungere e togliere punti.',
    draw: lineKind === 'via'
      ? "Trascina dall'attacco verso l'alto: la linea si ammorbidisce da sola. Un nuovo disegno sostituisce la linea della via."
      : `Trascina per disegnare: ${LINE_KINDS[lineKind].label.toLowerCase()}. Puoi disegnarne più d'una.`,
    station: stationKind === 'attacco'
      ? "Tocca il punto dell'attacco della via."
      : nextFree < pitches.length
        ? `Tocca dove finisce il tiro: la sosta S${nextFree + 1} si collega al tiro ${pitches[nextFree].num || `L${nextFree + 1}`}.`
        : `Tocca dove finisce il tiro: nascono la sosta S${nextFree + 1} e il tiro L${nextFree + 1} nella relazione.`,
    rappel: `Tocca il punto della sosta di calata D${nextD} (anche fuori dalla linea di salita).`,
    mark: `Tocca lo schizzo per mettere il simbolo «${MARK_TYPES[markType]}».`,
    crux: 'Scrivi il grado (facoltativo) e tocca il punto del passo chiave.',
    frame: 'Trascina la foto per spostarla (anche fino ai bordi); + e − per lo zoom. «Foto intera» la mostra tutta.',
    erase: 'Tocca una zona o una linea del disegno della parete per toglierla.',
  };
  const anchors = part.stations.map((s, i) => ({ s, i })).filter(o => o.s.kind !== 'calata');
  const loose = anchors.filter(o => !isGlued(part, o.s));
  const selPoint = sel ? pointOf(part, sel) : null;
  const selLinePts = sel && (sel.t === 'line' || sel.t === 'vertex') ? (sel.line === 'route' ? part.route : part.lines[sel.line]?.points) : null;
  const total = pitchesTotal(pitches);
  const declared = meters(sk.length);
  const fixCount = sk.parts.reduce((n, p) => n + p.marks.filter(m => m.type === 'fix').length, 0);
  const capCursor = tool === 'frame' ? (part.photo ? 'grab' : 'not-allowed') : tool === 'select' ? 'default' : 'crosshair';
  const grades = [...new Set(pitches.map(p => p.grade).filter(Boolean))];
  const allCalate = sk.parts.flatMap((p, k) => p.stations.map((s, j) => ({ s, k, j })).filter(o => o.s.kind === 'calata'));
  const attacchi = sk.parts.flatMap((p, k) => p.stations.map((s, j) => ({ s, k, j })).filter(o => o.s.kind === 'attacco'));
  const unlinked = sk.parts.flatMap((p, k) => p.stations.map((s, j) => ({ s, k, j })).filter(o => o.s.kind === 'sosta' && !(Number.isInteger(o.s.pitchIndex) && o.s.pitchIndex < pitches.length)));
  const goTo = (k, j) => { setPi(k); setTool('select'); setSel({ t: 'station', i: j }); };

  const selInfo = (() => {
    if (!sel) return '';
    if (sel.t === 'station') { const s = part.stations[sel.i]; if (!s) return ''; const name = stationLabel(s, part, calataStart); return s.kind === 'sosta' && Number.isInteger(s.pitchIndex) ? `Sosta ${name} · fine del tiro ${pitches[s.pitchIndex]?.num || '?'}` : s.kind === 'calata' ? `Calata ${name}` : name; }
    if (sel.t === 'label') { const l = labelOf(sel); return l ? (sel.kind === 'seg' ? `Scritta del tiro: «${l.text}»` : `Etichetta «${l.text}»`) : ''; }
    if (sel.t === 'mark') return `Simbolo: ${MARK_TYPES[part.marks[sel.i]?.type] || ''}`;
    if (sel.t === 'crux') return 'Passo chiave';
    if (sel.t === 'line') return sel.line === 'route' ? 'Linea della via' : (LINE_KINDS[part.lines[sel.line]?.kind]?.label || 'Linea');
    if (sel.t === 'vertex') return `Punto ${sel.i + 1} della ${sel.line === 'route' ? 'via' : (LINE_KINDS[part.lines[sel.line]?.kind]?.label || 'linea').toLowerCase()}`;
    return '';
  })();

  const chip = on => `min-h-[40px] px-3 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 ${on ? 'border-stone-900 bg-stone-100 text-stone-900' : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}`;
  const sw = on => `w-10 h-6 rounded-full relative shrink-0 transition ${on ? 'bg-emerald-600' : 'bg-stone-300'}`;
  const knob = on => `absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all ${on ? 'left-[19px]' : 'left-[3px]'}`;

  return (
    <div class="max-w-7xl flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <a href={`#/vie/${entry.id}`} class="text-sm font-semibold text-stone-600 no-underline inline-flex items-center gap-1"><Icon d={icons.back} size={16} />{entry.data.name}</a>
          <h1 class="text-2xl font-extrabold tracking-tight">Schizzo della via</h1>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button onClick={undo} disabled={!history.length}>↶ Annulla</Button>
          <Button variant="primary" onClick={doSave} disabled={busy}>{busy ? 'Salvataggio…' : 'Salva e pubblica'}</Button>
        </div>
      </div>
      <ErrorList errors={errors} />
      {savedDraft && (
        <DraftBanner
          draft={savedDraft}
          onResume={() => { setSk(savedDraft.value); setPi(0); setSavedDraft(null); setDirty(true); }}
          onDiscard={() => { clearDraft(draftKey); setSavedDraft(null); }}
        />
      )}

      <div class="flex flex-wrap gap-6 items-start">
        <div class="flex-[999_1_560px] min-w-0 max-w-[600px] flex flex-col gap-3">
          {/* Strumenti */}
          <div role="group" aria-label="Strumento" class="grid grid-cols-4 sm:grid-cols-8 gap-1">
            {TOOLS.map(t => {
              const disabled = (t.key === 'frame' && !part.photo) || (t.key === 'erase' && !showWall);
              return (
                <button type="button" aria-pressed={tool === t.key} disabled={disabled} title={disabled ? (t.key === 'erase' ? 'Prima disegna la parete dalla foto' : 'Scegli prima una foto di sfondo') : t.label}
                  onClick={() => { setTool(t.key); setDraft(null); if (t.key !== 'select') setConfirmDel(null); }}
                  class={`min-h-[54px] px-1 rounded-xl border text-[11.5px] leading-tight font-bold flex flex-col items-center justify-center gap-0.5 disabled:opacity-40 ${tool === t.key ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'}`}>
                  <span aria-hidden="true" class="text-base leading-none">{t.glyph}</span>{t.label}
                </button>
              );
            })}
          </div>

          {/* Opzioni dello strumento */}
          <div class="rounded-2xl border border-stone-200 bg-white px-3 py-2.5 flex flex-col gap-2 sm:min-h-[118px]">
            {tool === 'draw' && (
              <div role="group" aria-label="Tipo di linea" class="flex flex-wrap gap-1.5">
                {Object.keys(LINE_KINDS).map(k => (
                  <button type="button" aria-pressed={lineKind === k} onClick={() => setLineKind(k)} class={chip(lineKind === k)}>
                    <span dangerouslySetInnerHTML={{ __html: kindSwatch(k, style) }} />{LINE_KINDS[k].label}
                  </button>
                ))}
              </div>
            )}
            {tool === 'station' && (
              <div role="group" aria-label="Tipo di punto" class="flex flex-wrap gap-1.5">
                <button type="button" aria-pressed={stationKind === 'sosta'} onClick={() => setStationKind('sosta')} class={chip(stationKind === 'sosta')}>● Sosta + tiro</button>
                <button type="button" aria-pressed={stationKind === 'attacco'} onClick={() => setStationKind('attacco')} class={chip(stationKind === 'attacco')}><span class="w-3 h-3 rounded-full bg-green-700 border-2 border-white ring-1 ring-stone-400" aria-hidden="true" />Attacco</button>
              </div>
            )}
            {tool === 'mark' && (
              <div role="group" aria-label="Simbolo" class="grid grid-cols-3 sm:grid-cols-6 gap-1">
                {Object.entries(MARK_TYPES).map(([k, label]) => (
                  <button type="button" aria-pressed={markType === k} onClick={() => setMarkType(k)} title={label} class={`min-h-[34px] px-1.5 rounded-lg border text-[11px] leading-tight font-bold inline-flex items-center gap-1 text-left ${markType === k ? 'border-stone-900 bg-stone-100 text-stone-900' : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}`}>
                    <svg viewBox="-8 -8 16 16" width="18" height="18" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markSvg(k, 0, 0, 1.1) }} />{label}
                  </button>
                ))}
              </div>
            )}
            {tool === 'crux' && (
              <div class="flex flex-wrap items-center gap-1.5">
                <label class="inline-flex items-center gap-2 text-sm font-bold text-stone-700">Grado
                  <input type="text" value={cruxGrade} onInput={e => setCruxGrade(e.currentTarget.value)} placeholder="es. V+" class="w-24 rounded-lg border border-stone-300 px-2.5 py-2 min-h-[40px] font-mono text-sm" />
                </label>
                {grades.map(g => <button type="button" aria-pressed={cruxGrade === g} onClick={() => setCruxGrade(g)} class={`${chip(cruxGrade === g)} font-mono`}>{g}</button>)}
              </div>
            )}
            {tool === 'frame' && frame && (
              <div class="flex flex-wrap items-center gap-2">
                <span class="inline-flex items-center gap-1 text-sm font-bold text-stone-700">Zoom
                  <button type="button" aria-label="Rimpicciolisci la foto" onClick={() => zoomTo(frame.z / 1.25)} disabled={frame.z <= minZoom + 0.005} class="w-10 h-10 rounded-lg border border-stone-300 bg-white text-lg font-extrabold disabled:opacity-40">−</button>
                  <input type="range" min={Math.floor(minZoom * 100) / 100} max="6" step="0.01" value={frame.z} aria-label="Zoom della foto"
                    onPointerDown={() => { sliderStart.current = sk; }}
                    onInput={e => { const base = sliderStart.current || sk; const bp = base.parts[pi]; const bf = photoFrame(bp.photo); const z = Number(e.currentTarget.value); setSk(withPart(base, pi, framed(bp, { z, ox: (bf.ox * z) / bf.z, oy: (bf.oy * z) / bf.z }))); }}
                    onChange={() => { if (sliderStart.current) { const s0 = sliderStart.current; setHistory(h => h.concat([s0]).slice(-60)); setDirty(true); sliderStart.current = null; } }}
                    class="w-28 accent-orange-700" />
                  <button type="button" aria-label="Ingrandisci la foto" onClick={() => zoomTo(frame.z * 1.25)} disabled={frame.z >= 6} class="w-10 h-10 rounded-lg border border-stone-300 bg-white text-lg font-extrabold disabled:opacity-40">+</button>
                  <span class="font-mono text-xs w-12">{frame.z.toFixed(2)}×</span>
                </span>
                <button type="button" aria-pressed={follow} onClick={() => setFollow(!follow)}
                  class={`min-h-[40px] px-3 rounded-xl border text-sm font-bold ${follow ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-amber-600 bg-amber-50 text-amber-900'}`}>
                  {follow ? '🔗 Il disegno segue la foto' : '📌 Allinea la foto sotto il disegno'}
                </button>
                <Button onClick={() => commit(withPart(sk, pi, framed(part, { z: minZoom, ox: 0, oy: 0 })), 'Foto intera nella cornice')} title="Tutta la foto nella cornice, con bande scure se le proporzioni sono diverse">Foto intera</Button>
                <Button onClick={() => commit(withPart(sk, pi, framed(part, { z: 1, ox: 0, oy: 0 })), 'Foto che riempie la cornice')} title="La foto riempie tutta la cornice: i lati in più restano fuori, si vedono spostandola">Riempi la cornice</Button>
              </div>
            )}
            <p data-tool-hint class="text-[13px] font-semibold text-stone-800">{hints[tool]}</p>
          </div>


          {/* Parti dello schizzo */}
          <div class="flex flex-wrap items-center gap-1.5">
            <div role="tablist" aria-label="Parti dello schizzo" class="flex flex-wrap gap-1.5">
              {sk.parts.map((p, k) => (
                <button type="button" role="tab" aria-selected={k === pi} onClick={() => { setPi(k); setSel(null); setConfirmDel(null); }}
                  class={`min-h-[40px] px-3 rounded-xl text-sm font-bold border-b-[3px] ${k === pi ? 'bg-white border-orange-600 text-stone-900 shadow-sm' : 'bg-stone-100 border-transparent text-stone-600'}`}>
                  {partName(k)}
                </button>
              ))}
            </div>
            <div class="relative">
              <button type="button" aria-expanded={addMenu} onClick={() => setAddMenu(!addMenu)} class="min-h-[40px] px-3 rounded-xl text-sm font-bold border border-dashed border-stone-400 text-stone-700 bg-white hover:bg-stone-50">＋ Aggiungi parte</button>
              {addMenu && (
                <div class="absolute z-20 left-0 top-full mt-1 w-72 rounded-xl border border-stone-200 bg-white shadow-lg p-1.5 flex flex-col">
                  <button type="button" onClick={() => addPart('copy')} class="text-left px-3 py-2.5 rounded-lg hover:bg-stone-100 text-sm"><strong>Stessa foto</strong><br /><span class="text-xs text-stone-500">copia foto e disegno di questa parte, poi inquadra il pezzo successivo</span></button>
                  <button type="button" onClick={() => addPart('photo')} class="text-left px-3 py-2.5 rounded-lg hover:bg-stone-100 text-sm"><strong>Un'altra foto…</strong><br /><span class="text-xs text-stone-500">per la parte alta della via fotografata a parte</span></button>
                  <button type="button" onClick={() => addPart('empty')} class="text-left px-3 py-2.5 rounded-lg hover:bg-stone-100 text-sm"><strong>Parte vuota</strong><br /><span class="text-xs text-stone-500">sulla parete stilizzata</span></button>
                </div>
              )}
            </div>
            <span class="text-xs text-stone-500">Per le vie lunghe: ogni parte ha la sua inquadratura (anche un'altra foto).</span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            {many && (
              <label class="inline-flex items-center gap-2 text-sm font-bold text-stone-700">Nome
                <input type="text" {...field(part.label, v => withPart(sk, pi, { ...part, label: v }))} placeholder={`Parte ${pi + 1}`} class="w-44 rounded-lg border border-stone-300 px-2.5 py-2 min-h-[40px] text-sm" />
              </label>
            )}
            <Button onClick={() => setLibrary({ mode: 'part' })}><Icon d={icons.photo} size={16} />{part.photo ? 'Cambia foto' : 'Usa una foto come sfondo'}</Button>
            {part.photo && <Button onClick={() => setWallDialog(true)}>✎ {part.wall ? 'Rifai il disegno della parete' : 'Disegna la parete dalla foto'}</Button>}
            {part.wall && <Button onClick={toggleWall}>{showWall ? (part.photo ? 'Mostra la foto' : 'Nascondi il disegno') : 'Mostra il disegno'}</Button>}
            {part.photo && !part.wall && <Button onClick={() => { commit(withPart(sk, pi, { ...part, photo: undefined }), 'Parete stilizzata'); if (tool === 'frame') setTool('select'); }}>Parete stilizzata</Button>}
            {many && (
              <>
                <button type="button" aria-label="Sposta la parte a sinistra" disabled={pi === 0} onClick={() => movePart(-1)} class="w-10 h-10 rounded-lg border border-stone-300 bg-white disabled:opacity-30">←</button>
                <button type="button" aria-label="Sposta la parte a destra" disabled={pi === sk.parts.length - 1} onClick={() => movePart(1)} class="w-10 h-10 rounded-lg border border-stone-300 bg-white disabled:opacity-30">→</button>
                <Button variant="danger" onClick={removePart}><Icon d={icons.trash} size={16} />Elimina parte</Button>
              </>
            )}
          </div>

          {/* Disegno della parete: foto sotto per ricalcare (si vede solo nell'editor) */}
          {showWall && part.photo && (
            <div data-photo-under class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-stone-200 bg-white px-3 py-1.5">
              <label class="inline-flex items-center gap-2 text-sm font-bold text-stone-800 min-h-[40px]">
                <input type="checkbox" checked={photoUnder} onChange={e => setPhotoUnder(e.currentTarget.checked)} class="w-5 h-5 accent-emerald-600" />
                Foto sotto (per ricalcare)
              </label>
              {photoUnder && (
                <label class="inline-flex items-center gap-2 text-xs font-semibold text-stone-700">Trasparenza del disegno
                  <input type="range" min="0.15" max="1" step="0.05" value={wallAlpha} onInput={e => setWallAlpha(Number(e.currentTarget.value))} class="w-32 accent-orange-700" />
                </label>
              )}
              <span class="text-xs text-stone-500">La foto sotto si vede solo qui: nella guida compare solo il disegno.</span>
            </div>
          )}

          {/* Area di disegno */}
          <div ref={area} data-sketch-canvas class="relative w-full rounded-2xl overflow-hidden border border-stone-700 bg-stone-800 select-none" style="aspect-ratio: 240 / 230">
            {part.photo && (!showWall || photoUnder) && (
              <span class="absolute inset-0 overflow-hidden pointer-events-none">
                <PhotoThumb gh={gh} name={photoName(part.photo.src)} size="large" style={sketchPhotoStyle(part.photo, aspect)} onAspect={noteAspect(photoName(part.photo.src))} />
              </span>
            )}
            <div class="absolute inset-0 pointer-events-none" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
            <svg viewBox="0 0 240 230" preserveAspectRatio="none" class="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
              {selLinePts && selLinePts.length >= 2 && <path d={smoothPath(selLinePts)} fill="none" stroke="#fde047" stroke-opacity=".5" stroke-width={lineWidth(style) + 3} stroke-linecap="round" stroke-linejoin="round" />}
              {draft && <path d={'M' + draft.map(p => `${p[0]} ${p[1]}`).join(' L')} fill="none" stroke="#fde047" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />}
              {sel && sel.t === 'label' && (() => { const l = labelOf(sel); return l && <rect x={l.box[0] - 1.5} y={l.box[1] - 1.5} width={l.box[2] - l.box[0] + 3} height={l.box[3] - l.box[1] + 3} rx="2" fill="rgba(253,224,71,.12)" stroke="#fde047" stroke-width="1" stroke-dasharray="3 2" />; })()}
              {selPoint && sel.t !== 'vertex' && <circle cx={selPoint[0]} cy={selPoint[1]} r={sel.t === 'station' ? 6 * dotScale(style) + 4 : sel.t === 'mark' ? 7 * markScale(style) + 1 : 8} fill="none" stroke="#fde047" stroke-width="2" />}
            </svg>

            <div
              data-sketch-area
              role="application"
              aria-label={`Area dello schizzo. ${hints[tool]}`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => { gesture.current = null; setDraft(null); }}
              onWheel={tool === 'frame' && frame ? wheelZoom : undefined}
              class="absolute inset-0"
              style={`cursor: ${capCursor}; touch-action: ${tool === 'draw' || tool === 'frame' ? 'none' : 'manipulation'}`}
            />

            {tool === 'select' && selLinePts && selLinePts.map((p, i) => (
              <button type="button" data-vertex={i} aria-label={`Punto ${i + 1} della linea`} {...handleProps({ t: 'vertex', line: sel.line, i })}
                class="absolute w-5 h-5 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(p[0], SKETCH_W)};top:${pct(p[1], SKETCH_H)};touch-action:none`}>
                <span class={`rounded-[2px] shadow ${sel.t === 'vertex' && sel.i === i ? 'w-3 h-3 bg-yellow-300' : 'w-2 h-2 bg-orange-500'}`} style="border:1.5px solid #fff" />
              </button>
            ))}
            {tool === 'select' && selLinePts && !extend && curveMidpoints(selLinePts).map((m, i) => Math.hypot(selLinePts[i + 1][0] - selLinePts[i][0], selLinePts[i + 1][1] - selLinePts[i][1]) >= 12 && (
              <button type="button" data-midpoint={i} aria-label={`Aggiungi un punto tra il punto ${i + 1} e il ${i + 2}`} title="Trascina per aggiungere un punto"
                onPointerDown={e => midDown(e, sel.line, i, m)}
                onClick={e => { if (e.detail === 0) insertPoint(sel.line, i + 1, m); }}
                class="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(m[0], SKETCH_W)};top:${pct(m[1], SKETCH_H)};touch-action:none`}>
                <span class="w-2 h-2 rounded-full bg-white/90 shadow" style="border:1.5px solid #f97316" />
              </button>
            ))}
            {tool === 'select' && labelBoxes.map(l => (
              <button type="button" key={`${l.type}-${l.index}`} data-label-handle={`${l.type}-${l.index}`} aria-label={`Etichetta ${l.text}: trascinala per spostarla`} title="Trascina per spostare l'etichetta"
                {...handleProps({ t: 'label', kind: l.type, i: l.index })}
                class="absolute rounded" style={`left:${pct(l.box[0] - 1.5, SKETCH_W)};top:${pct(l.box[1] - 1.5, SKETCH_H)};width:${pct(l.box[2] - l.box[0] + 3, SKETCH_W)};height:${pct(l.box[3] - l.box[1] + 3, SKETCH_H)};touch-action:none;cursor:move`} />
            ))}
            {tool === 'select' && part.marks.map((m, i) => (
              <button type="button" data-mark-handle={i} aria-label={`Simbolo: ${MARK_TYPES[m.type]}`} {...handleProps({ t: 'mark', i })}
                class="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full" style={`left:${pct(m.x, SKETCH_W)};top:${pct(m.y, SKETCH_H)};touch-action:none`} />
            ))}
            {tool === 'select' && part.crux.map((c, i) => (
              <button type="button" data-crux-handle={i} aria-label={`Passo chiave ${c.grade}`} {...handleProps({ t: 'crux', i })}
                class="absolute w-9 h-7 -translate-x-1/2 -translate-y-1/2 rounded-lg" style={`left:${pct(c.x, SKETCH_W)};top:${pct(c.y, SKETCH_H)};touch-action:none`} />
            ))}
            {(tool === 'select' || tool === 'station' || tool === 'rappel') && part.stations.map((s, i) => (
              <button type="button" data-station-handle={i} aria-label={`Seleziona ${stationLabel(s, part, calataStart)}`}
                {...handleProps({ t: 'station', i })}
                onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } setTool('select'); setSel({ t: 'station', i }); if (s.kind === 'sosta' && Number.isInteger(s.pitchIndex)) setOpenPitch(s.pitchIndex); }}
                class="absolute w-8 h-8 -translate-x-1/2 -translate-y-1/2 rounded-full" style={`left:${pct(s.x, SKETCH_W)};top:${pct(s.y, SKETCH_H)};touch-action:none`} />
            ))}

            {confirmDel && (
              <div role="alertdialog" aria-label="Eliminare anche il tiro?" class="absolute inset-x-2 bottom-2 z-10 rounded-2xl border border-rose-200 bg-white/95 shadow-lg p-3 flex flex-wrap items-center gap-2 text-sm">
                <span class="w-full text-stone-900">La sosta chiude il tiro <strong>{pitches[confirmDel.pitch]?.num}</strong>{pitches[confirmDel.pitch]?.grade && ` (${pitches[confirmDel.pitch].grade})`}. Eliminare anche il tiro dalla relazione?</span>
                <Button onClick={() => doDelete({ t: 'station', i: confirmDel.i }, false)}>Solo la sosta</Button>
                <Button variant="danger" onClick={() => doDelete({ t: 'station', i: confirmDel.i }, true)}>Sosta e tiro {pitches[confirmDel.pitch]?.num}</Button>
                <Button onClick={() => setConfirmDel(null)}>Annulla</Button>
              </div>
            )}
          </div>

          {/* Selezione */}
          <div class="min-h-[52px] flex flex-wrap items-center gap-2">
            {sel && selInfo && !confirmDel ? (
              <>
                <span class="text-sm font-bold text-stone-800">{selInfo}</span>
                {sel.t === 'mark' && (
                  <label class="text-sm"><span class="sr-only">Tipo di simbolo</span>
                    <select value={part.marks[sel.i]?.type} onChange={e => commit(withPart(sk, pi, { ...part, marks: part.marks.map((m, i) => (i === sel.i ? { ...m, type: e.currentTarget.value } : m)) }))} class="rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] bg-white">
                      {Object.entries(MARK_TYPES).map(([k, l]) => <option value={k}>{l}</option>)}
                    </select>
                  </label>
                )}
                {sel.t === 'crux' && (
                  <label class="inline-flex items-center gap-2 text-sm">Grado
                    <input type="text" {...field(part.crux[sel.i]?.grade, v => withPart(sk, pi, { ...part, crux: part.crux.map((c, i) => (i === sel.i ? { ...c, grade: v } : c)) }))} class="w-20 rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] font-mono" />
                  </label>
                )}
                {(sel.t === 'line' || sel.t === 'vertex') && (
                  <button type="button" aria-pressed={extend} onClick={() => setExtend(!extend)}
                    class={`min-h-[44px] px-3 rounded-xl border text-sm font-bold ${extend ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'}`}>
                    ＋ Allunga la linea
                  </button>
                )}
                {sel.t === 'vertex' && <Button variant="danger" onClick={() => doDelete({ t: 'line', line: sel.line }, false)}>Elimina tutta la linea</Button>}
                {sel.t !== 'label' && <Button variant="danger" onClick={() => requestDelete(sel)}><Icon d={icons.trash} size={15} />{sel.t === 'vertex' ? 'Elimina punto' : sel.t === 'line' ? 'Elimina la linea' : 'Elimina'}</Button>}
                {(sel.t === 'label' || sel.t === 'station') && (() => {
                  const t = sel.t === 'label' ? sel : { t: 'label', kind: 'station', i: sel.i };
                  const l = labelOf(t);
                  if (!l) return null;
                  const pos = t.kind === 'station' ? part.stations[t.i]?.labelPos : part.segLabels.find(x => x.pitchIndex === t.i)?.pos;
                  return (
                    <div data-label-pos class="w-full flex flex-wrap items-center gap-3">
                      <div role="group" aria-label="Posizione dell'etichetta" class="grid grid-cols-3 gap-1 w-[138px] shrink-0">
                        {LABEL_GRID.map(d => (d === null ? (
                          <button type="button" aria-pressed={!l.manual} title="Automatica: la guida sceglie il lato libero" onClick={() => setLabel(t, null, 'Etichetta automatica: la guida sceglie il lato libero')}
                            class={`h-11 rounded-lg border text-[11px] font-extrabold ${!l.manual ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-stone-50 text-stone-700'}`}>Auto</button>
                        ) : (
                          <button type="button" aria-pressed={l.manual === 'pos' && pos === d} aria-label={`Etichetta ${DIR_NAME[d]}`} title={`Etichetta ${DIR_NAME[d]}`} onClick={() => setLabel(t, { pos: d })}
                            class={`h-11 rounded-lg border text-base ${l.manual === 'pos' && pos === d ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`}>{DIR_ARROW[d]}</button>
                        )))}
                      </div>
                      <p class="flex-1 min-w-[180px] text-xs text-stone-600 leading-relaxed">
                        {l.manual === 'at' ? <strong class="text-stone-800">Etichetta spostata a mano. </strong> : l.manual === 'pos' ? <strong class="text-stone-800">Lato scelto da te. </strong> : <strong class="text-stone-800">Automatica. </strong>}
                        Tocca una freccia per scegliere il lato, oppure trascina l'etichetta sullo schizzo. «Auto» la rimette dove c'è posto (tenerla premuta fa lo stesso).
                      </p>
                    </div>
                  );
                })()}
                {(sel.t === 'line' || sel.t === 'vertex') && (
                  <p class="w-full text-xs text-stone-500">
                    {extend
                      ? 'Tocca lo schizzo: il punto si aggiunge all\'estremità più vicina della linea. Premi di nuovo «Allunga la linea» per finire.'
                      : 'Trascina i quadratini per spostare i punti. Trascina un cerchietto (o tocca la linea) per aggiungere un punto. Per toglierne uno: selezionalo e premi «Elimina punto», oppure tienilo premuto.'}
                  </p>
                )}
              </>
            ) : <span class="text-xs text-stone-500">{tool === 'select' ? 'Niente selezionato.' : ''}</span>}
            <p role="status" aria-live="polite" class="w-full text-[13px] font-semibold text-emerald-800 empty:hidden">{status}</p>
          </div>

          {/* Come si usa lo strumento scelto */}
          <section data-tool-help aria-label="Come si usa lo strumento" class="rounded-2xl border border-sky-200 bg-sky-50/60 px-3 py-2">
            <button type="button" aria-expanded={showHelp} onClick={toggleHelp} class="w-full flex items-center justify-between gap-2 min-h-[36px] text-left text-[13px] font-extrabold text-sky-950">
              <span>Come si usa «{TOOLS.find(t => t.key === tool)?.label}»</span>
              <span aria-hidden="true" class="text-xs font-bold text-sky-800">{showHelp ? 'Nascondi ▲' : 'Mostra ▼'}</span>
            </button>
            {showHelp && TOOL_HELP[tool] && (
              <div class="pb-1.5">
                <ol class="list-decimal pl-5 flex flex-col gap-1 text-[13px] leading-snug text-stone-800">
                  {TOOL_HELP[tool].steps.map(t => <li>{t}</li>)}
                </ol>
                {TOOL_HELP[tool].tip && <p class="mt-1.5 text-xs text-stone-600"><strong class="text-stone-700">Consiglio:</strong> {TOOL_HELP[tool].tip}</p>}
              </div>
            )}
          </section>

          {/* Verifica: la linea della via passa per l'attacco e per tutte le soste? */}
          {part.route.length >= 2 && anchors.length > 0 && (
            loose.length === 0 ? (
              <p data-glue-check="ok" class="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900">
                ✓ <strong>Linea agganciata</strong>: passa esattamente per {anchors.length === 1 ? 'la sosta' : "l'attacco e per tutte le soste"}. Se sposti una sosta, la linea la segue.
              </p>
            ) : (
              <div data-glue-check="todo" class="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-950 flex flex-wrap items-center gap-2">
                <span class="flex-1 min-w-[200px]">⚠ <strong>Non agganciate alla linea della via:</strong> {loose.map(o => stationLabel(o.s, part, calataStart)).join(', ')}. La linea non passa esattamente dal pallino e i tiri possono finire nel punto sbagliato.</span>
                <Button onClick={glueAll}>Aggancia la linea alle soste</Button>
              </div>
            )
          )}

          {(tool === 'station' || tool === 'select') && part.route.length >= 2 && (
            <label class="inline-flex items-center gap-2.5 text-sm text-stone-700 min-h-[40px]">
              <input type="checkbox" checked={snap} onChange={() => setSnap(!snap)} class="w-5 h-5 accent-orange-700" />
              Aggancia automaticamente soste e attacco alla linea della via
            </label>
          )}

          {/* Legenda */}
          <div class="rounded-2xl bg-stone-900 text-stone-200 p-3">
            <div class="text-[11px] font-bold uppercase tracking-wide text-orange-300 mb-1.5">Legenda (automatica: solo ciò che è sullo schizzo)</div>
            {legend.length
              ? <ul class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">{legend.map(it => <li class="inline-flex items-center gap-1.5"><span class="inline-flex" dangerouslySetInnerHTML={{ __html: it.svg }} />{it.label}</li>)}</ul>
              : <p class="text-xs text-stone-400">Disegna la via e le soste: la legenda si compila da sola.</p>}
          </div>
        </div>

        <aside class="flex-[1_1_340px] max-w-md w-full flex flex-col gap-4">
          {/* Aspetto dello schizzo */}
          <section class="bg-white border border-stone-200 rounded-2xl p-4 flex flex-col gap-3">
            <h2 class="text-base font-extrabold">Aspetto dello schizzo</h2>
            <p class="-mt-2 text-xs text-stone-600">Vale per tutto lo schizzo, in tutte le parti. Si vede subito nel disegno qui accanto.</p>
            <h3 class="text-xs font-bold uppercase tracking-wide text-stone-500 -mb-1.5">Linea: spessore, tratto e colore</h3>
            <div role="group" aria-label="Spessore della linea" class="flex gap-1.5">
              {[1, 2, 3, 4, 5].map(n => (
                <button type="button" aria-pressed={style.width === n} aria-label={`Spessore ${n}`} onClick={() => setStyle({ width: n })}
                  class={`flex-1 h-11 rounded-xl border flex items-center justify-center ${style.width === n ? 'border-stone-900 bg-stone-100' : 'border-stone-200 bg-white'}`}>
                  <span class="w-7 rounded-full bg-stone-800" style={`height:${WIDTH_PX[n - 1]}px`} />
                </button>
              ))}
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Tipo di linea" class="flex rounded-xl border border-stone-300 overflow-hidden">
                <button type="button" aria-pressed={style.dashed} onClick={() => setStyle({ dashed: true })} class={`px-3 min-h-[40px] text-sm font-bold ${style.dashed ? 'bg-stone-900 text-white' : 'bg-white text-stone-700'}`}>┅ Tratteggio</button>
                <button type="button" aria-pressed={!style.dashed} onClick={() => setStyle({ dashed: false })} class={`px-3 min-h-[40px] text-sm font-bold ${!style.dashed ? 'bg-stone-900 text-white' : 'bg-white text-stone-700'}`}>━ Continuo</button>
              </div>
              <div role="group" aria-label="Colore della linea" class="flex gap-1.5">
                {LINE_COLORS.map(([name, hex]) => (
                  <button type="button" aria-label={name} aria-pressed={style.color === hex && !style.byGrade} onClick={() => setStyle({ color: hex, byGrade: false })}
                    class={`w-9 h-9 rounded-full border-[3px] shadow-sm ${style.color === hex && !style.byGrade ? 'border-stone-900' : 'border-white ring-1 ring-stone-300'} ${style.byGrade ? 'opacity-40' : ''}`} style={`background:${hex}`} />
                ))}
              </div>
            </div>
            <h3 class="text-xs font-bold uppercase tracking-wide text-stone-500 -mb-1.5">Dimensione del testo</h3>
            <div role="group" aria-label="Dimensione del testo" class="grid grid-cols-7 gap-1">
              {SIZES.map(n => (
                <button type="button" aria-pressed={sizeValue(style.textSize) === n} aria-label={`Testo ${SIZE_NAMES[n]}`} title={`Testo ${SIZE_NAMES[n]}`} onClick={() => setStyle({ textSize: n })}
                  class={`h-11 rounded-xl border flex items-center justify-center font-extrabold text-stone-800 leading-none ${sizeValue(style.textSize) === n ? 'border-stone-900 bg-stone-100' : n < 1 ? 'border-orange-300 border-dashed bg-orange-50/40' : 'border-stone-200 bg-white'}`} style={`font-size:${TEXT_PX[n]}px`}>
                  S1
                </button>
              ))}
            </div>
            <h3 class="text-xs font-bold uppercase tracking-wide text-stone-500 -mb-1.5">Pallini delle soste</h3>
            <div role="group" aria-label="Dimensione dei pallini delle soste" class="grid grid-cols-7 gap-1">
              {SIZES.map(n => (
                <button type="button" aria-pressed={sizeValue(style.dotSize) === n} aria-label={`Pallini ${SIZE_NAMES[n]}`} title={`Pallini ${SIZE_NAMES[n]}`} onClick={() => setStyle({ dotSize: n })}
                  class={`h-11 rounded-xl border flex items-center justify-center ${sizeValue(style.dotSize) === n ? 'border-stone-900 bg-stone-100' : n < 1 ? 'border-orange-300 border-dashed bg-orange-50/40' : 'border-stone-200 bg-white'}`}>
                  <span class="rounded-full bg-stone-900 border-orange-400" style={`width:${DOT_PX[n]}px;height:${DOT_PX[n]}px;border-width:${Math.max(1.5, Math.round(DOT_PX[n] / 6))}px`} />
                </button>
              ))}
            </div>
            <h3 class="text-xs font-bold uppercase tracking-wide text-stone-500 -mb-1.5">Simboli</h3>
            <div role="group" aria-label="Dimensione dei simboli" class="grid grid-cols-7 gap-1">
              {SIZES.map(n => (
                <button type="button" aria-pressed={sizeValue(style.markSize) === n} aria-label={`Simboli ${SIZE_NAMES[n]}`} title={`Simboli ${SIZE_NAMES[n]}`} onClick={() => setStyle({ markSize: n })}
                  class={`h-11 rounded-xl border flex items-center justify-center ${sizeValue(style.markSize) === n ? 'border-stone-900 bg-stone-100' : n < 1 ? 'border-orange-300 border-dashed bg-orange-50/40' : 'border-stone-200 bg-white'}`}>
                  <svg viewBox="-9 -9 18 18" width="26" height="26" aria-hidden="true" dangerouslySetInnerHTML={{ __html: markSvg('clessidra', 0, 0, MARK_PREVIEW[n] * 1.25) }} />
                </button>
              ))}
            </div>
            <button type="button" role="switch" aria-checked={style.byGrade} onClick={() => setStyle({ byGrade: !style.byGrade })} class="flex items-center justify-between gap-3 text-left text-sm font-bold text-stone-800">
              <span>Colora ogni tiro per difficoltà<span class="block text-xs font-normal text-stone-500">verde fino al 5c · giallo 6a–6c · blu 7a–7c · rosso dall'8a</span></span>
              <span class={sw(style.byGrade)} aria-hidden="true"><span class={knob(style.byGrade)} /></span>
            </button>
            <button type="button" role="switch" aria-checked={style.labels} onClick={() => setStyle({ labels: !style.labels })} class="flex items-center justify-between gap-3 text-left text-sm font-bold text-stone-800">
              <span>Scrivi tiro, grado e lunghezza sullo schizzo<span class="block text-xs font-normal text-stone-500">es. «L2 · IV+ · 30 m» accanto a ogni tiro</span></span>
              <span class={sw(style.labels)} aria-hidden="true"><span class={knob(style.labels)} /></span>
            </button>
          </section>

          {/* Dati calcolati */}
          <section class="bg-white border border-stone-200 rounded-2xl p-4">
            <h2 class="text-base font-extrabold mb-2">Dati calcolati dallo schizzo</h2>
            <dl class="grid grid-cols-3 gap-2 text-center">
              <div class="rounded-xl bg-stone-50 border border-stone-200 py-2"><dt class="text-[11px] font-bold uppercase text-stone-500">Tiri</dt><dd class="text-lg font-extrabold">{pitches.length}</dd></div>
              <div class="rounded-xl bg-stone-50 border border-stone-200 py-2"><dt class="text-[11px] font-bold uppercase text-stone-500">Sviluppo</dt><dd class="text-lg font-extrabold">{total.total ? `${total.total} m` : '—'}</dd></div>
              <div class="rounded-xl bg-stone-50 border border-stone-200 py-2"><dt class="text-[11px] font-bold uppercase text-stone-500">Fix segnati</dt><dd class="text-lg font-extrabold">{fixCount}</dd></div>
            </dl>
            {total.missing > 0 && <p class="mt-2 text-xs text-stone-500">{total.missing === 1 ? 'Un tiro non ha' : `${total.missing} tiri non hanno`} la lunghezza: lo sviluppo è parziale.</p>}
            {total.missing === 0 && total.total > 0 && declared !== total.total && (
              <div class="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2">
                <span>La scheda dice <strong>{sk.length || 'niente'}</strong>, la somma dei tiri fa <strong>{total.total} m</strong>.</span>
                <Button onClick={() => commit({ ...sk, length: `${total.total} m` }, `Sviluppo della scheda: ${total.total} m`)}>Usa {total.total} m</Button>
              </div>
            )}
          </section>

          {/* Tiri e soste */}
          <section class="bg-white border border-stone-200 rounded-2xl p-4">
            <div class="flex items-baseline justify-between gap-2 mb-1">
              <h2 class="text-base font-extrabold">Tiri e soste</h2>
              <span class="text-xs text-stone-500">gli stessi della relazione</span>
            </div>
            <p class="text-[13px] text-stone-600 mb-3">Ogni sosta chiude un tiro: nella guida, toccandola si apre quel tiro.</p>
            <div class="flex flex-col gap-2">
              {attacchi.map(({ s, k, j }) => (
                <div class="rounded-xl border border-stone-200 p-2.5 flex items-center gap-2">
                  <span class="w-5 h-5 rounded-full bg-green-700 border-2 border-white ring-1 ring-stone-300 shrink-0" aria-hidden="true" />
                  <button type="button" onClick={() => goTo(k, j)} class="flex-1 text-left text-sm font-bold">Attacco{many && <span class="font-normal text-stone-500"> · {partName(k)}</span>}</button>
                </div>
              ))}
              {pitches.map((p, i) => {
                const soste = sosteOf(sk.parts, i);
                const open = openPitch === i;
                return (
                  <div data-pitch-card={i} class={`rounded-xl border ${open ? 'border-orange-300 bg-orange-50/40' : 'border-stone-200'}`}>
                    <div class="flex items-center gap-2 p-2.5">
                      <span class="w-5 h-5 rounded-full border-[3px] border-orange-400 bg-stone-900 shrink-0" aria-hidden="true" style={style.byGrade ? `border-color:${pitchColor(p.grade)}` : ''} />
                      <button type="button" aria-expanded={open} onClick={() => { setOpenPitch(open ? null : i); if (soste[0] && !open) goTo(soste[0].k, soste[0].j); }} class="flex-1 min-w-0 text-left">
                        <span class="text-sm font-extrabold">{p.num || `L${i + 1}`}</span>
                        <span class="text-sm text-stone-600"> · {p.grade || 'grado?'} · {p.length || 'lunghezza?'}</span>
                        <span class="block text-xs text-stone-500 truncate">{soste.length ? `Sosta ${stationLabel(soste[0].s, sk.parts[soste[0].k])}${many ? ` · ${soste.map(o => partName(o.k)).join(', ')}` : ''}` : 'Nessuna sosta sullo schizzo'}</span>
                      </button>
                      <span class="text-stone-400 text-xs" aria-hidden="true">{open ? '▲' : '▼'}</span>
                    </div>
                    {open && (
                      <div class="px-2.5 pb-2.5 grid grid-cols-3 gap-2">
                        <label class="text-xs font-bold text-stone-600">Tiro<input type="text" {...field(p.num, v => patchPitch(i, { num: v }))} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-normal" /></label>
                        <label class="text-xs font-bold text-stone-600">Grado<input type="text" {...field(p.grade, v => patchPitch(i, { grade: v }))} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-mono font-normal" /></label>
                        <label class="text-xs font-bold text-stone-600">Lunghezza<input type="text" {...field(p.length, v => patchPitch(i, { length: v }))} placeholder="30 m" class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-normal" /></label>
                        <label class="col-span-3 text-xs font-bold text-stone-600">Protezioni<input type="text" {...field(p.bolts, v => patchPitch(i, { bolts: v }))} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-normal" /></label>
                        <label class="col-span-3 text-xs font-bold text-stone-600">Descrizione<textarea rows={3} {...field(p.desc, v => patchPitch(i, { desc: v }))} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 text-sm font-normal" /></label>
                        {soste.map(({ s, k, j }) => (
                          <div class="col-span-3 flex flex-wrap items-center gap-2 rounded-lg bg-white border border-stone-200 p-2">
                            <label class="text-xs font-bold text-stone-600 flex-1 min-w-[140px]">Nome della sosta{many && ` (${partName(k)})`}
                              <input type="text" {...field(s.label, v => patchStation(k, j, { label: v }))} placeholder={`S${i + 1}`} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-normal" />
                            </label>
                            <Button onClick={() => convertStation(k, j, 'calata')}>⬇ Trasforma in calata</Button>
                          </div>
                        ))}
                        <div class="col-span-3 flex justify-end">
                          <Button variant="danger" onClick={() => removePitch(i)}><Icon d={icons.trash} size={15} />Elimina tiro</Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <Button variant="soft" onClick={() => { commit({ ...sk, pitches: pitches.concat([newPitch(pitches.length)]) }, `Tiro L${pitches.length + 1} aggiunto alla relazione`); setOpenPitch(pitches.length); }}><Icon d={icons.plus} size={16} />Aggiungi tiro</Button>

              {unlinked.length > 0 && (
                <div class="mt-2">
                  <h3 class="text-sm font-extrabold mb-1.5">Soste senza tiro</h3>
                  {unlinked.map(({ s, k, j }) => (
                    <div class="rounded-xl border border-amber-200 bg-amber-50 p-2.5 mb-1.5 flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => goTo(k, j)} class="text-sm font-bold">{stationLabel(s, sk.parts[k])}{many && ` · ${partName(k)}`}</button>
                      <label class="text-xs font-bold text-stone-700 flex-1 min-w-[150px]"><span class="sr-only">Collega al tiro</span>
                        <select value="" onChange={e => linkStation(k, j, e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} class="w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm bg-white">
                          <option value="">Collega al tiro…</option>
                          {pitches.map((p, i) => <option value={i}>Fine di {p.num || `L${i + 1}`}</option>)}
                        </select>
                      </label>
                      <Button onClick={() => convertStation(k, j, 'calata')}>⬇ Calata</Button>
                    </div>
                  ))}
                </div>
              )}

              <div class="mt-2">
                <h3 class="text-sm font-extrabold mb-1.5">Calate in corda doppia</h3>
                {allCalate.length === 0 && <p class="text-xs text-stone-500">Nessuna calata: usa lo strumento «⬇ Calata» e tocca lo schizzo.</p>}
                {allCalate.map(({ s, k, j }) => (
                  <div data-calata-card class="rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 mb-1.5 grid grid-cols-2 gap-2">
                    <div class="col-span-2 flex items-center gap-2">
                      <span class="w-5 h-5 rounded-full bg-blue-900 border-2 border-blue-400 text-white text-[10px] font-extrabold flex items-center justify-center shrink-0" aria-hidden="true">↓</span>
                      <button type="button" onClick={() => goTo(k, j)} class="flex-1 text-left text-sm font-extrabold">{stationLabel(s, sk.parts[k], calataStartOf(sk.parts, k))}{many && <span class="font-normal text-stone-500"> · {partName(k)}</span>}</button>
                      <Button onClick={() => convertStation(k, j, 'sosta')}>● Sosta</Button>
                    </div>
                    <label class="text-xs font-bold text-stone-600">Corda doppia<input type="text" {...field(s.rappel, v => patchStation(k, j, { rappel: v }))} placeholder="es. 30 m" class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-normal bg-white" /></label>
                    <label class="text-xs font-bold text-stone-600">Ancoraggio<input type="text" {...field(s.anchor, v => patchStation(k, j, { anchor: v }))} placeholder="es. 2 fix con anello" class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] text-sm font-normal bg-white" /></label>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </aside>
      </div>

      <MobileSaveBar onSave={doSave} busy={busy ? 'Salvataggio…' : ''} />

      {wallDialog && part.photo && (
        <WallDialog gh={gh} part={part} pitches={pitches} style={style} calataStart={calataStart} aspect={aspect} onUse={useWall} onClose={() => setWallDialog(false)} />
      )}
      {library && (
        <PhotoLibraryDialog gh={gh} photos={store.photos} onClose={() => setLibrary(null)} onPick={pickPhoto} />
      )}
    </div>
  );
}
