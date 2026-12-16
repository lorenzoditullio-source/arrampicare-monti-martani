// Il salvataggio dall'editor riscrive le schede senza cambiare nulla di ciò che non è stato toccato
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseYamlFile, stringifyYaml } from '../../src/admin/lib/content.js';
import { buildRouteData } from '../../src/admin/lib/route-data.js';
import { serializeParts, serializeStyle, remapStations, pitchMapping, meters, pitchesTotal } from '../../src/admin/lib/sketch-data.js';
import { sketchParts } from '../../src/lib/sketch.js';

const vie = new URL('../../src/content/vie/', import.meta.url);
const files = readdirSync(vie).filter(n => n.endsWith('.yaml'));

test('ogni scheda salvata così com\'è conserva tutti i dati (schizzo compreso)', () => {
  for (const f of files) {
    const { data } = parseYamlFile(readFileSync(new URL(f, vie), 'utf8'));
    // deepEqual non guarda l'ordine dei campi
    assert.deepEqual(parseYamlFile(stringifyYaml(buildRouteData(data))).data, data, f);
  }
});

test('lo schizzo di ogni scheda si riscrive identico, byte per byte', () => {
  for (const f of files) {
    const { data } = parseYamlFile(readFileSync(new URL(f, vie), 'utf8'));
    if (!data.sketchParts) continue;
    assert.equal(stringifyYaml({ sketchParts: serializeParts(sketchParts(data)) }), stringifyYaml({ sketchParts: data.sketchParts }), f);
  }
});

test('schede del formato precedente: route, svgPath e sketchPhoto diventano una parte', () => {
  const old = {
    type: 'multipitch', name: 'X', pitches: [{ num: 'L1', grade: 'IV' }],
    route: [[10, 200], [20, 100]], svgPath: [{ x: 10, y: 200, label: 'Attacco' }, { x: 20, y: 100, label: 'S1', pitchIndex: 0 }],
    sketchPhoto: { src: '../../assets/foto/a.jpg', zoom: 2, x: 30, y: 60 },
  };
  const out = buildRouteData(old);
  assert.equal(out.route, undefined);
  assert.equal(out.svgPath, undefined);
  assert.equal(out.sketchPhoto, undefined);
  assert.deepEqual(out.sketchParts, [{
    photo: { src: '../../assets/foto/a.jpg', zoom: 2, x: 30, y: 60 },
    route: [[10, 200], [20, 100]],
    stations: [{ x: 10, y: 200, label: 'Attacco', kind: 'attacco' }, { x: 20, y: 100, label: 'S1', kind: 'sosta', pitchIndex: 0 }],
  }]);
});

test('parti vuote scartate, aspetto di partenza non scritto, coordinate nei limiti', () => {
  assert.deepEqual(serializeParts([{ label: 'Vuota', route: [], lines: [], stations: [], marks: [], crux: [] }]), []);
  assert.equal(serializeStyle({ width: 3, dashed: true, color: '#f97316', byGrade: false, labels: false }), undefined);
  assert.deepEqual(serializeStyle({ width: 5, byGrade: true }), { width: 5, dashed: true, color: '#f97316', byGrade: true, labels: false });
  // Testo e pallini: scritti solo se diversi dal normale
  assert.deepEqual(serializeStyle({ width: 1, dashed: true, color: '#f97316', byGrade: false, labels: false }), { width: 1, dashed: true, color: '#f97316', byGrade: false, labels: false });
  assert.deepEqual(serializeStyle({ textSize: 4, dotSize: 2 }), { width: 3, dashed: true, color: '#f97316', byGrade: false, labels: false, textSize: 4, dotSize: 2 });
  assert.equal(serializeStyle({ textSize: 3, dotSize: 3 }), undefined);
  const [p] = serializeParts([{ route: [[-900, 1000], [10.04, 20.06]], lines: [{ kind: 'variante', points: [[1, 1]] }], stations: [{ x: 1, y: 2, kind: 'calata', rappel: ' 30 m ', anchor: '' }], marks: [], crux: [] }]);
  assert.deepEqual(p.route, [[-480, 690], [10, 20.1]]);
  assert.equal(p.lines, undefined);
  assert.deepEqual(p.stations, [{ x: 1, y: 2, label: '', kind: 'calata', rappel: '30 m' }]);
});

test('tiri eliminati o spostati: le soste seguono il loro tiro', () => {
  const a = { num: 'L1' }, b = { num: 'L2' }, c = { num: 'L3' };
  const parts = [{ stations: [{ x: 0, y: 0, kind: 'sosta', pitchIndex: 0, label: 'S1' }, { x: 0, y: 0, kind: 'sosta', pitchIndex: 1, label: 'S2' }, { x: 0, y: 0, kind: 'sosta', pitchIndex: 2, label: 'S3 terrazzo' }] }];
  // elimina L2
  const m = pitchMapping([a, b, c], [a, c]);
  assert.deepEqual(m, { 0: 0, 2: 1 });
  const st = remapStations(parts, m)[0].stations;
  assert.deepEqual(st.map(s => [s.pitchIndex, s.label]), [[0, 'S1'], [undefined, 'S2'], [1, 'S3 terrazzo']]);
  // scambia L1 e L2
  assert.deepEqual(pitchMapping([a, b, c], [b, a, c]), { 0: 1, 1: 0, 2: 2 });
  // modifica il testo di L2 (nuovo oggetto, stesso posto)
  assert.deepEqual(pitchMapping([a, b, c], [a, { num: 'L2 bis' }, c]), { 0: 0, 1: 1, 2: 2 });
});

test('lunghezza dei tiri in metri e sviluppo', () => {
  assert.equal(meters('30 m'), 30);
  assert.equal(meters('35-40m'), 40);
  assert.equal(meters('25,5 m'), 25.5);
  assert.equal(meters(''), null);
  assert.deepEqual(pitchesTotal([{ length: '40 m' }, { length: '30 m' }, { length: '30 m' }]), { total: 100, missing: 0 });
  assert.deepEqual(pitchesTotal([{ length: '40 m' }, { length: '' }]), { total: 40, missing: 1 });
});

test('dimensione dei simboli salvata solo se diversa dal normale', () => {
  assert.deepEqual(serializeStyle({ markSize: 2 }), { width: 3, dashed: true, color: '#f97316', byGrade: false, labels: false, markSize: 2 });
  assert.equal(serializeStyle({ markSize: 3 }), undefined);
});

test('sentiero di discesa salvato solo per le vie lunghe, arrotondato', () => {
  const via = buildRouteData({ type: 'multipitch', pitches: [], descentTrack: [[42.6000049, 12.6], [42.61, 12.61]] });
  assert.deepEqual(via.descentTrack, [[42.6, 12.6], [42.61, 12.61]]);
  assert.equal(buildRouteData({ type: 'multipitch', pitches: [], descentTrack: [] }).descentTrack, undefined);
  assert.equal(buildRouteData({ type: 'falesia', cragRoutes: [], descentTrack: [[1, 1], [2, 2]] }).descentTrack, undefined);
});

test('dati in più della scheda: scritti solo se compilati', () => {
  const vuota = buildRouteData({ type: 'multipitch', pitches: [], overallGrade: '', commitment: undefined, beauty: undefined, rope: '  ', checkedOn: '' });
  for (const k of ['overallGrade', 'commitment', 'boltScale', 'beauty', 'wallHeight', 'firstAscentYear', 'rope', 'belays', 'rock', 'retreat', 'checkedOn', 'altitude', 'season']) {
    assert.equal(k in vuota, false, k);
  }
  const piena = buildRouteData({
    type: 'multipitch', pitches: [], overallGrade: 'D+', commitment: 'III', boltScale: 'R2', beauty: 4, wallHeight: '150 m',
    altitude: '800 m', season: 'primavera', firstAscentYear: 1976, rope: ' 2 × 60 m ', belays: 'a fix', rock: 'calcare', retreat: 'in doppia', checkedOn: '2026-05-01',
  });
  assert.deepEqual(
    { overallGrade: piena.overallGrade, commitment: piena.commitment, boltScale: piena.boltScale, beauty: piena.beauty, wallHeight: piena.wallHeight, altitude: piena.altitude, season: piena.season, firstAscentYear: piena.firstAscentYear, rope: piena.rope, belays: piena.belays, rock: piena.rock, retreat: piena.retreat, checkedOn: piena.checkedOn },
    { overallGrade: 'D+', commitment: 'III', boltScale: 'R2', beauty: 4, wallHeight: '150 m', altitude: '800 m', season: 'primavera', firstAscentYear: 1976, rope: '2 × 60 m', belays: 'a fix', rock: 'calcare', retreat: 'in doppia', checkedOn: '2026-05-01' },
  );
  // Valori non ammessi dallo schema: non si scrivono (la pubblicazione non si blocca)
  const strana = buildRouteData({ type: 'multipitch', pitches: [], overallGrade: 'XX', beauty: 7, firstAscentYear: 12 });
  assert.equal(strana.overallGrade, undefined);
  assert.equal(strana.beauty, undefined);
  assert.equal(strana.firstAscentYear, undefined);
  // Falesia: bellezza, roccia e data di verifica sì; i dati delle vie lunghe no
  const falesia = buildRouteData({ type: 'falesia', cragRoutes: [], beauty: 3, rock: 'calcare', checkedOn: '2026-01-02', overallGrade: 'D', rope: '70 m' });
  assert.equal(falesia.beauty, 3);
  assert.equal(falesia.rock, 'calcare');
  assert.equal(falesia.checkedOn, '2026-01-02');
  assert.equal(falesia.overallGrade, undefined);
  assert.equal(falesia.rope, undefined);
  // Inclinazione: solo i tre valori ammessi, per vie lunghe e falesie
  assert.equal(buildRouteData({ type: 'falesia', cragRoutes: [], inclination: 'strapiombo' }).inclination, 'strapiombo');
  assert.equal(buildRouteData({ type: 'multipitch', pitches: [], inclination: 'placca' }).inclination, 'placca');
  assert.equal('inclination' in buildRouteData({ type: 'falesia', cragRoutes: [], inclination: '' }), false);
  assert.equal('inclination' in buildRouteData({ type: 'falesia', cragRoutes: [], inclination: 'obliqua' }), false);
});

test('falesia: i settori con dati si salvano dopo le vie, quelli senza dati no', () => {
  const base = { type: 'falesia', name: 'F', cragRoutes: [{ name: 'A', grade: '6a', sectorTag: ' Uno ' }, { name: 'B', grade: '6b', sectorTag: 'Due' }] };
  const plain = buildRouteData({ ...base, cragSectors: [{ name: 'Uno' }, { name: 'Due' }] });
  assert.equal(plain.cragSectors, undefined);
  assert.equal(plain.cragRoutes[0].sectorTag, 'Uno');
  const out = buildRouteData({ ...base, cragSectors: [{ name: 'Uno', gps: { lat: 42.61, lng: 12.59 }, sun: 'mattino', _key: 'uno' }, { name: 'Due' }] });
  assert.deepEqual(out.cragSectors, [{ name: 'Uno', gps: { lat: 42.61, lng: 12.59 }, sun: 'mattino' }, { name: 'Due' }]);
  assert.deepEqual(Object.keys(out).slice(-2), ['cragRoutes', 'cragSectors']);
});
