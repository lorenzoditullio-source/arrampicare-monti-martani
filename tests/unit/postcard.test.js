// Cartolina della salita: testi, grado più alto, inquadratura dello schizzo, nome del file
process.env.TZ = 'Europe/Rome';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postcardText, postcardChoices, postcardFileName, upTo, hardest, frameSketch, wrapText } from '../../src/lib/postcard.js';
import { sketchPhotoRect, climbBox, SKETCH_W, SKETCH_H } from '../../src/lib/sketch.js';
import { onFullDay, dayWithYear } from '../../src/lib/ascents.js';

const VIA = { kind: 'via', name: 'Via Austeri', facts: 'V+ · 105 m · 4 tiri', area: 'Penna della Rocca — Parete Austeri' };
const ROCCA = { kind: 'falesia', name: 'Falesia della Rocca' };
const ALL = { date: true, partners: true, role: true };

test('date per la cartolina', () => {
  assert.equal(onFullDay('2026-12-12'), 'il 12 dicembre 2026');
  assert.equal(onFullDay('2026-12-08'), 'l’8 dicembre 2026');
  assert.equal(dayWithYear('2026-12-12'), 'Sabato 12 dicembre 2026');
});

test('grado più alto e «fino al»', () => {
  assert.equal(hardest(['5c', '6a+', '6a']), '6a+');
  assert.equal(hardest(['6b/6c', '7a', 'Progetto']), '7a');
  assert.equal(hardest(['N.D.', '']), '');
  assert.equal(upTo('6a+'), 'fino al 6a+');
  assert.equal(upTo('8a'), 'fino all’8a');
});

test('cartolina di una via lunga', () => {
  const day = { date: '2026-12-12', items: [{ name: 'Via Austeri', grade: 'V+', partners: ['Marco'], role: 'primo' }] };
  assert.deepEqual(postcardText(VIA, day, { date: true, partners: true, role: false }), {
    chip: 'Salita il 12 dicembre 2026', kicker: '', title: 'Via Austeri', accent: 'V+ · 105 m · 4 tiri',
    meta: 'Penna della Rocca — Parete Austeri · con Marco', rows: [],
  });
  const all = postcardText(VIA, day, ALL);
  assert.equal(all.meta, 'Penna della Rocca — Parete Austeri · con Marco · da primo');
  const none = postcardText(VIA, day, {});
  assert.equal(none.chip, 'Via salita');
  assert.equal(none.meta, 'Penna della Rocca — Parete Austeri');
  // Senza data salvata: niente data anche se la si chiede
  assert.equal(postcardText(VIA, { ...day, date: '' }, ALL).chip, 'Via salita');
});

test('cartolina di una giornata in falesia', () => {
  const day = {
    date: '2026-12-12',
    items: [
      { name: 'Assalto alla rocca', grade: '5c', band: 'facile', partners: ['Marco', 'Sara'], role: 'primo' },
      { name: 'Olio bollente', grade: '6a+', band: 'medio', partners: ['Marco', 'Sara'], role: 'secondo' },
      { name: 'Cactus', grade: '6a', band: 'medio', partners: ['Sara', 'Luca'], role: '' },
    ],
  };
  const t = postcardText(ROCCA, day, { date: true, partners: true, role: false });
  assert.equal(t.chip, 'Sabato 12 dicembre 2026');
  assert.equal(t.kicker, 'Giornata in falesia');
  assert.equal(t.title, 'Falesia della Rocca');
  // Prima chi c'era in più vie
  assert.equal(t.accent, '3 vie · fino al 6a+ · con Sara, Marco e Luca');
  assert.deepEqual(t.rows.map(r => [r.name, r.grade, r.band, r.role]), [
    ['Assalto alla rocca', '5c', 'facile', ''], ['Olio bollente', '6a+', 'medio', ''], ['Cactus', '6a', 'medio', ''],
  ]);
  assert.deepEqual(postcardText(ROCCA, day, ALL).rows.map(r => r.role), ['da primo', 'da secondo', '']);
  const plain = postcardText(ROCCA, day, {});
  assert.equal(plain.chip, 'Giornata in falesia');
  assert.equal(plain.kicker, '');
  assert.equal(plain.accent, '3 vie · fino al 6a+');
  // Una via sola: il suo grado, senza «fino al»
  assert.equal(postcardText(ROCCA, { date: '', items: [day.items[1]] }, {}).accent, '1 via · 6a+');
  assert.deepEqual(postcardChoices(day), { partners: ['Sara', 'Marco', 'Luca'], role: true, date: true });
  assert.deepEqual(postcardChoices({ date: '', items: [{ name: 'X', partners: [], role: '' }] }), { partners: [], role: false, date: false });
});

test('nome del file', () => {
  assert.equal(postcardFileName('Sant’Erasmo: via dell’Àngelo', '2026-12-12'), 'cartolina-sant-erasmo-via-dell-angelo-2026-12-12.jpg');
  assert.equal(postcardFileName('', ''), 'cartolina-salita.jpg');
});

test('foto e linea nello schizzo', () => {
  // Foto quadrata senza zoom né spostamento: più alta della cornice, centrata
  const r = sketchPhotoRect({ src: 'x' }, 1);
  assert.equal(r.w, SKETCH_W);
  assert.ok(r.h > SKETCH_H - 0.01 && r.y <= 0);
  const box = climbBox({ route: [[100, 200], [120, 40]], stations: [{ x: 90, y: 210, kind: 'attacco' }, { x: 10, y: 10, kind: 'calata' }], lines: [], marks: [], crux: [] });
  assert.deepEqual(box, { x0: 90, y0: 40, x1: 120, y1: 210 });
  assert.equal(climbBox({ route: [], stations: [], lines: [], marks: [], crux: [] }), null);
});

test('inquadratura: la linea resta tutta nella foto, sotto l’etichetta', () => {
  const box = { x0: 90, y0: 40, x1: 120, y1: 210 };
  for (const [rw, rh, top] of [[1080, 1300, 0], [1080, 1300, 130], [1080, 500, 0], [1080, 648, 114], [1080, 1080, 114], [600, 300, 80]]) {
    const { s, ox, oy } = frameSketch(rw, rh, box, 14, top);
    const at = `${rw}×${rh} sotto ${top}`;
    // La linea (con margine) è dentro la zona della foto e sotto l'etichetta
    assert.ok(ox + s * (box.x0 - 14) >= -0.5 && ox + s * (box.x1 + 14) <= rw + 0.5, `x ${at}`);
    assert.ok(oy + s * (box.y0 - 14) >= top - 0.5 && oy + s * (box.y1 + 14) <= rh + 0.5, `y ${at}`);
    // Mai più grande del necessario per riempire la zona
    assert.ok(s <= Math.max(rw / SKETCH_W, rh / SKETCH_H) + 1e-9, `scala ${at}`);
  }
  // Zona alta e stretta: lo schizzo la riempie tutta (niente bande vuote)
  const tall = frameSketch(1080, 1300, box, 14, 130);
  assert.ok(tall.ox <= 0 && tall.ox + SKETCH_W * tall.s >= 1080 && tall.oy <= 0 && tall.oy + SKETCH_H * tall.s >= 1300);
  // Zona larga e bassa senza linea: lo schizzo intero, al centro
  const wide = frameSketch(1080, 400, null);
  assert.ok(Math.abs(wide.ox - (1080 - SKETCH_W * wide.s) / 2) < 1e-9);
  assert.ok(wide.oy >= -1e-9 && wide.oy + SKETCH_H * wide.s <= 400 + 1e-9);
});

test('testo che va a capo', () => {
  const ctx = { measureText: t => ({ width: t.length * 10 }) };
  assert.deepEqual(wrapText(ctx, 'Falesia della Rocca', 120, 2), ['Falesia', 'della Rocca']);
  assert.deepEqual(wrapText(ctx, 'uno due tre quattro cinque sei', 80, 2), ['uno due', 'tre…']);
  assert.deepEqual(wrapText(ctx, 'Supercalifragilistichespiralidoso', 100, 1), ['Supercali…']);
  assert.deepEqual(wrapText(ctx, '', 100, 2), ['']);
});
