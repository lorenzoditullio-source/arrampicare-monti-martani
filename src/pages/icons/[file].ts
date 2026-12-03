// Icone dell'app ricavate dall'immagine scelta nell'editor («Personalizza la guida»).
// Senza immagine scelta non si crea nulla: restano le icone in public/icons/.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { getGuide } from '../../lib/data.js';
import { CUSTOM_ICONS } from '../../lib/icons.js';
import { HEADER_COLORS } from '../../lib/theme.js';

export async function getStaticPaths() {
  const guide = await getGuide();
  if (!guide.icon) return [];
  return CUSTOM_ICONS.map(t => ({ params: { file: t.file }, props: { ...t, icon: guide.icon, bg: HEADER_COLORS[guide.header] } }));
}

export async function GET({ props }) {
  const src = await readFile(new URL(`../../content/guida/${props.icon}`, `file://${process.cwd()}/src/pages/icons/`));
  const { size } = props;
  let img;
  if (props.maskable) {
    // il telefono ritaglia l'icona (cerchio, goccia…): l'immagine sta nell'80% centrale
    const inner = Math.round(size * 0.72);
    const pic = await sharp(src).resize(inner, inner, { fit: 'cover' }).png().toBuffer();
    img = sharp({ create: { width: size, height: size, channels: 4, background: props.bg } })
      .composite([{ input: pic, gravity: 'center' }]);
  } else {
    img = sharp(src).resize(size, size, { fit: 'cover' });
    if (props.flat) img = img.flatten({ background: props.bg });
  }
  const body = await img.png({ compressionLevel: 9 }).toBuffer();
  return new Response(body, { headers: { 'Content-Type': 'image/png' } });
}
