// Avvisi delle vie: filtro «Nascondi le vie chiuse»
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedUntil, closedOn } from '../../src/lib/alerts.js';

test('vie chiuse: fino a quando, dagli avvisi validi', () => {
  assert.equal(closedUntil([]), undefined);
  assert.equal(closedUntil([{ level: 'attenzione', text: 'x' }]), undefined);
  assert.equal(closedUntil([{ level: 'chiusa', until: new Date('2026-12-10T12:00:00Z') }]), '2026-12-10');
  // più divieti: vale l'ultimo giorno; uno senza fine li vince tutti
  assert.equal(closedUntil([{ level: 'chiusa', until: new Date('2026-12-10T12:00:00Z') }, { level: 'chiusa', until: new Date('2027-01-05T12:00:00Z') }]), '2027-01-05');
  assert.equal(closedUntil([{ level: 'chiusa', until: new Date('2026-12-10T12:00:00Z') }, { level: 'chiusa' }]), 'sempre');
});

test('vie chiuse: confronto con la data di oggi', () => {
  assert.equal(closedOn(undefined, '2026-12-06'), false);
  assert.equal(closedOn('sempre', '2026-12-06'), true);
  assert.equal(closedOn('2026-12-05', '2026-12-06'), false); // ieri: non più chiusa
  assert.equal(closedOn('2026-12-06', '2026-12-06'), true); // oggi è l'ultimo giorno
  assert.equal(closedOn('2026-12-07', '2026-12-06'), true);
});
