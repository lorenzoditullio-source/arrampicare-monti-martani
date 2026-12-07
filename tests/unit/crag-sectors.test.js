// Settori delle falesie: elenco, numerazione delle vie e salvataggio
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cragSectorList, cragRouteNumbers, serializeSectors, showSectors, sectorHasInfo, sectorKey } from '../../src/lib/crag-sectors.js';

const v = (name, sectorTag) => ({ name, grade: '6a', sectorTag });

test('i settori scritti solo nelle vie compaiono nell\'ordine delle vie', () => {
  const list = cragSectorList({ cragRoutes: [v('A', 'Torre Alta'), v('B', 'Torre Bassa'), v('C', 'Torre Alta')] });
  assert.deepEqual(list.map(s => [s.num, s.name, s.routes.map(r => `${r.num}:${r.route.name}`)]), [
    [1, 'Torre Alta', ['1:A', '2:C']],
    [2, 'Torre Bassa', ['1:B']],
  ]);
  assert.equal(list[0].saved, false);
});

test('i settori salvati vengono prima, con i loro dati, e i nomi si confrontano senza badare a maiuscole e apostrofi', () => {
  const list = cragSectorList({
    cragSectors: [{ name: 'Sant’Andrea', exposure: 'Sud' }],
    cragRoutes: [v('A', 'Pilastri'), v('B', "sant'andrea ")],
  });
  assert.deepEqual(list.map(s => [s.name, s.exposure, s.routes.length]), [['Sant’Andrea', 'Sud', 1], ['Pilastri', undefined, 1]]);
  assert.equal(list[0].routes[0].index, 1);
});

test('le vie senza settore vanno in «Altre vie», in fondo e senza numero di settore', () => {
  const list = cragSectorList({ cragRoutes: [v('A'), v('B', 'Est'), v('C', '')] });
  assert.deepEqual(list.map(s => [s.num, s.name, s.routes.length]), [[1, 'Est', 1], [null, 'Altre vie', 2]]);
  assert.deepEqual(cragRouteNumbers({ cragRoutes: [v('A'), v('B', 'Est'), v('C', '')] }), [1, 1, 2]);
});

test('senza settori: nessun gruppo e nessun numero', () => {
  const list = cragSectorList({ cragRoutes: [v('A'), v('B')] });
  assert.equal(list.length, 0);
  assert.equal(showSectors(list), false);
  assert.deepEqual(cragRouteNumbers({ cragRoutes: [v('A'), v('B')] }), [null, null]);
});

test('la scheda mostra i settori se sono almeno due, o uno solo con dei dati', () => {
  assert.equal(showSectors(cragSectorList({ cragRoutes: [v('A', 'Uno')] })), false);
  assert.equal(showSectors(cragSectorList({ cragRoutes: [v('A', 'Uno'), v('B', 'Due')] })), true);
  assert.equal(showSectors(cragSectorList({ cragSectors: [{ name: 'Uno', gps: { lat: 42.6, lng: 12.5 } }], cragRoutes: [v('A', 'Uno')] })), true);
});

test('dati di un settore', () => {
  assert.equal(sectorHasInfo({ name: 'X' }), false);
  assert.equal(sectorHasInfo({ name: 'X', sun: ' ' }), false);
  assert.equal(sectorHasInfo({ name: 'X', approachTime: '5 min' }), true);
  assert.equal(sectorHasInfo({ name: 'X', photo: { src: 'a.jpg' } }), true);
  assert.equal(sectorKey('  Torre   Alta '), 'torre alta');
});

test('salvataggio: niente da scrivere se i settori non hanno dati e seguono l\'ordine delle vie', () => {
  const routes = [v('A', 'Uno'), v('B', 'Due')];
  assert.deepEqual(serializeSectors([{ name: 'Uno' }, { name: 'Due', sun: '' }], routes), []);
});

test('salvataggio: con dei dati si scrivono tutti i settori, nell\'ordine scelto, senza campi vuoti', () => {
  const routes = [v('A', 'Uno'), v('B', 'Due')];
  assert.deepEqual(serializeSectors([{ name: 'Uno', exposure: ' Sud ', approach: '' }, { name: 'Due' }], routes), [
    { name: 'Uno', exposure: 'Sud' }, { name: 'Due' },
  ]);
  assert.deepEqual(serializeSectors([{ name: 'Due' }, { name: 'Uno' }], routes), [{ name: 'Due' }, { name: 'Uno' }]);
  assert.deepEqual(
    serializeSectors([{ name: 'Uno', gps: { lat: 42.123456789, lng: 12.987654321 }, photo: { src: 'a.jpg' } }], [v('A', 'Uno')]),
    [{ name: 'Uno', gps: { lat: 42.12346, lng: 12.98765 }, photo: { src: 'a.jpg', caption: '' } }],
  );
});

test('salvataggio: un settore senza nome, doppio o vuoto e senza vie non si scrive', () => {
  const routes = [v('A', 'Uno')];
  assert.deepEqual(serializeSectors([{ name: 'Uno', sun: 'mattino' }, { name: '' }, { name: 'uno' }, { name: 'Vuoto' }], routes), [{ name: 'Uno', sun: 'mattino' }]);
});
