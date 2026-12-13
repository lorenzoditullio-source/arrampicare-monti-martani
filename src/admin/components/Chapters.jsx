// Capitoli introduttivi (Markdown con intestazione YAML).
import { useMemo, useState } from 'preact/hooks';
import { Button, DraftBanner, ErrorList, Field, Icon, icons, LinkButton, MobileSaveBar, NumberInput, Repeater, Section, TextArea, TextInput } from './ui.jsx';
import { useAutosave, pendingDraft, clearDraft } from '../lib/drafts.js';
import { useRef } from 'preact/hooks';
import { PhotoField } from './PhotoPicker.jsx';
import { validateChapter } from '../lib/validate.js';
import { PATHS, photoName, slugify, stringifyMarkdown, hiddenRoutesLinked, listWords } from '../lib/content.js';
import { photoChangesFor } from '../lib/photos.js';
import { parseMarkdownFile } from '../lib/content.js';
import { HistoryPanel, changedFields } from './History.jsx';
import { ChapterPreviewDialog } from './Preview.jsx';

const CHAPTER_LABELS = { title: 'titolo', subtitle: 'sottotitolo', icon: 'icona', ordine: 'posizione', images: 'immagini', body: 'testo' };

export function ChaptersList({ store }) {
  return (
    <div class="max-w-4xl">
      <div class="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Capitoli introduttivi</h1>
          <p class="text-sm text-stone-500 mt-1">Testi della pagina Introduzione</p>
        </div>
        <LinkButton href="#/capitoli/nuovo" variant="primary"><Icon d={icons.plus} size={16} stroke={2.6} />Nuovo capitolo</LinkButton>
      </div>
      <div class="bg-white border border-stone-200 rounded-2xl overflow-hidden">
        {store.capitoli.map(c => (
          <a href={`#/capitoli/${encodeURIComponent(c.id)}`} class="flex items-center gap-3 px-4 py-3.5 border-b border-stone-100 text-stone-900 no-underline hover:bg-orange-50/40">
            <span class="text-xl w-8 text-center" aria-hidden="true">{c.data.icon}</span>
            <span class="flex-1 min-w-0">
              <span class="block font-bold truncate">{c.data.title}</span>
              <span class="block text-sm text-stone-500 truncate">{c.data.subtitle}</span>
            </span>
            <span class="text-stone-400"><Icon d={icons.chevron} size={16} /></span>
          </a>
        ))}
      </div>
    </div>
  );
}

export function ChapterEditor({ gh, store, save, navigate, setDirty, id }) {
  const entry = store.capitoli.find(c => c.id === id);
  const creating = id === 'nuovo';
  const maxOrder = Math.max(0, ...store.capitoli.map(c => c.data.ordine || 0));
  const [data, setData] = useState(() => JSON.parse(JSON.stringify(entry ? entry.data : { ordine: maxOrder + 10, icon: '📍', title: '', subtitle: '', images: [] })));
  const [body, setBody] = useState(entry ? entry.body : '');
  const [errors, setErrors] = useState([]);
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(false);
  const [restored, setRestored] = useState(null);
  const draftKey = `capitoli/${entry ? entry.id : 'nuovo'}`;
  const initial = useRef(JSON.stringify({ data, body }));
  const [savedDraft, setSavedDraft] = useState(() => pendingDraft(draftKey, { data, body }));
  useAutosave(draftKey, { data, body }, !savedDraft && JSON.stringify({ data, body }) !== initial.current);
  const live = useMemo(() => validateChapter(data), [data]);

  if (!entry && !creating) return <div><p class="mb-4">Questo capitolo non esiste.</p><LinkButton href="#/capitoli">Torna ai capitoli</LinkButton></div>;

  const set = patch => { setData(d => ({ ...d, ...patch })); setDirty(true); };

  async function doSave() {
    const images = (data.images || []).filter(i => i && i.src);
    const out = { ordine: data.ordine, icon: data.icon || '📍', title: data.title, subtitle: data.subtitle || '', ...(images.length ? { images } : {}) };
    const problems = validateChapter(out);
    // Una scheda nascosta non ha la pagina: il collegamento porterebbe a una pagina che non c'è
    const hidden = hiddenRoutesLinked(store, body + JSON.stringify(out)).map(n => `«${n}»`);
    if (hidden.length) {
      problems.push(hidden.length === 1
        ? `Il testo ha un collegamento a ${hidden[0]}, che è una scheda nascosta: toglilo, oppure pubblica prima la scheda.`
        : `Il testo ha collegamenti a ${listWords(hidden)}, che sono schede nascoste: toglili, oppure pubblica prima le schede.`);
    }
    setErrors(problems);
    if (problems.length) return;
    const cid = entry ? entry.id : slugify(data.title, store.capitoli.map(c => c.id));
    const path = entry ? entry.path : `${PATHS.capitoli}/${cid}.md`;
    const photos = images.map(i => photoName(i.src));
    setBusy('Salvataggio…');
    try {
      await save({
        changes: [{ path, text: stringifyMarkdown(out, body) }, ...photoChangesFor(photos)],
        message: `${entry ? 'Aggiornato' : 'Nuovo'} capitolo: ${out.title}`,
        photoNames: photos,
        apply: s => ({
          ...s,
          capitoli: entry
            ? s.capitoli.map(c => (c.id === cid ? { ...c, data: out, body } : c))
            : s.capitoli.concat([{ id: cid, path, data: out, body }]).sort((a, b) => a.data.ordine - b.data.ordine),
        }),
      });
      setRestored(null);
      clearDraft(draftKey);
      initial.current = JSON.stringify({ data, body });
      if (!entry) navigate(`#/capitoli/${cid}`, { force: true });
    } catch (e) {
      setErrors([e.message || String(e)]);
    } finally {
      setBusy('');
    }
  }

  async function doDelete() {
    if (!entry || !confirm(`Eliminare il capitolo "${entry.data.title}"?`)) return;
    setBusy('Eliminazione…');
    try {
      await save({ changes: [{ path: entry.path, delete: true }], message: `Eliminato capitolo: ${entry.data.title}`, apply: s => ({ ...s, capitoli: s.capitoli.filter(c => c.id !== entry.id) }) });
      navigate('#/capitoli', { force: true });
    } catch (e) { setErrors([e.message || String(e)]); setBusy(''); }
  }

  return (
    <div class="max-w-4xl flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <a href="#/capitoli" class="text-sm font-semibold text-stone-600 no-underline inline-flex items-center gap-1"><Icon d={icons.back} size={16} />Capitoli</a>
          <h1 class="text-2xl font-extrabold tracking-tight">{data.title || 'Nuovo capitolo'}</h1>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button onClick={() => setPreview(true)}><Icon d={icons.search} size={16} />Anteprima</Button>
          <Button variant="primary" onClick={doSave} disabled={!!busy}>{busy || 'Salva e pubblica'}</Button>
        </div>
      </div>
      <ErrorList errors={errors.length ? errors : []} />
      {savedDraft && (
        <DraftBanner
          draft={savedDraft}
          onResume={() => { setData(savedDraft.value.data); setBody(savedDraft.value.body); setSavedDraft(null); setDirty(true); }}
          onDiscard={() => { clearDraft(draftKey); setSavedDraft(null); }}
        />
      )}
      <Section title="Intestazione">
        <div class="grid grid-cols-[80px_minmax(0,1fr)] sm:grid-cols-[80px_minmax(0,1fr)_140px] gap-4">
          <Field label="Icona" hint="Un emoji"><TextInput value={data.icon} onInput={v => set({ icon: v })} maxLength={4} /></Field>
          <Field label="Titolo" required><TextInput value={data.title} onInput={v => set({ title: v })} /></Field>
          <Field label="Posizione" class="col-span-2 sm:col-span-1"><NumberInput value={data.ordine} onChange={v => set({ ordine: v })} /></Field>
          <Field label="Sottotitolo" class="col-span-2 sm:col-span-3"><TextInput value={data.subtitle} onInput={v => set({ subtitle: v })} /></Field>
        </div>
      </Section>
      {restored && (
        <div role="status" class="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
          <span>Nel modulo c'è la versione «{restored.message}». Controllala e premi <strong>Salva e pubblica</strong> per ripristinarla.</span>
          <Button onClick={() => { setData(JSON.parse(JSON.stringify(entry.data))); setBody(entry.body); setRestored(null); setDirty(false); }}>Torna alla versione attuale</Button>
        </div>
      )}
      <Section title="Testo">
        <Field label="Contenuto" hint="Paragrafi separati da una riga vuota. **grassetto**, *corsivo*, - elenchi puntati, [testo](indirizzo) per i link.">
          <TextArea rows={14} value={body} onInput={v => { setBody(v); setDirty(true); }} />
        </Field>
      </Section>
      <Section title="Immagini">
        <Repeater
          items={data.images || []}
          onChange={v => set({ images: v })}
          itemLabel={i => `immagine ${i + 1}`}
          addLabel="Aggiungi immagine"
          empty="Nessuna immagine."
          newItem={() => ({ src: '', caption: '' })}
          renderItem={(img, upd) => <PhotoField gh={gh} store={store} label="" allowRemove={false} value={img.src ? img : undefined} onChange={v => upd(v || { src: '', caption: '' })} />}
        />
      </Section>
      {live.length > 0 && <p class="text-sm text-rose-800">{live.join(' · ')}</p>}
      {entry && (
        <HistoryPanel
          gh={gh}
          path={entry.path}
          describe={text => { const o = parseMarkdownFile(text); return changedFields({ ...o.data, body: o.body.trim() }, { ...data, body: body.trim() }, CHAPTER_LABELS); }}
          onRestore={(text, v) => { const o = parseMarkdownFile(text); setData(o.data); setBody(o.body); setRestored(v); setDirty(true); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
        />
      )}
      {preview && <ChapterPreviewDialog gh={gh} data={data} body={body} onClose={() => setPreview(false)} />}
      <MobileSaveBar onSave={doSave} busy={busy} />
      {entry && <div><Button variant="danger" onClick={doDelete} disabled={!!busy}><Icon d={icons.trash} size={16} />Elimina capitolo</Button></div>}
    </div>
  );
}
