// Genera tutte le icone (favicon, Apple, Android/PWA, maskable) a partire
// da un unico disegno vettoriale. Modifica ART qui sotto e rilancia:
//   npm run build:icons
import sharp from 'sharp';
import { writeFileSync, mkdirSync } from 'node:fs';

const BG = '#1C1917';      // stone-900
// Disegno su tela 512x512: Penna della Rocca stilizzata + tracciato della via
const ART = `
  <circle cx="150" cy="168" r="28" fill="#FDBA74"/>
  <polygon points="250,404 360,262 446,404" fill="#57534E"/>
  <polygon points="80,404 206,190 246,234 300,124 432,404" fill="#EA580C"/>
  <polygon points="300,124 432,404 336,404 292,246" fill="#C2410C"/>
  <polyline points="176,404 206,342 244,306 262,252 288,204 300,140"
            fill="none" stroke="#FFFFFF" stroke-width="11" stroke-linecap="round"
            stroke-linejoin="round" stroke-dasharray="2 24"/>
  <circle cx="300" cy="134" r="12" fill="#FFFFFF"/>
  <rect x="64" y="404" width="384" height="14" rx="7" fill="#78716C"/>
`;

// scale < 1 rimpicciolisce il disegno attorno al centro (zona sicura maskable)
const svg = ({ rounded = false, scale = 1, transparent = false } = {}) => {
  const t = (1 - scale) * 256;
  const bg = transparent
    ? ''
    : `<rect width="512" height="512" ${rounded ? 'rx="112"' : ''} fill="${BG}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg}<g transform="translate(${t} ${t}) scale(${scale})">${ART}</g></svg>`;
};

const out = 'assets/icons';
mkdirSync(out, { recursive: true });

// Favicon vettoriale (angoli arrotondati) e sorgente maskable di riferimento
writeFileSync(`${out}/favicon.svg`, svg({ rounded: true, scale: 0.92 }));
writeFileSync(`${out}/icon-source.svg`, svg());

const targets = [
  // [file, size, options]
  ['favicon-32.png', 32, { rounded: true, scale: 0.92 }],
  ['apple-touch-icon.png', 180, { scale: 0.86 }],       // iOS: quadrata piena, iOS arrotonda da sé
  ['icon-192.png', 192, { rounded: true, scale: 0.92 }],
  ['icon-512.png', 512, { rounded: true, scale: 0.92 }],
  ['icon-maskable-192.png', 192, { scale: 0.72 }],      // Android: contenuto nella zona sicura (80%)
  ['icon-maskable-512.png', 512, { scale: 0.72 }],
];

for (const [file, size, opts] of targets) {
  await sharp(Buffer.from(svg(opts)), { density: 384 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(`${out}/${file}`);
  console.log(`✓ ${out}/${file}`);
}
