// Foto nell'editor: anteprime e caricamento di nuove immagini.

// Lato massimo salvato nel repository: alto, perché sulle foto si disegnano i tracciati e a
// tutto schermo si ingrandiscono. Il sito ne ricava comunque versioni leggere per le pagine.
const MAX_SIDE = 4000;
const JPEG_QUALITY = 0.9;

// Anteprime già ottimizzate dalla build: { "nome.jpg": { thumb, large, full } } (full = originale)
let built = {};
export function setBuiltPhotos(map) { built = map || {}; }

const blobCache = new Map();   // nome → objectURL (foto lette da GitHub)
const pending = new Map();     // nome → { base64, url } (caricate, non ancora salvate)

export function pendingPhotos() { return pending; }
export function clearPending(names) { names.forEach(n => pending.delete(n)); }

/** URL da mostrare per una foto (anteprima piccola o grande). */
export function photoUrl(gh, name, size = 'thumb') {
  if (!name) return null;
  if (pending.has(name)) return pending.get(name).url;
  if (built[name]) return built[name][size] || built[name].thumb;
  if (blobCache.has(name)) return blobCache.get(name);
  return null;
}

/** Per le foto non ancora presenti nella build: le scarica da GitHub. */
export async function ensurePhotoUrl(gh, name) {
  const known = photoUrl(gh, name, 'large');
  if (known) return known;
  const blob = await gh.readBlob(`src/assets/foto/${name}`);
  const url = URL.createObjectURL(blob);
  blobCache.set(name, url);
  return url;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Il file non è un\'immagine leggibile')); };
    img.src = url;
  });
}

/**
 * Prepara una foto scelta dall'utente: la ridimensiona (max 4000 px) e la converte in JPEG.
 * Si ricodifica sempre: così si tolgono i dati nascosti del telefono (posizione GPS, modello),
 * che finirebbero pubblici nel repository. Restituisce il nome con cui verrà salvata.
 */
export async function preparePhoto(file, takenNames) {
  if (!/^image\//.test(file.type)) throw new Error('Scegli un file immagine (JPG, PNG o WebP)');
  const { img, url } = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(url);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', JPEG_QUALITY));
  const base64 = await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });

  const stem = (file.name || 'foto').replace(/\.[^.]+$/, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'foto';
  const taken = new Set([...takenNames, ...pending.keys()]);
  let name = `${stem}.jpg`;
  for (let n = 2; taken.has(name); n++) name = `${stem}-${n}.jpg`;

  pending.set(name, { base64, url: URL.createObjectURL(blob), width: w, height: h });
  return name;
}

/** File da includere nel commit per le foto nuove usate dai dati salvati. */
export function photoChangesFor(names) {
  return [...new Set(names)]
    .filter(n => pending.has(n))
    .map(n => ({ path: `src/assets/foto/${n}`, base64: pending.get(n).base64 }));
}
