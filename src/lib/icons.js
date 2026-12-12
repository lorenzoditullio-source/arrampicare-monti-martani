// Icone dell'app. Senza icona scelta nell'editor si usano quelle della guida (public/icons/,
// create con tools/build-icons.mjs); con un'immagine scelta (campo icon di guida/info.yaml)
// src/pages/icons/[file].ts ne ricava tutte le misure durante la build.

/** Misure ricavate dall'icona scelta: file, lato, maskable (contenuto nella zona sicura) */
export const CUSTOM_ICONS = [
  { file: 'guida-32.png', size: 32 },
  { file: 'guida-180.png', size: 180, flat: true },            // iOS: quadrata piena, la arrotonda iOS
  { file: 'guida-192.png', size: 192 },
  { file: 'guida-512.png', size: 512 },
  { file: 'guida-maskable-192.png', size: 192, maskable: true }, // Android: margine per il ritaglio
  { file: 'guida-maskable-512.png', size: 512, maskable: true },
];

/** Percorsi (relativi al sito) delle icone da usare */
export function iconPaths(guide) {
  if (guide.icon) return {
    favicon: 'icons/guida-32.png', faviconType: 'image/png', small: 'icons/guida-32.png',
    apple: 'icons/guida-180.png', i192: 'icons/guida-192.png', i512: 'icons/guida-512.png',
    m192: 'icons/guida-maskable-192.png', m512: 'icons/guida-maskable-512.png', logo: 'icons/guida-192.png',
    pdfLogo: 'icons/guida-512.png',
  };
  return {
    favicon: 'icons/favicon.svg', faviconType: 'image/svg+xml', small: 'icons/favicon-32.png',
    apple: 'icons/apple-touch-icon.png', i192: 'icons/icon-192.png', i512: 'icons/icon-512.png',
    m192: 'icons/icon-maskable-192.png', m512: 'icons/icon-maskable-512.png', logo: 'icons/favicon.svg',
    pdfLogo: 'icons/icon-512.png',
  };
}
