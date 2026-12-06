// Accesso e salvataggi dell'editor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newerAccess, shasAfterCommit } from '../../src/admin/lib/session.js';

test('accesso: dopo un cambio di password vale la copia del dispositivo finché la pubblicazione non arriva', () => {
  const old = { data: 'vecchia', repository: 'a/b', createdAt: '2026-12-01T10:00:00Z' };
  const nuova = { data: 'nuova', repository: 'a/b', createdAt: '2026-12-06T10:00:00Z' };
  assert.equal(newerAccess(old, nuova), nuova);
  assert.equal(newerAccess(nuova, old), nuova); // cambiata da un altro dispositivo: vale la pubblicata
  assert.equal(newerAccess(null, old), old);
  assert.equal(newerAccess(old, null), old);
  assert.equal(newerAccess(null, null), null);
  // copia di un'altra guida: non si usa
  assert.equal(newerAccess(old, { ...nuova, repository: 'x/y' }), old);
});

test('salvataggio riuscito senza elenco aggiornato: gli SHA scritti sostituiscono quelli vecchi', () => {
  const shas = new Map([['a.yaml', '1'], ['b.yaml', '2'], ['c.yaml', '3']]);
  const next = shasAfterCommit(shas, new Map([['a.yaml', '9'], ['c.yaml', null], ['d.yaml', '4']]));
  assert.deepEqual([...next].sort(), [['a.yaml', '9'], ['b.yaml', '2'], ['d.yaml', '4']]);
  assert.equal(shas.get('a.yaml'), '1'); // l'originale non cambia
});
