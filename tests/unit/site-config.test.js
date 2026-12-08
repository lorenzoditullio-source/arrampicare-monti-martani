// Indirizzo e identificativo della guida ricavati dal repository (site-config.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoFromRemote, storageIdFrom, storageId, base } from '../../site-config.mjs';
import { STORE, storeKey, storeCache } from '../../src/lib/store.js';

test('repository dall\'indirizzo git, in tutte le forme', () => {
  assert.equal(repoFromRemote('https://github.com/utente/guida-gran-sasso.git'), 'utente/guida-gran-sasso');
  assert.equal(repoFromRemote('git@github.com:utente/guida-gran-sasso.git'), 'utente/guida-gran-sasso');
  assert.equal(repoFromRemote('http://proxy@127.0.0.1:1234/git/utente/guida\n'), 'utente/guida');
  assert.equal(repoFromRemote(''), '');
});

test('identificativo: dal file di configurazione, altrimenti dal nome del repository', () => {
  assert.equal(storageIdFrom({ storageId: 'martani' }, 'utente/arrampicare-monti-martani'), 'martani');
  assert.equal(storageIdFrom({}, 'utente/Guida Gran Sasso'), 'guida-gran-sasso');
  assert.equal(storageIdFrom({ storageId: '  Falesie Sud! ' }, 'x/y'), 'falesie-sud');
  assert.equal(storageIdFrom({}, ''), 'guida');
});

test('questa guida tiene i nomi di sempre (le spunte già salvate restano)', () => {
  assert.equal(storageId, 'martani');
  assert.match(base, /^\/(.+\/)?$/);
});

test('nomi dei dati sul telefono', () => {
  assert.equal(storeKey('theme'), `${STORE}_theme`);
  assert.equal(storeCache('images-v2'), `${STORE}-images-v2`);
});
