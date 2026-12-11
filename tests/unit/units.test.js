import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withUnit, addRouteUnits } from '../../src/lib/units.js';

test('unità: un numero da solo prende min o m, il resto resta com\'è', () => {
  assert.equal(withUnit('20', 'min'), '20 min');
  assert.equal(withUnit(' 50 ', 'm'), '50 m');
  assert.equal(withUnit('2h 30m', 'min'), '2h 30m');
  assert.equal(withUnit('ca. 200 m', 'm'), 'ca. 200 m');
  assert.equal(withUnit('', 'm'), '');
  assert.equal(withUnit(undefined, 'm'), undefined);
  const d = addRouteUnits({ approachTime: '20', climbTime: '', length: '110', pitches: [{ length: '50' }, { length: '30 m' }], sketchParts: [{ lines: [{ kind: 'variante', length: '40' }] }], cragSectors: [{ approachTime: '12' }] });
  assert.equal(d.approachTime, '20 min');
  assert.equal(d.climbTime, '');
  assert.equal(d.length, '110 m');
  assert.deepEqual(d.pitches.map(p => p.length), ['50 m', '30 m']);
  assert.equal(d.sketchParts[0].lines[0].length, '40 m');
  assert.equal(d.cragSectors[0].approachTime, '12 min');
});
