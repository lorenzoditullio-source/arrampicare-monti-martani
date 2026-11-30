// Settori (nome, esposizione, avvicinamento, parcheggio).
import { useState } from 'preact/hooks';
import { Button, ErrorList, Field, NumberInput, Section, TextInput } from './ui.jsx';
import { validateSector } from '../lib/validate.js';
import { stringifyYaml } from '../lib/content.js';

function SectorCard({ entry, routesCount, save, setDirty }) {
  const [data, setData] = useState(() => ({ ...entry.data }));
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const set = patch => { setData(d => ({ ...d, ...patch })); setChanged(true); setDirty(true); };

  async function doSave() {
    const problems = validateSector(data);
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(data, entry.header) }],
        message: `Aggiornato settore: ${data.shortName}`,
        apply: s => ({ ...s, settori: s.settori.map(x => (x.id === entry.id ? { ...x, data } : x)) }),
      });
      setChanged(false);
    } catch (e) { setErrors([e.message || String(e)]); }
    setBusy(false);
  }

  return (
    <Section title={`${data.code}. ${data.shortName}`} actions={<span class="text-xs text-stone-500">{routesCount} schede · identificativo <span class="font-mono">{entry.id}</span></span>}>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Field label="Codice" required><TextInput value={data.code} onInput={v => set({ code: v })} /></Field>
        <Field label="Nome breve" required><TextInput value={data.shortName} onInput={v => set({ shortName: v })} /></Field>
        <Field label="Nome completo" required class="col-span-2"><TextInput value={data.name} onInput={v => set({ name: v })} /></Field>
        <Field label="Esposizione" required><TextInput value={data.exposure} onInput={v => set({ exposure: v })} /></Field>
        <Field label="Avvicinamento" required><TextInput value={data.approachTime} onInput={v => set({ approachTime: v })} /></Field>
        <Field label="Parcheggio" required class="col-span-2"><TextInput value={data.parkingName} onInput={v => set({ parkingName: v })} /></Field>
        <Field label="Posizione"><NumberInput value={data.ordine} onChange={v => set({ ordine: v })} /></Field>
      </div>
      {errors.length > 0 && <div class="mt-3"><ErrorList errors={errors} /></div>}
      <div class="mt-4 flex justify-end">
        <Button variant="primary" onClick={doSave} disabled={busy || !changed}>{busy ? 'Salvataggio…' : 'Salva settore'}</Button>
      </div>
    </Section>
  );
}

export function SectorsEditor({ store, save, setDirty }) {
  return (
    <div class="max-w-4xl flex flex-col gap-4">
      <div>
        <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Settori</h1>
        <p class="text-sm text-stone-500 mt-1">Le aree in cui sono raggruppate vie e falesie. Per aggiungere un settore serve una modifica ai file: chiedi a chi cura il sito.</p>
      </div>
      {store.settori.map(s => (
        <SectorCard key={s.id} entry={s} routesCount={store.vie.filter(r => r.data.sector === s.id).length} save={save} setDirty={setDirty} />
      ))}
    </div>
  );
}
