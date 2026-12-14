// Disegno automatico della parete: zone e linee da una foto di prova
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceWall, inkWall } from '../../src/lib/wall-trace.js';
import { normalizePart, parsePts, ptsString, reframePart, wallShown, sketchStyleOf } from '../../src/lib/sketch.js';
import { renderSketchSvg } from '../../src/lib/sketch-render.js';
import { serializePart } from '../../src/admin/lib/sketch-data.js';
import { hintsFromSteps, traceWithHints, traceKey, applySteps, sketchWall, blurredLum, snapPoint, tidyLine } from '../../src/lib/wall-tools.js';

// Grana della roccia (deterministica): le foto vere non hanno mai zone piatte
const grain = (x, y) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) * 14;

/**
 * Foto finta: cielo azzurro sopra (con una nuvola bianca), roccia chiara con un canale in ombra
 * (azzurrognolo, come l'ombra vera sotto il cielo), vegetazione in basso a sinistra, un
 * cespuglio isolato, una fessura sottile e un tracciato rosso disegnato sopra.
 */
function fakePhoto(W = 160, H = 154) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const ridge = 30 + Math.abs(x - W / 2) * 0.6; // profilo a punta
    let c = [90, 140, 205]; // cielo
    if (y < 22 && x < 40) c = [236, 238, 244]; // nuvola, liscia come il cielo
    const g = grain(x, y);
    if (y > ridge) c = [182 + g, 181 + g, 178 + g]; // roccia chiara
    if (y > ridge && x > 70 && x < 95 && y > 60 && y < 120) c = [92 + g, 100 + g, 118 + g]; // canale in ombra
    if (y > 115 && x < 60) c = [64 + g, 74 + g, 52 + g]; // vegetazione
    if (Math.hypot(x - 125, y - 62) < 5) c = [70 + g, 80 + g, 58 + g]; // cespuglio isolato
    if (y > ridge && Math.abs(x - 40 - (y - 60) * 0.25) < 1 && y > 60 && y < 108) c = [110, 110, 112]; // fessura
    if (Math.abs(x - 120) < 2 && y > 80 && y < 140) c = [220, 30, 30]; // tracciato rosso disegnato sulla foto
    data.set([...c, 255], i);
  }
  return { width: W, height: H, data };
}

const inLoop = (loop, [x, y]) => {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const kindAt = (t, kind, p) => t.regions.filter(r => r.cls === kind && inLoop(r.loop, p)).length % 2 === 1;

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

test('disegno della parete: la roccia in ombra resta roccia (non vegetazione), la vegetazione è verde', () => {
  const t = traceWall(fakePhoto(), { detail: 2, smooth: false });
  const shade = [82, 90]; // centro del canale in ombra
  assert.ok(kindAt(t, 'rock', shade), 'il canale in ombra è roccia');
  assert.ok(kindAt(t, 'mid', shade), 'il canale in ombra ha il tono d\'ombra');
  assert.ok(!kindAt(t, 'veg', shade), 'il canale in ombra non è vegetazione');
  assert.ok(kindAt(t, 'veg', [25, 140]), 'la vegetazione in basso a sinistra è vegetazione');
});

test('disegno della parete: nuvole bianche nel cielo non diventano roccia', () => {
  const t = traceWall(fakePhoto(), { detail: 2, smooth: false });
  assert.ok(!kindAt(t, 'rock', [15, 8]), 'la nuvola è finita nella roccia');
  assert.ok(kindAt(t, 'rock', [80, 70]), 'la roccia c\'è');
});

test('disegno della parete: cespuglio isolato come ciuffo, fessura come linea', () => {
  const t = traceWall(fakePhoto(), { detail: 3, smooth: false });
  const bush = t.regions.filter(r => r.cls === 'veg' && inLoop(r.loop, [125, 62]));
  assert.equal(bush.length, 1, 'il cespuglio isolato è una zona verde');
  const xs = bush[0].loop.map(p => p[0]);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 25, 'il ciuffo è piccolo');
  // la fessura (da (40,60) a (52,108)) diventa una linea vicina
  const near = l => l.every(([x, y]) => Math.abs(x - 40 - (y - 60) * 0.25) < 4);
  assert.ok(t.lines.some(l => near(l) && Math.abs(l[l.length - 1][1] - l[0][1]) > 20), 'la fessura non è stata trovata');
  // il cespuglio non dà linee attorno a sé
  assert.ok(!t.lines.some(l => l.some(([x, y]) => Math.hypot(x - 125, y - 62) < 9)), 'linee attorno al cespuglio');
});

/**
 * Foto finta di una placca con tre cenge diagonali lunghe (bande scure che salgono verso destra,
 * interrotte da un cespuglio) e tanti graffi corti in direzioni a caso: i tratti principali da
 * disegnare sono le cenge, non i graffi.
 */
function ledgesPhoto(W = 220, H = 210) {
  const data = new Uint8ClampedArray(W * H * 4);
  const scratches = Array.from({ length: 14 }, (_, k) => ({ x: 30 + ((k * 53) % 160), y: 40 + ((k * 37) % 150), a: k * 1.3 }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = grain(x, y);
    let c = y < 14 ? [90, 140, 205] : [184 + g, 183 + g, 180 + g];
    if (y >= 14) {
      for (const b of [120, 165, 210]) if (Math.abs(y - (b - 0.5 * x)) < 1.6 && x > 20 && x < 200) c = [112 + g, 112 + g, 116 + g];
      for (const s of scratches) {
        const dx = x - s.x, dy = y - s.y, along = dx * Math.cos(s.a) + dy * Math.sin(s.a), across = -dx * Math.sin(s.a) + dy * Math.cos(s.a);
        if (Math.abs(along) < 4 && Math.abs(across) < 1) c = [120, 120, 122];
      }
      if (Math.hypot(x - 110, y - (165 - 55)) < 4) c = [70 + g, 82 + g, 56 + g]; // cespuglio sulla cenga di mezzo
    }
    data.set([...c, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}

test('disegno della parete: le linee principali sono le cenge lunghe, non i graffi corti', () => {
  const len = l => l.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - l[i - 1][0], p[1] - l[i - 1][1]) : 0), 0);
  const angle = l => (Math.atan2(l[l.length - 1][1] - l[0][1], l[l.length - 1][0] - l[0][0]) * 180) / Math.PI;
  const ledge = Math.atan2(-0.5, 1) * 180 / Math.PI; // la direzione delle cenge
  const aligned = l => { const d = Math.abs(((angle(l) - ledge + 270) % 180) - 90); return d < 12; };
  for (const detail of [1, 2, 3]) {
    const t = traceWall(ledgesPhoto(), { detail, smooth: false });
    const long = t.lines.filter(l => aligned(l) && len(l) > 70);
    assert.ok(long.length >= 2, `dettaglio ${detail}: cenge trovate ${long.length}`);
    // nessuna linea è un graffio: ognuna è lunga e segue le cenge
    for (const l of t.lines) assert.ok(aligned(l) && len(l) > 14, `dettaglio ${detail}: linea fuori posto ${JSON.stringify(l.map(p => p.map(Math.round)))}`);
  }
  // la cenga col cespuglio resta una linea sola, lunga quasi quanto la cenga
  const t = traceWall(ledgesPhoto(), { detail: 2, smooth: false });
  const mid = t.lines.filter(l => l.every(([x, y]) => Math.abs(y - (165 - 0.5 * x)) < 6));
  assert.ok(mid.some(l => len(l) > 120), `cenga di mezzo spezzata: ${mid.map(l => Math.round(len(l))).join(', ')}`);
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

test('foto e disegno insieme: cosa si vede nella guida e con cosa si apre', async () => {
  const { wallMode, wallStart, partInView, wallDrawn } = await import('../../src/lib/sketch.js');
  const wall = { zones: [{ kind: 'rock', pts: '10,200 120,20 230,200' }], lines: [] };
  const photo = { src: 'x.jpg', zoom: 1 };
  const P = (w, ph = photo) => normalizePart({ photo: ph, route: [[10, 10], [20, 20]], wall: { ...wall, ...w } });
  assert.equal(wallMode(P({})), 'disegno');
  assert.equal(wallMode(P({ off: true })), 'foto');
  assert.equal(wallMode(P({ show: 'entrambi' })), 'entrambi');
  // senza foto «entrambi» non ha senso: resta il disegno
  assert.equal(wallMode(P({ show: 'entrambi' }, null)), 'disegno');
  assert.equal(wallMode(normalizePart({ photo, wall: { zones: [], lines: [] } })), 'none');
  assert.equal(wallDrawn(P({})), true);
  // si apre sulla foto, salvo start: disegno
  assert.equal(wallStart(P({ show: 'entrambi' })), 'foto');
  assert.equal(wallShown(P({ show: 'entrambi' })), false);
  assert.equal(wallShown(P({ show: 'entrambi', start: 'disegno' })), true);
  // le due viste: stesso tracciato, sfondo diverso
  const both = P({ show: 'entrambi' });
  const onPhoto = renderSketchSvg({ part: partInView(both, 'foto'), style: sketchStyleOf({}), hasPhoto: true });
  const drawing = renderSketchSvg({ part: partInView(both, 'disegno'), style: sketchStyleOf({}), hasPhoto: false });
  assert.ok(!onPhoto.includes('sketch-wall'));
  assert.match(drawing, /class="sketch-wall"/);
  assert.equal(wallMode(partInView(both, 'foto')), 'foto');
  // nel file: show e start si scrivono; start solo insieme a «entrambi»
  assert.deepEqual(
    (({ off, show, start }) => ({ off, show, start }))(serializePart({ ...both, wall: { ...both.wall, start: 'disegno' } }).wall),
    { off: undefined, show: 'entrambi', start: 'disegno' },
  );
  assert.equal(serializePart({ ...P({}), wall: { ...P({}).wall, start: 'disegno' } }).wall.start, undefined);
  // riletto dal file resta uguale
  assert.equal(wallMode(normalizePart(serializePart(both))), 'entrambi');
});

/** Foto con calcare arancio al sole, ombra bruna sulla roccia e bosco verde scuro un po' velato */
function warmPhoto(W = 160, H = 154) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = grain(x, y);
    let c = [112, 130, 148]; // cielo velato
    if (y > 30) c = [189 + g, 150 + g, 103 + g]; // calcare arancio al sole
    if (y > 30 && x > 95 && y < 90) c = [100 + g, 82 + g, 60 + g]; // ombra bruna sulla roccia
    if (y > 100) c = [49 + g, 56 + g, 46 + g]; // bosco scuro
    data.set([...c, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}

test('disegno della parete: con il calcare arancio il bosco resta bosco e l\'ombra bruna resta roccia', () => {
  const t = traceWall(warmPhoto(), { detail: 2, smooth: false });
  assert.ok(kindAt(t, 'veg', [60, 130]), 'il bosco scuro è vegetazione');
  assert.ok(!kindAt(t, 'veg', [125, 60]), 'l\'ombra bruna non è vegetazione');
  assert.ok(kindAt(t, 'rock', [125, 60]), 'l\'ombra bruna è roccia');
});

/** Bosco a ferro di cavallo attorno a una placca: il suo centro cade sulla roccia chiara */
function ringPhoto(W = 160, H = 154) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = grain(x, y);
    let c = [90, 140, 205];
    if (y > 20) c = [182 + g, 181 + g, 178 + g];
    if (y > 70 && !(x > 55 && x < 105 && y > 90)) c = [64 + g, 74 + g, 52 + g]; // bosco attorno alla placca
    data.set([...c, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}

test('disegno della parete: un bosco grande non diventa un «cespuglio» che buca il disegno', () => {
  const t = traceWall(ringPhoto(), { detail: 3, smooth: false });
  // nessun ciuffo (anello piccolo da 9 punti) grande o appoggiato sul bosco
  const tufts = t.regions.filter(r => r.cls === 'veg' && r.loop.length === 9);
  for (const b of tufts) {
    const xs = b.loop.map(p => p[0]);
    assert.ok(Math.max(...xs) - Math.min(...xs) < 40, 'un ciuffo grande come il bosco');
  }
  assert.ok(kindAt(t, 'veg', [20, 120]), 'il bosco a sinistra è vegetazione');
  assert.ok(kindAt(t, 'veg', [140, 120]), 'il bosco a destra è vegetazione');
});

test('disegno della parete: cespugli scelti a parte, anche nessuno', () => {
  const none = traceWall(fakePhoto(), { detail: 3, bushes: 0, smooth: false });
  assert.equal(none.regions.filter(r => r.cls === 'veg' && inLoop(r.loop, [125, 62])).length, 0, 'con «Nessuno» il cespuglio isolato non c\'è');
  const some = traceWall(fakePhoto(), { detail: 1, bushes: 3, smooth: false });
  assert.equal(some.regions.filter(r => r.cls === 'veg' && inLoop(r.loop, [125, 62])).length, 1, 'con «Molti» c\'è anche col dettaglio Poco');
  // il dato si conserva: normalizza e salva
  const part = normalizePart({ wall: { style: 'classico', detail: 2, trees: 0, zones: [{ kind: 'rock', pts: '0,0 10,0 10,10' }], lines: [] } });
  assert.equal(part.wall.trees, 0);
  assert.equal(serializePart(part).wall.trees, 0);
});

/** Parete a bancate oblique (come la Penna): righe scure inclinate nella roccia, bosco in basso */
function bandedPhoto(W = 240, H = 230) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = grain(x, y);
    const ridge = 40 + Math.abs(x - W / 2) * 0.5;
    let c = [90, 140, 205];
    if (y > ridge) {
      const band = ((x * 0.45 + y) % 16 + 16) % 16 < 2.2; // bancata ogni 16 px, inclinata
      c = band ? [120 + g, 118 + g, 114 + g] : [186 + g, 184 + g, 180 + g];
    }
    if (y > 180) c = [62 + g, 74 + g, 50 + g];
    data.set([...c, 255], (y * W + x) * 4);
  }
  return { width: W, height: H, data };
}

test('stile China: linee nel verso delle bancate, profilo contro il cielo, alberelli nel bosco', () => {
  const t = inkWall(bandedPhoto(), { detail: 2, bushes: 2 });
  assert.ok(t.ridge.length >= 1, 'c\'è il profilo');
  // il profilo sta sul confine col cielo (a metà: y ≈ 40)
  const mid = t.ridge.flat().reduce((b, p) => (Math.abs(p[0] - 120) < Math.abs(b[0] - 120) ? p : b));
  assert.ok(Math.abs(mid[1] - 40) < 6, `profilo a y=${mid[1]}`);
  assert.ok(t.lines.length >= 5, `poche linee: ${t.lines.length}`);
  // le linee seguono le bancate: pendenza come la riga (dy/dx = -0.45), non trasversali
  const slopes = t.lines.filter(l => l.length >= 2).map(l => {
    const [a, b] = [l[0], l[l.length - 1]];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  });
  const along = slopes.filter(a => { const d = Math.abs(Math.sin(a - Math.atan2(-0.45, 1))); return d < 0.35; }).length;
  assert.ok(along / slopes.length > 0.7, `linee nel verso delle bancate: ${along}/${slopes.length}`);
  // niente linee nel cielo o nel bosco
  for (const l of t.lines) for (const [x, y] of l) assert.ok(y > 40 + Math.abs(x - 120) * 0.5 - 4 && y < 184, `punto fuori dalla roccia: ${x},${y}`);
  // più dettaglio, più linee
  assert.ok(inkWall(bandedPhoto(), { detail: 3, bushes: 2 }).lines.length > inkWall(bandedPhoto(), { detail: 1, bushes: 2 }).lines.length);

  // Disegno: roccia bianca col contorno, alberelli nel bosco, profilo spesso, sfumatura
  const conv = pts => ptsString(pts);
  const wall = { style: 'china', detail: 2, trees: 2, fade: true, zones: t.regions.map(r => ({ kind: r.cls, pts: conv(r.loop) })), lines: t.lines.map(conv), ridge: t.ridge.map(conv), labels: [] };
  const part = normalizePart({ route: [[100, 150], [110, 80]], stations: [], wall });
  assert.equal(part.wall.style, 'china');
  assert.equal(part.wall.fade, true);
  assert.equal(part.wall.ridge.length, t.ridge.length);
  const svg = renderSketchSvg({ part, style: sketchStyleOf({}) });
  assert.match(svg, /data-wall-style="china"/);
  assert.ok((svg.match(/<use /g) || []).length > 20, 'alberelli nel bosco');
  assert.match(svg, /data-wall-ridge/);
  assert.match(svg, /mask="url\(#china-/);
  // stesso disegno, stesso SVG (gli alberi non cambiano a ogni build)
  assert.equal(renderSketchSvg({ part, style: sketchStyleOf({}) }), svg);
  // «Nessuno»: bosco bianco, senza alberelli
  const bare = renderSketchSvg({ part: normalizePart({ ...part, wall: { ...part.wall, trees: 0 } }), style: sketchStyleOf({}) });
  assert.equal((bare.match(/<use /g) || []).length, 0);
  // Salvataggio: profilo e sfumatura restano; passando a Classico spariscono
  const saved = serializePart(part);
  assert.equal(saved.wall.style, 'china');
  assert.equal(saved.wall.fade, true);
  assert.equal(saved.wall.ridge.length, t.ridge.length);
  const plain = serializePart({ ...part, wall: { ...part.wall, style: 'classico' } });
  assert.equal(plain.wall.ridge, undefined);
  assert.equal(plain.wall.fade, undefined);
  assert.equal(normalizePart({ wall: { ...wall, style: 'classico' } }).wall.ridge, undefined);
});

test('correzioni: i pennelli «È roccia / È bosco / È cielo» vincono sul calcolo', () => {
  const img = fakePhoto();
  const W = img.width, H = img.height;
  const opts = { detail: 2, trees: 2, style: 'classico', overlays: true };
  const plain = traceWithHints(img, opts, null);
  assert.ok(kindAt(plain, 'veg', [25, 135]), 'senza pennellate, in basso a sinistra è bosco');
  // pennellata «È roccia» sul bosco in basso a sinistra (anche tra punti lontani: il gesto è continuo)
  const steps = [{ t: 'brush', k: 1, r: 9, pts: [[8, 124], [50, 124], [8, 146], [50, 146]] }];
  const hints = hintsFromSteps(steps, W, H);
  assert.equal(hints[135 * W + 29], 1, 'il tratto tra due punti è dipinto');
  const rock = traceWithHints(img, opts, hints);
  assert.ok(!kindAt(rock, 'veg', [25, 135]) && kindAt(rock, 'rock', [25, 135]), 'dopo la pennellata è roccia');
  // «È bosco» sulla roccia chiara, «È cielo» su un pezzo di roccia sotto il profilo
  const veg = traceWithHints(img, opts, hintsFromSteps([{ t: 'brush', k: 2, r: 9, pts: [[120, 110], [140, 110], [140, 125], [120, 125]] }], W, H));
  assert.ok(kindAt(veg, 'veg', [130, 117]), 'la roccia segnata è diventata bosco');
  const sky = traceWithHints(img, opts, hintsFromSteps([{ t: 'brush', k: 3, r: 9, pts: [[10, 75], [30, 75], [10, 90], [30, 90]] }], W, H));
  assert.ok(!kindAt(sky, 'rock', [20, 82]), 'la roccia segnata è diventata cielo');
  // anche nella China, con il profilo che segue il cielo segnato
  const ink = traceWithHints(img, { ...opts, style: 'china' }, hintsFromSteps([{ t: 'brush', k: 3, r: 9, pts: [[10, 75], [30, 75], [10, 90], [30, 90]] }], W, H));
  assert.ok(ink.ridge.length > 0 && !kindAt(ink, 'rock', [20, 82]));
  // la chiave del calcolo cambia con le pennellate, non con gli altri passi
  assert.equal(traceKey(opts, [{ t: 'erase', p: [1, 1] }]), traceKey(opts, []));
  assert.notEqual(traceKey(opts, steps), traceKey(opts, []));
  assert.equal(hintsFromSteps([{ t: 'line', pts: [[0, 0], [5, 5]] }], W, H), null);
});

test('correzioni: Ricalcola qui, linea calamitata, bosco a spruzzo e gomma tratto', () => {
  const img = ledgesPhoto();
  const W = img.width, H = img.height;
  const opts = { detail: 1, trees: 1, style: 'classico', overlays: true };
  const base = traceWithHints(img, opts, null);
  const hi = traceWithHints(img, { ...opts, detail: 3 }, null);
  const mid = l => l[l.length >> 1];
  const box = { t: 'rect', x0: 0, y0: 0, x1: W / 2, y1: H };
  const inBox = p => p[0] <= box.x1;
  // nel riquadro le linee del dettaglio «Molto», fuori quelle di prima
  const r = applySteps(base, hi, [box]);
  assert.deepEqual(r.lines.filter(l => inBox(mid(l))), hi.lines.filter(l => inBox(mid(l))));
  assert.deepEqual(r.lines.filter(l => !inBox(mid(l))), base.lines.filter(l => !inBox(mid(l))));
  // linea calamitata: si aggancia alla riga scura vicina
  const lum = blurredLum(img);
  const dark = { x: 60, y: 0 };
  for (let y = 2; y < H - 2; y++) if (lum[y * W + 60] < lum[dark.y * W + 60] || !dark.y) dark.y = y;
  const q = snapPoint(lum, W, H, [60, dark.y + 3]);
  assert.ok(Math.abs(q[1] - dark.y) <= 1, `agganciato a y=${q[1]}, la riga più scura è a y=${dark.y}`);
  const line = tidyLine([[10, 50], [20, 50.2], [30, 49.9], [40, 50]]);
  assert.deepEqual(line, [[10, 50], [40, 50]], 'tolti i punti superflui');
  // spruzzo: alberelli come piccole zone di bosco; la gomma toglie l'alberello, poi la linea
  const steps = [{ t: 'line', pts: line }, { t: 'trees', list: [[100, 120, 6], [112, 124, 5]] }];
  const a = applySteps(base, null, steps);
  assert.equal(a.lines.length, base.lines.length + 1);
  assert.equal(a.regions.length, base.regions.length + 2);
  const b = applySteps(base, null, steps.concat([{ t: 'erase', p: [101, 121] }]));
  assert.equal(b.regions.length, base.regions.length + 1, 'tolto un alberello');
  const c = applySteps(base, null, steps.concat([{ t: 'erase', p: [25, 52] }]));
  assert.equal(c.lines.length, base.lines.length, 'tolta la linea');
  assert.ok(!c.lines.includes(line));
  const d = applySteps(base, null, steps.concat([{ t: 'erase', p: [W - 2, 2] }]));
  assert.equal(d.lines.length + d.regions.length, a.lines.length + a.regions.length, 'lontano da tutto non toglie niente');
  // il profilo della China si toglie a pezzi
  const ink = traceWithHints(img, { ...opts, style: 'china' }, null);
  const p = ink.ridge[0][ink.ridge[0].length >> 1];
  assert.equal(applySteps(ink, null, [{ t: 'erase', p }]).ridge.length, ink.ridge.length - 1);
  // nello schizzo: alberelli seminati come zone di bosco, linee in unità dello schizzo
  const wall = sketchWall(a, img, { detail: 1, trees: 1, style: 'classico' });
  const part = normalizePart({ photo: { src: 'foto.jpg' }, wall });
  assert.equal(part.wall.zones.filter(z => z.kind === 'veg').length, a.regions.filter(z => z.cls === 'veg').length);
  assert.equal(part.wall.lines.length, a.lines.length);
  assert.equal(part.wall.ridge, undefined);
});
