// Lettura di una foto scelta dall'utente, anche in HEIC/HEIF (il formato delle foto di iPhone).
// Prima si prova il browser (Safari legge l'HEIC da solo); se non ce la fa e il file è HEIC, si
// carica al momento un convertitore (heic-to, libheif in WebAssembly): pesa qualche MB e si
// scarica solo per queste foto, non con il resto della guida.

// «Marche» del contenitore HEIF che indicano una foto HEIC/HEIF (byte 8–11, dopo «ftyp»)
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];

/** Il file è un HEIC/HEIF? Dal tipo, dal nome o dai primi byte (Windows spesso non dà il tipo). */
export async function isHeifFile(file) {
  if (/^image\/hei[cf](-sequence)?$/i.test(file.type || '')) return true;
  if (/\.hei[cf]$/i.test(file.name || '')) return true;
  try {
    const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const txt = (from, to) => String.fromCharCode(...b.slice(from, to));
    return b.length === 12 && txt(4, 8) === 'ftyp' && HEIF_BRANDS.includes(txt(8, 12));
  } catch {
    return false;
  }
}

/** Sembra un'immagine? (le foto HEIC su Windows arrivano senza tipo) */
export const looksLikeImage = file =>
  /^image\//.test(file.type || '') || /\.(jpe?g|png|webp|gif|avif|bmp|hei[cf])$/i.test(file.name || '') || !file.type;

/** Scelta dei file: anche .heic/.heif, che alcuni sistemi non riconoscono come «image/*» */
export const IMAGE_ACCEPT = 'image/*,.heic,.heif';

function viaImgTag(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('non leggibile')); };
    img.src = url;
  });
}

async function nativeDecode(blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close?.() };
    } catch { /* si prova con <img> */ }
  }
  return viaImgTag(blob);
}

/**
 * Foto → { source (da disegnare su un canvas), width, height, close() }.
 * Errori con un messaggio da mostrare: file non immagine, HEIC senza rete, file rovinato.
 */
export async function readImageFile(file) {
  try {
    return await nativeDecode(file);
  } catch {
    if (!(await isHeifFile(file))) throw new Error('Questo file non è una foto leggibile: scegli una foto JPG, PNG, WebP o HEIC');
  }
  let heicTo;
  try {
    ({ heicTo } = await import('heic-to'));
  } catch {
    throw new Error('Per leggere le foto HEIC di iPhone serve la connessione: riprova quando sei in rete');
  }
  try {
    const jpeg = await heicTo({ blob: file, type: 'image/jpeg', quality: 0.95 });
    return await nativeDecode(jpeg);
  } catch {
    throw new Error('Non riesco a leggere questa foto HEIC: prova a esportarla in JPG');
  }
}
