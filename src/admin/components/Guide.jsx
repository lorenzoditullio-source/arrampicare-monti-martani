// Copertina, crediti, bibliografia e centro della mappa.
import { useState } from 'preact/hooks';
import { Button, ErrorList, Field, MobileSaveBar, NumberInput, Repeater, Section, TextInput } from './ui.jsx';
import { validateGuide, goatcounterCode } from '../lib/validate.js';
import { stringifyYaml } from '../lib/content.js';

export function GuideEditor({ store, save, setDirty }) {
  const entry = store.guida;
  const [data, setData] = useState(() => JSON.parse(JSON.stringify(entry.data)));
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const set = patch => { setData(d => ({ ...d, ...patch })); setDirty(true); };
  const setCenter = patch => set({ mapCenter: { ...data.mapCenter, ...patch } });

  async function doSave() {
    const out = { ...data, bibliography: (data.bibliography || []).filter(b => b && b.trim()) };
    const problems = validateGuide(out);
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(out, entry.header) }],
        message: 'Aggiornate copertina e informazioni della guida',
        apply: s => ({ ...s, guida: { ...s.guida, data: out } }),
      });
    } catch (e) { setErrors([e.message || String(e)]); }
    setBusy(false);
  }

  return (
    <div class="max-w-4xl flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Copertina e crediti</h1>
        <Button variant="primary" onClick={doSave} disabled={busy}>{busy ? 'Salvataggio…' : 'Salva e pubblica'}</Button>
      </div>
      <ErrorList errors={errors} />
      <Section title="Copertina">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Titolo" required class="sm:col-span-2"><TextInput value={data.title} onInput={v => set({ title: v })} /></Field>
          <Field label="Titolo breve" required hint="Nell'intestazione del sito"><TextInput value={data.shortTitle} onInput={v => set({ shortTitle: v })} /></Field>
          <Field label="Area" required><TextInput value={data.area} onInput={v => set({ area: v })} /></Field>
          <Field label="Sottotitolo" required class="sm:col-span-2"><TextInput value={data.tagline} onInput={v => set({ tagline: v })} /></Field>
          <Field label="Autore" required><TextInput value={data.author} onInput={v => set({ author: v })} /></Field>
          <Field label="Edizione" required><TextInput value={data.edition} onInput={v => set({ edition: v })} /></Field>
          <Field label="Licenza" required><TextInput value={data.license} onInput={v => set({ license: v })} /></Field>
        </div>
      </Section>
      <Section title="Mappa della home">
        <div class="grid grid-cols-3 gap-4">
          <Field label="Latitudine centro"><NumberInput value={data.mapCenter?.lat} onChange={v => setCenter({ lat: v })} /></Field>
          <Field label="Longitudine centro"><NumberInput value={data.mapCenter?.lng} onChange={v => setCenter({ lng: v })} /></Field>
          <Field label="Zoom massimo" hint="1–18"><NumberInput value={data.mapCenter?.zoom} onChange={v => setCenter({ zoom: v })} /></Field>
        </div>
      </Section>
      <MobileSaveBar onSave={doSave} busy={busy ? 'Salvataggio…' : ''} />
      <Section title="Segnalazioni, donazioni, statistiche e Google">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Email per le segnalazioni" hint="Riceve i messaggi del pulsante «Segnala un errore». Vuoto = pulsante nascosto.">
            <TextInput value={data.contactEmail} onInput={v => set({ contactEmail: v.trim() })} type="email" />
          </Field>
          <Field label="Link per le donazioni" hint="Es. https://paypal.me/tuonome. Vuoto = pulsante «Sostieni la guida» nascosto.">
            <TextInput value={data.donationUrl} onInput={v => set({ donationUrl: v.trim() })} type="url" />
          </Field>
          <Field label="Codice GoatCounter (statistiche)" hint="Il codice scelto su goatcounter.com, es. monti-martani. Puoi anche incollare l'indirizzo delle statistiche (https://monti-martani.goatcounter.com) o il codice da inserire nel sito: l'editor tiene solo il codice. Vuoto = statistiche disattivate.">
            <TextInput value={data.goatcounter} onInput={v => set({ goatcounter: goatcounterCode(v) })} placeholder="monti-martani" />
          </Field>
          <Field label="Codice di verifica Google Search Console" hint="Solo il valore content del meta tag google-site-verification.">
            <TextInput value={data.googleSiteVerification} onInput={v => set({ googleSiteVerification: v.trim() })} />
          </Field>
        </div>
        {data.goatcounter && /^[a-z0-9-]+$/.test(data.goatcounter) && (
          <p class="mt-3 text-sm text-stone-600" data-goatcounter-preview>
            Dopo il salvataggio le visite si contano su <strong class="font-mono">{data.goatcounter}.goatcounter.com</strong>.{' '}
            <a href={`https://${data.goatcounter}.goatcounter.com`} target="_blank" rel="noopener noreferrer" class="font-bold text-orange-800 underline">Apri le statistiche ↗</a>
            <br />Per mostrare sul sito l'icona con il numero di visite, su GoatCounter attiva <strong>Settings → «Allow adding visitor counts on your website»</strong>.
          </p>
        )}
      </Section>

      <Section title="Bibliografia e sitografia">
        <Repeater
          items={data.bibliography || []}
          onChange={v => set({ bibliography: v })}
          itemLabel={i => `voce ${i + 1}`}
          addLabel="Aggiungi voce"
          newItem={() => ''}
          renderItem={(b, upd) => <Field label="Voce" hint="*testo* per il corsivo"><TextInput value={b} onInput={upd} /></Field>}
        />
      </Section>
    </div>
  );
}
