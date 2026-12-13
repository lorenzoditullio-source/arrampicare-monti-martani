// Schizzo di una via lunga pronto per le pagine (scheda e scheda da stampare): parti con
// foto ottimizzata e SVG, legenda, calate, tiri di ogni parte. Gira solo durante la build.
import { getImage } from 'astro:assets';
import { sketchParts, sketchStyleOf, partHasDrawing, sketchPhotoStyle, sketchPhotoRect, climbBox, stationLabel, calataStartOf, variantStartOf, routeVariants, partPitches, pitchSegments, wallShown, wallMode, wallStart, partInView } from './sketch.js';
import { renderSketchSvg, legendItems } from './sketch-render.js';

// forPrint: foto in JPEG (nei PDF le WebP diventano immagini non compresse, 10 volte più pesanti)
export async function buildRouteSketch(r, { className = 'absolute inset-0 w-full h-full', forPrint = false } = {}) {
  const allParts = r.type === 'multipitch' ? sketchParts(r) : [];
  const style = sketchStyleOf(r);
  const drawnParts = allParts.filter(partHasDrawing);
  const many = drawnParts.length > 1;
  const pitches = r.type === 'multipitch' ? r.pitches : [];
  const pitchName = i => pitches[i]?.num || `L${i + 1}`;
  const sketch = await Promise.all(drawnParts.map(async (part, k) => {
    // Tiri di questa parte: quelli che finiscono qui e l'ultimo tiro senza sosta (tratto finale)
    const own = [...new Set([...partPitches(part), ...pitchSegments(part, pitches.length).segments.map(s => s.pitchIndex)])]
      .filter(i => i < pitches.length).sort((a, b) => a - b);
    const range = own.length ? (own.length === 1 ? pitchName(own[0]) : `${pitchName(own[0])}–${pitchName(own[own.length - 1])}`) : '';
    const name = part.label || `Parte ${k + 1}`;
    // Foto e disegno insieme: due viste dello stesso schizzo, con un tasto per passare dall'una all'altra
    const both = wallMode(part) === 'entrambi';
    const showPhoto = !!part.photo && (both || !wallShown(part));
    const photoSrc = part.photo?.src;
    const svgOf = (p, hasPhoto, key) => renderSketchSvg({
      part: p,
      pitches,
      style,
      hasPhoto,
      calataStart: calataStartOf(drawnParts, k),
      variantStart: variantStartOf(drawnParts, k),
      idKey: key,
      ariaLabel: `Schizzo di ${r.name}${many ? `, ${name}` : ''}${both ? (hasPhoto ? ' (sulla foto)' : ' (disegno)') : ''}`,
      className,
    });
    return {
      name,
      tab: part.label || (range ? `${name} · ${range}` : name),
      title: many ? `${r.name} · ${name} di ${drawnParts.length}` : r.name,
      pitches: own,
      // Con il solo disegno della parete la foto non serve (resta nel file, per l'editor)
      photo: showPhoto
        ? {
          img: await getImage(forPrint
            ? { src: photoSrc, width: Math.min(1000, photoSrc.width), format: 'jpeg', quality: 72 }
            : { src: photoSrc, width: Math.min(1200, photoSrc.width), format: 'webp', quality: 72 }),
          // A tutto schermo (con la rete) la foto alla massima risoluzione, per ingrandire
          // senza sgranare: non entra nel download per l'offline (lì resta quella sopra)
          hires: !forPrint && photoSrc.width > 1200
            ? (await getImage({ src: photoSrc, width: Math.min(4000, photoSrc.width), format: 'webp', quality: 82 })).src
            : undefined,
          style: sketchPhotoStyle(part.photo, photoSrc.width / photoSrc.height),
          // Lo stesso posto in unità dello schizzo (cartolina della salita)
          rect: sketchPhotoRect(part.photo, photoSrc.width / photoSrc.height),
        }
        : null,
      // Riquadro della linea di salita: la cartolina lo tiene tutto nell'immagine
      box: climbBox(part),
      svg: both ? svgOf(partInView(part, 'foto'), true, `p${k}`) : svgOf(part, !!part.photo && !wallShown(part), `p${k}`),
      // Seconda vista (solo con foto e disegno insieme): il disegno della parete
      wallSvg: both ? svgOf(partInView(part, 'disegno'), false, `p${k}w`) : null,
      start: both ? wallStart(part) : null,
    };
  }));
  // Nome della sosta alla fine di ogni tiro (dallo schizzo, se c'è)
  const pitchEnd = i => {
    for (const part of drawnParts) {
      const st = part.stations.find(q => q.kind === 'sosta' && q.pitchIndex === i);
      if (st) return stationLabel(st, part);
    }
    return `S${i + 1}`;
  };
  return {
    allParts,
    drawnParts,
    sketch,
    legend: legendItems(drawnParts, style),
    hasPitchSegments: drawnParts.some(p => partPitches(p).length > 0),
    hasSketchDescent: drawnParts.some(p => p.lines.some(l => l.kind === 'discesa')),
    // Calate in doppia segnate nello schizzo, elencate nella discesa
    calate: drawnParts.flatMap((part, k) => part.stations.filter(s => s.kind === 'calata').map(s => ({
      name: stationLabel(s, part, calataStartOf(drawnParts, k)),
      rappel: s.rappel,
      anchor: s.anchor,
    }))),
    // Varianti con nome (bollini V1, V2…), elencate sotto i tiri; "from" = sosta da cui partono
    variants: routeVariants(drawnParts),
    pitchData: pitches.map(p => ({ num: p.num, grade: p.grade, length: p.length, bolts: p.bolts, desc: p.desc })),
    pitchEnd,
  };
}
