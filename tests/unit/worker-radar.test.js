// Servizio radar del worker: punti, immagine più recente, risposta (radar finto, nessuna rete)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { parseRadarPoints, radarFrame, radarInfoUrl, radarInfoValue, radarNow } from '../../worker/segnalazioni/worker.js';

const feat = v => ({ features: [{ properties: { PALETTE_INDEX: v } }] });
const reply = data => ({ ok: true, json: async () => data });

test('radar: punti validi, arrotondati e solo in Italia', () => {
  assert.deepEqual(parseRadarPoints('42.60081,12.62734;42.61,12.59'), [[42.601, 12.627], [42.61, 12.59]]);
  assert.equal(parseRadarPoints(''), null);
  assert.equal(parseRadarPoints('50,12'), null);
  assert.equal(parseRadarPoints('42.6,abc'), null);
  assert.equal(parseRadarPoints(Array(13).fill('42.6,12.6').join(';')), null);
});

test('radar: immagine a multipli di 5 minuti, con ritardo', () => {
  const now = Date.parse('2026-12-20T16:12:30Z');
  assert.equal(new Date(radarFrame(now)).toISOString(), '2026-12-20T16:00:00.000Z');
  assert.equal(new Date(radarFrame(now, 1)).toISOString(), '2026-12-20T15:55:00.000Z');
  const u = new URL(radarInfoUrl(42.6, 12.6, radarFrame(now)));
  assert.equal(u.searchParams.get('LAYERS'), 'radar:sri');
  assert.equal(u.searchParams.get('TIME'), '2026-12-20T16:00:00Z');
});

test('radar: valore, fuori copertura, immagine non uscita', () => {
  assert.equal(radarInfoValue(feat(2.855)), 2.9);
  assert.equal(radarInfoValue(feat(0)), 0);
  assert.equal(radarInfoValue(feat(null)), null);
  assert.equal(radarInfoValue({ features: [] }), undefined);
});

test('radar: se l\'ultima immagine non c\'è ancora usa la precedente', async () => {
  const now = Date.parse('2026-12-20T16:12:30Z');
  const asked = [];
  const fetcher = async url => {
    const t = new URL(url).searchParams.get('TIME');
    asked.push(t);
    return reply(t === '2026-12-20T16:00:00Z' ? { features: [] } : feat(1.5));
  };
  const r = await radarNow([[42.6, 12.6], [42.61, 12.59]], now, fetcher);
  assert.deepEqual(r, { t: '2026-12-20T15:55:00Z', mm: [1.5, 1.5] });
  assert.equal(asked.length, 3);
});

test('radar: risposta del servizio con CORS solo per il sito', async () => {
  const env = { ALLOWED_ORIGIN: 'https://utente.github.io' };
  const orig = globalThis.fetch;
  globalThis.fetch = async () => reply(feat(0));
  try {
    const r = await worker.fetch(new Request('https://servizio.example/radar?p=42.7,12.7', { headers: { Origin: 'https://utente.github.io' } }), env);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://utente.github.io');
    assert.deepEqual((await r.json()).mm, [0]);
    const bad = await worker.fetch(new Request('https://servizio.example/radar?p=1,1'), env);
    assert.equal(bad.status, 400);
    const home = await worker.fetch(new Request('https://servizio.example/'), env);
    assert.match(await home.text(), /attivo/);
  } finally { globalThis.fetch = orig; }
});
