// Cifratura della chiave GitHub con la password dell'editor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptSecret, decryptSecret, passwordProblems } from '../../src/admin/lib/crypto.js';

test('cifra e decifra con la password giusta', async () => {
  const blob = await encryptSecret('github_pat_SEGRETO', 'Una password lunga 9', { repository: 'a/b' });
  assert.equal(blob.iterations, 600000);
  assert.ok(!JSON.stringify(blob).includes('SEGRETO'));
  assert.equal(await decryptSecret(blob, 'Una password lunga 9'), 'github_pat_SEGRETO');
});

test('rifiuta la password sbagliata', async () => {
  const blob = await encryptSecret('x', 'Una password lunga 9');
  await assert.rejects(decryptSecret(blob, 'altra password 123'), /Password errata/);
});

test('ogni cifratura usa sale e vettore diversi', async () => {
  const a = await encryptSecret('x', 'Una password lunga 9');
  const b = await encryptSecret('x', 'Una password lunga 9');
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.data, b.data);
});

test('regole della password', () => {
  assert.ok(passwordProblems('corta1').length > 0);
  assert.ok(passwordProblems('solamentelettere').length > 0);
  assert.deepEqual(passwordProblems('Falesia della Rocca 2026'), []);
});
