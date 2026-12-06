// Schizzo di una via lunga pronto per le pagine (scheda e scheda da stampare): parti con
// foto ottimizzata e SVG, legenda, calate, tiri di ogni parte. Gira solo durante la build.
import { getImage } from 'astro:assets';
import { sketchParts, sketchStyleOf, partHasDrawing, sketchPhotoStyle, stationLabel, calataStartOf, partPitches, pitchSegments, wallShown } from './sketch.js';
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
    return {
      name,
      tab: part.label || (range ? `${name} · ${range}` : name),
      title: many ? `${r.name} · ${name} di ${drawnParts.length}` : r.name,
      pitches: own,
      // Con il disegno della parete la foto non serve (resta nel file, per l'editor)
      photo: part.photo && !wallShown(part)
        ? { img: await getImage(forPrint
          ? { src: part.photo.src, width: Math.min(1000, part.photo.src.width), format: 'jpeg', quality: 72 }
          : { src: part.photo.src, width: Math.min(1200, part.photo.src.width), format: 'webp', quality: 72 }), style: sketchPhotoStyle(part.photo, part.photo.src.width / part.photo.src.height) }
        : null,
      svg: renderSketchSvg({
        part,
        pitches,
        style,
        hasPhoto: !!part.photo && !wallShown(part),
        calataStart: calataStartOf(drawnParts, k),
        idKey: `p${k}`,
        ariaLabel: `Schizzo di ${r.name}${many ? `, ${name}` : ''}`,
        className,
      }),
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
    pitchData: pitches.map(p => ({ num: p.num, grade: p.grade, length: p.length, bolts: p.bolts, desc: p.desc })),
    pitchEnd,
  };
}
