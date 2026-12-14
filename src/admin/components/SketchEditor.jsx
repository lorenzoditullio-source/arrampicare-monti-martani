// Editor dello schizzo di una via: parti (vie lunghe), linee (via, variante, discesa, via di
// fuga), soste collegate ai tiri della relazione, calate in corda doppia, simboli, passi
// chiave, foto di sfondo da spostare e ingrandire, aspetto della linea.
// Il disegno è lo stesso SVG della guida (src/lib/sketch-render.js): quello che si vede qui
// è esattamente quello che compare nella scheda.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, DraftBanner, ErrorList, HiddenBadge, Icon, icons, LinkButton, MobileSaveBar } from './ui.jsx';
import { useAutosave, pendingDraft, clearDraft } from '../lib/drafts.js';
import { PhotoLibraryDialog, PhotoThumb } from './PhotoPicker.jsx';
import { WallDialog } from './WallDialog.jsx';
import { buildRouteData, routePhotoNames } from './RouteEditor.jsx';
import { validateRoute } from '../lib/validate.js';
import { photoName, photoSrc, stringifyYaml } from '../lib/content.js';
import { photoChangesFor } from '../lib/photos.js';
import {
  SKETCH_H, SKETCH_W, LINE_KINDS, LINE_COLORS, MARK_TYPES, clampFrame, photoFrame, minPhotoZoom, reframePart, nearestOnLine,
  simplify, smoothPath, sketchParts, sketchStyleOf, sketchPhotoStyle, stationLabel, calataStartOf, variantStartOf, isNamedVariant, normalizePart, dotScale, sizeValue,
  markScale, markCount, lineWidth, curveMidpoints, nearestSegment, glueRoute, isGlued, vertexAt,
  wallShown, wallDrawn, wallMode, wallStart, partInView, parsePts, ptsString, pitchSegments, WALL_ZONE_NAMES, WALL_STYLES,
} from '../../lib/sketch.js';
import { renderSketchSvg, legendItems, markSvg, lineSvg, pitchColor, layoutSketchLabels } from '../../lib/sketch-render.js';
import { meters, pitchesTotal, remapStations } from '../lib/sketch-data.js';
import { storeKey } from '../../lib/store.js';

const clone = v => JSON.parse(JSON.stringify(v ?? null));
const r1 = n => Math.round(n * 10) / 10;
const pct = (v, max) => `${(v / max) * 100}%`;
const emptyPart = () => normalizePart({});
const newPitch = n => ({ num: `L${n + 1}`, grade: '', length: '', bolts: '', desc: '' });

// Strumenti della via e della parete, con la lettera da tastiera
const TOOLS = [
  { key: 'select', label: 'Seleziona', glyph: '☝', kbd: 'S' },
  { key: 'draw', label: 'Linee', glyph: '✏', kbd: 'L' },
  { key: 'station', label: 'Sosta + tiro', glyph: '●', kbd: 'T' },
  { key: 'rappel', label: 'Calata', glyph: '⬇', kbd: 'C' },
  { key: 'mark', label: 'Simboli', glyph: '◎', kbd: 'M' },
  { key: 'crux', label: 'Passo chiave', glyph: '⚡', kbd: 'P' },
  { key: 'frame', label: 'Sposta foto', glyph: '✋', kbd: 'F' },
];
const WALL_TOOLS = [
  { key: 'wselect', label: 'Seleziona', glyph: '☝', kbd: 'S' },
  { key: 'zone', label: 'Zona', glyph: '⬭', kbd: 'Z' },
  { key: 'wline', label: 'Linea', glyph: '〰', kbd: 'L' },
  { key: 'tree', label: 'Albero', glyph: '♣', kbd: 'A' },
  { key: 'scree', label: 'Ghiaione', glyph: '∴', kbd: 'H' },
  { key: 'wtext', label: 'Scritta', glyph: 'T', kbd: 'T' },
  { key: 'erase', label: 'Gomma', glyph: '⌫', kbd: 'G' },
];
const ALL_TOOLS = [...TOOLS, ...WALL_TOOLS];
const POINT_TARGETS = new Set(['station', 'mark', 'crux', 'vertex', 'zvertex', 'wvertex', 'wlabel']);
const WIDTH_PX = [2, 3, 5, 7, 10];
// Misure di testo, pallini e simboli: da -1 (minima) a 5, 3 = normale
const SIZES = [-1, 0, 1, 2, 3, 4, 5];
const TEXT_PX = { '-1': 8, 0: 9.5, 1: 11, 2: 13, 3: 15, 4: 18, 5: 22 };
const DOT_PX = { '-1': 5, 0: 6.5, 1: 8, 2: 11, 3: 14, 4: 18, 5: 22 };
const SIZE_NAMES = { '-1': 'minimo', 0: 'piccolissimo', 1: 'molto piccolo', 2: 'piccolo', 3: 'normale', 4: 'grande', 5: 'molto grande' };
const MARK_PREVIEW = { '-1': 0.3, 0: 0.4, 1: 0.55, 2: 0.75, 3: 1, 4: 1.25, 5: 1.55 };
// «Come si usa»: i passi di ogni strumento (si aprono con «?» sullo schizzo)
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
      'Scegli il tipo di linea: Via, Variante, Discesa, Via di fuga, Itinerario nascosto o Via ferrata; oppure una forma della parete (canale, camino, diedro, colatoio, colata nera, cengia, placca).',
      'Trascina il dito (o il mouse) lungo la parete, dal basso verso l\'alto: la linea si ammorbidisce da sola. Le forme della parete si disegnano per tutta la loro lunghezza; per la placca basta un tratto da un angolo all\'altro.',
      'Se la via c\'è già, l\'editor chiede se continuarla, tenere la nuova come variante o sostituirla; le altre linee invece si aggiungono.',
      'Una variante si può descrivere: selezionala e scrivi nome, grado, lunghezza, sosta di partenza e descrizione. Con il nome prende il bollino V1, V2… e compare nell\'elenco «Varianti» della scheda.',
    ],
    tip: 'Per correggere non serve ridisegnare: passa a «Seleziona» e sposta i punti della linea.',
  },
  station: {
    steps: [
      'Scegli «Sosta + tiro», oppure «Attacco» per il punto di partenza.',
      'Tocca dove finisce il tiro: nasce la sosta, collegata al tiro della relazione con lo stesso numero (se il tiro non c\'è ancora, viene creato).',
      'Vicino alla linea la sosta si aggancia: la linea passa esattamente dal pallino e lo segue quando lo sposti.',
    ],
    tip: 'Grado, lunghezza e protezioni del tiro si scrivono nella scheda «Tiri» a destra, oppure al volo nel riquadro della sosta selezionata.',
  },
  rappel: {
    steps: [
      'Tocca il punto della sosta di calata, anche fuori dalla linea di salita.',
      'Nella scheda «Calate» a destra scrivi la lunghezza della doppia e com\'è attrezzata la sosta.',
    ],
    tip: 'Le calate si numerano da sole (D1, D2…) e compaiono nella legenda e nella discesa della scheda.',
  },
  mark: {
    steps: [
      'Scegli il simbolo: spit, chiodo, clessidra (CL), tetto, strapiombo, albero…',
      'Per il chiodo normale puoi scrivere quanti sono: sullo schizzo compare «P8».',
      'Tocca lo schizzo dove vuoi metterlo: puoi metterne quanti vuoi.',
      'Per spostarlo, cambiarlo o eliminarlo passa a «Seleziona».',
    ],
    tip: 'La grandezza di tutti i simboli si cambia nella scheda «Aspetto» → «Simboli».',
  },
  crux: {
    steps: [
      'Scrivi il grado del passo (facoltativo) oppure sceglilo tra i pulsanti.',
      'Tocca il punto del passo chiave: compare il riquadro giallo con la chiave.',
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
  wselect: {
    steps: [
      'Tocca una zona, una linea o una scritta della parete per selezionarla.',
      'Zona selezionata: scegline il tipo qui a destra (roccia, ombra, vegetazione, ghiaione); trascina i quadratini per correggere il contorno, un cerchietto per aggiungere un punto.',
      'Canc toglie il punto selezionato; «Elimina» toglie tutta la zona, la linea o la scritta.',
    ],
    tip: 'Con lo zoom (rotellina o + e −) i contorni piccoli si correggono meglio.',
  },
  zone: {
    steps: [
      'Scegli il tipo di zona qui sopra.',
      'Disegna il contorno trascinando: quando lasci, la zona si chiude da sola.',
    ],
    tip: 'Per correggerla passa a «Seleziona» e sposta i quadratini del contorno.',
  },
  wline: {
    steps: [
      'Trascina per disegnare uno spigolo, una fessura o il bordo di un tetto: una linea nera sottile.',
    ],
    tip: 'Le linee della parete sono diverse dalle linee della via: non hanno tiri né soste.',
  },
  tree: {
    steps: ['Tocca dove c\'è un albero o un cespuglio: compare un ciuffo verde.'],
    tip: 'Per toglierlo: «Seleziona», tocca il ciuffo e premi «Elimina», oppure la Gomma.',
  },
  scree: {
    steps: ['Disegna il contorno del ghiaione trascinando: si riempie di puntini.'],
    tip: 'Si corregge come le altre zone, con «Seleziona».',
  },
  wtext: {
    steps: [
      'Scrivi il testo qui sopra (per esempio «LA ROCCA»).',
      'Tocca lo schizzo dove metterlo. Per spostarlo: «Seleziona» e trascinalo.',
    ],
    tip: 'Le scritte servono per i nomi di torri, cenge e punti di riferimento.',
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
const HELP_KEY = storeKey('sketch_help');
// Nome delle modifiche fatte trascinando (per l'elenco delle ultime modifiche)
const MOVED = { station: 'Sosta spostata', mark: 'Simbolo spostato', crux: 'Passo chiave spostato', vertex: 'Punto della linea spostato', label: 'Etichetta spostata', zvertex: 'Contorno della zona corretto', wvertex: 'Linea della parete corretta', wlabel: 'Scritta spostata' };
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
/** Etichetta di una sosta (kind 'station', i = sosta), scritta di un tiro (kind 'seg', i = tiro) o bollino
 *  di una variante (kind 'variant', i = linea): v = null (automatica), { pos } o { at } */
function withLabel(p, t, v) {
  if (t.kind === 'variant') {
    return { ...p, lines: p.lines.map((l, i) => {
      if (i !== t.i) return l;
      const n = { ...l };
      delete n.badgePos; delete n.badgeAt;
      if (v?.at) n.badgeAt = v.at; else if (v?.pos) n.badgePos = v.pos;
      return n;
    }) };
  }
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
const THIN = { variante: '1.5 3', discesa: '5 4', fuga: '3 3' };
const kindSwatch = (k, style) => (k === 'via' ? swatch(style.color, style.dashed ? '5 3' : '')
  : THIN[k] ? swatch(LINE_KINDS[k].color, THIN[k], 2.6)
    : `<svg viewBox="0 0 30 16" width="30" height="16" aria-hidden="true"><rect width="30" height="16" rx="3" fill="#78716c"/>${lineSvg(k, k === 'placca' ? [[6, 3.5], [24, 12.5]] : [[3, 8], [27, 8]], { W: 2, M: 0.9, routeColor: style.color })}</svg>`);

/** Soste "sosta" collegate a ogni tiro, in tutte le parti */
function sosteOf(parts, i) {
  const out = [];
  parts.forEach((p, k) => p.stations.forEach((s, j) => { if (s.kind === 'sosta' && s.pitchIndex === i) out.push({ k, j, s }); }));
  return out;
}

export function SketchEditor({ gh, store, save, setDirty, id }) {
  const entry = store.vie.find(r => r.id === id);
  const d0 = entry ? entry.data : {};
  // Scheda nascosta: salvare lo schizzo non la mette nella guida
  const hidden = d0.hidden === true;
  const saveLabel = hidden ? 'Salva · resta nascosta' : 'Salva e pubblica';
  const [sk, setSk] = useState(() => {
    const parts = sketchParts(d0);
    return { parts: parts.length ? parts : [emptyPart()], style: sketchStyleOf(d0), pitches: clone(d0.pitches || []), length: d0.length || '' };
  });
  const [pi, setPi] = useState(0);
  const [tool, setTool] = useState(() => (sketchParts(d0).length ? 'select' : 'draw'));
  const [lineKind, setLineKind] = useState('via');
  const [stationKind, setStationKind] = useState('sosta');
  const [markType, setMarkType] = useState('fix');
  const [markN, setMarkN] = useState('');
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
  // Cronologia: { state, label } prima di ogni modifica; redo: le modifiche annullate
  const [history, setHistory] = useState([]);
  const [redo, setRedo] = useState([]);
  const [histOpen, setHistOpen] = useState(false);
  // Finestra di conferma: { title, text, actions: [{ label, tone, run }] }
  const [ask, setAsk] = useState(null);
  // Modalità della barra: disegno della via o della parete; scheda del pannello a destra
  const [mode, setMode] = useState('via');
  const [tab, setTab] = useState('tiri');
  // Vista dello schizzo: zoom 1–4 e spostamento (frazioni della cornice, da 1 - z a 0)
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const [loupe, setLoupe] = useState(null);
  const [zoneKind, setZoneKind] = useState('mid');
  const [wallText, setWallText] = useState('');
  const [vh, setVh] = useState(() => (typeof window === 'undefined' ? 900 : window.innerHeight));
  const [wide, setWide] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 1024));
  const outer = useRef(null);
  const spaceDown = useRef(false);
  const touches = useRef(new Map());
  const [status, setStatus] = useState('');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  // Proporzioni vere delle foto (larghezza / altezza), lette quando l'immagine si carica
  const [aspects, setAspects] = useState({});
  // Disegno della parete: finestra di creazione, foto sotto (solo nell'editor) e trasparenza
  const [wallDialog, setWallDialog] = useState(false);
  const [photoUnder, setPhotoUnder] = useState(false);
  const [wallAlpha, setWallAlpha] = useState(0.7);
  // Vista nell'editor (foto o disegno della parete), parte per parte: non cambia cosa si vede nella guida
  const [peeks, setPeeks] = useState({});
  // Riquadro «Come si usa» aperto o chiuso (ricordato sul dispositivo)
  const [showHelp, setShowHelp] = useState(() => { try { return localStorage.getItem(HELP_KEY) === '1'; } catch { return false; } });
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
    const up = e => { if (e.key === ' ') spaceDown.current = false; };
    const resize = () => { setVh(window.innerHeight); setWide(window.innerWidth >= 1024); };
    document.addEventListener('keydown', h);
    document.addEventListener('keyup', up);
    window.addEventListener('resize', resize);
    return () => { document.removeEventListener('keydown', h); document.removeEventListener('keyup', up); window.removeEventListener('resize', resize); };
  }, []);

  if (!entry || entry.data.type !== 'multipitch') {
    return <div><p class="mb-4">Lo schizzo è disponibile solo per le vie multipitch.</p><LinkButton href="#/vie">Torna all'elenco</LinkButton></div>;
  }

  const part = sk.parts[pi] || sk.parts[0];
  // Cosa mostra l'editor: la vista scelta qui (Foto / Disegno), altrimenti quella con cui si apre la guida
  const guideView = wallMode(part);
  const edView = wallDrawn(part) ? (peeks[pi] || (wallShown(part) ? 'disegno' : 'foto')) : null;
  const viewPart = edView ? partInView(part, edView) : part;
  const showWall = edView === 'disegno';
  const wallLocked = edView === 'foto';
  const pitches = sk.pitches;
  const style = sk.style;
  const many = sk.parts.length > 1;
  const partName = k => sk.parts[k].label || `Parte ${k + 1}`;

  // --- Stato e cronologia ------------------------------------------------------------
  /** Ricorda lo stato di prima di una modifica (per Annulla) e svuota Ripeti */
  function remember(state, label) {
    setHistory(h => h.concat([{ state, label: label || 'Modifica' }]).slice(-60));
    setRedo([]);
    setDirty(true);
  }
  function commit(next, message) {
    remember(sk, message);
    setSk(next);
    if (message) setStatus(message);
  }
  // Etichette: quella di una sosta (kind 'station') o la scritta di un tiro (kind 'seg')
  function labelOf(t) { return labelBoxes.find(l => l.type === t.kind && l.index === t.i); }
  function setLabel(t, v, message) { commit(withPart(sk, pi, withLabel(part, t, v)), message); }
  /** Annulla n modifiche (o le ripete, con forward): si passa da una pila all'altra */
  function travel(n, forward = false) {
    let from = (forward ? redo : history).slice(), to = (forward ? history : redo).slice(), cur = sk;
    const done = [];
    for (let k = 0; k < n && from.length; k++) {
      const e = from.pop();
      to.push({ state: cur, label: e.label });
      cur = e.state;
      done.push(e.label);
    }
    if (!done.length) return;
    if (forward) { setRedo(from); setHistory(to.slice(-60)); } else { setHistory(from); setRedo(to); }
    setSk(cur);
    setSel(null);
    setConfirmDel(null);
    setHistOpen(false);
    if (pi >= cur.parts.length) setPi(cur.parts.length - 1);
    setDirty(true);
    setStatus(done.length > 1 ? `${forward ? 'Ripetute' : 'Annullate'} ${done.length} modifiche` : `${forward ? 'Ripetuto' : 'Annullato'}: ${done[0].replace(/:.*$/, '').toLowerCase()}`);
  }
  const undo = () => travel(1);
  const redoOne = () => travel(1, true);
  const withPart = (s, k, p) => ({ ...s, parts: s.parts.map((x, i) => (i === k ? p : x)) });
  const setStyle = patch => commit({ ...sk, style: { ...style, ...patch } }, 'Aspetto dello schizzo cambiato');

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
    if (s.t === 'zvertex') return parsePts(p.wall?.zones[s.zone]?.pts)[s.i];
    if (s.t === 'wvertex') return parsePts(p.wall?.lines[s.line])[s.i];
    if (s.t === 'wlabel') { const l = p.wall?.labels?.[s.i]; return l && [l.x, l.y]; }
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
    if (p.wall && (s.t === 'zvertex' || s.t === 'wvertex' || s.t === 'wlabel')) {
      const w = p.wall;
      const mvs = str => ptsString(parsePts(str).map((q, i) => (i === s.i ? [xy.x, xy.y] : q)));
      if (s.t === 'wlabel') return { ...p, wall: { ...w, labels: (w.labels || []).map((l, i) => (i === s.i ? { ...l, ...xy } : l)) } };
      if (s.t === 'zvertex') return { ...p, wall: { ...w, zones: w.zones.map((z, k) => (k === s.zone ? { ...z, pts: mvs(z.pts) } : z)) } };
      return { ...p, wall: { ...w, lines: w.lines.map((l, k) => (k === s.line ? mvs(l) : l)) } };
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
    setTab('tiri');
  }
  function addRappel([x, y]) {
    const stations = part.stations.concat([{ x, y, label: '', kind: 'calata', rappel: '', anchor: '' }]);
    const n = calataStartOf(sk.parts, pi) + stations.filter(s => s.kind === 'calata').length;
    commit(withPart(sk, pi, { ...part, stations }), `Aggiunta la calata D${n}: scrivi la lunghezza della doppia qui a destra`);
    setSel({ t: 'station', i: stations.length - 1 });
    setTab('calate');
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
    if (s.t === 'label') { setLabel(s, null, s.kind === 'variant' ? 'Bollino di nuovo automatico' : 'Etichetta di nuovo automatica'); return; }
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
    if (['zone', 'zvertex', 'wline', 'wvertex', 'wlabel'].includes(s.t)) {
      const w = wallOf(part);
      let nw = w, after = null;
      if (s.t === 'zone') { nw = { ...w, zones: w.zones.filter((_, i) => i !== s.i) }; message = `Zona tolta: ${WALL_ZONE_NAMES[w.zones[s.i]?.kind]?.toLowerCase() || ''}`; }
      else if (s.t === 'wline') { nw = { ...w, lines: w.lines.filter((_, i) => i !== s.i) }; message = 'Linea della parete tolta'; }
      else if (s.t === 'wlabel') { nw = { ...w, labels: w.labels.filter((_, i) => i !== s.i) }; message = 'Scritta tolta'; }
      else if (s.t === 'zvertex') {
        const pts = parsePts(w.zones[s.zone]?.pts).filter((_, i) => i !== s.i);
        if (pts.length < 3) return doDelete({ t: 'zone', i: s.zone });
        nw = { ...w, zones: w.zones.map((z, k) => (k === s.zone ? { ...z, pts: ptsString(pts) } : z)) };
        message = 'Punto del contorno tolto'; after = { t: 'zone', i: s.zone };
      } else {
        const pts = parsePts(w.lines[s.line]).filter((_, i) => i !== s.i);
        if (pts.length < 2) return doDelete({ t: 'wline', i: s.line });
        nw = { ...w, lines: w.lines.map((l, k) => (k === s.line ? ptsString(pts) : l)) };
        message = 'Punto della linea tolto'; after = { t: 'wline', i: s.line };
      }
      commit(withPart(sk, pi, { ...part, wall: nw }), message);
      setSel(after);
      return;
    }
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
    w.timer = setTimeout(() => { remember(w.state, 'Zoom della foto'); wheelStart.current = null; }, 500);
    const f = photoFrame(part.photo);
    const z = Math.min(6, Math.max(minZoom, f.z * Math.exp(-e.deltaY * 0.0015)));
    setSk(withPart(sk, pi, framed(part, { z, ox: (f.ox * z) / f.z, oy: (f.oy * z) / f.z })));
  }

  // Campi di testo: si scrive senza riempire «Annulla», che torna al testo di prima in un colpo
  const field = (value, apply) => ({
    value: value ?? '',
    onFocus: () => { editSnap.current = sk; },
    onInput: e => { setSk(apply(e.currentTarget.value)); setDirty(true); },
    onBlur: () => { const s0 = editSnap.current; editSnap.current = null; if (s0 && s0 !== sk) remember(s0, 'Testo modificato'); },
  });
  const patchPitch = (i, patch) => ({ ...sk, pitches: pitches.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const patchStation = (k, j, patch) => withPart(sk, k, { ...sk.parts[k], stations: sk.parts[k].stations.map((q, i) => (i === j ? { ...q, ...patch } : q)) });

  // --- Gesti sull'area di disegno ------------------------------------------------------------
  const freehand = () => tool === 'draw' || (!wallLocked && (tool === 'zone' || tool === 'wline' || tool === 'scree'));
  function onDown(e) {
    if (e.pointerType === 'touch') touches.current.set(e.pointerId, [e.clientX, e.clientY]);
    // Due dita: zoom e spostamento della vista
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      gesture.current = { pinch: { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], view } };
      setDraft(null);
      return;
    }
    // Barra spaziatrice o tasto centrale: si sposta la vista
    if (spaceDown.current || (e.pointerType === 'mouse' && e.button === 1)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      gesture.current = { pan: { x: view.x, y: view.y, cx: e.clientX, cy: e.clientY } };
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = toSketch(e);
    gesture.current = { start: p, moved: false, state: sk };
    // Con lo zoom, trascinare su un punto vuoto con «Seleziona» sposta la vista
    if ((tool === 'select' || tool === 'wselect') && view.z > 1) gesture.current.panFrom = { x: view.x, y: view.y, cx: e.clientX, cy: e.clientY };
    if (freehand() || (tool === 'frame' && part.photo)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      if (freehand()) setDraft([p]);
    }
  }
  function panTo(pan, e) {
    const r = outer.current.getBoundingClientRect();
    setView(v => clampView({ ...v, x: pan.x + (e.clientX - pan.cx) / r.width, y: pan.y + (e.clientY - pan.cy) / r.height }));
  }
  function onMove(e) {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, [e.clientX, e.clientY]);
    const g = gesture.current;
    if (!g) return;
    if (g.pinch) {
      if (touches.current.size < 2) return;
      const [a, b] = [...touches.current.values()];
      const r = outer.current.getBoundingClientRect();
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const v0 = g.pinch.view;
      const z = Math.min(4, Math.max(1, (v0.z * d) / Math.max(1, g.pinch.d)));
      const cx = (g.pinch.mid[0] - r.left) / r.width, cy = (g.pinch.mid[1] - r.top) / r.height;
      setView(clampView({ z, x: cx - ((cx - v0.x) * z) / v0.z + (mid[0] - g.pinch.mid[0]) / r.width, y: cy - ((cy - v0.y) * z) / v0.z + (mid[1] - g.pinch.mid[1]) / r.height }));
      return;
    }
    if (g.pan) { panTo(g.pan, e); return; }
    const p = toSketch(e, tool !== 'frame');
    if (g.panFrom) {
      if (!g.moved && Math.hypot(e.clientX - g.panFrom.cx, e.clientY - g.panFrom.cy) > 4) { g.moved = true; e.currentTarget.setPointerCapture?.(e.pointerId); }
      if (g.moved) panTo(g.panFrom, e);
      return;
    }
    if (!g.moved && Math.hypot(p[0] - g.start[0], p[1] - g.start[1]) > 2) g.moved = true;
    if (freehand() && draft) {
      const last = draft[draft.length - 1];
      if (Math.hypot(p[0] - last[0], p[1] - last[1]) >= 1.5) setDraft(draft.concat([p]));
    } else if (tool === 'frame' && part.photo && g.moved) {
      const f0 = photoFrame(g.state.parts[pi].photo);
      const dx = ((p[0] - g.start[0]) / SKETCH_W) * 100, dy = ((p[1] - g.start[1]) / SKETCH_H) * 100;
      setSk(withPart(g.state, pi, framed(g.state.parts[pi], { z: f0.z, ox: f0.ox + dx, oy: f0.oy + dy })));
    }
  }
  function onUp(e) {
    touches.current.delete(e.pointerId);
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.pinch || g.pan) return;
    if (g.panFrom && g.moved) return;
    if (freehand()) return finishDraft();
    if (tool === 'frame') {
      if (g.moved) remember(g.state, 'Foto spostata');
      return;
    }
    if (g.moved) return;
    const p = toSketch(e);
    if (mode === 'parete' && wallLocked && tool !== 'wselect') { setStatus('Qui stai vedendo la foto: tocca «Disegno» in «Stai vedendo» per correggere il disegno della parete'); return; }
    if (tool === 'erase') eraseAt(p);
    else if (tool === 'wselect') { setSel(showWall ? wallHit(p) : null); setConfirmDel(null); }
    else if (tool === 'tree') addTree(p);
    else if (tool === 'wtext') addWallText(p);
    else if (tool === 'station') addStation(p);
    else if (tool === 'rappel') addRappel(p);
    else if (tool === 'mark') {
      const n = markType === 'chiodo' ? markCount(markN) : undefined;
      commit(withPart(sk, pi, { ...part, marks: part.marks.concat([{ x: p[0], y: p[1], type: markType, ...(n ? { n } : {}) }]) }), `${MARK_TYPES[markType]} aggiunto`);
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
      // Tocco sulla linea della via: si apre il tiro di quel tratto
      if (line === 'route') {
        let bestPitch = null, bd = 12;
        for (const s of pitchSegments(part, pitches.length).segments) {
          const q = nearestOnLine(s.points, p[0], p[1], 12);
          if (q) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bestPitch = s.pitchIndex; } }
        }
        if (bestPitch !== null) { setOpenPitch(bestPitch); setTab('tiri'); }
      }
    }
  }
  function finishDraft() {
    if (!draft) return;
    let pts = simplify(draft, 1.4).map(q => [r1(q[0]), r1(q[1])]);
    setDraft(null);
    if (tool !== 'draw') return finishWallDraft(pts);
    if (pts.length < 2 || Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 4) return;
    // Via e varianti si leggono dal basso verso l'alto
    if ((lineKind === 'via' || lineKind === 'variante') && pts[0][1] < pts[pts.length - 1][1]) pts = pts.slice().reverse();
    if (lineKind === 'via') {
      const replace = (route, done) => {
        // Con l'aggancio attivo la linea passa esattamente per le soste vicine
        const g = snap ? glueRoute(route, part.stations, 12) : { route, glued: [] };
        commit(withPart(sk, pi, { ...part, route: g.route }), g.glued.length ? `${done} e agganciata a ${g.glued.length} ${g.glued.length === 1 ? 'sosta' : 'soste'}` : done);
        setSel({ t: 'line', line: 'route' });
        setAsk(null);
      };
      if (part.route.length < 2) { replace(pts, 'Linea della via disegnata'); return; }
      // C'è già una linea della via: continuarla, tenerla come variante o sostituirla?
      const old = part.route;
      const ends = [[old.at(-1), pts[0], 'end'], [old.at(-1), pts.at(-1), 'endRev'], [old[0], pts.at(-1), 'start'], [old[0], pts[0], 'startRev']]
        .map(([a, b, how]) => ({ how, d: Math.hypot(a[0] - b[0], a[1] - b[1]) })).sort((a, b) => a.d - b.d);
      const joined = { end: () => old.concat(pts), endRev: () => old.concat(pts.slice().reverse()), start: () => pts.concat(old), startRev: () => pts.slice().reverse().concat(old) }[ends[0].how]();
      setAsk({
        title: 'C\'è già la linea della via',
        text: 'Hai disegnato una nuova linea della via. Cosa ne faccio?',
        actions: [
          { label: 'Continua quella di prima', note: 'la unisce dall\'estremità più vicina', run: () => replace(joined, 'Linea della via allungata') },
          { label: 'Tienila come variante', run: () => { commit(withPart(sk, pi, { ...part, lines: part.lines.concat([{ kind: 'variante', points: pts }]) }), 'Variante disegnata'); setSel({ t: 'line', line: part.lines.length }); setAsk(null); } },
          { label: 'Sostituisci quella di prima', tone: 'danger', run: () => replace(pts, 'Linea della via ridisegnata') },
        ],
      });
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
    if (tool !== 'select' && tool !== 'wselect') return;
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
    // Lente: il punto sotto il puntatore, ingrandito
    if (POINT_TARGETS.has(g.target.t)) setLoupe({ cx: e.clientX, cy: e.clientY, sx: p[0], sy: p[1] });
  }
  function handleUp() {
    const g = gesture.current;
    gesture.current = null;
    setLoupe(null);
    if (!g || !g.target) return;
    clearTimeout(g.timer);
    if (g.moved && !g.inserted) remember(g.state, g.target.kind === 'variant' ? 'Bollino della variante spostato' : MOVED[g.target.t] || 'Elemento spostato');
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
    onClick: () => { if (suppressClick.current) { suppressClick.current = false; return; } if (tool === 'select' || tool === 'wselect') setSel(target); },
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
    const apply = () => {
      // Con la foto: nella guida si vedranno foto e disegno (con il tasto per passare dall'una all'altro)
      const keep = part.wall ? { off: part.wall.off, show: part.wall.show, start: part.wall.start } : (part.photo ? { show: 'entrambi' } : {});
      commit(withPart(sk, pi, { ...part, wall: { ...wall, ...keep } }), part.photo && !part.wall ? 'Disegno della parete pronto: nella guida si vedranno foto e disegno' : 'Disegno della parete pronto: correggilo con gli strumenti «Parete»');
      setPeek('disegno');
      setWallDialog(false);
      setPhotoUnder(false);
      setAsk(null);
    };
    if (!part.wall) { apply(); return; }
    setAsk({
      title: 'Sostituire il disegno della parete?',
      text: 'Il disegno di prima, con le correzioni fatte a mano, viene sostituito da quello nuovo. Con «Annulla» in alto si può sempre tornare indietro.',
      actions: [{ label: 'Sostituisci il disegno', tone: 'danger', run: apply }],
    });
  }
  function removePhoto() {
    setAsk({
      title: 'Togliere la foto di sfondo?',
      text: part.wall ? 'Lo schizzo resta con il disegno della parete. La foto resta nella libreria.' : 'Lo schizzo torna sulla parete stilizzata. La foto resta nella libreria e il disegno della via non cambia.',
      actions: [{ label: 'Togli la foto', tone: 'danger', run: () => { commit(withPart(sk, pi, { ...part, photo: undefined }), 'Foto di sfondo tolta'); if (tool === 'frame') setTool('select'); setAsk(null); } }],
    });
  }
  /** Cosa si vede nella guida: foto e disegno, solo la foto (disegno nascosto) o solo il disegno */
  function setGuideView(m) {
    const w = { ...part.wall };
    delete w.off; delete w.show;
    if (m === 'foto') w.off = true;
    if (m === 'entrambi') w.show = 'entrambi';
    else delete w.start;
    const msg = { entrambi: 'Nella guida: foto e disegno, con il tasto per passare dall\'una all\'altro', foto: part.photo ? 'Nella guida: solo la foto (il disegno resta salvato)' : 'Nella guida: disegno della parete nascosto', disegno: 'Nella guida: solo il disegno della parete' }[m];
    commit(withPart(sk, pi, { ...part, wall: w }), msg);
  }
  function setStartView(v) {
    const w = { ...part.wall };
    if (v === 'disegno') w.start = 'disegno'; else delete w.start;
    commit(withPart(sk, pi, { ...part, wall: w }), v === 'disegno' ? 'La scheda si apre sul disegno' : 'La scheda si apre sulla foto');
  }
  function setPeek(v) {
    setPeeks(o => ({ ...o, [pi]: v }));
    if (v === 'foto' && tool === 'erase') setTool('wselect');
  }
  /** Gomma: toglie la linea della parete più vicina, oppure la zona più piccola sotto il dito */
  function eraseAt([x, y]) {
    if (!showWall) return;
    const w = part.wall;
    const li = (w.labels || []).findIndex(l => Math.abs(l.x - x) <= l.text.length * 2.2 + 2 && Math.abs(l.y - y) <= 5);
    if (li !== -1) { commit(withPart(sk, pi, { ...part, wall: { ...w, labels: w.labels.filter((_, i) => i !== li) } }), 'Scritta tolta'); return; }
    let best = -1, bd = 4;
    w.lines.forEach((l, i) => {
      const q = nearestOnLine(parsePts(l), x, y, 4);
      if (q) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = i; } }
    });
    if (best !== -1) {
      commit(withPart(sk, pi, { ...part, wall: { ...w, lines: w.lines.filter((_, i) => i !== best) } }), 'Linea della parete tolta');
      return;
    }
    // profilo spesso contro il cielo (stile china)
    const ri = (w.ridge || []).findIndex(l => { const q = nearestOnLine(parsePts(l), x, y, 4); return q && Math.hypot(q[0] - x, q[1] - y) < 4; });
    if (ri !== -1) { commit(withPart(sk, pi, { ...part, wall: { ...w, ridge: w.ridge.filter((_, i) => i !== ri) } }), 'Profilo della parete tolto'); return; }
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
    const problems = validateRoute(data, store.settori.map(s => s.id), store.punti.filter(p => p.data.kind === 'parcheggio').map(p => p.id));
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
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || library || wallDialog) return;
    if (ask) { if (e.key === 'Escape') setAsk(null); return; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redoOne(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); undo(); return; }
    if (e.key === 'Escape') { setSel(null); setConfirmDel(null); setDraft(null); setAddMenu(false); setHistOpen(false); return; }
    // Barra spaziatrice tenuta premuta: si sposta la vista (non sui pulsanti)
    if (e.key === ' ' && !e.target.closest?.('button, a')) { e.preventDefault(); spaceDown.current = true; return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey) {
      if (e.key === '+' || e.key === '=') { zoomView(1.25); return; }
      if (e.key === '-') { zoomView(0.8); return; }
      if (e.key === '0') { setView({ z: 1, x: 0, y: 0 }); return; }
      const t = (mode === 'parete' ? WALL_TOOLS : TOOLS).find(x => x.kbd.toLowerCase() === k);
      if (t && !(t.key === 'frame' && !part.photo) && !(t.key === 'erase' && !showWall)) { pickTool(t.key); return; }
    }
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

  // --- Zoom e spostamento della vista dello schizzo -----------------------------------------
  const clampView = v => {
    const z = Math.min(4, Math.max(1, v.z));
    return { z, x: Math.min(0, Math.max(1 - z, v.x)), y: Math.min(0, Math.max(1 - z, v.y)) };
  };
  /** Zoom intorno a un punto della cornice (cx, cy: frazioni da 0 a 1) */
  function zoomView(factor, cx = 0.5, cy = 0.5) {
    setView(v => {
      const z = Math.min(4, Math.max(1, v.z * factor));
      return clampView({ z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z });
    });
  }
  function onWheel(e) {
    if (mode === 'via' && tool === 'frame' && frame) return wheelZoom(e);
    e.preventDefault();
    const r = outer.current.getBoundingClientRect();
    zoomView(Math.exp(-e.deltaY * 0.0018), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  }
  /** Porta al centro della vista un punto dello schizzo (frazioni) */
  const centerOn = (fx, fy) => setView(v => clampView({ ...v, x: 0.5 - fx * v.z, y: 0.5 - fy * v.z }));

  // --- Disegno della parete fatto a mano (modalità «Parete») -----------------------------------
  const wallOf = p => ({ style: 'classico', detail: 2, ...(p.wall || {}), zones: p.wall?.zones || [], lines: p.wall?.lines || [], labels: p.wall?.labels || [] });
  /** Nuovo disegno della parete (cosa si vede nella guida resta com'era) */
  function setWall(w, message, select) {
    const next = { ...w };
    commit(withPart(sk, pi, { ...part, wall: next }), message);
    if (select !== undefined) setSel(select);
  }
  function wallHit([x, y]) {
    const w = wallOf(part);
    const li = w.labels.findIndex(l => Math.abs(l.x - x) <= l.text.length * 2.2 + 2 && Math.abs(l.y - y) <= 5);
    if (li !== -1) return { t: 'wlabel', i: li };
    let best = -1, bd = 4;
    w.lines.forEach((l, i) => { const q = nearestOnLine(parsePts(l), x, y, 4); if (q) { const d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = i; } } });
    if (best !== -1) return { t: 'wline', i: best };
    const hits = w.zones.map((z, i) => ({ i, pts: parsePts(z.pts) })).filter(o => o.pts.length >= 3 && inPolygon(o.pts, x, y))
      .map(o => ({ ...o, area: polyArea(o.pts) })).sort((a, b) => a.area - b.area);
    return hits.length ? { t: 'zone', i: hits[0].i } : null;
  }
  /** Fine di un disegno a mano libera con gli strumenti della parete */
  function finishWallDraft(pts) {
    const w = wallOf(part);
    if (tool === 'wline') {
      if (pts.length < 2 || Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 4) return;
      setWall({ ...w, lines: w.lines.concat([ptsString(pts)]) }, 'Linea della parete disegnata', { t: 'wline', i: w.lines.length });
      return;
    }
    if (pts.length < 3 || polyArea(pts) < 6) { setStatus('Zona troppo piccola: disegna il contorno più largo'); return; }
    const kind = tool === 'scree' ? 'scree' : zoneKind;
    setWall({ ...w, zones: w.zones.concat([{ kind, pts: ptsString(pts) }]) }, `Zona aggiunta: ${WALL_ZONE_NAMES[kind].toLowerCase()}`, { t: 'zone', i: w.zones.length });
  }
  function addTree([x, y]) {
    const w = wallOf(part);
    const pts = Array.from({ length: 9 }, (_, k) => { const a = (k / 9) * Math.PI * 2; const r = 4.2 * (1 + 0.1 * Math.sin(k * 2.7)); return [x + Math.cos(a) * r, y + Math.sin(a) * r]; });
    setWall({ ...w, zones: w.zones.concat([{ kind: 'veg', pts: ptsString(pts) }]) }, 'Albero aggiunto', { t: 'zone', i: w.zones.length });
  }
  function addWallText([x, y]) {
    const text = wallText.trim();
    if (!text) { setStatus('Scrivi prima il testo della scritta, qui sopra'); return; }
    const w = wallOf(part);
    setWall({ ...w, labels: w.labels.concat([{ x, y, text }]) }, `Scritta «${text}» aggiunta`, { t: 'wlabel', i: w.labels.length });
  }
  const setZoneType = (i, kind) => { const w = wallOf(part); setWall({ ...w, zones: w.zones.map((z, k) => (k === i ? { ...z, kind } : z)) }, `Zona: ${WALL_ZONE_NAMES[kind].toLowerCase()}`); };
  const wallPts = (s, w = wallOf(part)) => (s.t === 'zone' || s.t === 'zvertex' ? parsePts(w.zones[s.t === 'zone' ? s.i : s.zone]?.pts) : parsePts(w.lines[s.t === 'wline' ? s.i : s.line]));
  /** Cerchietto su un tratto di zona o linea della parete: nasce un punto e si trascina */
  function wallMidDown(e, s, i, mid) {
    e.stopPropagation();
    e.preventDefault();
    const w = wallOf(part);
    const zone = s.t === 'zone' || s.t === 'zvertex';
    const k = zone ? (s.t === 'zone' ? s.i : s.zone) : (s.t === 'wline' ? s.i : s.line);
    const pts = wallPts(s, w).slice();
    pts.splice(i + 1, 0, [r1(mid[0]), r1(mid[1])]);
    const nw = zone ? { ...w, zones: w.zones.map((z, j) => (j === k ? { ...z, pts: ptsString(pts) } : z)) } : { ...w, lines: w.lines.map((l, j) => (j === k ? ptsString(pts) : l)) };
    const target = zone ? { t: 'zvertex', zone: k, i: i + 1 } : { t: 'wvertex', line: k, i: i + 1 };
    const next = withPart(sk, pi, { ...part, wall: nw });
    commit(next, 'Punto aggiunto: trascinalo dove serve');
    setSel(target);
    gesture.current = { target, start: toSketch(e), moved: false, state: next, part: pi, inserted: true };
    const move = ev => handleMove(ev);
    const up = ev => { handleUp(ev); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  // --- Cambio di modalità e di strumento ---------------------------------------------------------
  function pickTool(key) {
    const m = WALL_TOOLS.some(t => t.key === key) ? 'parete' : 'via';
    setMode(m);
    setTool(key);
    setDraft(null);
    if (key !== 'select' && key !== 'wselect') setConfirmDel(null);
  }
  function switchMode(m) {
    if (m === mode) return;
    setMode(m);
    setTool(m === 'parete' ? 'wselect' : 'select');
    setSel(null);
    setDraft(null);
    setConfirmDel(null);
    if (m === 'parete') { setTab('parete'); if (wallDrawn(part)) setPeek('disegno'); }
  }

  // --- Vista ---------------------------------------------------------------------------------
  const calataStart = calataStartOf(sk.parts, pi);
  const variantStart = variantStartOf(sk.parts, pi);
  const svg = renderSketchSvg({ part: viewPart, pitches, style, hasPhoto: !!part.photo && !showWall, calataStart, variantStart, className: 'absolute inset-0 w-full h-full', ariaLabel: '', wallOpacity: showWall && photoUnder && part.photo ? wallAlpha : 1 });
  const legend = legendItems(sk.parts, style);
  // Etichette come le disegna la guida: per selezionarle, trascinarle e sceglierne il lato
  const labelBoxes = layoutSketchLabels({ part, pitches, style, calataStart, variantStart });
  const nextFree = freePitch();
  const nextD = calataStart + part.stations.filter(s => s.kind === 'calata').length + 1;
  // Una riga sullo schizzo: i passi completi sono nell'aiuto «?»
  const hints = {
    select: 'Tocca un elemento per selezionarlo, trascinalo per spostarlo.',
    draw: lineKind === 'via' ? "Trascina dall'attacco verso l'alto per disegnare la via." : `Trascina per disegnare: ${LINE_KINDS[lineKind].label.toLowerCase()}.`,
    station: stationKind === 'attacco'
      ? "Tocca il punto dell'attacco della via."
      : nextFree < pitches.length
        ? `Tocca dove finisce il tiro ${pitches[nextFree].num || `L${nextFree + 1}`}: nasce la sosta S${nextFree + 1}.`
        : `Tocca dove finisce il tiro: nascono la sosta S${nextFree + 1} e il tiro L${nextFree + 1}.`,
    rappel: `Tocca il punto della calata D${nextD}.`,
    mark: `Tocca dove mettere il simbolo «${MARK_TYPES[markType]}».`,
    crux: 'Tocca il punto del passo chiave.',
    frame: 'Trascina la foto per spostarla; rotellina o + e − per ingrandirla.',
    erase: 'Tocca una zona, una linea o una scritta della parete per toglierla.',
    wselect: 'Tocca una zona, una linea o una scritta della parete per correggerla.',
    zone: `Disegna il contorno della zona «${WALL_ZONE_NAMES[zoneKind].toLowerCase()}»: si chiude da sola.`,
    wline: 'Trascina per disegnare uno spigolo, una fessura o un tetto.',
    tree: "Tocca dove c'è un albero o un cespuglio.",
    scree: 'Disegna il contorno del ghiaione.',
    wtext: wallText.trim() ? `Tocca dove mettere la scritta «${wallText.trim()}».` : 'Scrivi il testo qui sopra, poi tocca dove metterlo.',
  };
  const anchors = part.stations.map((s, i) => ({ s, i })).filter(o => o.s.kind !== 'calata');
  const loose = anchors.filter(o => !isGlued(part, o.s));
  const selPoint = sel ? pointOf(part, sel) : null;
  const selLinePts = sel && (sel.t === 'line' || sel.t === 'vertex') ? (sel.line === 'route' ? part.route : part.lines[sel.line]?.points) : null;
  // Zona o linea della parete selezionata: i suoi punti, per le maniglie
  const wallSel = sel && part.wall && ['zone', 'zvertex', 'wline', 'wvertex'].includes(sel.t) ? { closed: sel.t === 'zone' || sel.t === 'zvertex', pts: wallPts(sel, part.wall) } : null;
  const wallMids = wallSel ? wallSel.pts.map((q, i) => {
    if (i === wallSel.pts.length - 1 && !wallSel.closed) return null;
    const n = wallSel.pts[(i + 1) % wallSel.pts.length];
    return Math.hypot(n[0] - q[0], n[1] - q[1]) >= 6 ? { i, m: [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2] } : null;
  }).filter(Boolean) : [];
  // Tiro aperto nell'elenco: il suo tratto si illumina sullo schizzo
  const litSegs = openPitch === null ? [] : pitchSegments(part, pitches.length).segments.filter(s => s.pitchIndex === openPitch);
  // Tiro da modificare al volo nella scheda della selezione
  const selStation = sel?.t === 'station' ? part.stations[sel.i] : null;
  const quick = selStation?.kind === 'sosta' && Number.isInteger(selStation.pitchIndex) && pitches[selStation.pitchIndex] ? selStation.pitchIndex
    : sel?.t === 'line' && sel.line === 'route' && openPitch !== null && pitches[openPitch] ? openPitch : null;
  // Larghezza dello schizzo al computer: strumenti e schizzo stanno in una schermata
  const cw = Math.round(Math.max(440, Math.min(780, (vh - 250) * (SKETCH_W / SKETCH_H))));
  const tools = mode === 'parete' ? WALL_TOOLS : TOOLS;
  const wallColors = WALL_STYLES[part.wall?.style] || WALL_STYLES.classico;
  const hs = `;scale:${1 / view.z}`; // le maniglie restano della stessa misura con lo zoom
  const total = pitchesTotal(pitches);
  const declared = meters(sk.length);
  const fixCount = sk.parts.reduce((n, p) => n + p.marks.filter(m => m.type === 'fix').length, 0);
  const capCursor = tool === 'frame' ? (part.photo ? 'grab' : 'not-allowed') : tool === 'select' || tool === 'wselect' ? (view.z > 1 ? 'grab' : 'default') : 'crosshair';
  const grades = [...new Set(pitches.map(p => p.grade).filter(Boolean))];
  const allCalate = sk.parts.flatMap((p, k) => p.stations.map((s, j) => ({ s, k, j })).filter(o => o.s.kind === 'calata'));
  const attacchi = sk.parts.flatMap((p, k) => p.stations.map((s, j) => ({ s, k, j })).filter(o => o.s.kind === 'attacco'));
  const unlinked = sk.parts.flatMap((p, k) => p.stations.map((s, j) => ({ s, k, j })).filter(o => o.s.kind === 'sosta' && !(Number.isInteger(o.s.pitchIndex) && o.s.pitchIndex < pitches.length)));
  const goTo = (k, j) => { setPi(k); setTool('select'); setSel({ t: 'station', i: j }); };

  const selInfo = (() => {
    if (!sel) return '';
    if (sel.t === 'station') { const s = part.stations[sel.i]; if (!s) return ''; const name = stationLabel(s, part, calataStart); return s.kind === 'sosta' && Number.isInteger(s.pitchIndex) ? `Sosta ${name} · fine del tiro ${pitches[s.pitchIndex]?.num || '?'}` : s.kind === 'calata' ? `Calata ${name}` : name; }
    if (sel.t === 'label') { const l = labelOf(sel); return l ? (sel.kind === 'seg' ? `Scritta del tiro: «${l.text}»` : sel.kind === 'variant' ? `Bollino della variante «${l.text}»` : `Etichetta «${l.text}»`) : ''; }
    if (sel.t === 'mark') return `Simbolo: ${MARK_TYPES[part.marks[sel.i]?.type] || ''}`;
    if (sel.t === 'crux') return 'Passo chiave';
    if (sel.t === 'line') return sel.line === 'route' ? 'Linea della via' : (LINE_KINDS[part.lines[sel.line]?.kind]?.label || 'Linea');
    if (sel.t === 'vertex') return `Punto ${sel.i + 1} della ${sel.line === 'route' ? 'via' : (LINE_KINDS[part.lines[sel.line]?.kind]?.label || 'linea').toLowerCase()}`;
    if (sel.t === 'zone') return `Zona: ${WALL_ZONE_NAMES[part.wall?.zones[sel.i]?.kind]?.toLowerCase() || ''}`;
    if (sel.t === 'zvertex') return `Punto ${sel.i + 1} del contorno`;
    if (sel.t === 'wline') return 'Linea della parete';
    if (sel.t === 'wvertex') return `Punto ${sel.i + 1} della linea della parete`;
    if (sel.t === 'wlabel') return `Scritta «${part.wall?.labels?.[sel.i]?.text || ''}»`;
    return '';
  })();

  const chip = on => `min-h-[40px] px-3 rounded-xl border text-sm font-bold inline-flex items-center gap-1.5 ${on ? 'border-stone-900 bg-stone-100 text-stone-900' : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'}`;
  const sw = on => `w-10 h-6 rounded-full relative shrink-0 transition ${on ? 'bg-emerald-600' : 'bg-stone-300'}`;
  const knob = on => `absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white shadow transition-all ${on ? 'left-[19px]' : 'left-[3px]'}`;

  const tabBtn = (key, label, count) => (
    <button type="button" role="tab" aria-selected={tab === key} data-panel-tab={key} onClick={() => setTab(key)}
      class={`shrink-0 min-h-[46px] px-3 text-[13px] font-bold border-b-[3px] ${tab === key ? 'border-orange-600 text-stone-900' : 'border-transparent text-stone-600 hover:text-stone-900'}`}>
      {label}{count !== undefined && <span class="ml-1 text-stone-500 font-semibold">{count}</span>}
    </button>
  );
  const zoneSwatch = k => (k === 'scree'
    ? <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><rect x=".5" y=".5" width="17" height="17" rx="3.5" fill={wallColors.scree} stroke="#1c1917" /><circle cx="5" cy="11" r="1.5" fill={wallColors.dots} /><circle cx="10" cy="13" r="1.2" fill={wallColors.dots} /><circle cx="13" cy="7" r="1.5" fill={wallColors.dots} /></svg>
    : <span aria-hidden="true" class="w-[18px] h-[18px] rounded border border-stone-900 shrink-0" style={`background:${wallColors[k]}`} />);
  const photoLayer = (cls = '') => part.photo && (!showWall || photoUnder) && (
    <span class={`absolute inset-0 overflow-hidden pointer-events-none ${cls}`}>
      <PhotoThumb gh={gh} name={photoName(part.photo.src)} size="full" style={sketchPhotoStyle(part.photo, aspect)} onAspect={noteAspect(photoName(part.photo.src))} />
    </span>
  );
  // Lente: posizione rispetto alla cornice dello schizzo
  const lens = (() => {
    if (!loupe || !outer.current) return null;
    const r = outer.current.getBoundingClientRect();
    const L = 140, M = Math.min(8, view.z * 2.2);
    const px = loupe.cx - r.left, py = loupe.cy - r.top;
    const top = py > L + 30 ? py - L - 34 : py + 34;
    return { left: Math.min(r.width - L - 4, Math.max(4, px - L / 2)), top, L, w: r.width * M, h: r.height * M, x: L / 2 - (loupe.sx / SKETCH_W) * r.width * M, y: L / 2 - (loupe.sy / SKETCH_H) * r.height * M };
  })();

  return (
    <div class="max-w-[1400px] flex flex-col gap-3">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <a href={`#/vie/${entry.id}`} class="text-sm font-semibold text-stone-600 no-underline inline-flex items-center gap-1"><Icon d={icons.back} size={16} />{entry.data.name}</a>
          <h1 class="text-2xl font-extrabold tracking-tight flex flex-wrap items-center gap-2">Schizzo della via{hidden && <HiddenBadge class="text-xs" />}</h1>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="relative inline-flex">
            <Button onClick={undo} disabled={!history.length} title="Annulla (Ctrl+Z)" class="rounded-r-none">↶ Annulla</Button>
            <button type="button" aria-label="Ultime modifiche" aria-expanded={histOpen} disabled={!history.length && !redo.length} onClick={() => setHistOpen(!histOpen)}
              class="min-h-[44px] w-9 -ml-px rounded-r-xl border border-stone-300 bg-white text-stone-700 text-xs font-bold hover:bg-stone-50 disabled:opacity-40">▾</button>
            {histOpen && (
              <div role="menu" aria-label="Ultime modifiche" data-history-menu class="absolute right-0 top-full mt-1 z-30 w-80 max-h-[60vh] overflow-auto rounded-2xl border border-stone-200 bg-white shadow-xl p-1.5 flex flex-col text-sm">
                <span class="px-2.5 py-1.5 text-[11px] font-extrabold tracking-wide text-stone-500">ULTIME MODIFICHE</span>
                {redo.map((e, j) => (
                  <button type="button" role="menuitem" onClick={() => travel(redo.length - j, true)} class="text-left px-2.5 py-2 rounded-lg hover:bg-stone-50 text-stone-500 line-through">{e.label}<span class="no-underline ml-2 text-[11px] font-bold">annullata</span></button>
                ))}
                {history.slice().reverse().slice(0, 15).map((e, j) => (
                  <button type="button" role="menuitem" aria-current={j === 0 ? 'true' : undefined} onClick={() => travel(j)} class={`text-left px-2.5 py-2 rounded-lg flex justify-between gap-2 ${j === 0 ? 'bg-orange-50 font-bold text-stone-900' : 'hover:bg-stone-50 text-stone-800'}`}>
                    <span class="truncate">{e.label}</span>{j === 0 && <span class="shrink-0 text-[11px] font-extrabold text-orange-700">sei qui</span>}
                  </button>
                ))}
                <p class="px-2.5 py-1.5 text-xs text-stone-500">Tocca una riga per tornare a quel punto. Ctrl+Z annulla, Ctrl+Maiusc+Z ripete.</p>
              </div>
            )}
          </div>
          <Button onClick={redoOne} disabled={!redo.length} title="Ripeti (Ctrl+Maiusc+Z)">↷ Ripeti</Button>
          <Button variant={hidden ? 'dark' : 'primary'} onClick={doSave} disabled={busy}>{busy ? 'Salvataggio…' : saveLabel}</Button>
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

      <div class="flex flex-wrap gap-5 items-start">
        {/* Schizzo: resta fermo mentre si scorre il pannello a destra */}
        <div class="flex-[999_1_560px] min-w-0 flex flex-col gap-2 lg:sticky lg:top-3" style={wide ? `max-width:${cw}px` : ''}>
          {/* Parti dello schizzo */}
          <div class="flex flex-wrap items-center gap-1.5">
            <div role="tablist" aria-label="Parti dello schizzo" class="flex flex-wrap gap-1.5">
              {sk.parts.map((p, k) => (
                <button type="button" role="tab" aria-selected={k === pi} onClick={() => { setPi(k); setSel(null); setConfirmDel(null); }}
                  class={`min-h-[38px] px-3 rounded-xl text-sm font-bold border-b-[3px] ${k === pi ? 'bg-white border-orange-600 text-stone-900 shadow-sm' : 'bg-stone-100 border-transparent text-stone-600'}`}>
                  {partName(k)}
                </button>
              ))}
            </div>
            <div class="relative">
              <button type="button" aria-expanded={addMenu} onClick={() => setAddMenu(!addMenu)} class="min-h-[38px] px-3 rounded-xl text-sm font-bold border border-dashed border-stone-400 text-stone-700 bg-white hover:bg-stone-50">＋ Aggiungi parte</button>
              {addMenu && (
                <div class="absolute z-20 left-0 top-full mt-1 w-72 rounded-xl border border-stone-200 bg-white shadow-lg p-1.5 flex flex-col">
                  <button type="button" onClick={() => addPart('copy')} class="text-left px-3 py-2.5 rounded-lg hover:bg-stone-100 text-sm"><strong>Stessa foto</strong><br /><span class="text-xs text-stone-500">copia foto e disegno di questa parte, poi inquadra il pezzo successivo</span></button>
                  <button type="button" onClick={() => addPart('photo')} class="text-left px-3 py-2.5 rounded-lg hover:bg-stone-100 text-sm"><strong>Un'altra foto…</strong><br /><span class="text-xs text-stone-500">per la parte alta della via fotografata a parte</span></button>
                  <button type="button" onClick={() => addPart('empty')} class="text-left px-3 py-2.5 rounded-lg hover:bg-stone-100 text-sm"><strong>Parte vuota</strong><br /><span class="text-xs text-stone-500">sulla parete stilizzata</span></button>
                </div>
              )}
            </div>
            {many && (
              <>
                <label class="inline-flex items-center gap-2 text-sm font-bold text-stone-700">Nome
                  <input type="text" {...field(part.label, v => withPart(sk, pi, { ...part, label: v }))} placeholder={`Parte ${pi + 1}`} class="w-36 rounded-lg border border-stone-300 px-2.5 py-1.5 min-h-[38px] text-sm" />
                </label>
                <button type="button" aria-label="Sposta la parte a sinistra" disabled={pi === 0} onClick={() => movePart(-1)} class="w-9 h-9 rounded-lg border border-stone-300 bg-white disabled:opacity-30">←</button>
                <button type="button" aria-label="Sposta la parte a destra" disabled={pi === sk.parts.length - 1} onClick={() => movePart(1)} class="w-9 h-9 rounded-lg border border-stone-300 bg-white disabled:opacity-30">→</button>
                <Button variant="danger" onClick={removePart}><Icon d={icons.trash} size={16} />Elimina parte</Button>
              </>
            )}
          </div>

          {/* Strumenti: via o parete */}
          <div class="flex items-stretch gap-1.5">
            <div role="group" aria-label="Cosa disegni" class="shrink-0 flex flex-col sm:flex-row rounded-xl border border-stone-300 overflow-hidden">
              <button type="button" aria-pressed={mode === 'via'} onClick={() => switchMode('via')} class={`flex-1 px-3 min-h-[26px] sm:min-h-[52px] text-[12px] font-extrabold ${mode === 'via' ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'}`}>Via</button>
              <button type="button" aria-pressed={mode === 'parete'} onClick={() => switchMode('parete')} class={`flex-1 px-3 min-h-[26px] sm:min-h-[52px] text-[12px] font-extrabold ${mode === 'parete' ? 'bg-green-800 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'}`}>Parete</button>
            </div>
            <div role="group" aria-label="Strumento" class="flex-1 grid grid-cols-4 sm:grid-cols-7 gap-1">
              {tools.map(t => {
                const disabled = (t.key === 'frame' && !part.photo) || (t.key === 'erase' && !showWall) || (mode === 'parete' && wallLocked && t.key !== 'wselect');
                return (
                  <button type="button" aria-pressed={tool === t.key} disabled={disabled} aria-keyshortcuts={t.kbd}
                    title={disabled ? (t.key === 'frame' ? 'Scegli prima una foto di sfondo' : wallLocked ? 'Qui stai vedendo la foto: passa al disegno per correggerlo' : 'Prima disegna la parete') : `${t.label} (tasto ${t.kbd})`}
                    onClick={() => pickTool(t.key)}
                    class={`relative min-h-[52px] px-1 rounded-xl border text-[11.5px] leading-tight font-bold flex flex-col items-center justify-center gap-0.5 disabled:opacity-40 ${tool === t.key ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'}`}>
                    <span aria-hidden="true" class="text-base leading-none">{t.glyph}</span>{t.label}
                    <kbd aria-hidden="true" class={`hidden lg:block absolute top-1 right-1.5 text-[9px] font-bold ${tool === t.key ? 'text-stone-300' : 'text-stone-400'}`}>{t.kbd}</kbd>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Opzioni dello strumento (solo quando servono) */}
          {(['draw', 'station', 'mark', 'crux', 'zone', 'wtext'].includes(tool) || (tool === 'frame' && frame) || (mode === 'parete' && wallLocked)) && (
            <div class="rounded-2xl border border-stone-200 bg-white px-3 py-2 flex flex-col gap-2">
              {tool === 'draw' && (
                <div class="flex flex-col gap-1.5">
                  {[['Tipo di linea', k => !LINE_KINDS[k].feature], ['Forme della parete', k => LINE_KINDS[k].feature]].map(([title, pick]) => (
                    <div role="group" aria-label={title} class="flex flex-wrap items-center gap-1.5">
                      <span class="text-[11px] font-bold text-stone-500 w-full">{title}</span>
                      {Object.keys(LINE_KINDS).filter(pick).map(k => (
                        <button type="button" aria-pressed={lineKind === k} onClick={() => setLineKind(k)} class={chip(lineKind === k)}>
                          <span dangerouslySetInnerHTML={{ __html: kindSwatch(k, style) }} />{LINE_KINDS[k].label}
                        </button>
                      ))}
                    </div>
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
                      <svg viewBox="-8 -8 16 16" width="18" height="18" aria-hidden="true" class="shrink-0 rounded bg-stone-500" dangerouslySetInnerHTML={{ __html: markSvg(k, 0, 0, 1.1) }} />{label}
                    </button>
                  ))}
                  {markType === 'chiodo' && (
                    <label class="col-span-full inline-flex items-center gap-2 text-sm font-bold text-stone-700">Quanti chiodi (facoltativo)
                      <input type="number" min="1" max="99" inputMode="numeric" value={markN} onInput={e => setMarkN(e.currentTarget.value)} placeholder="es. 8" data-mark-count class="w-20 rounded-lg border border-stone-300 px-2.5 py-2 min-h-[40px] text-sm" />
                    </label>
                  )}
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
                  <span class="inline-flex items-center gap-1 text-sm font-bold text-stone-700">Zoom della foto
                    <button type="button" aria-label="Rimpicciolisci la foto" onClick={() => zoomTo(frame.z / 1.25)} disabled={frame.z <= minZoom + 0.005} class="w-10 h-10 rounded-lg border border-stone-300 bg-white text-lg font-extrabold disabled:opacity-40">−</button>
                    <input type="range" min={Math.floor(minZoom * 100) / 100} max="6" step="0.01" value={frame.z} aria-label="Zoom della foto"
                      onPointerDown={() => { sliderStart.current = sk; }}
                      onInput={e => { const base = sliderStart.current || sk; const bp = base.parts[pi]; const bf = photoFrame(bp.photo); const z = Number(e.currentTarget.value); setSk(withPart(base, pi, framed(bp, { z, ox: (bf.ox * z) / bf.z, oy: (bf.oy * z) / bf.z }))); }}
                      onChange={() => { if (sliderStart.current) { const s0 = sliderStart.current; remember(s0, 'Zoom della foto'); sliderStart.current = null; } }}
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
              {tool === 'zone' && (
                <div role="group" aria-label="Tipo di zona" class="flex flex-wrap gap-1.5">
                  {['rock', 'mid', 'dark', 'veg'].map(k => (
                    <button type="button" aria-pressed={zoneKind === k} onClick={() => setZoneKind(k)} class={chip(zoneKind === k)}>{zoneSwatch(k)}{WALL_ZONE_NAMES[k]}</button>
                  ))}
                </div>
              )}
              {tool === 'wtext' && (
                <label class="inline-flex items-center gap-2 text-sm font-bold text-stone-700">Testo della scritta
                  <input type="text" value={wallText} onInput={e => setWallText(e.currentTarget.value)} placeholder="es. LA ROCCA" maxLength={40} class="w-56 rounded-lg border border-stone-300 px-2.5 py-2 min-h-[40px] text-sm" />
                </label>
              )}
              {mode === 'parete' && wallLocked && (
                <div class="flex flex-wrap items-center gap-2 text-sm text-stone-700">
                  <span>Qui stai vedendo la foto: il disegno della parete non si vede.</span>
                  <Button onClick={() => setPeek('disegno')}>Vedi il disegno</Button>
                </div>
              )}
            </div>
          )}

          {/* Area di disegno, con zoom */}
          <div class="relative">
            <div ref={outer} data-sketch-canvas onWheel={onWheel} class="relative w-full rounded-2xl overflow-hidden border border-stone-700 bg-stone-800 select-none" style="aspect-ratio: 240 / 230">
              <div ref={area} class="absolute inset-0 origin-top-left" style={`transform: translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.z})`}>
                {photoLayer()}
                <div class="absolute inset-0 pointer-events-none" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
                <svg viewBox="0 0 240 230" preserveAspectRatio="none" class="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
                  {litSegs.map(s => <path data-lit-pitch={openPitch} d={smoothPath(s.points)} fill="none" stroke="#fde047" stroke-opacity=".55" stroke-width={lineWidth(style) + 5} stroke-linecap="round" stroke-linejoin="round" />)}
                  {selLinePts && selLinePts.length >= 2 && <path d={smoothPath(selLinePts)} fill="none" stroke="#fde047" stroke-opacity=".5" stroke-width={lineWidth(style) + 3} stroke-linecap="round" stroke-linejoin="round" />}
                  {wallSel && wallSel.pts.length >= 2 && (wallSel.closed
                    ? <polygon points={wallSel.pts.map(q => q.join(',')).join(' ')} fill="rgba(253,224,71,.2)" stroke="#a16207" stroke-width="0.8" stroke-dasharray="2.5 1.5" />
                    : <polyline points={wallSel.pts.map(q => q.join(',')).join(' ')} fill="none" stroke="#fde047" stroke-width="2.4" stroke-opacity=".7" />)}
                  {draft && <path d={'M' + draft.map(p => `${p[0]} ${p[1]}`).join(' L') + ((tool === 'zone' || tool === 'scree') ? ' Z' : '')} fill={(tool === 'zone' || tool === 'scree') ? 'rgba(253,224,71,.15)' : 'none'} stroke="#fde047" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />}
                  {sel && sel.t === 'label' && (() => { const l = labelOf(sel); return l && <rect x={l.box[0] - 1.5} y={l.box[1] - 1.5} width={l.box[2] - l.box[0] + 3} height={l.box[3] - l.box[1] + 3} rx="2" fill="rgba(253,224,71,.12)" stroke="#fde047" stroke-width="1" stroke-dasharray="3 2" />; })()}
                  {selPoint && !['vertex', 'zvertex', 'wvertex'].includes(sel.t) && <circle cx={selPoint[0]} cy={selPoint[1]} r={sel.t === 'station' ? 6 * dotScale(style) + 4 : sel.t === 'mark' ? 7 * markScale(style) + 1 : 8} fill="none" stroke="#fde047" stroke-width="2" />}
                </svg>

                <div
                  data-sketch-area
                  role="application"
                  aria-label={`Area dello schizzo. ${hints[tool]}`}
                  onPointerDown={onDown}
                  onPointerMove={onMove}
                  onPointerUp={onUp}
                  onPointerCancel={e => { touches.current.delete(e.pointerId); gesture.current = null; setDraft(null); }}
                  onAuxClick={e => e.preventDefault()}
                  class="absolute inset-0"
                  style={`cursor: ${capCursor}; touch-action: none`}
                />

                {tool === 'select' && selLinePts && selLinePts.map((p, i) => (
                  <button type="button" data-vertex={i} aria-label={`Punto ${i + 1} della linea`} {...handleProps({ t: 'vertex', line: sel.line, i })}
                    class="absolute w-5 h-5 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(p[0], SKETCH_W)};top:${pct(p[1], SKETCH_H)};touch-action:none${hs}`}>
                    <span class={`rounded-[2px] shadow ${sel.t === 'vertex' && sel.i === i ? 'w-3 h-3 bg-yellow-300' : 'w-2 h-2 bg-orange-500'}`} style="border:1.5px solid #fff" />
                  </button>
                ))}
                {tool === 'select' && selLinePts && !extend && curveMidpoints(selLinePts).map((m, i) => Math.hypot(selLinePts[i + 1][0] - selLinePts[i][0], selLinePts[i + 1][1] - selLinePts[i][1]) >= 12 && (
                  <button type="button" data-midpoint={i} aria-label={`Aggiungi un punto tra il punto ${i + 1} e il ${i + 2}`} title="Trascina per aggiungere un punto"
                    onPointerDown={e => midDown(e, sel.line, i, m)}
                    onClick={e => { if (e.detail === 0) insertPoint(sel.line, i + 1, m); }}
                    class="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(m[0], SKETCH_W)};top:${pct(m[1], SKETCH_H)};touch-action:none${hs}`}>
                    <span class="w-2 h-2 rounded-full bg-white/90 shadow" style="border:1.5px solid #f97316" />
                  </button>
                ))}
                {tool === 'wselect' && wallSel && wallSel.pts.map((p, i) => {
                  const target = wallSel.closed ? { t: 'zvertex', zone: sel.t === 'zone' ? sel.i : sel.zone, i } : { t: 'wvertex', line: sel.t === 'wline' ? sel.i : sel.line, i };
                  const on = (sel.t === 'zvertex' || sel.t === 'wvertex') && sel.i === i;
                  return (
                    <button type="button" data-wall-vertex={i} aria-label={`Punto ${i + 1} del contorno`} {...handleProps(target)}
                      class="absolute w-5 h-5 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(p[0], SKETCH_W)};top:${pct(p[1], SKETCH_H)};touch-action:none${hs}`}>
                      <span class={`rounded-[2px] shadow ${on ? 'w-3 h-3 bg-orange-500' : 'w-2.5 h-2.5 bg-yellow-300'}`} style="border:1.5px solid #1c1917" />
                    </button>
                  );
                })}
                {tool === 'wselect' && wallSel && wallMids.map(({ i, m }) => (
                  <button type="button" data-wall-midpoint={i} aria-label={`Aggiungi un punto dopo il punto ${i + 1}`} title="Trascina per aggiungere un punto"
                    onPointerDown={e => wallMidDown(e, sel, i, m)}
                    class="absolute w-4 h-4 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center" style={`left:${pct(m[0], SKETCH_W)};top:${pct(m[1], SKETCH_H)};touch-action:none${hs}`}>
                    <span class="w-2 h-2 rounded-full bg-white/90 shadow" style="border:1.5px solid #a16207" />
                  </button>
                ))}
                {tool === 'wselect' && showWall && (part.wall.labels || []).map((l, i) => (
                  <button type="button" data-wall-label-handle={i} aria-label={`Scritta ${l.text}: trascinala per spostarla`} {...handleProps({ t: 'wlabel', i })}
                    class="absolute -translate-x-1/2 -translate-y-1/2 rounded" style={`left:${pct(l.x, SKETCH_W)};top:${pct(l.y, SKETCH_H)};width:${pct(l.text.length * 4.4 + 4, SKETCH_W)};height:${pct(10, SKETCH_H)};touch-action:none;cursor:move`} />
                ))}
                {tool === 'select' && labelBoxes.map(l => (
                  <button type="button" key={`${l.type}-${l.index}`} data-label-handle={`${l.type}-${l.index}`} aria-label={l.type === 'variant' ? `Bollino della variante ${l.text}: trascinalo per spostarlo` : `Etichetta ${l.text}: trascinala per spostarla`} title={l.type === 'variant' ? 'Trascina per spostare il bollino' : "Trascina per spostare l'etichetta"}
                    {...handleProps({ t: 'label', kind: l.type, i: l.index })}
                    class="absolute rounded" style={`left:${pct(l.box[0] - 1.5, SKETCH_W)};top:${pct(l.box[1] - 1.5, SKETCH_H)};width:${pct(l.box[2] - l.box[0] + 3, SKETCH_W)};height:${pct(l.box[3] - l.box[1] + 3, SKETCH_H)};touch-action:none;cursor:move`} />
                ))}
                {tool === 'select' && part.marks.map((m, i) => (
                  <button type="button" data-mark-handle={i} aria-label={`Simbolo: ${MARK_TYPES[m.type]}`} {...handleProps({ t: 'mark', i })}
                    class="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full" style={`left:${pct(m.x, SKETCH_W)};top:${pct(m.y, SKETCH_H)};touch-action:none${hs}`} />
                ))}
                {tool === 'select' && part.crux.map((c, i) => (
                  <button type="button" data-crux-handle={i} aria-label={`Passo chiave ${c.grade}`} {...handleProps({ t: 'crux', i })}
                    class="absolute w-9 h-7 -translate-x-1/2 -translate-y-1/2 rounded-lg" style={`left:${pct(c.x, SKETCH_W)};top:${pct(c.y, SKETCH_H)};touch-action:none${hs}`} />
                ))}
                {(tool === 'select' || tool === 'station' || tool === 'rappel') && part.stations.map((s, i) => (
                  <button type="button" data-station-handle={i} aria-label={`Seleziona ${stationLabel(s, part, calataStart)}`}
                    {...handleProps({ t: 'station', i })}
                    onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } setTool('select'); setSel({ t: 'station', i }); if (s.kind === 'sosta' && Number.isInteger(s.pitchIndex)) { setOpenPitch(s.pitchIndex); setTab('tiri'); } else if (s.kind === 'calata') setTab('calate'); }}
                    class="absolute w-8 h-8 -translate-x-1/2 -translate-y-1/2 rounded-full" style={`left:${pct(s.x, SKETCH_W)};top:${pct(s.y, SKETCH_H)};touch-action:none${hs}`} />
                ))}
              </div>
            </div>

            {/* Aiuto: una riga sullo schizzo, i passi con «?» */}
            <div class="mt-2 sm:mt-0 sm:absolute sm:left-2 sm:top-2 sm:max-w-[72%] flex items-center gap-1.5 rounded-2xl bg-stone-900/85 text-white pl-3 pr-1 py-1 shadow sm:pointer-events-none">
              <p data-tool-hint class="flex-1 py-0.5 text-[12px] font-semibold leading-snug">{hints[tool]}</p>
              <button type="button" aria-label="Come si usa" aria-expanded={showHelp} onClick={toggleHelp} class="shrink-0 w-7 h-7 rounded-full bg-white text-stone-900 text-xs font-extrabold pointer-events-auto">?</button>
            </div>
            {showHelp && TOOL_HELP[tool] && (
              <section data-tool-help aria-label="Come si usa lo strumento" class="mt-2 sm:mt-0 sm:absolute sm:left-2 sm:top-12 z-10 sm:w-[min(380px,calc(100%-16px))] sm:max-h-[70%] overflow-auto rounded-2xl border border-sky-200 bg-white/95 shadow-lg px-3 py-2.5">
                <div class="flex items-center justify-between gap-2">
                  <h2 class="text-[13px] font-extrabold text-sky-950">Come si usa «{ALL_TOOLS.find(t => t.key === tool)?.label}»</h2>
                  <button type="button" aria-label="Chiudi l'aiuto" onClick={toggleHelp} class="w-8 h-8 rounded-lg text-stone-600 hover:bg-stone-100">✕</button>
                </div>
                <ol class="list-decimal pl-5 mt-1 flex flex-col gap-1 text-[13px] leading-snug text-stone-800">
                  {TOOL_HELP[tool].steps.map(t => <li>{t}</li>)}
                </ol>
                {TOOL_HELP[tool].tip && <p class="mt-1.5 text-xs text-stone-600"><strong class="text-stone-700">Consiglio:</strong> {TOOL_HELP[tool].tip}</p>}
                <p class="mt-1.5 text-xs text-stone-500">Zoom: rotellina o + e −; con lo zoom, trascina su un punto vuoto (o tieni premuta la barra spaziatrice) per spostarti.</p>
              </section>
            )}

            {/* Mappa della vista quando lo schizzo è ingrandito */}
            {view.z > 1.01 && (
              <button type="button" data-minimap aria-label="Mappa dello schizzo: tocca per spostare la vista" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); centerOn((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); }}
                class="absolute right-2 top-2 w-[120px] rounded-lg overflow-hidden border-2 border-white shadow-lg bg-stone-800" style="aspect-ratio: 240 / 230">
                {photoLayer()}
                <span class="absolute inset-0 pointer-events-none" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
                <span aria-hidden="true" class="absolute border-2 border-orange-500 pointer-events-none" style={`left:${(-view.x / view.z) * 100}%;top:${(-view.y / view.z) * 100}%;width:${100 / view.z}%;height:${100 / view.z}%;box-shadow:0 0 0 999px rgba(0,0,0,.35)`} />
              </button>
            )}

            {/* Zoom della vista */}
            <div role="group" aria-label="Zoom dello schizzo" class="absolute right-2 bottom-2 flex items-center rounded-xl bg-white shadow-md overflow-hidden">
              <button type="button" aria-label="Riduci lo schizzo" onClick={() => zoomView(0.8)} disabled={view.z <= 1} class="w-9 h-9 text-lg font-extrabold text-stone-800 disabled:opacity-30">−</button>
              <span data-zoom-level class="w-12 text-center text-xs font-bold text-stone-700">{Math.round(view.z * 100)}%</span>
              <button type="button" aria-label="Ingrandisci lo schizzo" onClick={() => zoomView(1.25)} disabled={view.z >= 4} class="w-9 h-9 text-lg font-extrabold text-stone-800 disabled:opacity-30">+</button>
              <button type="button" onClick={() => setView({ z: 1, x: 0, y: 0 })} disabled={view.z <= 1} class="h-9 px-2.5 border-l border-stone-200 text-xs font-bold text-stone-800 disabled:opacity-30">Adatta</button>
            </div>

            {/* Lente mentre si trascina un punto */}
            {lens && (
              <div aria-hidden="true" data-loupe class="absolute z-20 rounded-full overflow-hidden border-[3px] border-white shadow-xl pointer-events-none bg-stone-800" style={`left:${lens.left}px;top:${lens.top}px;width:${lens.L}px;height:${lens.L}px`}>
                <div class="absolute" style={`left:${lens.x}px;top:${lens.y}px;width:${lens.w}px;height:${lens.h}px`}>
                  {photoLayer()}
                  <div class="absolute inset-0" dangerouslySetInnerHTML={{ __html: svg }} />
                </div>
                <span class="absolute left-1/2 top-[20%] h-[60%] w-[2px] -ml-px bg-yellow-300/90" />
                <span class="absolute top-1/2 left-[20%] w-[60%] h-[2px] -mt-px bg-yellow-300/90" />
              </div>
            )}

            {confirmDel && (
              <div role="alertdialog" aria-label="Eliminare anche il tiro?" class="absolute inset-x-2 bottom-12 z-10 rounded-2xl border border-rose-200 bg-white/95 shadow-lg p-3 flex flex-wrap items-center gap-2 text-sm">
                <span class="w-full text-stone-900">La sosta chiude il tiro <strong>{pitches[confirmDel.pitch]?.num}</strong>{pitches[confirmDel.pitch]?.grade && ` (${pitches[confirmDel.pitch].grade})`}. Eliminare anche il tiro dalla relazione?</span>
                <Button onClick={() => doDelete({ t: 'station', i: confirmDel.i }, false)}>Solo la sosta</Button>
                <Button variant="danger" onClick={() => doDelete({ t: 'station', i: confirmDel.i }, true)}>Sosta e tiro {pitches[confirmDel.pitch]?.num}</Button>
                <Button onClick={() => setConfirmDel(null)}>Annulla</Button>
              </div>
            )}
          </div>
          <p role="status" aria-live="polite" class="min-h-[20px] text-[13px] font-semibold text-emerald-800">{status}</p>
        </div>

        {/* Pannello a destra: selezione e schede */}
        <aside class="flex-[1_1_360px] min-w-0 max-w-xl w-full flex flex-col gap-3 lg:sticky lg:top-3 lg:max-h-[calc(100vh-24px)] lg:overflow-y-auto lg:pr-1">
          {sel && selInfo && !confirmDel && (
            <section data-selection aria-label="Elemento selezionato" class="rounded-2xl border border-orange-200 bg-white p-3 flex flex-col gap-2.5 shadow-sm">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-extrabold text-stone-900 mr-auto">{selInfo}</span>
                {sel.t === 'mark' && (
                  <label class="text-sm"><span class="sr-only">Tipo di simbolo</span>
                    <select value={part.marks[sel.i]?.type} onChange={e => commit(withPart(sk, pi, { ...part, marks: part.marks.map((m, i) => (i === sel.i ? { ...m, type: e.currentTarget.value } : m)) }), 'Simbolo cambiato')} class="rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] bg-white">
                      {Object.entries(MARK_TYPES).map(([k, l]) => <option value={k}>{l}</option>)}
                    </select>
                  </label>
                )}
                {sel.t === 'mark' && part.marks[sel.i]?.type === 'chiodo' && (
                  <label class="inline-flex items-center gap-2 text-sm">Quanti
                    <input type="number" min="1" max="99" inputMode="numeric" value={part.marks[sel.i]?.n ?? ''} data-mark-count-sel
                      onChange={e => { const n = markCount(e.currentTarget.value); commit(withPart(sk, pi, { ...part, marks: part.marks.map((m, i) => { if (i !== sel.i) return m; const { n: _, ...rest } = m; return n ? { ...rest, n } : rest; }) }), n ? `${n} chiodi` : 'Numero dei chiodi tolto'); }}
                      class="w-20 rounded-lg border border-stone-300 px-2 py-2 min-h-[40px]" />
                  </label>
                )}
                {sel.t === 'crux' && (
                  <label class="inline-flex items-center gap-2 text-sm">Grado
                    <input type="text" {...field(part.crux[sel.i]?.grade, v => withPart(sk, pi, { ...part, crux: part.crux.map((c, i) => (i === sel.i ? { ...c, grade: v } : c)) }))} class="w-20 rounded-lg border border-stone-300 px-2 py-2 min-h-[40px] font-mono" />
                  </label>
                )}
                {sel.t === 'wlabel' && (
                  <label class="inline-flex items-center gap-2 text-sm">Testo
                    <input type="text" {...field(part.wall?.labels?.[sel.i]?.text, v => withPart(sk, pi, { ...part, wall: { ...part.wall, labels: part.wall.labels.map((l, i) => (i === sel.i ? { ...l, text: v } : l)) } }))} class="w-40 rounded-lg border border-stone-300 px-2 py-2 min-h-[40px]" />
                  </label>
                )}
                {(sel.t === 'line' || sel.t === 'vertex') && (
                  <button type="button" aria-pressed={extend} onClick={() => setExtend(!extend)}
                    class={`min-h-[40px] px-3 rounded-xl border text-sm font-bold ${extend ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'}`}>
                    ＋ Allunga la linea
                  </button>
                )}
                {sel.t === 'vertex' && <Button variant="danger" onClick={() => doDelete({ t: 'line', line: sel.line }, false)}>Elimina tutta la linea</Button>}
                {sel.t === 'zvertex' && <Button variant="danger" onClick={() => doDelete({ t: 'zone', i: sel.zone })}>Elimina la zona</Button>}
                {sel.t !== 'label' && <Button variant="danger" onClick={() => requestDelete(sel)}><Icon d={icons.trash} size={15} />{sel.t === 'vertex' || sel.t === 'zvertex' || sel.t === 'wvertex' ? 'Elimina punto' : sel.t === 'line' ? 'Elimina la linea' : 'Elimina'}</Button>}
              </div>
              {quick !== null && (
                <div data-quick-pitch class="rounded-xl border border-orange-200 bg-orange-50/50 p-2.5 flex flex-col gap-2">
                  <span class="text-xs font-extrabold text-stone-700">Tiro {pitches[quick].num || `L${quick + 1}`} <span class="font-semibold text-stone-500">· si cambia anche qui</span></span>
                  <div class="grid grid-cols-3 gap-2">
                    <label class="text-xs font-bold text-stone-600">Grado<input type="text" {...field(pitches[quick].grade, v => patchPitch(quick, { grade: v }))} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 min-h-[38px] text-sm font-mono font-normal bg-white" /></label>
                    <label class="text-xs font-bold text-stone-600">Lunghezza<input type="text" {...field(pitches[quick].length, v => patchPitch(quick, { length: v }))} placeholder="30 m" class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 min-h-[38px] text-sm font-normal bg-white" /></label>
                    <label class="text-xs font-bold text-stone-600">Protezioni<input type="text" {...field(pitches[quick].bolts, v => patchPitch(quick, { bolts: v }))} class="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 min-h-[38px] text-sm font-normal bg-white" /></label>
                  </div>
                </div>
              )}
              {(sel.t === 'line' || sel.t === 'vertex') && sel.line !== 'route' && part.lines[sel.line]?.kind === 'variante' && (() => {
                const j = sel.line, l = part.lines[j];
                const patchLine = patch => withPart(sk, pi, { ...part, lines: part.lines.map((x, k) => (k === j ? { ...x, ...patch } : x)) });
                const named = isNamedVariant(l);
                const code = named ? `V${variantStart + part.lines.slice(0, j).filter(isNamedVariant).length + 1}` : '';
                // soste da cui può partire la variante: attacco e soste di questa parte
                const starts = part.stations.filter(s => s.kind !== 'calata').map(s => stationLabel(s, part, calataStart)).filter(Boolean);
                const inp = 'mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 min-h-[38px] text-sm font-normal bg-white';
                return (
                  <div data-variant-fields class="rounded-xl border border-yellow-300 bg-yellow-50/60 p-2.5 flex flex-col gap-2">
                    <span class="text-xs font-extrabold text-stone-700 flex items-center gap-2">
                      Descrizione della variante
                      {code && <span class="font-mono px-2 py-0.5 rounded-lg bg-yellow-300 text-stone-900">{code}</span>}
                    </span>
                    <span class="text-[11px] text-stone-500">Facoltativa. Se scrivi un nome, la variante compare con il bollino {code || 'V1, V2…'} sullo schizzo e nell'elenco «Varianti» della scheda.</span>
                    <label class="text-xs font-bold text-stone-600">Nome<input type="text" data-variant-field="name" {...field(l.name, v => patchLine({ name: v }))} placeholder="es. Variante Di Bari" class={inp} /></label>
                    <div class="grid grid-cols-3 gap-2">
                      <label class="text-xs font-bold text-stone-600">Grado<input type="text" data-variant-field="grade" {...field(l.grade, v => patchLine({ grade: v }))} class={`${inp} font-mono`} /></label>
                      <label class="text-xs font-bold text-stone-600">Lunghezza<input type="text" data-variant-field="length" {...field(l.length, v => patchLine({ length: v }))} placeholder="20 m" class={inp} /></label>
                      <label class="text-xs font-bold text-stone-600">Parte da
                        <select data-variant-field="from" value={l.from || ''} onChange={e => { commit(patchLine({ from: e.currentTarget.value }), 'Partenza della variante cambiata'); }} class={inp}>
                          <option value="">—</option>
                          {[...new Set([...starts, ...(l.from && !starts.includes(l.from) ? [l.from] : [])])].map(n => <option value={n}>{n}</option>)}
                        </select>
                      </label>
                    </div>
                    <label class="text-xs font-bold text-stone-600">Descrizione<textarea rows={3} data-variant-field="desc" {...field(l.desc, v => patchLine({ desc: v }))} class={`${inp} leading-relaxed`} /></label>
                  </div>
                );
              })()}
              {sel.t === 'zone' && part.wall?.zones[sel.i] && (
                <div role="group" aria-label="Cambia il tipo di zona" class="grid grid-cols-2 gap-1.5">
                  {['rock', 'mid', 'dark', 'veg', 'scree'].map(k => (
                    <button type="button" aria-pressed={part.wall.zones[sel.i].kind === k} onClick={() => setZoneType(sel.i, k)} class={`${chip(part.wall.zones[sel.i].kind === k)} justify-start`}>{zoneSwatch(k)}{WALL_ZONE_NAMES[k]}</button>
                  ))}
                </div>
              )}
              {(sel.t === 'label' || sel.t === 'station') && (() => {
                const t = sel.t === 'label' ? sel : { t: 'label', kind: 'station', i: sel.i };
                const l = labelOf(t);
                if (!l) return null;
                const pos = t.kind === 'station' ? part.stations[t.i]?.labelPos : t.kind === 'variant' ? part.lines[t.i]?.badgePos : part.segLabels.find(x => x.pitchIndex === t.i)?.pos;
                const what = t.kind === 'variant' ? 'Bollino' : 'Etichetta';
                return (
                  <div data-label-pos class="w-full flex flex-wrap items-center gap-3">
                    <div role="group" aria-label={t.kind === 'variant' ? "Posizione del bollino" : "Posizione dell'etichetta"} class="grid grid-cols-3 gap-1 w-[138px] shrink-0">
                      {LABEL_GRID.map(d => (d === null ? (
                        <button type="button" aria-pressed={!l.manual} title="Automatica: la guida sceglie il lato libero" onClick={() => setLabel(t, null, `${what} automatico: la guida sceglie il lato libero`)}
                          class={`h-10 rounded-lg border text-[11px] font-extrabold ${!l.manual ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-stone-50 text-stone-700'}`}>Auto</button>
                      ) : (
                        <button type="button" aria-pressed={l.manual === 'pos' && pos === d} aria-label={`${what} ${DIR_NAME[d]}`} title={`${what} ${DIR_NAME[d]}`} onClick={() => setLabel(t, { pos: d }, `${what} ${DIR_NAME[d]}`)}
                          class={`h-10 rounded-lg border text-base ${l.manual === 'pos' && pos === d ? 'border-stone-900 bg-stone-900 text-white' : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'}`}>{DIR_ARROW[d]}</button>
                      )))}
                    </div>
                    <p class="flex-1 min-w-[160px] text-xs text-stone-600 leading-relaxed">
                      {l.manual === 'at' ? <strong class="text-stone-800">{t.kind === 'variant' ? 'Bollino spostato a mano. ' : 'Etichetta spostata a mano. '}</strong> : l.manual === 'pos' ? <strong class="text-stone-800">Lato scelto da te. </strong> : <strong class="text-stone-800">Automatica. </strong>}
                      {t.kind === 'variant'
                        ? 'Tocca una freccia per scegliere il lato, oppure trascina il bollino sullo schizzo. «Auto» lo rimette dove c\'è posto.'
                        : 'Tocca una freccia per scegliere il lato, oppure trascina l\'etichetta sullo schizzo. «Auto» la rimette dove c\'è posto.'}
                    </p>
                  </div>
                );
              })()}
              {(sel.t === 'line' || sel.t === 'vertex') && (
                <p class="text-xs text-stone-500">
                  {extend
                    ? 'Tocca lo schizzo: il punto si aggiunge all\'estremità più vicina della linea. Premi di nuovo «Allunga la linea» per finire.'
                    : 'Trascina i quadratini per spostare i punti. Trascina un cerchietto (o tocca la linea) per aggiungere un punto. Per toglierne uno: selezionalo e premi «Elimina punto», oppure tienilo premuto.'}
                </p>
              )}
              {(sel.t === 'zone' || sel.t === 'zvertex' || sel.t === 'wline' || sel.t === 'wvertex') && (
                <p class="text-xs text-stone-500">Trascina i quadratini per correggere il contorno, un cerchietto per aggiungere un punto. Canc toglie il punto selezionato.</p>
              )}
            </section>
          )}

          <div class="bg-white border border-stone-200 rounded-2xl">
            <div role="tablist" aria-label="Pannelli dello schizzo" class="flex border-b border-stone-200 px-1.5 overflow-x-auto">
              {tabBtn('tiri', 'Tiri', pitches.length)}
              {tabBtn('calate', 'Calate', allCalate.length)}
              {tabBtn('aspetto', 'Aspetto')}
              {tabBtn('parete', 'Foto e parete')}
            </div>

            {tab === 'tiri' && (
              <div role="tabpanel" aria-label="Tiri" class="p-3 flex flex-col gap-2">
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
                {part.route.length >= 2 && (
                  <label class="inline-flex items-center gap-2.5 text-sm text-stone-700 min-h-[36px]">
                    <input type="checkbox" checked={snap} onChange={() => setSnap(!snap)} class="w-5 h-5 accent-orange-700" />
                    Aggancia automaticamente soste e attacco alla linea della via
                  </label>
                )}
                <p class="text-[13px] text-stone-600">Ogni sosta chiude un tiro della relazione. Tocca un tiro: si illumina sullo schizzo.</p>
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
                    <div data-pitch-card={i} class={`rounded-xl border ${open ? 'border-orange-300 bg-orange-50/40' : soste.length ? 'border-stone-200' : 'border-amber-200 bg-amber-50/40'}`}>
                      <div class="flex items-center gap-2 p-2.5">
                        <span class="w-5 h-5 rounded-full border-[3px] border-orange-400 bg-stone-900 shrink-0" aria-hidden="true" style={style.byGrade ? `border-color:${pitchColor(p.grade)}` : ''} />
                        <button type="button" aria-expanded={open} onClick={() => { setOpenPitch(open ? null : i); if (soste[0] && !open) goTo(soste[0].k, soste[0].j); }} class="flex-1 min-w-0 text-left">
                          <span class="text-sm font-extrabold">{p.num || `L${i + 1}`}</span>
                          <span class="text-sm text-stone-600"> · {p.grade || 'grado?'} · {p.length || 'lunghezza?'}</span>
                          <span class={`block text-xs truncate ${soste.length ? 'text-stone-500' : 'text-amber-800 font-semibold'}`}>{soste.length ? `Sosta ${stationLabel(soste[0].s, sk.parts[soste[0].k])}${many ? ` · ${soste.map(o => partName(o.k)).join(', ')}` : ''}` : 'Nessuna sosta sullo schizzo'}</span>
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
                  <div class="mt-1">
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
                <div class="mt-1 rounded-xl bg-stone-50 border border-stone-200 p-2.5 text-sm flex flex-col gap-2">
                  <span><strong>{pitches.length} tiri</strong> · sviluppo {total.total ? `${total.total} m` : '—'} · fix segnati {fixCount}</span>
                  {total.missing > 0 && <span class="text-xs text-stone-500">{total.missing === 1 ? 'Un tiro non ha' : `${total.missing} tiri non hanno`} la lunghezza: lo sviluppo è parziale.</span>}
                  {total.missing === 0 && total.total > 0 && declared !== total.total && (
                    <div class="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-950 flex flex-wrap items-center justify-between gap-2">
                      <span>La scheda dice <strong>{sk.length || 'niente'}</strong>, la somma dei tiri fa <strong>{total.total} m</strong>.</span>
                      <Button onClick={() => commit({ ...sk, length: `${total.total} m` }, `Sviluppo della scheda: ${total.total} m`)}>Usa {total.total} m</Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'calate' && (
              <div role="tabpanel" aria-label="Calate" class="p-3 flex flex-col gap-1.5">
                <p class="text-[13px] text-stone-600">Calate in corda doppia, numerate da sole (D1, D2…): compaiono nella legenda e nella discesa della scheda.</p>
                {allCalate.length === 0 && <p class="text-xs text-stone-500">Nessuna calata: usa lo strumento «⬇ Calata» e tocca lo schizzo.</p>}
                {allCalate.map(({ s, k, j }) => (
                  <div data-calata-card class="rounded-xl border border-blue-200 bg-blue-50/60 p-2.5 grid grid-cols-2 gap-2">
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
            )}

            {tab === 'aspetto' && (
              <div role="tabpanel" aria-label="Aspetto" class="p-3 flex flex-col gap-3">
                <p class="text-xs text-stone-600">Vale per tutto lo schizzo, in tutte le parti. Si vede subito nel disegno.</p>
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
                  <div role="group" aria-label="Tratto della linea" class="flex rounded-xl border border-stone-300 overflow-hidden">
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
                <button type="button" role="switch" aria-checked={!!style.pitchBar} data-pitchbar-switch onClick={() => setStyle({ pitchBar: !style.pitchBar })} class="flex items-center justify-between gap-3 text-left text-sm font-bold text-stone-800">
                  <span>Barra dei tiri di corda a lato<span class="block text-xs font-normal text-stone-500">un tratto per tiro, neri e bianchi alterni, come nelle guide stampate</span></span>
                  <span class={sw(!!style.pitchBar)} aria-hidden="true"><span class={knob(!!style.pitchBar)} /></span>
                </button>
                <button type="button" role="switch" aria-checked={style.labels} onClick={() => setStyle({ labels: !style.labels })} class="flex items-center justify-between gap-3 text-left text-sm font-bold text-stone-800">
                  <span>Scrivi tiro, grado e lunghezza sullo schizzo<span class="block text-xs font-normal text-stone-500">es. «L2 · IV+ · 30 m» accanto a ogni tiro</span></span>
                  <span class={sw(style.labels)} aria-hidden="true"><span class={knob(style.labels)} /></span>
                </button>
                <div class="rounded-2xl bg-stone-900 text-stone-200 p-3">
                  <div class="text-[11px] font-bold uppercase tracking-wide text-orange-300 mb-1.5">Legenda (automatica: solo ciò che è sullo schizzo)</div>
                  {legend.length
                    ? <ul class="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">{legend.map(it => <li class="inline-flex items-center gap-1.5"><span class="inline-flex" dangerouslySetInnerHTML={{ __html: it.svg }} />{it.label}</li>)}</ul>
                    : <p class="text-xs text-stone-400">Disegna la via e le soste: la legenda si compila da sola.</p>}
                </div>
              </div>
            )}

            {tab === 'parete' && (
              <div role="tabpanel" aria-label="Foto e parete" class="p-3 flex flex-col gap-4">
                <section class="flex flex-col gap-2">
                  <h3 class="text-sm font-extrabold">Foto di sfondo</h3>
                  <div class="flex flex-wrap gap-2">
                    <Button onClick={() => setLibrary({ mode: 'part' })}><Icon d={icons.photo} size={16} />{part.photo ? 'Cambia foto' : 'Usa una foto come sfondo'}</Button>
                    {part.photo && <Button onClick={() => pickTool('frame')}>✋ Sposta e ingrandisci</Button>}
                    {part.photo && <Button variant="danger" onClick={removePhoto}>Togli la foto</Button>}
                  </div>
                  {!part.photo && <p class="text-xs text-stone-500">Senza foto lo schizzo usa la parete stilizzata, oppure il disegno della parete fatto a mano.</p>}
                </section>
                <section class="flex flex-col gap-2 border-t border-stone-200 pt-3">
                  <h3 class="text-sm font-extrabold">Disegno della parete</h3>
                  <div class="flex flex-wrap gap-2">
                    {part.photo && <Button onClick={() => setWallDialog(true)}>✎ {part.wall ? 'Rifai il disegno della parete' : 'Disegna la parete dalla foto'}</Button>}
                    {mode !== 'parete' && <Button onClick={() => switchMode('parete')}>Correggi a mano</Button>}
                  </div>
                  {wallDrawn(part) && (
                    <div data-guide-view class="flex flex-col gap-2 rounded-xl border border-stone-200 p-3">
                      <span class="text-[13px] font-bold text-stone-700">Nella guida si vede</span>
                      {(part.photo
                        ? [['entrambi', 'Foto e disegno', 'Con il tasto per passare dall\'una all\'altro'], ['foto', 'Solo la foto', 'Il disegno resta salvato ma non si vede'], ['disegno', 'Solo il disegno', 'La foto resta nella libreria']]
                        : [['disegno', 'Il disegno della parete', 'Al posto della parete stilizzata'], ['foto', 'La parete stilizzata', 'Il disegno resta salvato ma non si vede']]
                      ).map(([v, label, hint]) => (
                        <label class={`flex items-start gap-2.5 rounded-xl border px-3 py-2 cursor-pointer ${guideView === v ? 'border-orange-500 bg-orange-50' : 'border-stone-200'}`}>
                          <input type="radio" name={`guide-view-${pi}`} value={v} checked={guideView === v} onChange={() => setGuideView(v)} class="w-[18px] h-[18px] mt-0.5 accent-orange-600" />
                          <span><span class="block text-sm font-bold text-stone-900">{label}</span><span class="block text-xs text-stone-500">{hint}</span></span>
                        </label>
                      ))}
                      {guideView === 'entrambi' && (
                        <div role="group" aria-label="La scheda si apre con" class="flex items-center gap-2 text-sm"><span class="font-bold text-stone-700">Si apre con</span>
                          {[['foto', 'Foto'], ['disegno', 'Disegno']].map(([v, l]) => <button type="button" aria-pressed={wallStart(part) === v} onClick={() => setStartView(v)} class={chip(wallStart(part) === v)}>{l}</button>)}
                        </div>
                      )}
                      {part.photo && (
                        <div role="group" aria-label="Stai vedendo" class="flex items-center gap-2 text-sm border-t border-stone-100 pt-2"><span class="font-bold text-stone-700">Qui stai vedendo</span>
                          {[['foto', '📷 Foto'], ['disegno', '✏️ Disegno']].map(([v, l]) => <button type="button" aria-pressed={edView === v} onClick={() => setPeek(v)} class={chip(edView === v)}>{l}</button>)}
                        </div>
                      )}
                    </div>
                  )}
                  {showWall && (
                    <div role="group" aria-label="Stile del disegno" class="flex items-center gap-2 text-sm"><span class="font-bold text-stone-700">Stile</span>
                      {['classico', 'scuro', 'china'].map(s => <button type="button" aria-pressed={(part.wall.style || 'classico') === s} onClick={() => setWall({ ...wallOf(part), style: s }, `Stile del disegno: ${s}`)} class={chip((part.wall.style || 'classico') === s)}>{{ classico: 'Classico', scuro: 'Scuro', china: 'China' }[s]}</button>)}
                    </div>
                  )}
                  {showWall && part.wall.style === 'china' && (
                    <label class="inline-flex items-center gap-2 text-sm text-stone-800 min-h-[40px]">
                      <input type="checkbox" data-wall-fade checked={!!part.wall.fade} onChange={e => setWall({ ...wallOf(part), fade: e.currentTarget.checked || undefined }, e.currentTarget.checked ? 'Primo piano sfumato' : 'Primo piano non sfumato')} class="w-5 h-5 accent-orange-700" />
                      Primo piano sfumato
                    </label>
                  )}
                  {showWall && part.wall.style === 'china' && !(part.wall.ridge || []).length && part.photo && (
                    <p class="text-xs text-stone-500">Per le linee a china (verso della roccia e profilo contro il cielo) rifai il disegno dalla foto con lo stile «China».</p>
                  )}
                  <p class="text-xs text-stone-500">Con «Parete» nella barra degli strumenti si correggono zone e contorni, e si aggiungono alberi, ghiaioni e scritte.</p>
                  {showWall && part.photo && (
                    <div data-photo-under class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5">
                      <label class="inline-flex items-center gap-2 text-sm font-bold text-stone-800 min-h-[40px]">
                        <input type="checkbox" checked={photoUnder} onChange={e => setPhotoUnder(e.currentTarget.checked)} class="w-5 h-5 accent-emerald-600" />
                        Foto sotto (per ricalcare)
                      </label>
                      {photoUnder && (
                        <label class="inline-flex items-center gap-2 text-xs font-semibold text-stone-700">Trasparenza del disegno
                          <input type="range" min="0.15" max="1" step="0.05" value={wallAlpha} onInput={e => setWallAlpha(Number(e.currentTarget.value))} class="w-32 accent-orange-700" />
                        </label>
                      )}
                      <span class="text-xs text-stone-500">La foto sotto si vede solo qui, per ricalcare: nella guida non sta sotto il disegno.</span>
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </aside>
      </div>

      <MobileSaveBar onSave={doSave} busy={busy ? 'Salvataggio…' : ''} label={saveLabel} variant={hidden ? 'dark' : 'primary'} />

      {ask && (
        // sopra le altre finestre (es. «Sostituire il disegno?» chiesto dalla finestra del disegno della parete)
        <div class="fixed inset-0 z-[1250] bg-stone-900/50 flex items-center justify-center p-3" onClick={e => { if (e.target === e.currentTarget) setAsk(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="ask-title" data-ask-dialog class="bg-white rounded-3xl shadow-xl w-full max-w-md p-5 flex flex-col gap-3">
            <h2 id="ask-title" class="text-lg font-extrabold">{ask.title}</h2>
            <p class="text-sm text-stone-700 leading-relaxed">{ask.text}</p>
            <div class="flex flex-col gap-2">
              {ask.actions.map(a => (
                <button type="button" onClick={a.run} class={`min-h-[44px] px-4 rounded-xl border text-sm font-bold text-left ${a.tone === 'danger' ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100' : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-50'}`}>
                  {a.label}{a.note && <span class="font-normal text-stone-500"> · {a.note}</span>}
                </button>
              ))}
              <button type="button" onClick={() => setAsk(null)} class="self-end min-h-[40px] px-4 rounded-xl text-sm font-bold text-stone-700 hover:bg-stone-100">Annulla</button>
            </div>
          </section>
        </div>
      )}
      {wallDialog && part.photo && (
        <WallDialog gh={gh} part={part} pitches={pitches} style={style} calataStart={calataStart} aspect={aspect} onUse={useWall} onClose={() => setWallDialog(false)} />
      )}
      {library && (
        <PhotoLibraryDialog gh={gh} photos={store.photos} onClose={() => setLibrary(null)} onPick={pickPhoto} />
      )}
    </div>
  );
}
