// Copia librerie e font da node_modules dentro assets/, così il sito
// non dipende da CDN esterni e funziona anche offline.
import { cpSync, mkdirSync } from 'node:fs';

const copies = [
  ['node_modules/leaflet/dist/leaflet.js', 'assets/vendor/leaflet/leaflet.js'],
  ['node_modules/leaflet/dist/leaflet.css', 'assets/vendor/leaflet/leaflet.css'],
  ['node_modules/leaflet/dist/images', 'assets/vendor/leaflet/images'],
  ['node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'assets/fonts/inter-latin-wght-normal.woff2'],
  ['node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2', 'assets/fonts/inter-latin-ext-wght-normal.woff2'],
  ['node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2', 'assets/fonts/jetbrains-mono-latin-wght-normal.woff2'],
];

for (const [from, to] of copies) {
  mkdirSync(to.substring(0, to.lastIndexOf('/')), { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log(`✓ ${to}`);
}
