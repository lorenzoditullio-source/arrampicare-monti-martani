// Geometria dello schizzo (condivisa tra guida ed editor)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smoothPath, simplify, nearestOnLine, sketchLine, sketchPhotoStyle, photoFrame, clampFrame, photoBox, minPhotoZoom, reframePoint, reframePart, sketchParts, normalizePart, pitchSegments, midpoint, stationLabel, sketchStyleOf, DEFAULT_STYLE, curveMidpoints, nearestSegment, glueRoute, isGlued, vertexAt, routeVariants, variantStartOf, isNamedVariant } from '../../src/lib/sketch.js';
import { renderSketchSvg, legendItems, markSvg, pitchColor, lineSvg, pitchBarSvg } from '../../src/lib/sketch-render.js';
import { wallShown, MARK_TYPES, LINE_KIND_KEYS } from '../../src/lib/sketch.js';
import { serializePart } from '../../src/admin/lib/sketch-data.js';

test('smoothPath passa per primo e ultimo punto', () => {
  const d = smoothPath([[10, 200], [50, 120], [90, 30]]);
  assert.match(d, /^M10 200 C/);
  assert.match(d, /90 30$/);
  assert.equal((d.match(/C/g) || []).length, 2);
});

test('smoothPath gestisce elenchi vuoti o di un punto', () => {
  assert.equal(smoothPath([]), '');
  assert.equal(smoothPath([[5, 6]]), 'M5 6');
});

test('simplify riduce i punti di una linea quasi retta', () => {
  const pts = Array.from({ length: 50 }, (_, i) => [i * 2, 100 + (i % 2) * 0.5]);
  const out = simplify(pts, 1.6);
  assert.deepEqual(out, [pts[0], pts[pts.length - 1]]);
});

test('simplify conserva una curva', () => {
  const pts = [[0, 0], [50, 80], [100, 0]];
  assert.equal(simplify(pts, 1.6).length, 3);
});

test('nearestOnLine aggancia entro la distanza e non oltre', () => {
  const line = [[0, 100], [200, 100]];
  assert.deepEqual(nearestOnLine(line, 50, 110), [50, 100]);
  assert.equal(nearestOnLine(line, 50, 150), null);
});

test('sketchLine usa il tracciato o, se manca, le soste', () => {
  assert.deepEqual(sketchLine([[1, 2], [3, 4]], [{ x: 9, y: 9 }]), [[1, 2], [3, 4]]);
  assert.deepEqual(sketchLine([], [{ x: 9, y: 9 }, { x: 5, y: 5 }]), [[9, 9], [5, 5]]);
});

test('inquadratura: il vecchio "punto fermo" diventa zoom + spostamento senza cambiare la foto', () => {
  // scalare 2,5 attorno al punto (40 %, 30 %) = scalare al centro e spostare di (1 − z)(x − 50)
  assert.deepEqual(photoFrame({ zoom: 2.5, x: 40, y: 30 }), { z: 2.5, ox: 15, oy: 30 });
  assert.deepEqual(photoFrame({ zoom: 1, x: 50, y: 50 }), { z: 1, ox: 0, oy: 0 });
  assert.deepEqual(photoFrame({ zoom: 2, ox: -10, oy: 5 }), { z: 2, ox: -10, oy: 5 });
  // stesso punto dello schermo nei due modi (in % della cornice)
  const old = (P, F, z) => F + z * (P - F), now = (P, o, z) => 50 + o + z * (P - 50);
  for (const P of [0, 25, 50, 90]) assert.equal(old(P, 40, 2.5), now(P, 15, 2.5));
  assert.equal(
    sketchPhotoStyle({ zoom: 2.5, x: 40, y: 30 }),
    'position:absolute;left:calc(50% + 15%);top:calc(50% + 30%);width:100%;height:100%;max-width:none;object-fit:cover;transform-origin:50% 50%;transform:translate(-50%,-50%) scale(2.5);',
  );
});

test('inquadratura: la foto con le sue proporzioni, anche i lati che a zoom 1 sbordano', () => {
  const F = 240 / 230;
  // foto 4:3 (più larga della cornice): a zoom 1 riempie l'altezza e sborda ai lati
  const b = photoBox(4 / 3);
  assert.equal(b.h, 1);
  assert.ok(Math.abs(b.w - (4 / 3) / F) < 1e-9);
  // foto intera: zoom minimo = cornice / foto (bande sopra e sotto)
  assert.ok(minPhotoZoom(4 / 3) <= F / (4 / 3) && F / (4 / 3) - minPhotoZoom(4 / 3) < 0.01);
  assert.equal(minPhotoZoom(), 1);
  // foto verticale: sborda sopra e sotto
  assert.equal(photoBox(0.75).w, 1);
  assert.ok(photoBox(0.75).h > 1);
  // stile: larghezza vera della foto, centrata più lo spostamento
  assert.equal(
    sketchPhotoStyle({ zoom: 1, ox: -10, oy: 0 }, 4 / 3),
    'position:absolute;left:calc(50% + -10%);top:calc(50% + 0%);width:127.78%;height:100%;max-width:none;object-fit:cover;transform-origin:50% 50%;transform:translate(-50%,-50%) scale(1);',
  );
});

test('inquadratura: con una foto larga si arriva fino al bordo destro e la si vede intera', () => {
  const a = 16 / 9;
  const b = photoBox(a);
  // a zoom 1 la si sposta fino a mostrare il bordo destro (prima era bloccata al centro)
  const right = clampFrame({ z: 1, ox: -999, oy: 0 }, a);
  assert.ok(Math.abs(right.ox - -((b.w - 1) * 50)) < 0.01);
  assert.equal(clampFrame({ z: 1, ox: 0, oy: 30 }, a).oy, 0);
  // si rimpicciolisce fino alla foto intera, non oltre
  const whole = clampFrame({ z: 0.1, ox: 0, oy: 0 }, a);
  assert.ok(Math.abs(whole.z - minPhotoZoom(a)) < 0.01);
  // a foto intera si può spostare solo dentro le bande, in verticale
  const inside = clampFrame({ z: whole.z, ox: 40, oy: 40 }, a);
  assert.ok(Math.abs(inside.ox) < 0.6);
  assert.ok(inside.oy > 0 && inside.oy <= (1 - whole.z) * 50 + 0.01);
});

test('inquadratura: lo spostamento non lascia bordi vuoti', () => {
  assert.deepEqual(clampFrame({ z: 1, ox: 20, oy: -20 }), { z: 1, ox: 0, oy: 0 });
  assert.deepEqual(clampFrame({ z: 2, ox: 80, oy: -10 }), { z: 2, ox: 50, oy: -10 });
  assert.equal(clampFrame({ z: 9, ox: 0, oy: 0 }).z, 6);
});

test('il disegno segue la foto quando cambia l\'inquadratura', () => {
  const a = { zoom: 1 }, b = { zoom: 2, ox: 10, oy: -5 };
  const p = reframePoint([100, 100], a, b);
  assert.deepEqual(p, [104, 73.5]);
  assert.deepEqual(reframePoint(p, b, a), [100, 100]);
  const part = normalizePart({ route: [[100, 100], [120, 80]], stations: [{ x: 100, y: 100, pitchIndex: 0 }], marks: [{ x: 120, y: 80, type: 'fix' }], crux: [{ x: 110, y: 90, grade: 'V' }], lines: [{ kind: 'discesa', points: [[100, 100], [120, 80]] }] });
  const moved = reframePart(part, a, b);
  assert.deepEqual(moved.route[0], [104, 73.5]);
  assert.deepEqual([moved.stations[0].x, moved.stations[0].y], [104, 73.5]);
  assert.deepEqual(moved.lines[0].points[0], [104, 73.5]);
});

test('parti: le schede vecchie (route, svgPath, sketchPhoto) diventano una parte uguale', () => {
  const parts = sketchParts({ sketchPhoto: { src: 'x.jpg', zoom: 1, x: 50, y: 50 }, route: [[1, 2], [3, 4]], svgPath: [{ x: 1, y: 2, label: 'Attacco (Targa)' }, { x: 3, y: 4, label: 'S1', pitchIndex: 0 }, { x: 5, y: 6, label: 'Uscita' }] });
  assert.equal(parts.length, 1);
  assert.deepEqual(parts[0].stations.map(s => s.kind), ['attacco', 'sosta', 'sosta']);
  assert.equal(parts[0].stations[0].label, 'Attacco (Targa)');
  assert.equal(parts[0].stations[2].pitchIndex, undefined);
  assert.equal(parts[0].photo.src, 'x.jpg');
  assert.deepEqual(sketchParts({}), []);
  // formato nuovo: passa così com'è (con i valori di partenza)
  const p2 = sketchParts({ sketchParts: [{ label: 'Parte alta', stations: [{ x: 1, y: 1, kind: 'calata', rappel: '30 m' }] }] });
  assert.deepEqual(p2[0].stations[0], { x: 1, y: 1, label: '', kind: 'calata', rappel: '30 m', anchor: '' });
  assert.equal(stationLabel(p2[0].stations[0], p2[0]), 'D1');
  assert.deepEqual(sketchStyleOf({ sketchStyle: { width: 5 } }), { width: 5, dashed: true, color: '#f97316', byGrade: false, labels: false, pitchBar: false, textSize: 3, dotSize: 3, markSize: 3 });
});

test('tiri sulla linea: ogni sosta collegata chiude il suo tratto', () => {
  const part = normalizePart({
    route: [[100, 200], [100, 150], [100, 100], [100, 50], [100, 20]],
    stations: [{ x: 100, y: 200, label: 'Attacco' }, { x: 102, y: 150, pitchIndex: 0 }, { x: 100, y: 50, pitchIndex: 1 }],
  });
  const { segments, rest } = pitchSegments(part);
  assert.deepEqual(segments.map(s => s.pitchIndex), [0, 1]);
  assert.deepEqual(segments[0].points[0], [100, 200]);
  assert.deepEqual(segments[0].points.at(-1), [100, 150]);
  assert.deepEqual(segments[1].points.at(-1), [100, 50]);
  assert.equal(rest.length, 1); // oltre l'ultima sosta, fino alla cima
  assert.deepEqual(rest[0].at(-1), [100, 20]);
  assert.deepEqual(midpoint([[0, 0], [0, 10]]), [0, 5]);
});

test('tiri senza tracciato disegnato: la linea unisce le soste', () => {
  const part = normalizePart({ stations: [{ x: 50, y: 200, label: 'Attacco' }, { x: 60, y: 150, pitchIndex: 0 }, { x: 55, y: 90, pitchIndex: 1 }, { x: 80, y: 120, kind: 'calata' }] });
  const { segments, rest } = pitchSegments(part);
  assert.deepEqual(segments.map(s => s.pitchIndex), [0, 1]);
  assert.equal(rest.length, 0);
  // nessuna sosta collegata: tutta la linea senza tiri
  assert.equal(pitchSegments(normalizePart({ route: [[0, 0], [10, 10]] })).rest.length, 1);
});

test('disegno SVG: tiri colorati, scritte, nomi sicuri, simboli', () => {
  const part = normalizePart({
    route: [[100, 200], [100, 150], [100, 100]],
    stations: [{ x: 100, y: 200, label: 'Attacco' }, { x: 100, y: 150, pitchIndex: 0, label: 'S1 <b>' }, { x: 100, y: 100, pitchIndex: 1 }, { x: 140, y: 120, kind: 'calata', rappel: '30 m' }],
    marks: [{ x: 90, y: 170, type: 'fix' }], crux: [{ x: 95, y: 125, grade: 'V+' }], lines: [{ kind: 'fuga', points: [[100, 150], [130, 160]] }],
  });
  const pitches = [{ num: 'L1', grade: 'III', length: '40 m' }, { num: 'L2', grade: '6b', length: '30 m' }];
  const svg = renderSketchSvg({ part, pitches, style: { ...sketchStyleOf({}), byGrade: true, labels: true }, hasPhoto: true });
  assert.equal((svg.match(/data-seg="/g) || []).length, 2);
  assert.match(svg, /data-seg="0" data-color="#15803d"/);
  assert.match(svg, /data-seg="1" data-color="#ca8a04"/);
  assert.match(svg, /L2 · 6b · 30 m/);
  assert.match(svg, /S1 &lt;b&gt;/);
  assert.doesNotMatch(svg, /<b>/);
  assert.match(svg, /D1 · 30 m/);
  assert.match(svg, /data-line="fuga"/);
  assert.doesNotMatch(svg, /<polygon/); // con la foto niente parete stilizzata
  assert.match(renderSketchSvg({ part, style: sketchStyleOf({}) }), /<polygon/);
  for (const t of Object.keys(MARK_TYPES)) assert.ok(markSvg(t, 0, 0).length > 20, t);
  assert.equal(pitchColor('Progetto'), '#a8a29e');
  assert.deepEqual(legendItems([part], sketchStyleOf({})).map(i => i.key), ['via', 'fuga', 'attacco', 'sosta', 'calata', 'crux', 'fix']);
});

test('dimensione del testo e dei pallini delle soste', async () => {
  const { renderSketchSvg } = await import('../../src/lib/sketch-render.js');
  const part = normalizePart({ route: [[100, 200], [100, 50]], stations: [{ x: 100, y: 200, kind: 'attacco' }, { x: 100, y: 120, kind: 'sosta', pitchIndex: 0 }], crux: [{ x: 120, y: 150, grade: 'V' }] });
  const pitches = [{ num: 'L1', grade: 'IV', length: '30 m' }];
  const normal = renderSketchSvg({ part, pitches, style: { ...DEFAULT_STYLE, labels: true } });
  const big = renderSketchSvg({ part, pitches, style: { ...DEFAULT_STYLE, labels: true, textSize: 5, dotSize: 5 } });
  const small = renderSketchSvg({ part, pitches, style: { ...DEFAULT_STYLE, labels: true, textSize: 1, dotSize: 1 } });
  // Normale: niente trasformazioni in più, scritte a 9 (soste) e 8 (tiri)
  assert.ok(!/scale\(1\.55\)|scale\(0\.6\)/.test(normal));
  assert.match(normal, /font-size="9"[^>]*>S1</);
  assert.match(normal, /font-size="8"[^>]*>L1 · IV · 30 m</);
  // Grande: scritte più grandi, pallini ingranditi attorno al loro centro, nome spostato fuori
  assert.match(big, /font-size="13\.1"[^>]*>S1</);
  assert.match(big, /font-size="11\.6"[^>]*>L1 · IV · 30 m</);
  assert.match(big, /translate\(100 120\) scale\(1\.55\) translate\(-100 -120\)/);
  assert.match(big, /<text x="113\.3" y="124\.6"/);
  assert.match(big, /class="sketch-crux" transform="translate\(120 150\) scale\(1\.45\)"/);
  // Piccolo
  assert.match(small, /font-size="6\.3"[^>]*>S1</);
  assert.match(small, /scale\(0\.6\)/);
});

test('punti a metà dei tratti e tratto più vicino', () => {
  // Linea dritta a passi uguali: il tratto centrale ha il punto a metà esatta, uno per tratto
  const mids = curveMidpoints([[0, 0], [0, 10], [0, 20], [0, 30]]);
  assert.equal(mids.length, 3);
  assert.deepEqual(mids[1], [0, 15]);
  assert.ok(mids[0][1] > 0 && mids[0][1] < 10 && mids[2][1] > 20 && mids[2][1] < 30);
  const n = nearestSegment([[0, 0], [0, 10], [0, 20]], [3, 14]);
  assert.equal(n.i, 1);
  assert.equal(n.d, 3);
  assert.deepEqual(n.p, [0, 14]);
});

test('aggancio della linea della via alle soste', () => {
  const route = [[100, 200], [100, 150], [110, 100], [100, 50]];
  const stations = [
    { x: 100, y: 210, kind: 'attacco' }, // prima dell'inizio: diventa il primo punto
    { x: 101, y: 151, kind: 'sosta', pitchIndex: 0 }, // vicino a un punto: lo sposta
    { x: 108, y: 120, kind: 'sosta', pitchIndex: 1 }, // a metà tratto: nuovo punto
    { x: 160, y: 80, kind: 'sosta', pitchIndex: 2 }, // troppo lontana
    { x: 140, y: 120, kind: 'calata' }, // le calate non si agganciano
  ];
  const { route: r, glued, far } = glueRoute(route, stations, 20);
  assert.deepEqual(glued, [0, 1, 2]);
  assert.deepEqual(far, [3]);
  assert.deepEqual(r, [[100, 210], [100, 200], [101, 151], [108, 120], [110, 100], [100, 50]]);
  const part = { route: r, stations };
  assert.ok(isGlued(part, stations[2]));
  assert.ok(!isGlued(part, stations[3]));
  assert.ok(!isGlued(part, stations[4]));
  assert.equal(vertexAt(r, 108.3, 120.2), 3);
  // Già agganciate: nulla cambia
  assert.deepEqual(glueRoute(r, stations.slice(0, 3)).route, r);
});

test('dimensione dei simboli', async () => {
  const { renderSketchSvg } = await import('../../src/lib/sketch-render.js');
  const part = normalizePart({ marks: [{ x: 50, y: 60, type: 'clessidra' }] });
  assert.match(renderSketchSvg({ part, style: DEFAULT_STYLE }), /translate\(50 60\) scale\(1\)/);
  assert.match(renderSketchSvg({ part, style: { ...DEFAULT_STYLE, markSize: 1 } }), /translate\(50 60\) scale\(0\.55\)/);
});

test('il tratto oltre l\'ultima sosta è l\'ultimo tiro se non ha una sua sosta', () => {
  const part = normalizePart({ route: [[100, 200], [100, 150], [100, 100], [100, 50]], stations: [{ x: 100, y: 200, kind: 'attacco' }, { x: 100, y: 150, kind: 'sosta', pitchIndex: 0 }, { x: 100, y: 100, kind: 'sosta', pitchIndex: 1 }] });
  // Senza sapere quanti tiri: il pezzo finale resta senza tiro
  assert.deepEqual(pitchSegments(part).segments.map(s => s.pitchIndex), [0, 1]);
  assert.equal(pitchSegments(part).rest.length, 1);
  // Tre tiri: il pezzo finale è L3
  const three = pitchSegments(part, 3);
  assert.deepEqual(three.segments.map(s => s.pitchIndex), [0, 1, 2]);
  assert.deepEqual(three.segments[2].points.at(-1), [100, 50]);
  assert.equal(three.rest.length, 0);
  // Due tiri soltanto: il pezzo finale resta fuori
  assert.equal(pitchSegments(part, 2).rest.length, 1);
});

test('etichette: ognuna sceglie il lato libero, senza coprire le altre', async () => {
  const { layoutSketchLabels } = await import('../../src/lib/sketch-render.js');
  const style = sketchStyleOf({});
  const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  // S2 e una calata D1 quasi sovrapposte (il caso della foto inviata)
  const part = normalizePart({
    route: [[150, 205], [162, 160], [138, 112], [150, 45]],
    stations: [
      { x: 150, y: 205, kind: 'attacco', label: 'Attacco' },
      { x: 162, y: 160, kind: 'sosta', pitchIndex: 0, label: 'S1' },
      { x: 138, y: 112, kind: 'sosta', pitchIndex: 1, label: 'S2' },
      { x: 146, y: 117, kind: 'calata', label: '', rappel: '60 m' },
    ],
    marks: [{ x: 166, y: 132, type: 'clessidra' }],
  });
  const labels = layoutSketchLabels({ part, pitches: [{ num: 'L1' }, { num: 'L2', grade: 'V+', length: '25 m' }], style: { ...style, labels: true } });
  const boxes = labels.map(l => l.box);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.equal(overlap(boxes[i], boxes[j]), 0, `${labels[i].text} copre ${labels[j].text}`);
  // nessuna etichetta sopra un pallino o sopra la clessidra
  const dots = part.stations.map(s => [s.x - 6, s.y - 6, s.x + 6, s.y + 6]);
  for (const l of labels) for (const d of [...dots, [162, 127, 170, 137]]) assert.equal(overlap(l.box, d), 0, `${l.text} copre un simbolo`);
  // dove c'è posto resta dov'era (a destra del pallino)
  const s1 = labels.find(l => l.text === 'S1');
  assert.equal(s1.anchor, 'start');
  assert.ok(s1.x > 162);
});

test('etichette sistemate a mano: lato scelto o posizione esatta con la linea che la collega', async () => {
  const { layoutSketchLabels, renderSketchSvg } = await import('../../src/lib/sketch-render.js');
  const style = sketchStyleOf({});
  const part = normalizePart({ stations: [
    { x: 100, y: 100, kind: 'sosta', label: 'S1', labelPos: 'n' },
    { x: 60, y: 60, kind: 'sosta', label: 'S2', labelAt: [40, 30] },
  ] });
  const [a, b] = layoutSketchLabels({ part, style });
  assert.equal(a.manual, 'pos');
  assert.equal(a.anchor, 'middle');
  assert.ok(a.box[3] < 100 - 6, 'sopra il pallino');
  assert.equal(b.manual, 'at');
  assert.ok(Math.abs((b.box[0] + b.box[2]) / 2 - 100) < 0.01);
  assert.ok(b.leader, 'lontana: c\'è la linea verso il pallino');
  const svg = renderSketchSvg({ part, style });
  assert.match(svg, /text-anchor="middle"[^>]*>S2</);
});

test('misure più piccole: -1 e 0 sotto la vecchia minima, gli schizzi salvati non cambiano', async () => {
  const { textScale, dotScale, markScale, sizeValue } = await import('../../src/lib/sketch.js');
  assert.ok(markScale({ markSize: -1 }) < markScale({ markSize: 0 }));
  assert.ok(markScale({ markSize: 0 }) < markScale({ markSize: 1 }));
  assert.equal(markScale({ markSize: 1 }), 0.55);
  assert.equal(dotScale({ dotSize: 1 }), 0.6);
  assert.equal(textScale({ textSize: 5 }), 1.45);
  assert.equal(textScale({}), 1);
  assert.equal(sizeValue(0), 0);
  assert.equal(sizeValue(undefined), 3);
  assert.equal(sizeValue(-7), -1);
});

test('disegno della parete fatto a mano: ghiaione e scritte', () => {
  const part = normalizePart({
    photo: { src: 'parete.jpg' },
    wall: {
      style: 'scuro',
      zones: [{ kind: 'rock', pts: '0,0 240,0 240,230 0,230' }, { kind: 'scree', pts: '20,180 80,170 90,220 25,225' }, { kind: 'lava', pts: '1,1 2,2 3,1' }],
      lines: [],
      labels: [{ x: 120.04, y: 30, text: '  LA ROCCA <b> ' }, { x: 10, y: 10, text: '   ' }, { x: 'a', y: 3, text: 'X' }],
    },
  });
  // zone sconosciute e scritte vuote o senza posizione si scartano
  assert.deepEqual(part.wall.zones.map(z => z.kind), ['rock', 'scree']);
  assert.deepEqual(part.wall.labels, [{ x: 120.04, y: 30, text: 'LA ROCCA <b>' }]);
  const svg = renderSketchSvg({ part, style: sketchStyleOf({}), hasPhoto: false });
  const id = svg.match(/<pattern id="(ghiaione-scuro-[a-z0-9]+)"/)[1];
  assert.ok(svg.includes(`fill="url(#${id})"`));
  assert.match(svg, /data-wall-label="">LA ROCCA &lt;b&gt;<\/text>/);
  assert.doesNotMatch(svg, /<b>/);
  // una parete con le sole scritte si vede e si salva
  const onlyText = normalizePart({ wall: { zones: [], lines: [], labels: [{ x: 50, y: 60, text: 'PILASTRO' }] } });
  assert.equal(wallShown(onlyText), true);
  assert.deepEqual(serializePart(onlyText).wall.labels, [{ x: 50, y: 60, text: 'PILASTRO' }]);
  assert.deepEqual(serializePart(part).wall.labels, [{ x: 120, y: 30, text: 'LA ROCCA <b>' }]);
  // le scritte seguono la foto quando cambia l'inquadratura, come il resto del disegno
  const moved = reframePart(part, { z: 1, ox: 0, oy: 0 }, { z: 2, ox: 0, oy: 0 });
  assert.notDeepEqual([moved.wall.labels[0].x, moved.wall.labels[0].y], [part.wall.labels[0].x, part.wall.labels[0].y]);
  assert.equal(moved.wall.labels[0].text, 'LA ROCCA <b>');
});

test('foto dello schizzo: zoom al massimo su una foto larga resta dentro il limite della pubblicazione', async () => {
  const { PHOTO_SHIFT_MAX } = await import('../../src/lib/sketch.js');
  // panorama molto largo, zoom 6 e spostamento fino al bordo
  const f = clampFrame({ z: 6, ox: -1e6, oy: 1e6 }, 8);
  assert.ok(Math.abs(f.ox) <= PHOTO_SHIFT_MAX && Math.abs(f.oy) <= PHOTO_SHIFT_MAX);
  const part = serializePart({ photo: { src: 'x.jpg', zoom: 6, ox: 5000, oy: -5000 }, route: [], lines: [], stations: [], marks: [] });
  assert.equal(part.photo.ox, PHOTO_SHIFT_MAX);
  assert.equal(part.photo.oy, -PHOTO_SHIFT_MAX);
  // il limite di prima (250) bloccava già una foto 4:3 a zoom 6
  assert.ok(Math.abs(clampFrame({ z: 6, ox: 1e6, oy: 0 }, 4 / 3).ox) > 250);
});

test('ghiaione: ogni disegno ha il suo motivo (più parti nella stessa pagina)', () => {
  const part = normalizePart({ wall: { style: 'classico', zones: [{ kind: 'scree', pts: '10,200 100,200 100,220 10,220' }], lines: [] } });
  const idOf = o => renderSketchSvg({ part, style: sketchStyleOf({}), ...o }).match(/<pattern id="([^"]+)"/)[1];
  // parti diverse della stessa pagina: id diversi
  assert.notEqual(idOf({ idKey: 'p0' }), idOf({ idKey: 'p1' }));
  // stesso disegno: stesso id (le schede PDF non si rifanno, l'editor non ridisegna)
  assert.equal(idOf({ idKey: 'p0' }), idOf({ idKey: 'p0' }));
  assert.equal(idOf({}), idOf({}));
});

test('simbologia delle guide: simboli, forme lunghe, chiodi contati e barra dei tiri', () => {
  // tutte le linee e tutti i simboli hanno un disegno
  for (const k of LINE_KIND_KEYS.filter(k => k !== 'via')) assert.ok(lineSvg(k, [[50, 150], [60, 100], [55, 40]]).length > 40, k);
  // sigle come nelle relazioni stampate
  assert.match(markSvg('clessidra', 0, 0), />CL</);
  assert.match(markSvg('cuneo', 0, 0), />CN</);
  assert.match(markSvg('spuntone', 0, 0), />SP</);
  // chiodi contati: «P8» (il numero solo sul chiodo normale, e solo da 1 a 99)
  assert.match(markSvg('chiodo', 0, 0, 1, 8), />8</);
  const part = normalizePart({
    route: [[100, 200], [110, 60]],
    stations: [{ x: 100, y: 200, kind: 'attacco' }, { x: 104, y: 140, pitchIndex: 0 }, { x: 110, y: 60, pitchIndex: 1 }],
    marks: [{ x: 50, y: 50, type: 'chiodo', n: 8 }, { x: 60, y: 60, type: 'fix', n: 3 }, { x: 70, y: 70, type: 'chiodo', n: 500 }, { x: 1, y: 1, type: 'inventato' }],
    lines: [{ kind: 'colatoio', points: [[150, 40], [150, 120]] }, { kind: 'nonesiste', points: [[0, 0], [1, 1]] }],
  });
  assert.deepEqual(part.marks, [{ x: 50, y: 50, type: 'chiodo', n: 8 }, { x: 60, y: 60, type: 'fix' }, { x: 70, y: 70, type: 'chiodo' }]);
  assert.deepEqual(part.lines.map(l => l.kind), ['colatoio']);
  const style = sketchStyleOf({ sketchStyle: { pitchBar: true } });
  const svg = renderSketchSvg({ part, style });
  assert.match(svg, /data-line="colatoio"/);
  assert.match(svg, /data-pitchbar/);
  // due tiri: due tratti nella barra, tre tacche (attacco e due soste)
  assert.equal((pitchBarSvg(part).match(/<rect/g) || []).length, 2);
  assert.doesNotMatch(renderSketchSvg({ part, style: sketchStyleOf({}) }), /data-pitchbar/);
  const legend = legendItems([part], style);
  assert.ok(legend.some(i => i.key === 'colatoio' && i.label === 'Colatoio'));
  assert.ok(legend.some(i => i.key === 'tiri'));
  assert.ok(legend.some(i => i.key === 'chiodo' && /il numero dice quanti/.test(i.label)));
});

test('simbologia: lo schema dei contenuti conosce gli stessi simboli e le stesse linee', async () => {
  const { readFile } = await import('node:fs/promises');
  const cfg = await readFile(new URL('../../src/content.config.ts', import.meta.url), 'utf8');
  const list = name => JSON.parse(cfg.match(new RegExp(`const ${name} = (\\[[^\\]]*\\])`))[1].replace(/'/g, '"'));
  assert.deepEqual(list('MARCHE'), Object.keys(MARK_TYPES));
  assert.deepEqual(list('LINEE'), LINE_KIND_KEYS.filter(k => k !== 'via'));
});

test('varianti: i campi restano solo sulle varianti, numerate V1, V2… di seguito nelle parti', () => {
  const pts = [[10, 100], [20, 60], [30, 20]];
  const parts = [
    normalizePart({ lines: [{ kind: 'variante', points: pts, name: ' Prima ', grade: '6a', from: 'S2', desc: 'Placca' }, { kind: 'variante', points: pts }, { kind: 'discesa', points: pts, name: 'ignorato' }] }),
    normalizePart({ lines: [{ kind: 'variante', points: pts, name: 'Seconda', length: '20 m' }] }),
  ];
  assert.deepEqual(parts[0].lines[0], { kind: 'variante', points: pts, name: 'Prima', grade: '6a', from: 'S2', desc: 'Placca' });
  assert.equal(parts[0].lines[2].name, undefined);
  assert.equal(isNamedVariant(parts[0].lines[1]), false);
  assert.equal(variantStartOf(parts, 1), 1);
  const v = routeVariants(parts);
  assert.deepEqual(v.map(x => [x.code, x.name, x.part, x.line]), [['V1', 'Prima', 0, 0], ['V2', 'Seconda', 1, 0]]);
  assert.equal(v[1].length, '20 m');
  // disegno: bollino e linea con il numero; la variante senza nome resta una linea semplice
  const svg = renderSketchSvg({ part: parts[1], style: DEFAULT_STYLE, variantStart: 1 });
  assert.match(svg, /data-variant="1"/);
  assert.match(svg, /data-variant-badge="1"[^>]*>.*V2</);
  const plain = renderSketchSvg({ part: parts[0], style: DEFAULT_STYLE });
  assert.equal((plain.match(/data-variant-badge=/g) || []).length, 1);
  // salvataggio: campi scritti prima dei punti, solo quelli pieni
  const saved = serializePart({ ...parts[0], lines: [{ ...parts[0].lines[0], grade: '  ' }] });
  assert.deepEqual(Object.keys(saved.lines[0]), ['kind', 'name', 'from', 'desc', 'points']);
});

test('bollino della variante: in automatico non copre la via accanto; si sposta a mano come le etichette', async () => {
  const { layoutSketchLabels } = await import('../../src/lib/sketch-render.js');
  // Via verticale e variante parallela 5 unità a sinistra (come una variante del primo tiro)
  const route = [[105, 200], [105, 120]];
  const varPts = [[100, 200], [100, 160], [100, 125]];
  const part = normalizePart({ route, stations: [{ x: 105, y: 200, kind: 'attacco' }, { x: 105, y: 120, pitchIndex: 0 }], lines: [{ kind: 'variante', points: varPts, name: 'V1' }] });
  const badge = layoutSketchLabels({ part, style: DEFAULT_STYLE }).find(l => l.type === 'variant');
  assert.equal(badge.text, 'V1');
  assert.equal(badge.index, 0);
  // la via (x = 105) non passa dentro il bollino: sta a sinistra della variante
  assert.ok(badge.box[2] < 100, `bollino in ${badge.box}`);
  const svg = renderSketchSvg({ part, style: DEFAULT_STYLE });
  assert.match(svg, /data-variant-badge="0"/);
  // Lato scelto e posizione a mano: rispettati, salvati e riletti
  const onRight = normalizePart({ ...part, lines: [{ ...part.lines[0], badgePos: 'e' }] });
  assert.ok(layoutSketchLabels({ part: onRight, style: DEFAULT_STYLE }).find(l => l.type === 'variant').box[0] > 100);
  const moved = normalizePart({ ...part, lines: [{ ...part.lines[0], badgeAt: [-30, 4] }] });
  const m = layoutSketchLabels({ part: moved, style: DEFAULT_STYLE }).find(l => l.type === 'variant');
  assert.equal(m.manual, 'at');
  assert.ok(Math.abs((m.box[0] + m.box[2]) / 2 - 70) < 0.01);
  assert.ok(m.leader, 'lontano dalla linea: la lineetta lo collega');
  assert.deepEqual(serializePart(moved).lines[0].badgeAt, [-30, 4]);
  assert.equal(serializePart(onRight).lines[0].badgePos, 'e');
  assert.equal(normalizePart(serializePart(moved)).lines[0].badgeAt[0], -30);
  // Le varianti delle parti successive continuano la numerazione
  assert.equal(layoutSketchLabels({ part, style: DEFAULT_STYLE, variantStart: 2 }).find(l => l.type === 'variant').text, 'V3');
});
