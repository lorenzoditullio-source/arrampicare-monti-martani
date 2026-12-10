// Settori (nome, esposizione, avvicinamento, parcheggio, presentazione e avvertenza):
// modifica, creazione, eliminazione.
import { useState } from 'preact/hooks';
import { Button, ErrorList, Field, Icon, icons, NumberInput, Section, TextArea, TextInput } from './ui.jsx';
import { validateSector } from '../lib/validate.js';
import { PATHS, slugify, stringifyYaml } from '../lib/content.js';

const FIELDS = ['ordine', 'code', 'name', 'shortName', 'exposure', 'approachTime', 'parkingName'];
const TEXTS = ['description', 'warning'];
// I testi facoltativi vuoti non vengono scritti nel file
const pick = d => ({
  ...Object.fromEntries(FIELDS.map(k => [k, d[k]])),
  ...Object.fromEntries(TEXTS.map(k => [k, (d[k] || '').trim()]).filter(([, v]) => v)),
});

function SectorForm({ data, set }) {
  return (
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Field label="Codice" required hint="Es. 5 (compare nel riquadro arancione)"><TextInput value={data.code} onInput={v => set({ code: v })} /></Field>
      <Field label="Nome breve" required hint="Nei menu e nei filtri"><TextInput value={data.shortName} onInput={v => set({ shortName: v })} /></Field>
      <Field label="Nome completo" required class="col-span-2"><TextInput value={data.name} onInput={v => set({ name: v })} /></Field>
      <Field label="Esposizione" required><TextInput value={data.exposure} onInput={v => set({ exposure: v })} /></Field>
      <Field label="Avvicinamento" required hint="Es. 15–25 min"><TextInput value={data.approachTime} onInput={v => set({ approachTime: v })} /></Field>
      <Field label="Parcheggio" required class="col-span-2"><TextInput value={data.parkingName} onInput={v => set({ parkingName: v })} /></Field>
      <Field label="Posizione" hint="Ordine nella guida (10, 20, 30…)"><NumberInput value={data.ordine} onChange={v => set({ ordine: v })} /></Field>
      <Field label="Descrizione" class="col-span-2 md:col-span-4" hint="Compare in cima all'elenco vie quando si sceglie il settore. Lascia una riga vuota tra i paragrafi; **grassetto** e *corsivo*.">
        <TextArea rows={6} value={data.description || ''} onInput={v => set({ description: v })} />
      </Field>
      <Field label="Avvertenza" class="col-span-2 md:col-span-4" hint="Facoltativa: un avviso importante sul settore, mostrato in un riquadro giallo (es. una zona con accesso vietato).">
        <TextArea rows={2} value={data.warning || ''} onInput={v => set({ warning: v })} />
      </Field>
    </div>
  );
}

function SectorCard({ entry, usage, save, setDirty }) {
  const [data, setData] = useState(() => ({ ...entry.data }));
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const set = patch => { setData(d => ({ ...d, ...patch })); setChanged(true); setDirty(true); };
  const inUse = usage.routes + usage.points > 0;

  async function doSave() {
    const problems = validateSector(data);
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      const out = pick(data);
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(out, entry.header) }],
        message: `Aggiornato settore: ${out.shortName}`,
        apply: s => ({ ...s, settori: s.settori.map(x => (x.id === entry.id ? { ...x, data: out } : x)) }),
      });
      setChanged(false);
    } catch (e) { setErrors([e.message || String(e)]); }
    setBusy(false);
  }

  async function doDelete() {
    if (inUse) return;
    if (!confirm(`Eliminare il settore "${entry.data.shortName}"?`)) return;
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, delete: true }],
        message: `Eliminato settore: ${entry.data.shortName}`,
        apply: s => ({ ...s, settori: s.settori.filter(x => x.id !== entry.id) }),
      });
    } catch (e) { setErrors([e.message || String(e)]); setBusy(false); }
  }

  return (
    <Section
      title={`${data.code}. ${data.shortName}`}
      actions={<span class="text-xs text-stone-500">{usage.routes} schede · {usage.points} punti mappa · identificativo <span class="font-mono">{entry.id}</span></span>}
    >
      <SectorForm data={data} set={set} />
      {errors.length > 0 && <div class="mt-3"><ErrorList errors={errors} /></div>}
      <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-col gap-1">
          <Button variant="danger" onClick={doDelete} disabled={busy || inUse}><Icon d={icons.trash} size={16} />Elimina settore</Button>
          {inUse && <span class="text-xs text-stone-500">Per eliminarlo, prima sposta in un altro settore le sue schede e i suoi punti mappa.</span>}
        </div>
        <Button variant="primary" onClick={doSave} disabled={busy || !changed}>{busy ? 'Salvataggio…' : 'Salva settore'}</Button>
      </div>
    </Section>
  );
}

function NewSectorCard({ store, save, setDirty, onDone }) {
  const maxOrder = Math.max(0, ...store.settori.map(s => s.data.ordine || 0));
  const nextCode = String(Math.max(0, ...store.settori.map(s => parseInt(s.data.code, 10) || 0)) + 1);
  const [data, setData] = useState({ ordine: maxOrder + 10, code: nextCode, name: '', shortName: '', exposure: '', approachTime: '', parkingName: '', description: '', warning: '' });
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = patch => { setData(d => ({ ...d, ...patch })); setDirty(true); };
  const id = slugify(data.shortName || data.name || 'settore', store.settori.map(s => s.id));

  async function doSave() {
    const problems = validateSector(data);
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    const out = pick(data);
    const path = `${PATHS.settori}/${id}.yaml`;
    const header = `# Settore "${out.shortName}". Il nome del file (${id}) è l'identificativo usato dalle vie.`;
    try {
      await save({
        changes: [{ path, text: stringifyYaml(out, header) }],
        message: `Nuovo settore: ${out.shortName}`,
        apply: s => ({ ...s, settori: s.settori.concat([{ id, path, header, data: out }]).sort((a, b) => a.data.ordine - b.data.ordine) }),
      });
      onDone();
    } catch (e) { setErrors([e.message || String(e)]); setBusy(false); }
  }

  return (
    <Section title="Nuovo settore" class="border-orange-300">
      <SectorForm data={data} set={set} />
      <p class="mt-3 text-xs text-stone-500">Identificativo: <span class="font-mono">{id}</span> (ricavato dal nome breve, non si potrà cambiare)</p>
      {errors.length > 0 && <div class="mt-3"><ErrorList errors={errors} /></div>}
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <Button onClick={() => { setDirty(false); onDone(); }} disabled={busy}>Annulla</Button>
        <Button variant="primary" onClick={doSave} disabled={busy}>{busy ? 'Salvataggio…' : 'Crea settore'}</Button>
      </div>
    </Section>
  );
}

export function SectorsEditor({ store, save, setDirty }) {
  const [adding, setAdding] = useState(false);
  const usage = id => ({
    routes: store.vie.filter(r => r.data.sector === id).length,
    points: store.punti.filter(p => p.data.sector === id).length,
  });
  return (
    <div class="max-w-4xl flex flex-col gap-4">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Settori</h1>
          <p class="text-sm text-stone-500 mt-1">Le aree in cui sono raggruppate vie e falesie. Un nuovo settore compare subito nei menu delle schede e dei punti mappa.</p>
        </div>
        {!adding && <Button variant="primary" onClick={() => setAdding(true)}><Icon d={icons.plus} size={16} stroke={2.6} />Nuovo settore</Button>}
      </div>
      {adding && <NewSectorCard store={store} save={save} setDirty={setDirty} onDone={() => setAdding(false)} />}
      {store.settori.map(s => (
        <SectorCard key={s.id} entry={s} usage={usage(s.id)} save={save} setDirty={setDirty} />
      ))}
    </div>
  );
}
