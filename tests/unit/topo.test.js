// Vie disegnate sulla foto del settore
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTopo, topoHeight, topoLines, renderTopoSvg } from '../../src/lib/topo.js';
import { cragSectorList } from '../../src/lib/crag-sectors.js';
import { buildRouteData } from '../../src/admin/lib/route-data.js';

test('punti della linea: arrotondati, dentro la foto, almeno due', () => {
  assert.deepEqual(cleanTopo([[10.4, -5], [1200, 500.6]]), [[10, 0], [1000, 501]]);
  assert.deepEqual(cleanTopo([[1, 2]]), []);
  assert.deepEqual(cleanTopo([[1, 2], ['x', 3]]), []);
  assert.deepEqual(cleanTopo(undefined), []);
});

test('altezza del disegno dalle proporzioni della foto', () => {
  assert.equal(topoHeight(2), 500);
  assert.equal(topoHeight(0), 750);
});

test('vie del settore con numero, colore della fascia e solo quelle disegnate', () => {
  const d = { cragRoutes: [
    { name: 'A', grade: '5a', sectorTag: 'Uno', topo: [[100, 900], [120, 200]] },
    { name: 'B', grade: '7a', sectorTag: 'Uno' },
    { name: 'C', grade: '6a', sectorTag: 'Uno', topo: [[500, 900], [520, 100]] },
  ] };
  const [s] = cragSectorList(d);
  const lines = topoLines(s);
  assert.deepEqual(lines.map(l => [l.num, l.index, l.name]), [[1, 0, 'A'], [3, 2, 'C']]);
  assert.equal(lines[0].color, '#15803d');
  const svg = renderTopoSvg({ aspect: 2, lines, ids: ['f/a', 'f/b', 'f/c'], label: 'Vie' });
  assert.match(svg, /viewBox="0 0 1000 500"/);
  assert.equal((svg.match(/data-topo-route=/g) || []).length, 2);
  assert.match(svg, /data-climb-id="f\/c"/);
  assert.match(svg, />3<\/text>/);
});

test('salvataggio: la linea della via si scrive solo se ha almeno due punti', () => {
  const out = buildRouteData({ type: 'falesia', name: 'F', cragRoutes: [
    { name: 'A', grade: '6a', topo: [[1.2, 2], [3, 4]] }, { name: 'B', grade: '6a', topo: [[1, 2]] },
  ] });
  assert.deepEqual(out.cragRoutes[0].topo, [[1, 2], [3, 4]]);
  assert.equal(out.cragRoutes[1].topo, undefined);
});
