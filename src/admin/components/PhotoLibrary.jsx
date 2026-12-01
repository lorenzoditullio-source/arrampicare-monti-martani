// Libreria delle foto: visualizza e carica nuove immagini.
import { useRef, useState } from 'preact/hooks';
import { Button, Icon, icons } from './ui.jsx';
import { PhotoThumb } from './PhotoPicker.jsx';
import { preparePhoto, photoChangesFor } from '../lib/photos.js';
import { photoName } from '../lib/content.js';
import { sketchParts } from '../../lib/sketch.js';

export function PhotoLibrary({ gh, store, save }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  // In quali schede/capitoli è usata ogni foto
  const usage = {};
  const add = (src, where) => { if (!src) return; const n = photoName(src); (usage[n] = usage[n] || []).push(where); };
  store.vie.forEach(r => { [r.data.photo, ...(r.data.gallery || []), ...sketchParts(r.data).map(p => p.photo)].forEach(f => f && add(f.src, r.data.name)); });
  store.capitoli.forEach(c => (c.data.images || []).forEach(i => add(i.src, c.data.title)));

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

  return (
    <div class="max-w-6xl">
      <div class="flex flex-wrap items-end justify-between gap-4 mb-5">
        <div>
          <h1 class="text-2xl sm:text-3xl font-extrabold tracking-tight">Foto</h1>
          <p class="text-sm text-stone-500 mt-1">{store.photos.length} foto in <span class="font-mono">src/assets/foto/</span>. Per usarle, sceglile da una scheda o da un capitolo.</p>
        </div>
        <div>
          <input ref={fileRef} type="file" accept="image/*" multiple class="sr-only" onChange={upload} />
          <Button variant="primary" onClick={() => fileRef.current.click()} disabled={!!busy}><Icon d={icons.upload} size={16} />{busy || 'Carica foto'}</Button>
        </div>
      </div>
      {error && <p role="alert" class="mb-4 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
        {store.photos.map(name => (
          <figure class="bg-white border border-stone-200 rounded-2xl p-2">
            <PhotoThumb gh={gh} name={name} class="w-full h-36 object-cover rounded-xl" />
            <figcaption class="mt-1.5 px-1">
              <span class="block font-mono text-[11px] text-stone-700 truncate">{name}</span>
              <span class="block text-[11px] text-stone-500 truncate">{usage[name] ? `Usata in: ${usage[name].join(', ')}` : 'Non usata'}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
