// Libreria delle foto: visualizza, carica nuove immagini e toglie quelle non usate.
import { useRef, useState } from 'preact/hooks';
import { Button, Icon, icons } from './ui.jsx';
import { PhotoThumb } from './PhotoPicker.jsx';
import { preparePhoto, photoChangesFor } from '../lib/photos.js';
import { IMAGE_ACCEPT } from '../../lib/image-file.js';
import { PATHS, photoUsage } from '../lib/content.js';

export function PhotoLibrary({ gh, store, save }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [cleanup, setCleanup] = useState(null); // Set dei nomi scelti da togliere, o null

  // In quali schede, capitoli, settori, punti è usata ogni foto
  const usage = photoUsage(store);
  const unused = store.photos.filter(n => !usage.has(n));

  async function upload(e) {
    const files = [...(e.currentTarget.files || [])];
    e.currentTarget.value = '';
    if (!files.length) return;
    setError('');
    try {
      const names = [];
      for (const [i, f] of files.entries()) {
        setBusy(`Preparo la foto ${i + 1} di ${files.length}…`);
        names.push(await preparePhoto(f, store.photos.concat(names)));
      }
      setBusy('Salvo su GitHub…');
      await save({ changes: photoChangesFor(names), message: `Aggiunte foto: ${names.join(', ')}`, photoNames: names });
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy('');
    }
  }

  async function removeUnused() {
    // ricontrollo: solo foto ancora non usate
    const names = [...cleanup].filter(n => unused.includes(n));
    if (!names.length) { setCleanup(null); return; }
    setError('');
    setBusy(`Tolgo ${names.length} foto…`);
    try {
      await save({
        changes: names.map(n => ({ path: `${PATHS.foto}/${n}`, delete: true })),
        message: `Tolte foto non usate: ${names.join(', ')}`,
      });
      setCleanup(null);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy('');
    }
  }

  const toggle = n => setCleanup(s => { const next = new Set(s); next.has(n) ? next.delete(n) : next.add(n); return next; });

  return (
    <div class="max-w-6xl">
      <div class="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Foto</h1>
          <p class="text-sm text-stone-500 mt-1">{store.photos.length} foto in <span class="font-mono">src/assets/foto/</span>. Per usarle, sceglile da una scheda o da un capitolo.</p>
        </div>
        <div>
          <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple class="sr-only" onChange={upload} />
          <Button variant="primary" onClick={() => fileRef.current.click()} disabled={!!busy}><Icon d={icons.upload} size={16} />{busy || 'Carica foto'}</Button>
        </div>
      </div>
      {error && <p role="alert" class="mb-4 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}

      <section data-photo-cleanup class="mb-5 rounded-2xl border border-stone-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-sm font-extrabold">Pulizia</h2>
          <p class="text-sm text-stone-600 mt-0.5">
            {unused.length
              ? <><strong>{unused.length}</strong> {unused.length === 1 ? 'foto non è usata' : 'foto non sono usate'} in nessuna scheda, capitolo, settore o copertina: toglierle alleggerisce la guida e i download per l'offline.</>
              : 'Tutte le foto sono usate da almeno una scheda o un capitolo.'}
          </p>
        </div>
        {unused.length > 0 && <Button onClick={() => setCleanup(new Set(unused))} disabled={!!busy}>Togli le foto non usate…</Button>}
      </section>

      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {store.photos.map(name => (
          <figure class="bg-white border border-stone-200 rounded-2xl p-2">
            <PhotoThumb gh={gh} name={name} class="w-full h-36 object-cover rounded-xl" />
            <figcaption class="mt-1.5 px-1">
              <span class="block font-mono text-[11px] text-stone-700 truncate">{name}</span>
              <span class={`block text-[11px] truncate ${usage.has(name) ? 'text-stone-500' : 'text-amber-700 font-bold'}`}>{usage.has(name) ? `Usata in: ${usage.get(name).join(', ')}` : 'Non usata'}</span>
            </figcaption>
          </figure>
        ))}
      </div>

      {cleanup && (
        <div class="fixed inset-0 z-50 bg-stone-900/50 flex items-center justify-center p-3" onClick={e => { if (e.target === e.currentTarget && !busy) setCleanup(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="cleanup-title" data-cleanup-dialog class="bg-white rounded-3xl shadow-xl w-full max-w-3xl max-h-[90vh] overflow-auto p-5 flex flex-col gap-4">
            <div>
              <h2 id="cleanup-title" class="text-lg font-extrabold">Togli le foto non usate</h2>
              <p class="text-sm text-stone-600 mt-1">Nessuna scheda o capitolo le usa. Togli la spunta a quelle che vuoi tenere. Le foto tolte restano comunque nella cronologia di GitHub: si possono recuperare se servono.</p>
            </div>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {unused.map(name => (
                <label class={`rounded-2xl border p-2 flex flex-col gap-1.5 cursor-pointer ${cleanup.has(name) ? 'border-rose-300 bg-rose-50' : 'border-stone-200 bg-white'}`}>
                  <PhotoThumb gh={gh} name={name} class="w-full h-28 object-cover rounded-xl" />
                  <span class="flex items-center gap-2 text-[11px] font-mono text-stone-700 min-w-0">
                    <input type="checkbox" checked={cleanup.has(name)} onChange={() => toggle(name)} class="w-4 h-4 shrink-0 accent-rose-700" />
                    <span class="truncate">{name}</span>
                  </span>
                </label>
              ))}
            </div>
            <div class="flex flex-wrap justify-end gap-2">
              <Button onClick={() => setCleanup(null)} disabled={!!busy}>Annulla</Button>
              <Button variant="danger" onClick={removeUnused} disabled={!!busy || !cleanup.size}>{busy || `Togli ${cleanup.size} ${cleanup.size === 1 ? 'foto' : 'foto'}`}</Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
