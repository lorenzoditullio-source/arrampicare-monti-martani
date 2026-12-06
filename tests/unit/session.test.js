// Accesso e salvataggi dell'editor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localAccessCopy, newerAccess, shasAfterCommit } from '../../src/admin/lib/session.js';

const old = { data: 'cifrato-vecchio', repository: 'a/b', createdAt: '2026-12-01T10:00:00Z' };
const nuovo = { data: 'cifrato-nuovo', repository: 'a/b', createdAt: '2026-12-06T10:00:00Z' };

test('accesso: dopo un cambio di password vale la copia del dispositivo finché il sito serve il file vecchio', () => {
  const local = localAccessCopy(nuovo, old);
  assert.equal(local.replaces, 'cifrato-vecchio');
  assert.equal(newerAccess(old, local), local);
  // pubblicazione arrivata: vale il pubblicato
  assert.equal(newerAccess(nuovo, local), nuovo);
  assert.equal(newerAccess(null, local), local);
  assert.equal(newerAccess(old, null), old);
  assert.equal(newerAccess(null, null), null);
  // due cambi di fila prima della pubblicazione: il sito serve ancora il primo file
  const terzo = { data: 'cifrato-terzo', repository: 'a/b' };
  const local2 = localAccessCopy(terzo, local);
  assert.equal(local2.replaces, 'cifrato-vecchio');
  assert.equal(newerAccess(old, local2), local2);
});

test('accesso: un orologio sbagliato non conta, vale il file cambiato da un altro dispositivo', () => {
  // copia locale con data nel futuro (orologio avanti), ma il sito serve già un altro file
  const local = localAccessCopy({ ...nuovo, createdAt: '2027-01-01T00:00:00Z' }, old);
  const altro = { data: 'cifrato-altro-dispositivo', repository: 'a/b', createdAt: '2026-12-07T10:00:00Z' };
  assert.equal(newerAccess(altro, local), altro);
  // copia senza «replaces» (configurata quando il file pubblicato non si leggeva, o salvata
  // da una versione precedente): conta la data di creazione
  const senza = localAccessCopy(nuovo, null);
  assert.equal(senza.replaces, undefined);
  assert.equal(newerAccess(old, senza), senza);
  assert.equal(newerAccess(altro, senza), altro);
  assert.equal(newerAccess({ ...nuovo }, senza).data, 'cifrato-nuovo');
  // copia di un'altra guida: non si usa
  assert.equal(newerAccess(old, { ...localAccessCopy(nuovo, old), repository: 'x/y' }), old);
});

test('accesso: la copia di un\'altra guida sullo stesso indirizzo non si usa mai', () => {
  const altraGuida = { ...nuovo, repository: 'x/y' };
  assert.equal(newerAccess(null, altraGuida, 'a/b'), null);
  assert.equal(newerAccess(old, altraGuida, 'a/b'), old);
  assert.equal(newerAccess(null, nuovo, 'a/b'), nuovo);
});

test('salvataggio riuscito senza elenco aggiornato: gli SHA scritti sostituiscono quelli vecchi', () => {
  const shas = new Map([['a.yaml', '1'], ['b.yaml', '2'], ['c.yaml', '3']]);
  const next = shasAfterCommit(shas, new Map([['a.yaml', '9'], ['c.yaml', null], ['d.yaml', '4']]));
  assert.deepEqual([...next].sort(), [['a.yaml', '9'], ['b.yaml', '2'], ['d.yaml', '4']]);
  assert.equal(shas.get('a.yaml'), '1'); // l'originale non cambia
});
