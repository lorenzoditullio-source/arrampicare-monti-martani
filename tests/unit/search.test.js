import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchNormalize, searchText, searchMatches } from '../../src/lib/search.js';

test('ricerca: minuscole, senza accenti, apostrofi e punteggiatura come spazi', () => {
  assert.equal(searchNormalize('Falesia di Sant’Erasmo'), 'falesia di sant erasmo');
  assert.equal(searchNormalize("Sant'Erasmo"), 'sant erasmo');
  assert.equal(searchNormalize('Zazzà'), 'zazza');
  assert.equal(searchNormalize('Frida “Calo”'), 'frida calo');
  assert.equal(searchNormalize('  Rock n’ Roll  '), 'rock n roll');
  assert.equal(searchNormalize('5a – 6b+'), '5a 6b+');
  assert.equal(searchNormalize(undefined), '');
});

test('ricerca: apostrofo dritto o curvo, con o senza spazi, con o senza accenti', () => {
  const t = searchText('Falesia di Sant’Erasmo', 'Monte Eolo', '5a – 6b+');
  for (const q of ["sant'erasmo", 'Sant’Erasmo', 'sant erasmo', 'santerasmo', 'SANT ERASMO ', 'erasmo']) {
    assert.ok(searchMatches(t, q), q);
  }
  assert.ok(searchMatches(searchText('Le Ali dell’Angelo'), "dell'angelo"));
  assert.ok(searchMatches(searchText('Le Ali dell’Angelo'), 'ali dell angelo'));
  assert.ok(searchMatches(searchText('Rock n’ Roll'), 'rock n roll'));
  assert.ok(searchMatches(searchText('Rock n’ Roll'), "rock n'roll"));
  assert.ok(searchMatches(searchText(['Cactus', 'Zazzà']), 'zazza'));
  assert.ok(searchMatches(t, ''), 'senza ricerca passa tutto');
  assert.ok(searchMatches(t, '  '), 'solo spazi: passa tutto');
  assert.ok(!searchMatches(t, 'zagara'));
});

test('ricerca: il «+» dei gradi resta', () => {
  const sei = searchText('Max 6b');
  const seiPiu = searchText('Max 6b+');
  assert.ok(searchMatches(seiPiu, '6b+'));
  assert.ok(!searchMatches(sei, '6b+'));
  assert.ok(searchMatches(sei, '6b'));
  assert.ok(searchMatches(seiPiu, '6b'));
});
