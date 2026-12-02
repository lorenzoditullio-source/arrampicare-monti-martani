// Disegno automatico della parete: zone e linee da una foto di prova
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceWall } from '../../src/lib/wall-trace.js';
import { normalizePart, parsePts, ptsString, reframePart, wallShown, sketchStyleOf } from '../../src/lib/sketch.js';
import { renderSketchSvg } from '../../src/lib/sketch-render.js';
import { serializePart } from '../../src/admin/lib/sketch-data.js';

/** Foto finta: cielo azzurro sopra, roccia chiara con una fascia scura, vegetazione in basso a sinistra */
function fakePhoto(W = 160, H = 154) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const ridge = 30 + Math.abs(x - W / 2) * 0.6; // profilo a punta
    let c = [90, 140, 205]; // cielo
    if (y > ridge) c = [182, 181, 178]; // roccia chiara
    if (y > ridge && x > 70 && x < 95 && y > 60 && y < 120) c = [104, 103, 100]; // canale in ombra
    if (y > 115 && x < 60) c = [64, 72, 58]; // vegetazione
    if (Math.abs(x - 120) < 2 && y > 50 && y < 140) c = [220, 30, 30]; // tracciato rosso disegnato sulla foto
    data.set([...c, 255], i);
  }
  return { width: W, height: H, data };
}

test('disegno della parete: profilo, roccia, ombra e vegetazione; il tracciato rosso si ignora', () => {
  const t = traceWall(fakePhoto(), { detail: 2, smooth: false });
  const kinds = new Set(t.regions.map(r => r.cls));
  assert.ok(kinds.has('rock'), 'c\'è la roccia');
  assert.ok(kinds.has('veg'), 'c\'è la vegetazione');
  assert.ok(kinds.has('mid') || kinds.has('dark'), 'c\'è la roccia in ombra');
  // Il tracciato rosso (x = 120) non diventa una linea della parete
  for (const l of t.lines) assert.ok(!l.every(p => Math.abs(p[0] - 120) < 4), 'una linea ricalca il tracciato rosso');
  // Pochi punti: nel file occupa poco
  const n = t.regions.reduce((a, r) => a + r.loop.length, 0) + t.lines.reduce((a, l) => a + l.length, 0);
  assert.ok(n < 1500, `troppi punti: ${n}`);
});

test('disegno della parete: pixel trasparenti (fuori dalla foto) sono vuoti', () => {
  const img = fakePhoto();
  for (let i = 0; i < img.width * 40; i++) img.data[i * 4 + 3] = 0; // striscia in alto trasparente
  const t = traceWall(img, { detail: 1, smooth: false });
  assert.ok(t.regions.some(r => r.cls === 'rock'));
});

test('disegno della parete nello schizzo: al posto della foto, nel file e quando la foto si sposta', () => {
  const wall = { style: 'classico', detail: 2, zones: [{ kind: 'rock', pts: '10,200 120,20 230,200' }, { kind: 'dark', pts: '100,120 130,90 140,150' }], lines: ['60,150 90,120 100,100'] };
  const part = normalizePart({ photo: { src: 'foto.jpg', zoom: 1 }, stations: [{ x: 120, y: 60, kind: 'sosta', label: 'S1' }], wall });
  assert.ok(wallShown(part));
  const svg = renderSketchSvg({ part, style: sketchStyleOf({}), hasPhoto: false });
  assert.match(svg, /class="sketch-wall"/);
  assert.match(svg, /data-wall="dark"/);
  assert.ok(!svg.includes('<polygon'), 'niente parete stilizzata sotto il disegno');
  // nel file, compatto; «Mostra la foto» lo nasconde senza perderlo
  const o = serializePart({ ...part, wall: { ...part.wall, off: true } });
  assert.equal(o.wall.zones[0].pts, '10,200 120,20 230,200');
  assert.equal(o.wall.off, true);
  assert.equal(wallShown(normalizePart(o)), false);
  // la foto ingrandita con «il disegno segue la foto»: il disegno della parete la segue
  const moved = reframePart(part, { zoom: 1, ox: 0, oy: 0 }, { zoom: 2, ox: 0, oy: 0 });
  const [p0] = parsePts(moved.wall.zones[0].pts);
  assert.deepEqual(p0, [-100, 285]);
  assert.equal(ptsString([[1.234, 5.678]]), '1.2,5.7');
});
