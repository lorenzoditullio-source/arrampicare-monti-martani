// Tracce GPX da ricalcare: nome e data del file, punto più vicino a un tocco, tratto tra due tocchi
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gpxInfo, trackMeters, pointAtMeters, nearbyOnTrack, nearestOnTrack, distanceToTrack, trackSlice, coversPath, sliceOptions, haversine, pathLength } from '../../src/lib/approach.js';

// ~111 m di latitudine ogni 0,001°; a 42,6° di latitudine 0,001° di longitudine sono ~82 m
const north = (from, n, step = 0.001, lng = 12.6) => Array.from({ length: n }, (_, i) => [from + i * step, lng]);
const close = (a, b, m = 1) => assert.ok(haversine(a, b) < m, `${a} lontano da ${b}: ${haversine(a, b).toFixed(1)} m`);

test('GPX: nome dei metadati o della traccia, mai quello dell\'autore', () => {
  const gpx = `<?xml version="1.0"?><gpx><metadata><author><name>Anna</name></author><time>2026-10-12T07:30:00Z</time></metadata>
    <trk><name><![CDATA[Giro delle Penne]]></name><trkseg><trkpt lat="42.6" lon="12.6"><time>2026-10-12T07:31:05Z</time></trkpt><trkpt lat="42.601" lon="12.6"/></trkseg></trk></gpx>`;
  assert.deepEqual(gpxInfo(gpx, 'giro.gpx'), { name: 'Giro delle Penne', recordedAt: '2026-10-12T07:31:05.000Z' });
  // Nome dei metadati con entità XML; senza orari la data manca
  assert.deepEqual(gpxInfo('<gpx><metadata><name>Cresta &amp; &#232;st</name></metadata><trk><name>Altro</name></trk></gpx>'), { name: 'Cresta & èst', recordedAt: null });
  // Nessun nome nel file: quello del file, senza «.gpx» e trattini bassi
  assert.equal(gpxInfo('<gpx><trk><trkseg><trkpt lat="1" lon="2"><name>punto</name></trkpt></trkseg></trk></gpx>', 'C:\\tracce\\giro_del_sabato.GPX').name, 'giro del sabato');
  assert.equal(gpxInfo('<gpx></gpx>').name, 'Traccia GPX');
  // Percorsi (rte) e prefissi dei tag
  assert.equal(gpxInfo('<gpx:gpx><gpx:rte><gpx:name>Sentiero  alto</gpx:name><gpx:rtept lat="1" lon="2"/></gpx:rte></gpx:gpx>').name, 'Sentiero alto');
  assert.equal(gpxInfo('<gpx><trk><time>non è una data</time></trk></gpx>').recordedAt, null);
});

test('metri lungo la traccia e punto a una certa distanza', () => {
  const t = north(42.6, 4);
  const cum = trackMeters(t);
  assert.equal(cum.length, 4);
  assert.equal(cum[0], 0);
  assert.ok(Math.abs(cum[3] - pathLength(t)) < 1e-9);
  close(pointAtMeters(t, cum[1] / 2, cum), [42.6005, 12.6]);
  assert.deepEqual(pointAtMeters(t, -5, cum), t[0]);
  assert.deepEqual(pointAtMeters(t, 1e9, cum), t[3]);
  assert.equal(pointAtMeters([], 10), null);
});

test('punto più vicino: sulla linea, anche a metà di un tratto', () => {
  const t = north(42.6, 3);
  const p = [42.6005, 12.6002]; // ~16 m a est, a metà del primo tratto
  const n = nearestOnTrack(t, p);
  close(n.at, [42.6005, 12.6]);
  assert.ok(Math.abs(n.d - haversine(p, n.at)) < 0.5, String(n.d));
  assert.ok(n.m > 50 && n.m < 61, String(n.m));
  assert.ok(Math.abs(distanceToTrack(t, p) - n.d) < 1e-9);
  assert.equal(distanceToTrack([], p), Infinity);
  assert.equal(nearestOnTrack([], p), null);
  // Traccia di un solo punto
  assert.ok(distanceToTrack([[42.6, 12.6]], [42.601, 12.6]) > 100);
});

test('andata e ritorno: un risultato per ogni passaggio vicino al tocco', () => {
  // Su per 1 km, poi giù su un sentiero parallelo 8 m più a est
  const up = north(42.6, 10);
  const down = north(42.6, 10).reverse().map(([la, ln]) => [la, ln + 0.0001]);
  const t = up.concat(down);
  const p = [42.6045, 12.60005]; // a metà, tra i due sentieri
  const both = nearbyOnTrack(t, p, 30);
  assert.equal(both.length, 2);
  assert.ok(both[0].d <= both[1].d);
  const ms = both.map(x => x.m).sort((a, b) => a - b);
  assert.ok(ms[0] < 600 && ms[1] > 1300, ms.join(' '));
  // Con una tolleranza stretta resta solo il passaggio più vicino
  assert.equal(nearbyOnTrack(t, [42.6045, 12.6], 2).length, 1);
  // Lontano da tutto: niente
  assert.deepEqual(nearbyOnTrack(t, [42.7, 12.7], 30), []);
});

test('tratto tra due tocchi: estremi presi sulla linea e verso del primo tocco', () => {
  const t = north(42.6, 6);
  const cum = trackMeters(t);
  const s = trackSlice(t, 50, 300, cum);
  close(s[0], pointAtMeters(t, 50, cum));
  close(s.at(-1), pointAtMeters(t, 300, cum));
  assert.equal(s.length, 4); // inizio, i punti a ~111 e ~222 m, fine
  // Al contrario: stesso tratto, girato
  const r = trackSlice(t, 300, 50, cum);
  assert.deepEqual(r, s.slice().reverse());
  // Tocco esattamente su un punto della traccia: nessun punto doppio
  const v = trackSlice(t, cum[1], cum[3], cum);
  assert.deepEqual(v, [t[1], t[2], t[3]]);
  assert.deepEqual(trackSlice([], 0, 10), []);
});

test('giro ad anello: il tratto più corto prima, l\'altra strada dopo', () => {
  // Rettangolo che parte e torna al parcheggio: est 400 m, nord 1,1 km, ovest, sud
  const P = [42.6, 12.6];
  const loop = [P, [42.6, 12.6049], [42.61, 12.6049], [42.61, 12.6], P];
  const cum = trackMeters(loop);
  const starts = nearbyOnTrack(loop, [42.60002, 12.60002], 30, cum); // il parcheggio: inizio e fine del giro
  assert.equal(starts.length, 2);
  const ends = nearbyOnTrack(loop, [42.6005, 12.6049], 30, cum); // poco dopo il primo angolo
  assert.equal(ends.length, 1);
  const opts = sliceOptions(loop, starts, ends, cum);
  assert.equal(opts.length, 2);
  assert.ok(opts[0].meters < opts[1].meters);
  // Il più corto: dal parcheggio verso est, poi su fino al tocco
  close(opts[0].points[0], P, 5);
  close(opts[0].points[1], [42.6, 12.6049]);
  close(opts[0].points.at(-1), [42.6005, 12.6049], 5);
  // L'altra strada parte anche lei dal parcheggio (dalla fine della registrazione) e gira dall'altra parte
  close(opts[1].points[0], P, 5);
  close(opts[1].points[1], [42.61, 12.6]);
  close(opts[1].points.at(-1), [42.6005, 12.6049], 5);
});

test('andata e ritorno sullo stesso sentiero: una sola strada, niente giri inutili', () => {
  const up = north(42.6, 11);
  const down = up.slice(0, -1).reverse().map(([la, ln]) => [la, ln + 0.00003]); // ~2,5 m a est
  const t = up.concat(down);
  const cum = trackMeters(t);
  const starts = nearbyOnTrack(t, [42.6, 12.60001], 20, cum);
  const ends = nearbyOnTrack(t, [42.605, 12.60001], 20, cum);
  assert.equal(starts.length, 2);
  assert.equal(ends.length, 2);
  const opts = sliceOptions(t, starts, ends, cum);
  assert.equal(opts.length, 1);
  assert.ok(Math.abs(opts[0].meters - 556) < 10, String(opts[0].meters));
  assert.ok(coversPath(t, opts[0].points));
  assert.ok(!coversPath(opts[0].points, t));
  // Due tocchi nello stesso punto: nessun tratto
  assert.deepEqual(sliceOptions(t, starts.slice(0, 1), starts.slice(0, 1), cum), []);
});

// --- Catalogo su GitHub: il file salvato non ha orari e si rilegge uguale ----------------
import { trackFromGpx, trackToGpx, trackFromStored, trackFiles, trackSlug, TRACKS_DIR } from '../../src/admin/lib/tracce.js';

test('catalogo: file GPX salvato senza orari, solo il giorno; riletto uguale', () => {
  const pts = Array.from({ length: 30 }, (_, i) => [42.6 + i * 0.0003, 12.6 + (i % 3) * 0.0001]);
  const original = `<?xml version="1.0"?><gpx><metadata><name>Giro &amp; "cresta" &lt;est&gt;</name><time>2026-10-12T05:31:07Z</time></metadata><trk><trkseg>${
    pts.map(([a, b], i) => `<trkpt lat="${a}" lon="${b}"><ele>800</ele><time>2026-10-12T05:${String(31 + Math.floor(i / 2)).padStart(2, '0')}:00Z</time></trkpt>`).join('')}</trkseg></trk></gpx>`;
  const t = trackFromGpx(original, 'giro.gpx');
  assert.equal(t.name, 'Giro & "cresta" <est>');
  assert.equal(t.recordedAt, '2026-10-12');
  assert.match(t.path, /^tracce\/giro-cresta-est-[a-z0-9]{4}\.gpx$/);
  const saved = trackToGpx(t);
  // Nessun orario della registrazione, nessuna quota o altro dato del file
  assert.ok(!/05:3\d|<ele>/.test(saved), saved.slice(0, 300));
  assert.equal((saved.match(/<time>/g) || []).length, 1);
  assert.match(saved, /<time>2026-10-12T12:00:00Z<\/time>/);
  const back = trackFromStored(saved, t.path);
  assert.equal(back.id, t.id);
  assert.equal(back.name, t.name);
  assert.equal(back.recordedAt, t.recordedAt);
  assert.equal(back.addedAt, t.addedAt);
  assert.deepEqual(back.points, t.points);
  assert.equal(back.key, t.key); // lo stesso file ricaricato resta un doppione
});

test('catalogo: solo i file GPX della cartella tracce; nomi dei file', () => {
  const files = trackFiles(new Map([['tracce/a-1234.gpx', 's1'], ['tracce/leggimi.md', 's2'], ['src/content/vie/x.yaml', 's3'], ['tracce/B.GPX', 's4']]));
  assert.deepEqual([...files.keys()], ['tracce/a-1234.gpx', 'tracce/B.GPX']);
  assert.equal(TRACKS_DIR, 'tracce/');
  assert.match(trackSlug('Sentiero di Cesì — 2° parte'), /^sentiero-di-cesi-2-parte-[a-z0-9]{4}$/);
  assert.match(trackSlug(''), /^traccia-[a-z0-9]{4}$/);
});
