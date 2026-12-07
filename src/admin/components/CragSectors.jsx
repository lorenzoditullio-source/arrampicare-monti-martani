// Settori di una falesia nell'editor: nome, posizione sulla mappa, esposizione, sole,
// tempo dal parcheggio, indicazioni e foto. I settori scritti nelle vie compaiono da
// soli; cambiare il nome di un settore lo cambia anche nelle sue vie.
// Vedi src/lib/crag-sectors.js
import { useState } from 'preact/hooks';
import { Button, Field, Icon, icons, Repeater, TextArea, TextInput } from './ui.jsx';
import { PhotoField } from './PhotoPicker.jsx';
import { GpsPickerDialog } from './GpsPicker.jsx';
import { cragSectorList, hasGps, sectorKey } from '../../lib/crag-sectors.js';
import { cleanTopo } from '../../lib/topo.js';
import { TopoEditorDialog } from './TopoEditor.jsx';

const FIELDS = ['name', 'gps', 'exposure', 'sun', 'approachTime', 'approach', 'photo'];
const pick = s => Object.fromEntries(FIELDS.filter(k => s[k] !== undefined).map(k => [k, s[k]]));

/** Nome del settore: si conferma uscendo dal campo (o con Invio), così le vie cambiano una volta sola */
function SectorName({ value, onCommit }) {
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) { setShown(value); setText(value); }
  const commit = () => { if (text !== value && !onCommit(text)) setText(value); };
  return (
    <TextInput
      value={text}
      onInput={setText}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      aria-label="Nome del settore"
    />
  );
}

/** Nomi dei settori per il campo «Settore» di ogni via */
export function SectorNamesList({ draft }) {
  const names = cragSectorList(draft).filter(s => !s.other).map(s => s.name);
  return <datalist id="crag-sector-names">{names.map(n => <option value={n} />)}</datalist>;
}

export function CragSectorsEditor({ gh, store, draft, set }) {
  const [gpsFor, setGpsFor] = useState(null);
  const [topoFor, setTopoFor] = useState(null);
  const list = cragSectorList(draft).filter(s => !s.other);
  const items = list.map(s => ({ ...pick(s), _key: s.key, _routes: s.routes }));
  const routes = draft.cragRoutes || [];
  const save = (next, nextRoutes = routes) => set({ cragSectors: next.map(pick), cragRoutes: nextRoutes });

  const onChange = next => {
    // Settori eliminati: le loro vie restano senza settore (con conferma)
    const keys = new Set(next.map(s => s._key).filter(Boolean));
    const removed = items.filter(s => !keys.has(s._key));
    const orphans = removed.reduce((n, s) => n + s._routes.length, 0);
    if (orphans && !window.confirm(`Eliminare il settore «${removed.map(s => s.name).join('», «')}»? ${orphans === 1 ? 'La sua via resterà' : `Le sue ${orphans} vie resteranno`} senza settore.`)) return;
    const gone = new Set(removed.map(s => s._key));
    save(next, gone.size ? routes.map(r => (gone.has(sectorKey(r.sectorTag)) ? (({ sectorTag, ...rest }) => rest)(r) : r)) : routes);
  };

  const rename = (i, text) => {
    const name = text.trim().replace(/\s+/g, ' ');
    const old = items[i];
    if (!name) { window.alert('Il settore deve avere un nome.'); return false; }
    const key = sectorKey(name);
    if (key !== old._key && items.some(s => s._key === key)) { window.alert(`C'è già un settore «${name}».`); return false; }
    const next = items.map((s, k) => (k === i ? { ...s, name, _key: key } : s));
    save(next, routes.map(r => (sectorKey(r.sectorTag) === old._key ? { ...r, sectorTag: name } : r)));
    return true;
  };

  const newName = () => {
    let n = items.length + 1;
    while (items.some(s => s._key === sectorKey(`Settore ${n}`))) n++;
    return `Settore ${n}`;
  };

  const target = gpsFor !== null ? items.find(s => s._key === gpsFor) : null;
  const center = (target && hasGps(target) && { ...target.gps, zoom: 17 })
    || (typeof draft.gps?.lat === 'number' && typeof draft.gps?.lng === 'number' && { lat: draft.gps.lat, lng: draft.gps.lng, zoom: 17 })
    || store.guida?.data.mapCenter || { lat: 42.6075, lng: 12.6065, zoom: 14 };

  return (
    <div class="flex flex-col gap-3">
      <p class="text-sm text-stone-600">
        Ogni settore ha un numero (l'ordine di questo elenco) e nella guida ha un segnaposto sulla mappa e una sua scheda.
        Le vie si numerano da sinistra a destra nell'ordine dell'elenco «Vie della falesia»: per cambiare il numero di una via spostala lì.
        Per mettere una via in un settore scrivi il nome del settore nel campo «Settore» della via.
      </p>
      <Repeater
        items={items}
        onChange={onChange}
        itemLabel={i => `settore ${items[i]?.name || i + 1}`}
        addLabel="Aggiungi settore"
        empty="Nessun settore: tutte le vie sono in un unico posto."
        newItem={() => ({ name: newName(), _key: sectorKey(newName()), _routes: [] })}
        renderItem={(s, upd, i) => (
          <div class="flex flex-col gap-2.5" data-sector-editor={s._key}>
            <div class="flex items-center gap-2.5">
              <span class="shrink-0 w-8 h-8 rounded-full bg-stone-900 text-white font-extrabold text-sm flex items-center justify-center" aria-hidden="true">{i + 1}</span>
              <div class="flex-1 min-w-0"><SectorName value={s.name} onCommit={text => rename(i, text)} /></div>
            </div>
            <p class="text-xs text-stone-500">
              {s._routes.length
                ? <>{s._routes.length} {s._routes.length === 1 ? 'via' : 'vie'}: {s._routes.map(x => `${x.num} ${x.route.name || 'senza nome'}`).join(' · ')}</>
                : 'Nessuna via: scrivi questo nome nel campo «Settore» delle sue vie.'}
            </p>
            <div class="grid grid-cols-2 md:grid-cols-3 gap-2.5">
              <Field label="Esposizione"><TextInput value={s.exposure} onInput={v => upd({ ...s, exposure: v })} placeholder="es. Sud-Est" /></Field>
              <Field label="Sole"><TextInput value={s.sun} onInput={v => upd({ ...s, sun: v })} placeholder="es. fino alle 13" /></Field>
              <Field label="Dal parcheggio"><TextInput value={s.approachTime} onInput={v => upd({ ...s, approachTime: v })} placeholder="es. 12 min" /></Field>
              <Field label="Come arrivare al settore" class="col-span-2 md:col-span-3"><TextArea rows={2} value={s.approach} onInput={v => upd({ ...s, approach: v })} /></Field>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-[13px] font-bold text-stone-700">Posizione:</span>
              <span class="font-mono text-sm text-stone-700">{hasGps(s) ? `${s.gps.lat.toFixed(5)}, ${s.gps.lng.toFixed(5)}` : 'non segnata'}</span>
              <Button variant="blue" onClick={() => setGpsFor(s._key)}><Icon d={icons.pin} size={16} />{hasGps(s) ? 'Cambia sulla mappa' : 'Segna sulla mappa'}</Button>
              {hasGps(s) && <Button onClick={() => upd({ ...s, gps: undefined })}>Togli</Button>}
            </div>
            <PhotoField gh={gh} store={store} label="Foto del settore" value={s.photo} onChange={v => upd({ ...s, photo: v })} />
            {s.photo?.src ? (
              <div class="flex flex-wrap items-center gap-3">
                <Button variant="dark" onClick={() => setTopoFor(s._key)} data-topo-open={s._key}><Icon d={icons.route} size={16} />Disegna le vie sulla foto</Button>
                <span class="text-xs text-stone-500">{s._routes.filter(x => cleanTopo(x.route.topo).length).length} di {s._routes.length} vie disegnate</span>
              </div>
            ) : s._routes.length > 0 && <p class="text-xs text-stone-500">Con la foto del settore puoi disegnare le vie numerate, come nelle guide di carta.</p>}
          </div>
        )}
      />
      {topoFor !== null && (
        <TopoEditorDialog gh={gh} draft={draft} sectorKey={topoFor} onChange={next => set({ cragRoutes: next })} onClose={() => setTopoFor(null)} />
      )}
      {target && (
        <GpsPickerDialog
          lat={target.gps?.lat}
          lng={target.gps?.lng}
          center={center}
          onClose={() => setGpsFor(null)}
          onPick={(lat, lng) => { save(items.map(s => (s._key === gpsFor ? { ...s, gps: { lat, lng } } : s))); setGpsFor(null); }}
        />
      )}
    </div>
  );
}
