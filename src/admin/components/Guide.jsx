// Personalizza la guida: nome, aspetto, zona e mappa, parti del sito, crediti e (in fondo)
// accesso all'editor. Tutto finisce in src/content/guida/info.yaml, più l'icona dell'app.
import { useEffect, useState } from 'preact/hooks';
import { ROCKS, ROCK_TYPES, RAIN_FACTORS } from '../../lib/rock-conditions.js';

/** «+60%», oppure «×1,72» per un valore fissato dalla correzione automatica */
const rainLabel = v => `«${RAIN_FACTORS.find(f => f.value === v)?.label || `×${String(v).replace('.', ',')}`}»`;
/** Le correzioni fisse fra cui scegliere, più quella salvata se non è fra queste */
const rainOptions = v => (RAIN_FACTORS.some(f => f.value === v) ? RAIN_FACTORS
  : [...RAIN_FACTORS, { value: v, label: `×${String(v).replace('.', ',')}` }].sort((a, b) => a.value - b.value));
import { Button, ErrorList, Field, Icon, icons, MobileSaveBar, NumberInput, Repeater, Section, Segmented, TextArea, TextInput } from './ui.jsx';
import { DEFAULT_DISCLAIMER, DEFAULT_DISCLAIMER_SHORT } from '../../lib/disclaimer.js';
import { GpsPickerDialog } from './GpsPicker.jsx';
import { Settings } from './Settings.jsx';
import { StationsCompare } from './Stations.jsx';
import { validateGuide, goatcounterCode } from '../lib/validate.js';
import { stringifyYaml } from '../lib/content.js';
import { ACCENTS, accentVars, appNameOf } from '../../lib/theme.js';

const GUIDE_DIR = 'src/content/guida/';

/** Parti del sito che si possono spegnere (chiavi di sections in info.yaml) */
export const SECTION_TOGGLES = [
  { key: 'map', label: 'Mappa della home', hint: 'La mappa con settori e parcheggi.' },
  { key: 'whereToday', label: '«Dove vado oggi?» in home', hint: 'Le falesie e le vie consigliate per oggi o domani, con sole, meteo e stagione.' },
  { key: 'alerts', label: 'Avvisi sulle condizioni in home', hint: 'Gli avvisi restano comunque nelle schede delle vie.' },
  { key: 'climbs', label: '«Le mie salite» e spunte', hint: 'Le spunte delle vie e dei tiri salite.' },
  { key: 'offline', label: '«Scarica tutto per l\'offline»', hint: 'Il pulsante per salvare foto e mappe sul telefono.' },
  { key: 'report', label: '«Segnala un errore»', hint: 'Si vede solo se hai scritto l\'indirizzo email (parte 5, Crediti).' },
  { key: 'donations', label: '«Sostieni la guida»', hint: 'Si vede solo se hai scritto dove donare (parte 5, Crediti).' },
  { key: 'visits', label: 'Contatore delle visite', hint: 'Si vede solo con le statistiche attive (parte 5, Crediti).' },
];

const PARTS = [
  ['p-nome', '1 · Nome'], ['p-aspetto', '2 · Aspetto'], ['p-zona', '3 · Zona e mappa'],
  ['p-sezioni', '4 · Sezioni'], ['p-crediti', '5 · Crediti'], ['p-avvertenze', '6 · Avvertenze'], ['p-accesso', '7 · Accesso e sicurezza'],
];

/** Immagine scelta → PNG quadrato 512 px (ritaglio al centro), in base64 */
async function squareIcon(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Immagine non leggibile: prova un file PNG o JPG'));
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (side < 192) throw new Error(`L'immagine è troppo piccola (${img.naturalWidth}×${img.naturalHeight}): serve almeno 192 px di lato, meglio 512.`);
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    c.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 512, 512);
    const dataUrl = c.toDataURL('image/png');
    return { base64: dataUrl.split(',')[1], preview: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function GuideEditor({ store, save, setDirty, config, gh, access, keyExpiry, onAccessChange, onReconfigure, onLogout, focus }) {
  const entry = store.guida;
  const [data, setData] = useState(() => {
    const d = JSON.parse(JSON.stringify(entry.data));
    return { accent: 'arancio', header: 'scuro', icon: '', appName: '', shareText: '', description: '', disclaimerShort: '', disclaimer: '', ...d, sections: { ...(d.sections || {}) } };
  });
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [newIcon, setNewIcon] = useState(null); // { base64, preview } scelta e non ancora salvata
  const [iconError, setIconError] = useState('');
  const [picking, setPicking] = useState(false);
  const set = patch => { setData(d => ({ ...d, ...patch })); setDirty(true); };
  const rainAuto = !!(data.rainAuto && data.stationNetwork);
  const setCenter = patch => set({ mapCenter: { ...data.mapCenter, ...patch } });
  const on = key => data.sections[key] !== false;
  const setSection = (key, v) => set({ sections: { ...data.sections, [key]: v } });

  // #/impostazioni porta direttamente alla parte «Accesso e sicurezza»
  useEffect(() => {
    if (focus) document.getElementById(focus)?.scrollIntoView({ block: 'start' });
  }, [focus]);

  async function chooseIcon(e) {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!file) return;
    setIconError('');
    try {
      setNewIcon(await squareIcon(file));
      setDirty(true);
    } catch (err) { setIconError(err.message || String(err)); }
  }

  async function doSave() {
    const out = { ...data, bibliography: (data.bibliography || []).filter(b => b && b.trim()) };
    for (const k of ['appName', 'shareText', 'description', 'disclaimerShort', 'disclaimer']) out[k] = (out[k] || '').trim();
    const changes = [];
    const oldIcon = entry.data.icon ? GUIDE_DIR + entry.data.icon : null;
    if (newIcon) {
      out.icon = `icona-${Date.now().toString(36)}.png`;
      changes.push({ path: GUIDE_DIR + out.icon, base64: newIcon.base64 });
    }
    // icona precedente non più usata: si cancella
    if (oldIcon && oldIcon !== GUIDE_DIR + out.icon && store.shas.has(oldIcon)) changes.push({ path: oldIcon, delete: true });
    const problems = validateGuide(out);
    setErrors(problems);
    if (problems.length) return;
    setBusy(true);
    try {
      await save({
        changes: [{ path: entry.path, text: stringifyYaml(out, entry.header) }, ...changes],
        message: 'Personalizzazione della guida aggiornata',
        apply: s => ({ ...s, guida: { ...s.guida, data: out } }),
      });
      setData(out);
      setNewIcon(null);
    } catch (e) { setErrors([e.message || String(e)]); }
    setBusy(false);
  }

  const accent = ACCENTS[data.accent] || ACCENTS.arancio;
  const iconSrc = newIcon ? newIcon.preview : config.iconUrl;
  const iconChanged = newIcon || data.icon !== (entry.data.icon || '');
  const light = data.header === 'chiaro';

  return (
    <div class="max-w-6xl flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Personalizza la guida</h1>
          <p class="text-sm text-stone-600 mt-1">Nome, aspetto, zona, parti del sito, crediti e accesso all'editor.</p>
        </div>
        <Button variant="primary" onClick={doSave} disabled={busy}>{busy ? 'Salvataggio…' : 'Salva e pubblica'}</Button>
      </div>
      <nav aria-label="Parti del pannello" class="flex flex-wrap gap-2">
        {PARTS.map(([id, label]) => (
          <a href={`#${id}`} onClick={e => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}
            class="text-xs font-bold text-stone-700 bg-white border border-stone-200 hover:border-stone-400 rounded-xl px-3 py-2 no-underline">{label}</a>
        ))}
      </nav>
      <ErrorList errors={errors} />

      <div class="flex flex-wrap gap-5 items-start">
        <div class="flex-[999_1_520px] min-w-0 flex flex-col gap-4">
          <Section anchor="p-nome" title="1 · Nome e presentazione">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Titolo" required class="sm:col-span-2"><TextInput value={data.title} onInput={v => set({ title: v })} /></Field>
              <Field label="Titolo breve" required hint="Nell'intestazione del sito"><TextInput value={data.shortTitle} onInput={v => set({ shortTitle: v })} /></Field>
              <Field label="Nome dell'app sul telefono" hint="Sotto l'icona, dopo l'installazione. Vuoto = «Guida» + titolo breve.">
                <TextInput value={data.appName} onInput={v => set({ appName: v })} placeholder={appNameOf({ shortTitle: data.shortTitle })} />
              </Field>
              <Field label="Area" required><TextInput value={data.area} onInput={v => set({ area: v })} /></Field>
              <Field label="Sottotitolo" required><TextInput value={data.tagline} onInput={v => set({ tagline: v })} /></Field>
              <Field label="Testo quando si condivide la guida" hint="Il messaggio pronto del pulsante «Condividi» nell'intestazione." class="sm:col-span-2">
                <TextArea rows={2} value={data.shareText} onInput={v => set({ shareText: v })} />
              </Field>
              <Field label="Descrizione breve" hint="Per Google e per la scheda dell'app (circa 150 caratteri)." class="sm:col-span-2">
                <TextArea rows={2} value={data.description} onInput={v => set({ description: v })} />
              </Field>
            </div>
          </Section>

          <Section anchor="p-aspetto" title="2 · Aspetto">
            <div class="flex flex-col gap-5">
              <div class="flex flex-col gap-2">
                <span class="text-[13px] font-bold text-stone-700" id="accent-label">Colore principale</span>
                <div role="group" aria-labelledby="accent-label" class="flex flex-wrap items-center gap-2.5">
                  {Object.entries(ACCENTS).map(([key, a]) => (
                    <button type="button" aria-label={a.label} aria-pressed={data.accent === key ? 'true' : 'false'} title={a.label} onClick={() => set({ accent: key })}
                      class={`w-11 h-11 rounded-xl border-2 ${data.accent === key ? 'border-stone-900 ring-2 ring-offset-2 ring-stone-900' : 'border-white shadow-xs'}`}
                      style={{ background: a.shades[600] }} />
                  ))}
                  <span class="text-sm text-stone-600">{accent.label}: pulsanti, richiami e pin dei settori.</span>
                </div>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div class="flex flex-col gap-2">
                  <span class="text-[13px] font-bold text-stone-700">Icona dell'app</span>
                  <div class="flex items-center gap-3">
                    <img src={iconSrc} alt="Icona attuale" width="56" height="56" class="w-14 h-14 rounded-2xl border border-stone-200 bg-stone-100 object-cover" data-icon-preview />
                    <div class="flex flex-col gap-2">
                      <label class="inline-flex items-center gap-2 rounded-xl px-4 min-h-[44px] text-sm font-bold bg-white border border-stone-300 text-stone-700 cursor-pointer hover:bg-stone-100">
                        <Icon d={icons.upload} size={16} />Carica un'immagine
                        <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" onChange={chooseIcon} data-icon-input />
                      </label>
                      {(data.icon || newIcon) && (
                        <button type="button" class="text-xs font-bold text-stone-600 underline text-left" onClick={() => { setNewIcon(null); set({ icon: '' }); }}>Torna all'icona predefinita</button>
                      )}
                    </div>
                  </div>
                  {iconError && <p role="alert" class="text-sm text-rose-800">{iconError}</p>}
                  <p class="text-xs text-stone-500">Quadrata, almeno 512 px: si ritaglia al centro e si creano da sole tutte le misure per telefono e computer.
                    {iconChanged && <strong class="text-stone-700"> Nuova icona: si vede sul sito dopo la pubblicazione.</strong>}</p>
                </div>
                <div class="flex flex-col gap-2">
                  <span class="text-[13px] font-bold text-stone-700">Barra in alto</span>
                  <Segmented label="Barra in alto" value={data.header} onChange={v => set({ header: v })} options={[{ value: 'scuro', label: 'Scura' }, { value: 'chiaro', label: 'Chiara' }]} />
                  <p class="text-xs text-stone-500">È anche il colore della barra del telefono. Con il tema scuro del sito resta scura.</p>
                </div>
              </div>
            </div>
          </Section>

          <Section anchor="p-zona" title="3 · Zona e mappa">
            <div class="flex flex-col gap-4">
              <p class="text-sm text-stone-600">Dove si apre la mappa della home.</p>
              <div class="flex flex-col gap-2">
                <span class="text-[13px] font-bold text-stone-700">Roccia della zona</span>
                <select aria-label="Roccia della zona" class="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold sm:max-w-xs" value={data.rockType || 'calcare'} onChange={e => set({ rockType: e.currentTarget.value })} data-rock-type>
                  {ROCK_TYPES.map(k => <option value={k}>{ROCKS[k].label}</option>)}
                </select>
                <p class="text-xs text-stone-500">Serve alle condizioni della roccia («Dove vado oggi?» e pagina della via) per capire quanto ci mette ad asciugare. Se una falesia o una via è diversa, scrivilo nel suo campo «Roccia» (es. «Granito»).</p>
              </div>
              <div class="flex flex-col gap-2">
                <span class="text-[13px] font-bold text-stone-700">Correzione della pioggia</span>
                <select aria-label="Correzione della pioggia" class="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-sm font-bold sm:max-w-xs" value={rainAuto ? 'auto' : String(data.rainFactor || 1)}
                  onChange={e => { const v = e.currentTarget.value; set(v === 'auto' ? { rainAuto: true } : { rainAuto: undefined, rainFactor: Number(v) }); }} data-rain-factor>
                  {data.stationNetwork && <option value="auto">Automatica (dalle stazioni)</option>}
                  {rainOptions(data.rainFactor || 1).map(f => <option value={String(f.value)}>{f.label}</option>)}
                </select>
                <p class="text-xs text-stone-500" data-rain-hint>{rainAuto
                  ? `Calcolata ogni 3 ore confrontando la pioggia misurata dalle stazioni con quella prevista. Serve per la previsione e per le ore senza stazioni vicine. Finché non è calcolata, o senza rete, si usa ${rainLabel(data.rainFactor || 1)}.`
                  : `Se nella zona il meteo previsto sottostima la pioggia, il calcolo la aumenta per non dire «asciutta» troppo presto. Lascia «Nessuna» se non hai confrontato le previsioni con una stazione vera.${data.stationNetwork ? ' Con le stazioni meteo puoi sceglierla «Automatica».' : ''}`}</p>
              </div>
              <StationsCompare gh={gh} network={data.stationNetwork || ''} rainFactor={data.rainFactor || 1} rainAuto={rainAuto}
                onAuto={() => set({ rainAuto: true })} onFix={v => set({ rainAuto: undefined, rainFactor: v })}
                exclude={data.stationExclude || []} onExclude={v => set({ stationExclude: v.length ? v : undefined })}
                onNetwork={v => set({ stationNetwork: v })} onUseFactor={f => set({ rainFactor: f })} />
              <div class="flex flex-wrap items-center gap-3">
                <Button onClick={() => setPicking(true)}><Icon d={icons.pin} size={16} />Scegli il centro sulla mappa</Button>
                <span class="text-xs text-stone-500 font-mono">{data.mapCenter?.lat}, {data.mapCenter?.lng}</span>
              </div>
              <div class="grid grid-cols-3 gap-4">
                <Field label="Latitudine centro"><NumberInput value={data.mapCenter?.lat} onChange={v => setCenter({ lat: v })} /></Field>
                <Field label="Longitudine centro"><NumberInput value={data.mapCenter?.lng} onChange={v => setCenter({ lng: v })} /></Field>
                <Field label="Zoom massimo" hint="1–18"><NumberInput value={data.mapCenter?.zoom} onChange={v => setCenter({ zoom: v })} /></Field>
              </div>
            </div>
          </Section>

          <Section anchor="p-sezioni" title="4 · Sezioni del sito">
            <p class="text-sm text-stone-600 mb-2">Spegni le parti che non ti servono.</p>
            <div class="flex flex-col">
              {SECTION_TOGGLES.map(t => (
                <label class="flex items-center justify-between gap-4 py-3 border-t border-stone-100 cursor-pointer">
                  <span>
                    <span class="block text-sm font-bold text-stone-800">{t.label}</span>
                    <span class="block text-xs text-stone-500">{t.hint}</span>
                  </span>
                  <input type="checkbox" class="w-5 h-5 shrink-0 accent-orange-700" checked={on(t.key)} onChange={e => setSection(t.key, e.currentTarget.checked)} data-section={t.key} />
                </label>
              ))}
            </div>
          </Section>

          <MobileSaveBar onSave={doSave} busy={busy ? 'Salvataggio…' : ''} />

          <Section anchor="p-crediti" title="5 · Crediti, contatti e statistiche">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Autore" required><TextInput value={data.author} onInput={v => set({ author: v })} /></Field>
              <Field label="Edizione" required><TextInput value={data.edition} onInput={v => set({ edition: v })} /></Field>
              <Field label="Licenza" required><TextInput value={data.license} onInput={v => set({ license: v })} /></Field>
              <Field label="Email per le segnalazioni" hint="Riceve i messaggi del pulsante «Segnala un errore». Vuoto = pulsante nascosto.">
                <TextInput value={data.contactEmail} onInput={v => set({ contactEmail: v.trim() })} type="email" />
              </Field>
              <Field label="Indirizzo del servizio segnalazioni" hint="Il servizio Cloudflare del modulo «Segnala un problema» (istruzioni in worker/segnalazioni/LEGGIMI.md), es. https://segnalazioni-guida.nome.workers.dev. Vuoto = modulo nascosto, resta solo l'email.">
                <TextInput value={data.reportsUrl || ''} onInput={v => set({ reportsUrl: v.trim() })} type="url" placeholder="https://…workers.dev" />
              </Field>
              <Field label="Link per le donazioni" hint="Es. https://paypal.me/tuonome. Vuoto = pulsante «Sostieni la guida» nascosto.">
                <TextInput value={data.donationUrl} onInput={v => set({ donationUrl: v.trim() })} type="url" />
              </Field>
              <Field label="Codice GoatCounter (statistiche)" hint="Il codice scelto su goatcounter.com, es. mia-guida. Puoi anche incollare l'indirizzo delle statistiche (https://mia-guida.goatcounter.com) o il codice da inserire nel sito: l'editor tiene solo il codice. Vuoto = statistiche disattivate.">
                <TextInput value={data.goatcounter} onInput={v => set({ goatcounter: goatcounterCode(v) })} placeholder="mia-guida" />
              </Field>
              <Field label="Codice di verifica Google Search Console" hint="Solo il valore content del meta tag google-site-verification." class="sm:col-span-2">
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
            <h3 class="text-sm font-extrabold mt-6 mb-3">Bibliografia e sitografia</h3>
            <Repeater
              items={data.bibliography || []}
              onChange={v => set({ bibliography: v })}
              itemLabel={i => `voce ${i + 1}`}
              addLabel="Aggiungi voce"
              newItem={() => ''}
              renderItem={(b, upd) => <Field label="Voce" hint="*testo* per il corsivo"><TextInput value={b} onInput={upd} /></Field>}
            />
          </Section>

          <Section anchor="p-avvertenze" title="6 · Avvertenze">
            <p class="text-sm text-stone-600 mb-3">La riga breve compare in ogni scheda, sotto il nome della via, e sulla scheda da stampare. Il testo completo è la pagina «Avvertenze», raggiungibile dal fondo di ogni pagina. Lasciali vuoti per usare i testi proposti.</p>
            <div class="flex flex-col gap-4">
              <Field label="Riga breve nelle schede" hint={`Al massimo 200 caratteri. Vuoto = «${DEFAULT_DISCLAIMER_SHORT}»`}>
                <TextArea rows={2} value={data.disclaimerShort} placeholder={DEFAULT_DISCLAIMER_SHORT} onInput={v => set({ disclaimerShort: v })} />
              </Field>
              <Field label="Testo della pagina «Avvertenze»" hint="Una riga vuota separa i paragrafi; **testo** per il grassetto, *testo* per il corsivo. Vuoto = testo proposto (lo vedi qui sotto in grigio).">
                <TextArea rows={10} value={data.disclaimer} placeholder={DEFAULT_DISCLAIMER} onInput={v => set({ disclaimer: v })} />
              </Field>
              {!data.disclaimer && <Button onClick={() => set({ disclaimer: DEFAULT_DISCLAIMER })}>Parti dal testo proposto e modificalo</Button>}
            </div>
          </Section>

          <div id="p-accesso" class="flex flex-col gap-4 scroll-mt-20">
            <div>
              <h2 class="text-xl font-extrabold tracking-tight">7 · Accesso e sicurezza</h2>
              <p class="text-sm text-stone-600 mt-1">Non cambia il sito, solo l'accesso all'editor. Ogni riquadro si salva da solo.</p>
            </div>
            <Settings embedded gh={gh} save={save} access={access} keyExpiry={keyExpiry} onAccessChange={onAccessChange} onReconfigure={onReconfigure} onLogout={onLogout} config={config} />
          </div>
        </div>

        <aside aria-label="Anteprima sul telefono" class="flex-[1_1_280px] max-w-[340px] lg:sticky lg:top-20 flex flex-col gap-3" style={accentVars(data.accent)} data-guide-preview>
          <div class="text-xs font-bold uppercase tracking-wider text-stone-500">Anteprima sul telefono</div>
          <div class="rounded-[2rem] border-[10px] border-stone-900 overflow-hidden bg-stone-50">
            <div class={`h-12 px-3 flex items-center justify-between gap-2 text-xs font-extrabold ${light ? 'bg-white text-stone-900 border-b border-stone-200' : 'bg-stone-900 text-white'}`}>
              <span class="flex items-center gap-2 min-w-0"><img src={iconSrc} alt="" class="w-6 h-6 rounded-lg object-cover" /><span class="truncate">{data.shortTitle}</span></span>
              <span class="bg-orange-600 text-white rounded-lg px-2 py-1 text-[10px]">Installa</span>
            </div>
            <div class="p-4 flex flex-col gap-3">
              <div class="text-lg font-extrabold leading-tight text-stone-900">{data.title}</div>
              <div class="text-xs text-stone-600">{data.tagline}</div>
              <div class="flex gap-2">
                <span class="bg-orange-600 text-white rounded-xl px-3 py-2 text-xs font-bold">Elenco vie</span>
                <span class="border border-stone-300 bg-white rounded-xl px-3 py-2 text-xs font-bold text-stone-800">Introduzione</span>
              </div>
              {on('map') && <div class="h-24 rounded-xl bg-[#efeae1] flex items-center justify-center"><span class="w-4 h-4 rounded-full bg-orange-600 border-2 border-white shadow" /></div>}
              <div class="text-xs font-bold text-orange-700">Aree e pareti principali →</div>
            </div>
          </div>
          <div class="flex items-center gap-3 bg-white border border-stone-200 rounded-2xl p-3">
            <img src={iconSrc} alt="" class="w-12 h-12 rounded-xl object-cover" />
            <div class="text-xs text-stone-600">Sulla schermata del telefono:<br /><strong class="text-stone-900" data-app-name-preview>{appNameOf(data)}</strong></div>
          </div>
        </aside>
      </div>

      {picking && (
        <GpsPickerDialog
          lat={data.mapCenter?.lat}
          lng={data.mapCenter?.lng}
          center={data.mapCenter}
          onPick={(lat, lng) => { setCenter({ lat, lng }); setPicking(false); }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
