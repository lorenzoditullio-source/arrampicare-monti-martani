// Modifica (o creazione) di una via / falesia.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { Button, DraftBanner, ErrorList, Field, HiddenBadge, Icon, icons, LinkButton, MobileSaveBar, NumberInput, Repeater, Section, Segmented, Select, TextArea, TextInput } from './ui.jsx';
import { useAutosave, pendingDraft, clearDraft } from '../lib/drafts.js';
import { useRef } from 'preact/hooks';
import { PhotoField, PhotoThumb } from './PhotoPicker.jsx';
import { GpsPickerDialog } from './GpsPicker.jsx';
import { HorizonField } from './HorizonField.jsx';
import { gradeColors } from './RoutesList.jsx';
import { validateRoute } from '../lib/validate.js';
import { localDay } from '../../lib/alerts.js';
import { takePrefill } from '../lib/reports.js';
import { completeness } from '../../lib/completeness.js';
import { PATHS, photoName, slugify, stringifyYaml, routeLinks, listWords } from '../lib/content.js';
import { photoChangesFor } from '../lib/photos.js';
import { sketchParts, sketchStyleOf, sketchPhotoStyle, wallShown } from '../../lib/sketch.js';
import { renderSketchSvg } from '../../lib/sketch-render.js';
import { pitchMapping, remapStations } from '../lib/sketch-data.js';
import { cragLength, cragStats, gradeInfo } from '../../lib/crag.js';
import { GradeChart, GradeRange } from './GradeChart.jsx';
import { CragSectorsEditor, SectorNamesList } from './CragSectors.jsx';
import { cragSectorList } from '../../lib/crag-sectors.js';
import { parseYamlFile } from '../lib/content.js';
import { HistoryPanel, ROUTE_FIELD_LABELS, changedFields } from './History.jsx';
import { RoutePreviewDialog } from './Preview.jsx';
import { OVERALL_GRADES, OVERALL_NAMES, overallClass, COMMITMENT, BOLT_SCALES, BEAUTY_MAX, beautyValue } from '../../lib/route-info.js';
import { TILTS, TILT_LABELS } from '../../lib/rock-conditions.js';

/** Bellezza da 1 a 5 stelle: toccando di nuovo l'ultima stella accesa si toglie il voto */
function StarPicker({ value, onChange }) {
  const v = beautyValue(value);
  return (
    <div class="flex flex-col gap-1.5">
      <span class="text-[13px] font-bold text-stone-700">Bellezza</span>
      <div role="radiogroup" aria-label="Bellezza" class="flex items-center gap-1 py-1">
        {Array.from({ length: BEAUTY_MAX }, (_, i) => i + 1).map(n => (
          <button type="button" role="radio" aria-checked={v === n ? 'true' : 'false'} aria-label={`${n} ${n === 1 ? 'stella' : 'stelle'}`}
            class={`text-2xl leading-none w-9 h-9 rounded-lg hover:bg-stone-100 ${n <= v ? 'text-amber-500' : 'text-stone-300'}`}
            onClick={() => onChange(v === n ? undefined : n)}>{n <= v ? '★' : '☆'}</button>
        ))}
      </div>
      <span class="text-xs text-stone-500">{v ? 'Tocca di nuovo l\'ultima stella per togliere il voto' : 'Nessun voto: non compare nella scheda'}</span>
    </div>
  );
}

const overallOptions = [{ value: '', label: '— non indicata —' }, ...OVERALL_GRADES.map(g => ({ value: g, label: `${g} · ${OVERALL_NAMES[overallClass(g)]}` }))];
const commitmentOptions = [{ value: '', label: '— non indicato —' }, ...COMMITMENT.map(g => ({ value: g, label: g }))];
const tiltOptions = [{ value: '', label: '— non indicata (verticale) —' }, ...Object.entries(TILTS).map(([k, deg]) => ({ value: k, label: `${TILT_LABELS[k]} (${deg}°)` }))];
const boltOptions = [{ value: '', label: '— non indicata —' }, ...BOLT_SCALES.map(g => ({ value: g, label: `${g} · ${g.startsWith('S') ? 'via sportiva' : 'via con protezioni da integrare'}` }))];

const clone = v => JSON.parse(JSON.stringify(v ?? null));

function newRoute(store) {
  const maxOrder = Math.max(0, ...store.vie.map(r => r.data.ordine || 0));
  const s = store.settori[0];
  return {
    ordine: maxOrder + 10, type: 'multipitch', sector: s ? s.id : '', sectorLabel: s ? s.data.name : '',
    name: '', openers: '', gradeMax: '', gradeObbl: '', difficultyLevel: 'medio', length: '', pitchesCount: 1,
    protectionType: '', protectionCategory: 'sport', exposure: '', climbTime: '', descentTime: '', gear: '',
    gps: {}, gallery: [], summary: '', approach: '', descent: '',
    sketchParts: [], pitches: [{ num: 'L1', grade: '', length: '', bolts: '', desc: '' }],
  };
}

// Il file YAML della scheda: vedi ../lib/route-data.js (usato anche dai test)
export { buildRouteData } from '../lib/route-data.js';
import { buildRouteData, hiddenTexts } from '../lib/route-data.js';

/** Riassunto dell'avvicinamento per il modulo della scheda */
function approachSummary(d, store) {
  const park = store.punti.find(p => p.id === d.parking);
  const n = (d.approachTrack || []).length;
  const parts = [park ? `Parcheggio ${park.data.code}` : 'Nessun parcheggio scelto', n ? `sentiero di ${n} punti` : 'sentiero non disegnato'];
  if (d.type === 'multipitch' && (d.descentTrack || []).length > 1) parts.push('discesa disegnata');
  if (d.approachTime) parts.push(d.approachTime);
  return parts.join(' · ');
}

export function routePhotoNames(d) {
  const sketch = sketchParts(d).map(p => p.photo);
  const sectors = d.type === 'falesia' ? (d.cragSectors || []).map(s => s.photo) : [];
  return [...new Set([d.photo, ...(d.gallery || []), ...sketch, ...sectors].filter(f => f && f.src).map(f => photoName(f.src)))];
}

/** Una parte dello schizzo disegnata come nella guida (stesso SVG) */
export function SketchPreview({ gh, data, part: k = 0, class: cls = '' }) {
  const [aspect, setAspect] = useState(undefined);
  const part = sketchParts(data)[k];
  if (!part) return <div class={`relative overflow-hidden bg-stone-800 ${cls}`} style="aspect-ratio: 240 / 230" />;
  const svg = renderSketchSvg({ part, pitches: data.pitches || [], style: sketchStyleOf(data), hasPhoto: !!part.photo && !wallShown(part), className: 'absolute inset-0 w-full h-full' });
  return (
    <div class={`relative overflow-hidden bg-stone-800 ${cls}`} style="aspect-ratio: 240 / 230">
      {part.photo && !wallShown(part) && <PhotoThumb gh={gh} name={photoName(part.photo.src)} size="large" style={sketchPhotoStyle(part.photo, aspect)} onAspect={setAspect} />}
      <div class="absolute inset-0" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}

/** Riassunto dello schizzo per il modulo della scheda */
function sketchSummary(d) {
  const parts = sketchParts(d);
  if (!parts.length) return 'Non ancora disegnato.';
  const all = parts.flatMap(p => p.stations);
  const soste = all.filter(s => s.kind === 'sosta').length;
  const calate = all.filter(s => s.kind === 'calata').length;
  const bits = [
    parts.length > 1 ? `${parts.length} parti` : (parts[0].photo ? 'Sulla foto della parete' : 'Sulla parete stilizzata'),
    parts.some(p => p.route.length >= 2) ? 'tracciato disegnato' : 'segmenti tra le soste',
    `${soste} ${soste === 1 ? 'sosta' : 'soste'}`,
  ];
  if (calate) bits.push(`${calate} ${calate === 1 ? 'calata' : 'calate'}`);
  return bits.join(' · ') + '.';
}

export function RouteEditor({ gh, store, save, navigate, setDirty, config, id: routeId }) {
  const entry = store.vie.find(r => r.id === routeId);
  const creating = routeId === 'nuova';
  const [draft, setDraftState] = useState(() => clone(entry ? entry.data : newRoute(store)));
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState('');
  const [gpsOpen, setGpsOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [restored, setRestored] = useState(null);
  // Avviso proposto dalla scheda «Segnalazioni» («Pubblica come avviso»)
  const [prefill] = useState(() => (entry ? takePrefill(entry.id) : null));
  useEffect(() => {
    if (!prefill) return;
    setDraftState(d => ({
      ...d,
      ...(prefill.alert ? { alerts: [prefill.alert, ...(d.alerts || [])] } : {}),
      ...(prefill.gallery?.length ? { gallery: [...(d.gallery || []), ...prefill.gallery] } : {}),
    }));
    setDirty(true);
    const target = prefill.alert ? 'avvisi' : 'e-foto';
    setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }, []);
  // Bozza automatica sul dispositivo
  const draftKey = `vie/${entry ? entry.id : 'nuova'}`;
  const initial = useRef(JSON.stringify(draft));
  const [savedDraft, setSavedDraft] = useState(() => pendingDraft(draftKey, draft));
  useAutosave(draftKey, draft, !savedDraft && JSON.stringify(draft) !== initial.current);
  const sectorIds = store.settori.map(s => s.id);
  const parkingIds = store.punti.filter(p => p.data.kind === 'parcheggio').map(p => p.id);
  // Scheda nascosta: nessun contenuto deve rimandare alla sua pagina (che non c'è)
  const hidden = draft.hidden === true;
  const wasHidden = entry?.data.hidden === true;
  const linkedFrom = useMemo(() => (hidden && entry ? routeLinks(store, entry.id) : []), [hidden, store]);
  const linkProblem = linkedFrom.length
    ? `La scheda è nascosta, ma ${listWords(linkedFrom)} ${linkedFrom.length === 1 ? 'ha' : 'hanno'} un collegamento alla sua pagina: toglilo prima di salvare, altrimenti nella guida porterebbe a una pagina che non c'è.`
    : '';
  const liveErrors = useMemo(() => [...validateRoute(buildRouteData(draft), sectorIds, parkingIds), ...(linkProblem ? [linkProblem] : [])], [draft, linkProblem]);
  const texts = hiddenTexts({ isNew: !entry, wasHidden, hidden, name: draft.name || 'Senza nome' });

  if (!entry && !creating) {
    return <div><p class="mb-4">Questa scheda non esiste.</p><LinkButton href="#/vie">Torna all'elenco</LinkButton></div>;
  }

  const set = patch => { setDraftState(d => ({ ...d, ...patch })); setDirty(true); };
  const multi = draft.type === 'multipitch';

  /** Salva la scheda; con { hidden: undefined } la pubblica nella guida («Pubblica nella guida») */
  async function doSave(patch = {}) {
    const next = { ...draft, ...patch };
    const data = buildRouteData(next);
    const problems = validateRoute(data, sectorIds, parkingIds);
    if (data.hidden && entry) {
      const links = routeLinks(store, entry.id);
      if (links.length) problems.push(`La scheda è nascosta, ma ${listWords(links)} ${links.length === 1 ? 'ha' : 'hanno'} un collegamento alla sua pagina: toglilo prima di salvare, altrimenti nella guida porterebbe a una pagina che non c'è.`);
    }
    setErrors(problems);
    if (problems.length) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const id = entry ? entry.id : slugify(data.name, store.vie.map(r => r.id));
    const path = entry ? entry.path : `${PATHS.vie}/${id}.yaml`;
    const header = entry ? entry.header : `# ${data.name}\n# Il nome del file (${id}) è l'indirizzo della scheda: /via/${id}/`;
    const photos = routePhotoNames(data);
    setBusy('Salvataggio…');
    try {
      await save({
        changes: [{ path, text: stringifyYaml(data, header) }, ...photoChangesFor(photos)],
        message: hiddenTexts({ isNew: !entry, wasHidden, hidden: data.hidden === true, name: data.name }).message,
        photoNames: photos,
        apply: s => ({
          ...s,
          vie: entry
            ? s.vie.map(r => (r.id === id ? { ...r, data } : r))
            : s.vie.concat([{ id, path, data, header }]).sort((a, b) => a.data.ordine - b.data.ordine),
        }),
      });
      setRestored(null);
      clearDraft(draftKey);
      if (Object.keys(patch).length) setDraftState(next);
      initial.current = JSON.stringify(next);
      if (!entry) navigate(`#/vie/${id}`, { force: true });
    } catch (e) {
      setErrors([e.message || String(e)]);
    } finally {
      setBusy('');
    }
  }

  async function doDelete() {
    if (!entry || !confirm(`Eliminare definitivamente la scheda "${entry.data.name}"? Potrai recuperarla solo dalla cronologia di GitHub.`)) return;
    setBusy('Eliminazione…');
    try {
      await save({
        changes: [{ path: entry.path, delete: true }],
        message: `Eliminata scheda: ${entry.data.name}`,
        apply: s => ({ ...s, vie: s.vie.filter(r => r.id !== entry.id) }),
      });
      navigate('#/vie', { force: true });
    } catch (e) {
      setErrors([e.message || String(e)]);
      setBusy('');
    }
  }

  const sectorOptions = store.settori.map(s => ({ value: s.id, label: `${s.data.code}. ${s.data.shortName}` }));
  const changeSector = v => {
    const s = store.settori.find(x => x.id === v);
    const oldDefault = store.settori.find(x => x.id === draft.sector)?.data.name;
    set({ sector: v, ...(s && (!draft.sectorLabel || draft.sectorLabel === oldDefault) ? { sectorLabel: s.data.name } : {}) });
  };

  return (
    <div class="max-w-7xl">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div class="min-w-0">
          <a href="#/vie" class="text-sm font-semibold text-stone-600 no-underline inline-flex items-center gap-1"><Icon d={icons.back} size={16} />Vie e falesie</a>
          <h1 class="text-2xl font-extrabold tracking-tight flex items-center gap-2 min-w-0"><span class="truncate">{draft.name || (creating ? 'Nuova scheda' : 'Senza nome')}</span>{wasHidden && <HiddenBadge class="text-xs" />}</h1>
          {entry && <p class="text-xs text-stone-500 font-mono">/via/{entry.id}/</p>}
        </div>
        <div class="flex flex-wrap gap-2">
          {/* Una scheda nascosta non ha la pagina sul sito: si controlla con «Anteprima» */}
          {entry && !wasHidden && <LinkButton href={`${config.siteUrl}via/${entry.id}/?v=${Date.now()}`} target="_blank" rel="noopener noreferrer">Vedi sul sito ↗</LinkButton>}
          <Button onClick={() => setPreview(true)}><Icon d={icons.search} size={16} />Anteprima</Button>
          <Button variant={hidden ? 'dark' : 'primary'} onClick={() => doSave()} disabled={!!busy}>{busy || texts.label}</Button>
        </div>
      </div>

      {hidden && (
        <section data-hidden-banner aria-label="Scheda nascosta" class="mb-4 rounded-2xl bg-stone-800 text-stone-50 p-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          <div class="flex-[1_1_280px] min-w-0">
            <div class="flex items-center gap-2 font-extrabold text-base"><Icon d={icons.eyeOff} size={20} />Scheda nascosta</div>
            <p class="mt-1 text-[13px] leading-relaxed text-stone-200">
              {!entry ? 'Quando la salvi resta fuori dalla guida: non compare nell\'elenco, sulla mappa, nella ricerca né nel PDF.'
                : !wasHidden ? 'Quando salvi, la scheda esce dalla guida: non comparirà più nell\'elenco, sulla mappa, nella ricerca né nel PDF.'
                : 'È salvata, ma nella guida non compare: né nell\'elenco, né sulla mappa, né nella ricerca o nel PDF. Puoi lavorarci quanto vuoi e controllarla con «Anteprima».'}
            </p>
            {linkProblem && <p role="alert" class="mt-2 rounded-xl bg-amber-100 text-amber-950 px-3 py-2 text-[13px] font-semibold">{linkProblem}</p>}
          </div>
          {/* Una scheda già pubblica appena messa su «Nascosta» torna visibile da «Nella guida» */}
          {(!entry || wasHidden) && <Button variant="primary" class="flex-[1_1_200px] sm:flex-none" onClick={() => doSave({ hidden: undefined })} disabled={!!busy}><Icon d={icons.eye} size={18} />Pubblica nella guida</Button>}
        </section>
      )}

      {errors.length > 0 && <div class="mb-4"><ErrorList errors={errors} /></div>}
      <Completeness draft={draft} id={entry?.id} />
      {savedDraft && (
        <div class="mb-4">
          <DraftBanner
            draft={savedDraft}
            onResume={() => { setDraftState(clone(savedDraft.value)); setSavedDraft(null); setDirty(true); }}
            onDiscard={() => { clearDraft(draftKey); setSavedDraft(null); }}
          />
        </div>
      )}
      {restored && (
        <div role="status" class="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <span>Nel modulo c'è la versione «{restored.message}». Controllala e premi <strong>{texts.label}</strong> per ripristinarla.</span>
          <Button onClick={() => { setDraftState(clone(entry.data)); setRestored(null); setDirty(false); }}>Torna alla versione attuale</Button>
        </div>
      )}

      <div class="flex flex-wrap gap-6 items-start">
        <div class="flex-[999_1_620px] min-w-0 flex flex-col gap-4">
          <Section title="Nella guida" anchor="e-visibilita">
            <div data-visibility class="max-w-md">
              <Segmented label="Nella guida" value={hidden ? 'hidden' : 'visible'} onChange={v => set({ hidden: v === 'hidden' ? true : undefined })} options={[
                { value: 'visible', label: <span class="inline-flex items-center gap-1.5"><Icon d={icons.eye} size={16} />Visibile</span> },
                { value: 'hidden', label: <span class="inline-flex items-center gap-1.5"><Icon d={icons.eyeOff} size={16} />Nascosta</span> },
              ]} />
            </div>
            <p class="mt-2 text-xs text-stone-500">{hidden
              ? 'La vedi solo qui nell\'editor. Serve anche a ritirare per un po\' una scheda già pubblicata.'
              : 'Compare nella guida per tutti. Scegli «Nascosta» per tenerla da parte mentre la prepari.'}</p>
          </Section>

          <Section title="Informazioni principali">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Nome della via" required class="sm:col-span-2"><TextInput value={draft.name} onInput={v => set({ name: v })} /></Field>
              <div class="flex flex-col gap-1.5">
                <span class="text-[13px] font-bold text-stone-700">Tipo <span class="text-rose-700">*</span></span>
                <Segmented label="Tipo" value={draft.type} onChange={v => set({ type: v, ...(v === 'falesia' && !draft.cragRoutes ? { cragRoutes: [] } : {}), ...(v === 'multipitch' && !(draft.pitches || []).length ? { pitches: [{ num: 'L1', grade: '', length: '', bolts: '', desc: '' }] } : {}) })} options={[{ value: 'multipitch', label: 'Multipitch' }, { value: 'falesia', label: 'Falesia' }]} />
              </div>
              <Field label="Settore" required><Select value={draft.sector} onChange={changeSector} options={sectorOptions} /></Field>
              <Field label="Etichetta del settore" required hint="Es. 2.1.2 Penna della Rocca — La Rocca"><TextInput value={draft.sectorLabel} onInput={v => set({ sectorLabel: v })} /></Field>
              <Field label="Apritori / attrezzatori"><TextInput value={draft.openers} onInput={v => set({ openers: v })} /></Field>
              <Field label="Posizione nell'elenco" hint="Le schede sono ordinate per questo numero (10, 20, 30…)"><NumberInput value={draft.ordine} onChange={v => set({ ordine: v })} /></Field>
            </div>
          </Section>

          <Section title="Difficoltà e dati tecnici" anchor="e-tecnici">
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {multi ? (
                <>
                  <Field label="Grado max" required><TextInput mono value={draft.gradeMax} onInput={v => set({ gradeMax: v })} /></Field>
                  <Field label="Grado obbligatorio"><TextInput mono value={draft.gradeObbl} onInput={v => set({ gradeObbl: v })} /></Field>
                </>
              ) : cragStats(draft.cragRoutes) ? (
                <div class="col-span-2 flex flex-col gap-1.5">
                  <span class="text-[13px] font-bold text-stone-700">Gradi</span>
                  <GradeRange stats={cragStats(draft.cragRoutes)} />
                  <span class="text-xs text-stone-500">Dalla via più facile alla più difficile: si calcolano da soli dall'elenco qui sotto.</span>
                </div>
              ) : (
                <Field label="Grado della falesia" required class="col-span-2" hint="Solo se l'elenco vie è vuoto (es. N.D.). Con l'elenco, i gradi si calcolano da soli."><TextInput mono value={draft.gradeMax} onInput={v => set({ gradeMax: v })} /></Field>
              )}
              <Field label="Difficoltà" required><Select value={draft.difficultyLevel} onChange={v => set({ difficultyLevel: v })} options={[{ value: 'facile', label: 'Facile' }, { value: 'medio', label: 'Media' }, { value: 'difficile', label: 'Difficile' }]} /></Field>
              <div class="flex flex-col gap-1.5">
                <span class="text-[13px] font-bold text-stone-700">Protezione <span class="text-rose-700">*</span></span>
                <Segmented label="Protezione" value={draft.protectionCategory} onChange={v => set({ protectionCategory: v })} options={[{ value: 'sport', label: 'Sportiva' }, { value: 'trad', label: 'Trad' }]} />
              </div>
              {!multi && (draft.cragRoutes || []).length > 0 ? (
                <div class="flex flex-col gap-1.5">
                  <span class="text-[13px] font-bold text-stone-700">Vie</span>
                  <span class="font-bold text-sm py-2">{cragLength(draft.cragRoutes, draft.length)}</span>
                  <span class="text-xs text-stone-500">Calcolato dall'elenco vie</span>
                </div>
              ) : (
                <Field label="Sviluppo" hint={multi ? undefined : 'Con l\'elenco vie si calcola da solo'}><TextInput value={draft.length} onInput={v => set({ length: v })} /></Field>
              )}
              <Field label="Esposizione"><TextInput value={draft.exposure} onInput={v => set({ exposure: v })} /></Field>
              {multi ? (
                <>
                  <Field label="Tempo di salita"><TextInput value={draft.climbTime} onInput={v => set({ climbTime: v })} /></Field>
                  <Field label="Discesa (tempo)"><TextInput value={draft.descentTime} onInput={v => set({ descentTime: v })} /></Field>
                </>
              ) : (
                <>
                  <Field label="Stagione"><TextInput value={draft.season} onInput={v => set({ season: v })} /></Field>
                  <Field label="Quota / avvicinamento"><TextInput value={draft.altitude} onInput={v => set({ altitude: v })} /></Field>
                </>
              )}
              <Field label="Tipo di chiodatura" class="col-span-2"><TextInput value={draft.protectionType} onInput={v => set({ protectionType: v })} /></Field>
              <Field label="Materiale" class="col-span-2"><TextInput value={draft.gear} onInput={v => set({ gear: v })} /></Field>
              {!multi && <Field label="Numero di tiri"><NumberInput value={draft.pitchesCount} onChange={v => set({ pitchesCount: v })} /></Field>}
            </div>
            <h3 class="mt-6 mb-1 text-sm font-bold text-stone-800">Altre informazioni</h3>
            <p class="mb-3 text-xs text-stone-500">Facoltative: i campi lasciati vuoti non compaiono nella scheda.</p>
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {multi && (
                <>
                  <Field label="Difficoltà complessiva"><Select value={draft.overallGrade || ''} onChange={v => set({ overallGrade: v || undefined })} options={overallOptions} /></Field>
                  <Field label="Impegno"><Select value={draft.commitment || ''} onChange={v => set({ commitment: v || undefined })} options={commitmentOptions} /></Field>
                  <Field label="Scala della chiodatura" hint="S = sportiva, R = da integrare"><Select value={draft.boltScale || ''} onChange={v => set({ boltScale: v || undefined })} options={boltOptions} /></Field>
                </>
              )}
              <StarPicker value={draft.beauty} onChange={v => set({ beauty: v })} />
              {multi && (
                <>
                  <Field label="Dislivello della via"><TextInput value={draft.wallHeight || ''} onInput={v => set({ wallHeight: v })} placeholder="es. 180 m" /></Field>
                  <Field label="Quota attacco"><TextInput value={draft.altitude || ''} onInput={v => set({ altitude: v })} placeholder="es. 850 m" /></Field>
                  <Field label="Periodo consigliato"><TextInput value={draft.season || ''} onInput={v => set({ season: v })} /></Field>
                  <Field label="Anno di apertura"><NumberInput value={draft.firstAscentYear} onChange={v => set({ firstAscentYear: v })} /></Field>
                  <Field label="Corda"><TextInput value={draft.rope || ''} onInput={v => set({ rope: v })} placeholder="es. 2 × 60 m" /></Field>
                  <Field label="Soste"><TextInput value={draft.belays || ''} onInput={v => set({ belays: v })} /></Field>
                </>
              )}
              <Field label="Roccia"><TextInput value={draft.rock || ''} onInput={v => set({ rock: v })} /></Field>
              <Field label="Inclinazione" hint="Serve al calcolo delle condizioni della roccia"><Select value={draft.inclination || ''} onChange={v => set({ inclination: v || undefined })} options={tiltOptions} data-inclination /></Field>
              <Field label="Informazioni verificate il"><input type="date" class="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-[15px] text-stone-900 min-h-[44px] focus:outline-none focus:border-orange-600 focus:ring-2 focus:ring-orange-200" value={draft.checkedOn ? String(draft.checkedOn).slice(0, 10) : ''} onInput={e => set({ checkedOn: e.currentTarget.value || undefined })} /></Field>
              {multi && <Field label="Via di fuga / ritirata" class="col-span-2 lg:col-span-4"><TextInput value={draft.retreat || ''} onInput={v => set({ retreat: v })} /></Field>}
            </div>
          </Section>

          <Section title="Descrizione e avvicinamento" anchor="e-descr" actions={<Button variant="blue" onClick={() => setGpsOpen(true)}><Icon d={icons.pin} size={16} />Scegli il punto sulla mappa</Button>}>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="Descrizione breve" class="sm:col-span-3" hint="Appare nell'elenco e in cima alla scheda"><TextArea value={draft.summary} onInput={v => set({ summary: v })} /></Field>
              <Field label="Latitudine"><NumberInput value={draft.gps?.lat} onChange={v => set({ gps: { ...draft.gps, lat: v } })} /></Field>
              <Field label="Longitudine"><NumberInput value={draft.gps?.lng} onChange={v => set({ gps: { ...draft.gps, lng: v } })} /></Field>
              <Field label="Nota sul punto"><TextInput value={draft.gps?.note} onInput={v => set({ gps: { ...draft.gps, note: v } })} /></Field>
              <HorizonField draft={draft} set={set} />
              <Field label="Avvicinamento" class="sm:col-span-3"><TextArea value={draft.approach} onInput={v => set({ approach: v })} /></Field>
              <Field label="Discesa / calata" class="sm:col-span-3"><TextArea value={draft.descent} onInput={v => set({ descent: v })} /></Field>
            </div>
          </Section>

          {multi ? (
            <Section title={`Tiri (${(draft.pitches || []).length})`}>
              <Repeater
                items={draft.pitches || []}
                // Tiri eliminati o spostati: le soste dello schizzo seguono il loro tiro
                onChange={v => set({ pitches: v, sketchParts: remapStations(sketchParts(draft), pitchMapping(draft.pitches || [], v)) })}
                itemLabel={i => `tiro ${i + 1}`}
                addLabel="Aggiungi tiro"
                newItem={i => ({ num: `L${i + 1}`, grade: '', length: '', bolts: '', desc: '' })}
                renderItem={(p, upd) => (
                  <div class="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <Field label="Tiro"><TextInput value={p.num} onInput={v => upd({ ...p, num: v })} /></Field>
                    <Field label="Grado"><TextInput mono value={p.grade} onInput={v => upd({ ...p, grade: v })} /></Field>
                    <Field label="Lunghezza"><TextInput value={p.length} onInput={v => upd({ ...p, length: v })} /></Field>
                    <Field label="Protezioni"><TextInput value={p.bolts} onInput={v => upd({ ...p, bolts: v })} /></Field>
                    <Field label="Descrizione" class="col-span-2 md:col-span-4"><TextArea rows={2} value={p.desc} onInput={v => upd({ ...p, desc: v })} /></Field>
                  </div>
                )}
              />
            </Section>
          ) : (
            <>
            {cragStats(draft.cragRoutes) && (
              <Section title="Vie per grado">
                <GradeChart cragRoutes={draft.cragRoutes} />
              </Section>
            )}
            <Section anchor="e-vie" title={`Vie della falesia (${(draft.cragRoutes || []).length})`}>
              <Repeater
                items={draft.cragRoutes || []}
                onChange={v => set({ cragRoutes: v })}
                itemLabel={i => `via ${i + 1}`}
                addLabel="Aggiungi via"
                empty="Nessuna via tabellata."
                newItem={() => ({ name: '', grade: '', meters: '-', stars: '' })}
                renderItem={(c, upd) => (
                  <div class="grid grid-cols-2 md:grid-cols-5 gap-2.5">
                    <Field label="Nome" class="col-span-2"><TextInput value={c.name} onInput={v => upd({ ...c, name: v })} /></Field>
                    <Field label="Grado"><TextInput mono value={c.grade} onInput={v => upd({ ...c, grade: v })} /></Field>
                    <Field label="Metri"><TextInput value={c.meters} onInput={v => upd({ ...c, meters: v })} /></Field>
                    <Field label="Bellezza" hint="Es. +++"><TextInput mono value={c.stars} onInput={v => upd({ ...c, stars: v })} /></Field>
                    <Field label="Settore (facoltativo)" class="col-span-2 md:col-span-5" hint="Scegli dall'elenco o scrivine uno nuovo"><TextInput list="crag-sector-names" value={c.sectorTag} onInput={v => upd({ ...c, sectorTag: v || undefined })} /></Field>
                  </div>
                )}
              />
              <SectorNamesList draft={draft} />
            </Section>
            <Section title={`Settori della falesia (${cragSectorList(draft).filter(s => !s.other).length})`}>
              <CragSectorsEditor gh={gh} store={store} draft={draft} set={set} />
            </Section>
            </>
          )}

          <Section title={multi ? 'Avvicinamento e discesa sulla mappa' : 'Avvicinamento sulla mappa'}>
            <div class="flex flex-wrap gap-4 items-center">
              <p class="flex-1 min-w-[220px] text-sm text-stone-600">{approachSummary(draft, store)}</p>
              {entry
                ? <LinkButton variant="dark" href={`#/vie/${entry.id}/avvicinamento`}><Icon d={icons.route} size={16} />{multi ? 'Disegna accesso e discesa' : 'Disegna il sentiero'}</LinkButton>
                : <span class="text-xs text-stone-500">Salva la scheda per disegnare il sentiero.</span>}
            </div>
          </Section>

          {multi && (
            <Section title="Schizzo delle soste">
              <div class="flex flex-wrap gap-4 items-center">
                <SketchPreview gh={gh} data={draft} class="w-32 rounded-xl shrink-0" />
                <p class="flex-1 min-w-[220px] text-sm text-stone-600">{sketchSummary(draft)}</p>
                {entry
                  ? <LinkButton variant="dark" href={`#/vie/${entry.id}/schizzo`}>Modifica lo schizzo</LinkButton>
                  : <span class="text-xs text-stone-500">Salva la scheda per disegnare lo schizzo.</span>}
              </div>
            </Section>
          )}

          <Section title="Avvisi sulle condizioni" anchor="avvisi">
            {prefill?.alert && <p data-prefill-alert class="text-sm rounded-xl bg-orange-50 border border-orange-200 text-orange-900 px-3 py-2 mb-3">Ho aggiunto in cima un avviso preso dalla segnalazione. <strong>Rileggilo e correggilo</strong> (il testo è di chi l'ha scritta), poi salva. Dopo, archivia la segnalazione.</p>}
            <p class="text-sm text-stone-600 mb-3">Compaiono in evidenza sulla scheda, nell'elenco e nella home: chiodatura rifatta, sentiero franato, divieti per nidificazione… Con una data di fine spariscono da soli.</p>
            <Repeater
              items={draft.alerts || []}
              onChange={v => set({ alerts: v })}
              itemLabel={i => `avviso ${i + 1}`}
              addLabel="Aggiungi avviso"
              empty="Nessun avviso."
              newItem={() => ({ date: localDay(), level: 'attenzione', text: '' })}
              renderItem={(a, upd) => (
                <div class="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  <Field label="Data" required><input type="date" class="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 min-h-[44px] text-[15px]" value={a.date || ''} onInput={e => upd({ ...a, date: e.currentTarget.value })} /></Field>
                  <Field label="Tipo"><Select value={a.level || 'info'} onChange={v => upd({ ...a, level: v })} options={[{ value: 'info', label: 'ℹ️ Informazione' }, { value: 'attenzione', label: '⚠️ Attenzione' }, { value: 'chiusa', label: '⛔ Via chiusa / divieto' }]} /></Field>
                  <Field label="Valido fino al" hint="Facoltativo"><input type="date" class="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 min-h-[44px] text-[15px]" value={a.until || ''} onInput={e => upd({ ...a, until: e.currentTarget.value || undefined })} /></Field>
                  <Field label="Testo dell'avviso" required class="col-span-2 md:col-span-3"><TextArea rows={2} value={a.text} onInput={v => upd({ ...a, text: v })} /></Field>
                </div>
              )}
            />
          </Section>

          <Section title="Foto" anchor="e-foto">
            {prefill?.gallery?.length > 0 && <p data-prefill-photo class="text-sm rounded-xl bg-orange-50 border border-orange-200 text-orange-900 px-3 py-2 mb-3">Ho aggiunto in fondo alla galleria {prefill.gallery.length === 1 ? 'la foto presa' : `${prefill.gallery.length} foto prese`} dalla segnalazione. <strong>Controlla la didascalia</strong>, poi salva: solo allora la foto entra nella guida. Le foto delle segnalazioni sono di 2048 px: per la galleria vanno bene, per disegnare lo schizzo è meglio una foto originale.</p>}
            <div class="flex flex-col gap-5">
              <PhotoField gh={gh} store={store} label="Foto principale" value={draft.photo} onChange={v => set({ photo: v })} />
              <div class="flex flex-col gap-2">
                <span class="text-[13px] font-bold text-stone-700">Galleria</span>
                <Repeater
                  items={draft.gallery || []}
                  onChange={v => set({ gallery: v })}
                  itemLabel={i => `foto ${i + 1} della galleria`}
                  addLabel="Aggiungi foto alla galleria"
                  empty="Nessuna foto in galleria."
                  newItem={() => ({ src: '', caption: '' })}
                  renderItem={(g, upd) => <PhotoField gh={gh} store={store} label="" allowRemove={false} value={g.src ? g : undefined} onChange={v => upd(v || { src: '', caption: '' })} />}
                />
              </div>
            </div>
          </Section>

          {entry && (
            <HistoryPanel
              gh={gh}
              path={entry.path}
              describe={text => changedFields(buildRouteData(parseYamlFile(text).data), buildRouteData(draft), ROUTE_FIELD_LABELS)}
              onRestore={(text, v) => { setDraftState(clone(parseYamlFile(text).data)); setRestored(v); setDirty(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
            />
          )}

          {entry && (
            <div class="pt-2">
              <Button variant="danger" onClick={doDelete} disabled={!!busy}><Icon d={icons.trash} size={16} />Elimina questa scheda</Button>
            </div>
          )}
        </div>

        <aside class="flex-[1_1_320px] max-w-md w-full flex flex-col gap-4 lg:sticky lg:top-24">
          <div class="bg-white border border-stone-200 rounded-2xl p-4">
            <div class="text-[11px] font-bold tracking-wider uppercase text-stone-500 mb-2.5">Anteprima nell'elenco</div>
            <div class="border border-stone-200 rounded-2xl p-4">
              <div class="flex justify-between gap-2 mb-1.5">
                <span class="text-[11px] font-bold tracking-wide uppercase text-stone-500 line-clamp-1">{draft.sectorLabel}</span>
                <span class={`font-mono text-xs font-bold px-2 py-0.5 rounded-lg border whitespace-nowrap ${multi ? gradeColors(draft.gradeMax) : 'bg-stone-50 text-stone-800 border-stone-200'}`}>{(multi ? draft.gradeMax : gradeInfo(draft).label) || '—'}</span>
              </div>
              <div class="text-base font-extrabold mb-1">{draft.name || 'Senza nome'}</div>
              <p class="text-[13px] text-stone-600 line-clamp-2 mb-3">{draft.summary}</p>
              <div class="flex gap-2 items-center pt-2.5 border-t border-stone-100 text-xs">
                <span class={`font-bold px-2 py-0.5 rounded-md ${multi ? 'bg-orange-50 text-orange-800' : 'bg-blue-50 text-blue-700'}`}>
                  {multi ? `${(draft.pitches || []).length} ${(draft.pitches || []).length === 1 ? 'tiro' : 'tiri'}` : 'Falesia'}
                </span>
                <span class="font-semibold text-stone-500">{multi ? draft.length : cragLength(draft.cragRoutes || [], draft.length)}</span>
              </div>
            </div>
          </div>
          <div class="bg-white border border-stone-200 rounded-2xl p-4">
            <div class="text-[11px] font-bold tracking-wider uppercase text-stone-500 mb-2.5">Controlli prima della pubblicazione</div>
            {liveErrors.length === 0
              ? <p class="flex items-center gap-2 text-sm text-emerald-800"><span class="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center"><Icon d={icons.check} size={14} stroke={3} /></span>Tutto a posto</p>
              : <ul class="flex flex-col gap-2 text-sm">{liveErrors.map(e => <li class="flex gap-2"><span class="shrink-0 w-6 h-6 rounded-full bg-rose-100 text-rose-700 font-extrabold flex items-center justify-center" aria-hidden="true">!</span><span class="text-stone-700">{e}</span></li>)}</ul>}
          </div>
          <div class="bg-stone-900 text-stone-200 rounded-2xl p-4 text-[13px] leading-relaxed">
            <div class="font-extrabold text-white mb-1">Cosa succede quando salvi</div>
            L'editor aggiorna <span class="font-mono text-xs text-orange-300">{entry ? entry.path.replace('src/content/', '') : 'una nuova scheda'}</span> su GitHub. {hidden
              ? 'La scheda resta nascosta: nella guida non compare finché non premi «Pubblica nella guida».'
              : 'Il sito si ricostruisce e si aggiorna in pochi minuti: quando l\'indicatore in alto diventa verde, «Vedi sul sito» mostra la nuova versione.'}
          </div>
        </aside>
      </div>

      {preview && <RoutePreviewDialog gh={gh} data={buildRouteData(draft)} onClose={() => setPreview(false)} />}

      <MobileSaveBar onSave={() => doSave()} busy={busy} label={texts.label} variant={hidden ? 'dark' : 'primary'} />

      {gpsOpen && (
        <GpsPickerDialog
          lat={draft.gps?.lat}
          lng={draft.gps?.lng}
          center={store.guida?.data.mapCenter || { lat: 42.6075, lng: 12.6065, zoom: 14 }}
          onClose={() => setGpsOpen(false)}
          onPick={(lat, lng) => { set({ gps: { ...draft.gps, lat, lng } }); setGpsOpen(false); }}
        />
      )}
    </div>
  );
}

/** Lista di controllo: cosa manca alla scheda. Tocca una voce per andare al campo. */
function Completeness({ draft, id }) {
  const c = completeness(draft);
  const full = c.done === c.total;
  const go = item => {
    if (item.page) { if (id) location.hash = `#/vie/${encodeURIComponent(id)}/${item.page}`; return; }
    document.getElementById(item.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <details data-completeness class={`mb-4 rounded-2xl border p-4 ${full ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-stone-200'}`} open={!full && c.done < c.total - 3}>
      <summary class="cursor-pointer flex flex-wrap items-center gap-3 text-sm font-extrabold">
        <span>Scheda completa: <span data-completeness-score>{c.done} su {c.total}</span></span>
        <span class="flex-1 min-w-[120px] max-w-xs h-2 rounded-full bg-stone-200 overflow-hidden" aria-hidden="true"><span class={`block h-full rounded-full ${full ? 'bg-emerald-600' : 'bg-orange-600'}`} style={`width:${Math.round(c.done / c.total * 100)}%`} /></span>
        {!full && <span class="font-semibold text-stone-500">Manca: {c.missing.map(m => m.label.toLowerCase()).join(', ')}</span>}
      </summary>
      <ul class="mt-3 grid sm:grid-cols-2 gap-1.5">
        {c.items.map(item => (
          <li>
            <button type="button" onClick={() => go(item)} disabled={!!item.page && !id} class="w-full text-left flex items-center gap-2 rounded-xl px-3 py-2 min-h-[40px] text-sm hover:bg-stone-100 disabled:opacity-60">
              <span aria-hidden="true" class={`w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-[11px] font-bold ${item.done ? 'bg-emerald-600 text-white' : 'border-2 border-stone-300'}`}>{item.done ? '✓' : ''}</span>
              <span class={item.done ? 'text-stone-500' : 'font-bold text-stone-900'}>{item.label}</span>
              <span class="sr-only">{item.done ? ' (fatto)' : ' (manca)'}</span>
              {item.page && <span class="ml-auto text-xs text-stone-400">{item.page === 'schizzo' ? 'Schizzo →' : 'Mappa →'}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p class="mt-2 text-[11px] text-stone-500">Sono le informazioni che servono di più a chi va ad arrampicare: con queste la scheda mostra sole, meteo, distanza e tempi, e si può ordinare nell'elenco.</p>
    </details>
  );
}
