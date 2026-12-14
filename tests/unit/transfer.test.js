// «Passa a un altro dispositivo»: codice del link, QR in più parti, unione con le vie tolte
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  transferData, readTransferData, readTransferFile, encodeTransfer, decodeTransfer, transferCodeFrom,
  transferCodeFromText, qrParts, addQrPart, qrCode, transferPlan, applyTransfer, pitchChangeKey, cleanChanges,
} from '../../src/lib/transfer.js';
import { backupFile, BACKUP_APP } from '../../src/lib/backup.js';

const asc = (date, partners = [], role = '') => ({ date, partners, role });
const PHONE = {
  completed: ['via-a', 'falesia/uno', 'falesia/due'],
  pitches: { 'via-b_0': true, 'via-b_1': false },
  ascents: { 'via-a': asc('2026-11-02', ['Marco'], 'primo'), 'falesia/uno': asc('2026-12-12'), 'falesia/due': asc('', [], '') },
  changes: { 'via-a': 1000, 'falesia/uno': 2000, 'falesia/due': 2000, [pitchChangeKey('via-b_0')]: 1500 },
};

test('contenuto compatto: solo tiri fatti e dettagli non vuoti; si rilegge uguale', () => {
  const d = transferData(PHONE, 1_700_000_000_000);
  assert.equal(d.a, BACKUP_APP);
  assert.equal(d.t, 1_700_000_000);
  assert.deepEqual(d.p, ['via-b_0']);
  assert.deepEqual(d.x, { 'via-a': ['2026-11-02', ['Marco'], 'primo'], 'falesia/uno': ['2026-12-12'] });
  const r = readTransferData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(r.completed, PHONE.completed);
  assert.deepEqual(r.pitches, { 'via-b_0': true });
  assert.deepEqual(r.ascents['via-a'], PHONE.ascents['via-a']);
  assert.deepEqual(r.ascents['falesia/due'], undefined);
  assert.deepEqual(r.changes, PHONE.changes);
  assert.equal(r.at, 1_700_000_000_000);
  assert.throws(() => readTransferData({ a: 'altra-guida', c: [] }), /non contiene salite di questa guida/);
  assert.throws(() => readTransferData({ ...d, v: 99 }), /versione più nuova/);
});

test('codice del link: compresso, va e torna; link rovinati spiegati', async () => {
  const many = { ...PHONE, completed: Array.from({ length: 60 }, (_, i) => `falesia-della-rocca/via-numero-${i}`) };
  const code = await encodeTransfer(transferData(many));
  assert.match(code, /^z[A-Za-z0-9_-]+$/);
  assert.ok(code.length < JSON.stringify(transferData(many)).length / 2, 'la compressione accorcia il link');
  const back = await decodeTransfer(code);
  assert.deepEqual(back.completed, many.completed);
  await assert.rejects(decodeTransfer(code.slice(0, 30)), /incompleto/);
  await assert.rejects(decodeTransfer('ciao'), /incompleto/);
  assert.equal(transferCodeFrom(`#salite=${code}`), code);
  assert.equal(transferCodeFrom('#giornata=abc'), null);
  assert.equal(transferCodeFromText(`Le mie salite… https://x.it/salite/#salite=${code}`), code);
  assert.equal(transferCodeFromText(code), code);
  assert.equal(transferCodeFromText('buongiorno'), null);
});

test('QR in più parti: si leggono in qualsiasi ordine, un nuovo gruppo riparte', () => {
  const code = 'z' + 'abcdefghij'.repeat(95);
  const parts = qrParts(code, 380, 'k3x');
  assert.equal(parts.length, 3);
  assert.match(parts[0], /^SALITE:k3x:1:3:z/);
  let s = null;
  for (const p of [parts[2], parts[0], parts[2]]) s = addQrPart(s, p);
  assert.equal(qrCode(s), null);
  s = addQrPart(s, parts[1]);
  assert.equal(qrCode(s), code);
  assert.equal(addQrPart(s, 'https://example.com'), null);
  const other = addQrPart(s, qrParts('zxyz', 380, 'new')[0]);
  assert.equal(other.id, 'new');
  assert.equal(qrCode(other), 'zxyz');
});

test('unione: vie nuove, dettagli più recenti, vie tolte di là, vie tolte qui che non tornano', () => {
  const here = {
    completed: ['via-a', 'falesia/tre', 'falesia/quattro'],
    pitches: {},
    ascents: { 'via-a': asc('2026-11-01'), 'falesia/tre': asc('2026-12-01'), 'falesia/quattro': asc('2026-12-02') },
    // falesia/due tolta qui DOPO che il telefono l'ha spuntata; falesia/quattro spuntata qui prima
    changes: { 'via-a': 900, 'falesia/tre': 2500, 'falesia/due': 3000, 'falesia/quattro': 500 },
  };
  // Sul telefono falesia/quattro è stata tolta (dopo), via-a ha data nuova, falesia/uno è nuova
  const phone = { ...PHONE, changes: { ...PHONE.changes, 'falesia/quattro': 800 } };
  const plan = transferPlan(here, phone);
  assert.deepEqual(plan.add, ['falesia/uno']);
  assert.deepEqual(plan.update, ['via-a']);
  assert.deepEqual(plan.remove, ['falesia/quattro']);
  assert.deepEqual(plan.pitchOn, ['via-b_0']);
  assert.equal(plan.empty, false);

  const m = applyTransfer(here, phone, plan);
  assert.deepEqual(m.completed, ['via-a', 'falesia/tre', 'falesia/uno']);
  assert.deepEqual(m.ascents['via-a'], PHONE.ascents['via-a']);
  assert.deepEqual(m.pitches, { 'via-b_0': true });
  assert.equal(m.changes['falesia/due'], 3000, 'resta la modifica più recente');
  assert.equal(m.changes['falesia/quattro'], 800);

  // Tenendo qui la via tolta di là, la prossima volta non viene riproposta
  const keep = applyTransfer(here, phone, plan, { removals: false });
  assert.ok(keep.completed.includes('falesia/quattro'));
  assert.deepEqual(transferPlan(keep, phone).remove, []);

  // Unire due volte non cambia più niente
  assert.equal(transferPlan(m, phone).empty, true);
});

test('unione senza date di modifica (file vecchi): aggiunge e completa, non toglie', () => {
  const here = { completed: ['a'], pitches: {}, ascents: { a: asc('') }, changes: {} };
  const old = { completed: ['a', 'b'], pitches: {}, ascents: { a: asc('2025-06-01'), b: asc('2025-06-02') }, changes: {} };
  const plan = transferPlan(here, old);
  assert.deepEqual(plan.add, ['b']);
  assert.deepEqual(plan.update, ['a']);
  assert.deepEqual(transferPlan(old, here).remove, []);
});

test('file della copia: con il registro delle modifiche, e i file vecchi restano validi', () => {
  const file = JSON.stringify(backupFile(PHONE, new Date('2026-12-14T10:00:00Z')));
  const r = readTransferFile(file);
  assert.deepEqual(r.completed, PHONE.completed);
  assert.deepEqual(r.changes, PHONE.changes);
  assert.equal(r.at, Date.parse('2026-12-14T10:00:00Z'));
  const old = readTransferFile(JSON.stringify({ app: BACKUP_APP, version: 1, completed: ['a'], pitches: {} }));
  assert.deepEqual(old.changes, {});
  assert.deepEqual(cleanChanges({ a: 5, b: -1, c: 'x' }), { a: 5 });
});
