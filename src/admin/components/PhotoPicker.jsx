// Scelta di una foto: dalla libreria esistente o caricandone una nuova.
import { useEffect, useRef, useState } from 'preact/hooks';
import { photoUrl, ensurePhotoUrl, preparePhoto, pendingPhotos } from '../lib/photos.js';
import { photoName, photoSrc } from '../lib/content.js';
import { Button, Icon, icons, TextInput, Field } from './ui.jsx';
import { IMAGE_ACCEPT } from '../../lib/image-file.js';

export function PhotoThumb({ gh, name, size = 'thumb', class: cls = '', alt = '', style, onAspect }) {
  const [url, setUrl] = useState(() => photoUrl(gh, name, size));
  useEffect(() => {
    let alive = true;
    const known = photoUrl(gh, name, size);
    if (known) { setUrl(known); return; }
    setUrl(null);
    if (name) ensurePhotoUrl(gh, name).then(u => alive && setUrl(u)).catch(() => {});
    return () => { alive = false; };
  }, [name, size]);
  if (!name) return null;
  return url
    ? <img src={url} alt={alt} class={cls} style={style} loading="lazy"
        onLoad={onAspect ? e => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) onAspect(i.naturalWidth / i.naturalHeight); } : undefined} />
    : <span class={`${cls} flex items-center justify-center bg-stone-200 text-xs text-stone-500`}>…</span>;
}

/** Finestra con tutte le foto, più il caricamento di una nuova. */
export function PhotoLibraryDialog({ gh, photos, onPick, onClose }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = [...new Set([...pendingPhotos().keys(), ...photos])];

  async function upload(e) {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const name = await preparePhoto(file, photos);
      onPick(name);
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div role="dialog" aria-modal="true" aria-label="Scegli una foto" class="fixed inset-0 z-[1200] bg-stone-950/70 flex items-end sm:items-center justify-center p-0 sm:p-6">
      <div class="bg-white w-full sm:max-w-4xl max-h-[92vh] rounded-t-3xl sm:rounded-3xl flex flex-col">
        <div class="flex items-center justify-between gap-3 p-4 border-b border-stone-200">
          <h2 class="text-base font-extrabold">Scegli una foto</h2>
          <Button onClick={onClose} aria-label="Chiudi"><Icon d={icons.x} size={16} /></Button>
        </div>
        <div class="p-4 flex flex-wrap gap-2 border-b border-stone-100">
          <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} class="sr-only" onChange={upload} id="photo-upload-input" />
          <Button variant="primary" onClick={() => fileRef.current.click()} disabled={busy}>
            <Icon d={icons.camera} size={16} />{busy ? 'Preparo la foto…' : 'Scatta o carica una foto'}
          </Button>
          <span class="text-xs text-stone-500 self-center">Le foto si salvano fino a 4000 px (senza i dati GPS del telefono): carica l'originale, non una copia ridotta.</span>
          {error && <p role="alert" class="w-full text-sm text-rose-800">{error}</p>}
        </div>
        <div class="overflow-y-auto p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {all.map(name => (
            <button type="button" onClick={() => onPick(name)} class="text-left rounded-2xl border border-stone-200 hover:border-orange-500 bg-stone-50 p-1.5 focus:outline-none focus:ring-2 focus:ring-orange-400">
              <PhotoThumb gh={gh} name={name} class="w-full h-28 object-cover rounded-xl" />
              <span class="block text-[11px] text-stone-600 mt-1 px-1 truncate">
                {pendingPhotos().has(name) && <strong class="text-orange-800">Nuova · </strong>}{name}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Campo foto con didascalia: value = { src, caption } | undefined */
export function PhotoField({ gh, store, value, onChange, label = 'Foto', allowRemove = true }) {
  const [open, setOpen] = useState(false);
  const name = value ? photoName(value.src) : '';
  return (
    <div class="flex flex-col gap-2">
      <span class="text-[13px] font-bold text-stone-700">{label}</span>
      {value ? (
        <div class="flex flex-col sm:flex-row gap-3 items-start">
          <button type="button" onClick={() => setOpen(true)} class="shrink-0 rounded-xl overflow-hidden border border-stone-200" aria-label="Cambia foto">
            <PhotoThumb gh={gh} name={name} class="w-40 h-28 object-cover" />
          </button>
          <div class="flex-1 w-full flex flex-col gap-2">
            <Field label="Didascalia">
              <TextInput value={value.caption} onInput={v => onChange({ ...value, caption: v })} />
            </Field>
            <div class="flex flex-wrap gap-2 items-center">
              <span class="font-mono text-xs text-stone-500 truncate max-w-full">{name}{pendingPhotos().has(name) && ' (nuova, da salvare)'}</span>
              <Button onClick={() => setOpen(true)}>Cambia</Button>
              {allowRemove && <Button variant="danger" onClick={() => onChange(undefined)}>Rimuovi</Button>}
            </div>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} class="min-h-[120px] rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50 hover:border-orange-400 flex flex-col items-center justify-center gap-2 p-4 text-stone-600">
          <Icon d={icons.upload} size={26} />
          <span class="text-sm font-bold text-stone-900">Scegli dalla libreria o carica una foto</span>
          <span class="text-xs">JPG o PNG: il sito crea da solo le versioni leggere</span>
        </button>
      )}
      {open && (
        <PhotoLibraryDialog
          gh={gh}
          photos={store.photos}
          onClose={() => setOpen(false)}
          onPick={n => { setOpen(false); onChange({ src: photoSrc(n), caption: value ? value.caption : '' }); }}
        />
      )}
    </div>
  );
}
