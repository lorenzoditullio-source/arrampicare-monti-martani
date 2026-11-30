// Cifratura della chiave GitHub con la password dell'editor.
// PBKDF2-SHA256 (600.000 iterazioni) → chiave AES-GCM 256 bit.
// Il file cifrato può stare nel sito pubblico: senza password è inutilizzabile.

const ITERATIONS = 600000;
const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Restituisce l'oggetto da salvare in public/admin/accesso.json */
export async function encryptSecret(secret, password, meta = {}) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(secret));
  return {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt: toB64(salt),
    iv: toB64(iv),
    data: toB64(data),
    ...meta,
  };
}

/** Decifra; lancia un errore se la password è sbagliata. */
export async function decryptSecret(blob, password) {
  if (!blob || blob.version !== 1) throw new Error('File di accesso non valido');
  const key = await deriveKey(password, fromB64(blob.salt), blob.iterations);
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(blob.iv) }, key, fromB64(blob.data));
    return dec.decode(plain);
  } catch {
    throw new Error('Password errata');
  }
}

/** Regole minime per la password (il file cifrato è pubblico: deve essere robusta). */
export function passwordProblems(pw) {
  const problems = [];
  if (pw.length < 12) problems.push('almeno 12 caratteri');
  if (!/[a-zA-Z]/.test(pw) || !/[^a-zA-Z]/.test(pw)) problems.push('lettere e almeno un numero o simbolo');
  return problems;
}
