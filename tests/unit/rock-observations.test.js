// «Com'era la roccia?»: previsto a data e ora, confronto con l'osservato, file per Grip
// Conditions, controlli del servizio e archivio nel ramo «segnalazioni»
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  predictedAt, predictedText, compareObs, summarize, obsText, parseObsLines, obsCsv, obsFile,
  rainAdvice, obsKey, withoutObs,
} from '../../src/lib/rock-observations.js';
import worker, { validateObs } from '../../worker/segnalazioni/worker.js';

// Ore finte: 3 giorni, pioggia forte il primo, roccia bagnata la mattina del terzo
const hour = (date, h, extra = {}) => ({
  date, hour: h, unix: Date.parse(`${date}T${String(h).padStart(2, '0')}:00:00Z`) / 1000,
  precip: 0, verdict: 'perfect', wetState: 'asciutta', limiting: 'temp', score: 90, grip: 80,
  rockT: 15.26, T: 12.04, RH: 55.4, wind: 6.2, snowDepth: 0, ...extra,
});
const SIM = [];
for (const date of ['2026-12-10', '2026-12-11', '2026-12-12']) {
  for (let h = 0; h < 24; h++) {
    const rainy = date === '2026-12-10' && h >= 8 && h < 18;
    const wetMorning = date === '2026-12-12' && h < 11;
    SIM.push(hour(date, h, rainy ? { precip: 3, verdict: 'no', wetState: 'bagnata', limiting: 'rain' }
      : wetMorning ? { verdict: 'no', wetState: 'bagnata', limiting: 'wet' } : {}));
  }
}

test('previsto: il calcolo per il giorno e l\'ora scelti', () => {
  const p = predictedAt(SIM, '2026-12-12', '09:40', { rock: 'calcare', rainFactor: 1.6 });
  assert.equal(p.kind, 'wet');
  assert.equal(p.wetState, 'bagnata');
  assert.equal(p.verdict, 'no');
  assert.equal(p.rockT, 15.3);
  assert.equal(p.RH, 55);
  assert.equal(p.rain24, 0);
  assert.equal(p.rain72, 30);       // le 10 ore di pioggia del 10, entro le 72 ore prima
  assert.equal(p.seep, true);       // 30 mm in 3 giorni sul calcare: avviso delle colate
  assert.equal(p.factor, 1.6);
  const later = predictedAt(SIM, '2026-12-12', '14:00');
  assert.equal(later.kind, 'top');
  assert.equal(predictedText(later), 'perfetta');
  assert.equal(predictedText(p), 'bagnata');
  // ore che il telefono non ha: niente calcolo
  assert.equal(predictedAt(SIM, '2026-12-01', '10:00'), null);
  assert.equal(predictedAt([], '2026-12-12', '10:00'), null);
  // sul granito niente colate
  assert.equal(predictedAt(SIM, '2026-12-12', '09:00', { rock: 'granito' }).seep, false);
});

test('confronto: d\'accordo, più bagnata, più asciutta', () => {
  const dry = { kind: 'top', wetState: 'asciutta', seep: false };
  const hum = { kind: 'hum', wetState: 'umida', seep: false };
  const wet = { kind: 'wet', wetState: 'bagnata', seep: false };
  assert.equal(compareObs('asciutta', dry), 'same');
  assert.equal(compareObs('umida', dry), 'wetter');
  assert.equal(compareObs('bagnata', hum), 'wetter');
  assert.equal(compareObs('asciutta', wet), 'drier');
  assert.equal(compareObs('umida', hum), 'same');
  // condensa: l'ora è «umida» anche con la roccia asciutta
  assert.equal(compareObs('umida', { kind: 'hum', wetState: 'asciutta' }), 'same');
  // colate: il calcolo non le vede, a meno dell'avviso o della roccia già umida
  assert.equal(compareObs('colate', dry), 'wetter');
  assert.equal(compareObs('colate', { ...dry, seep: true }), 'same');
  assert.equal(compareObs('colate', hum), 'same');
  assert.equal(compareObs('asciutta', null), null);
  assert.deepEqual(summarize([
    { state: 'asciutta', pred: dry }, { state: 'umida', pred: dry }, { state: 'asciutta', pred: wet }, { state: 'bagnata', pred: null },
  ]), { total: 4, same: 1, wetter: 1, drier: 1, none: 1 });
});

test('testo, righe dell\'archivio e file da scaricare', () => {
  const o = { day: '2026-12-12', time: '09:40', state: 'umida', note: 'base umida', pred: { kind: 'wet', wetState: 'bagnata' } };
  assert.equal(obsText(o, 'Falesia del Sole'), 'Roccia umida a Falesia del Sole il 12/12/2026 alle 09:40. La guida calcolava: bagnata. Nota: base umida');
  assert.equal(obsFile('2026-12-12'), 'roccia/osservazioni-2026.jsonl');
  const lines = [
    JSON.stringify({ route: 'sole', routeName: 'Sole; "nord"', day: '2026-12-12', time: '15:00', state: 'umida', rock: 'calcare', alt: 520, az: 135, note: 'segreto', pred: { verdict: 'perfect', kind: 'top', wetState: 'asciutta', score: 90, seep: false, factor: 1.6 } }),
    'non è json',
    JSON.stringify({ route: 'x', day: 'ieri', state: 'umida' }),
    JSON.stringify({ route: 'a', routeName: 'A', day: '2026-12-01', time: '10:00', state: 'colate', pred: null }),
  ].join('\n');
  const recs = parseObsLines(lines);
  assert.equal(recs.length, 2);
  const csv = obsCsv(recs).trim().split('\n');
  assert.equal(csv.length, 3);
  assert.match(csv[0], /^giorno;ora;falesia;id;roccia;quota_m;esposizione_gradi;inclinazione_gradi;osservata;/);
  assert.match(csv[1], /^2026-12-01;10:00;A;a;/);         // in ordine di data
  assert.match(csv[2], /"Sole; ""nord"""/);              // virgolette e separatori protetti
  assert.match(csv[2], /;umida;perfect;top;asciutta;90;/);
  assert.match(csv[2], /;wetter\s*$/);
  assert.doesNotMatch(csv.join('\n'), /segreto/);         // le note non vanno nel file
});

const NOW = new Date('2026-12-12T15:00:00Z');
const body = (obs = {}, extra = {}) => ({
  v: 1, kind: 'roccia', route: 'falesia-del-sole', routeName: 'Falesia del Sole', where: '', type: 'condizioni', text: 'Roccia umida…',
  obs: { day: '2026-12-12', time: '15:10', state: 'umida', note: 'base <b>umida</b>', rock: 'calcare', alt: 520, az: 135, pred: { verdict: 'perfect', kind: 'top', wetState: 'asciutta', score: 91, grip: 77, rockT: 17.04, T: 12, RH: 58, wind: 6, rain24: 0, rain72: 12.3, seep: false, factor: 1.6, extra: 'via' }, ...obs },
  ...extra,
});

test('servizio: controlla le risposte sulla roccia', () => {
  const { error, obs } = validateObs(body(), NOW);
  assert.equal(error, undefined);
  assert.equal(obs.state, 'umida');
  assert.equal(obs.note, 'base bumida/b');
  assert.equal(obs.pred.rockT, 17);
  assert.equal(obs.pred.extra, undefined);
  assert.equal(obs.received, NOW.toISOString());
  assert.equal(validateObs(body({ state: 'fradicia' }), NOW).error, 'stato');
  assert.equal(validateObs(body({ day: '2026-11-20' }), NOW).error, 'data');     // troppo vecchia
  assert.equal(validateObs(body({ day: '2026-12-15' }), NOW).error, 'data');     // nel futuro
  assert.equal(validateObs(body({ time: '25:00' }), NOW).error, 'data');
  assert.equal(validateObs(body({}, { route: '../main' }), NOW).error, 'via');
  assert.equal(validateObs(body({ day: '2026-12-01' }), NOW).obs.day, '2026-12-01'); // fino a 15 giorni prima
  assert.equal(validateObs(body({ pred: { verdict: 'boh' } }), NOW).obs.pred, null);
  assert.equal(validateObs(body({ rock: 'marmo', alt: 'alta' }), NOW).obs.rock, '');
  assert.equal(validateObs(body({ tilt: 110 }), NOW).obs.tilt, 110);
  assert.equal(validateObs(body(), NOW).obs.tilt, null); // inclinazione non indicata
  assert.equal(validateObs(body({ note: 'x'.repeat(900) }), NOW).obs.note.length, 300);
});

test('servizio: la risposta va nell\'archivio, non tra le issue', async () => {
  const files = new Map();
  const calls = [];
  let conflicts = 1;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    calls.push(`${method} ${u.pathname}`);
    const reply = (status, data) => new Response(JSON.stringify(data), { status });
    if (u.pathname.endsWith('/git/ref/heads/segnalazioni')) return reply(200, { object: { sha: 'abc' } });
    const m = u.pathname.match(/\/contents\/(.+)$/);
    if (m && method === 'GET') {
      const f = files.get(m[1]);
      return f ? reply(200, { sha: f.sha, size: 10, content: Buffer.from(f.text).toString('base64') }) : reply(404, {});
    }
    if (m && method === 'PUT') {
      const b = JSON.parse(init.body);
      if (conflicts-- > 0) return reply(409, {});   // un'altra risposta è arrivata nello stesso momento
      files.set(m[1], { sha: `s${files.size + 1}`, text: Buffer.from(b.content, 'base64').toString('utf8') });
      return reply(201, {});
    }
    return reply(500, {});
  };
  try {
    const env = { REPO: 'utente/guida', GITHUB_TOKEN: 'x', ALLOWED_ORIGIN: 'https://utente.github.io' };
    const send = b => worker.fetch(new Request('https://servizio.example/', { method: 'POST', headers: { Origin: 'https://utente.github.io', 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify(b) }), env);
    const today = new Date().toISOString().slice(0, 10);
    const r1 = await send(body({ day: today, note: 'àèì ✓' }));
    assert.equal(r1.status, 201);
    const r2 = await send(body({ day: today, state: 'colate' }));
    assert.equal(r2.status, 201);
    const f = files.get(`roccia/osservazioni-${today.slice(0, 4)}.jsonl`);
    const rows = f.text.trim().split('\n').map(l => JSON.parse(l));
    assert.deepEqual(rows.map(r => r.state), ['umida', 'colate']);
    assert.equal(rows[0].note, 'àèì ✓');                 // lettere accentate intatte
    assert.ok(!calls.some(c => c.includes('/issues')));    // nessuna issue
    assert.equal((await send(body({ state: 'boh' }))).status, 400);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('editor: consiglio sulla correzione della pioggia e risposta tolta', () => {
  assert.equal(rainAdvice({ same: 2, wetter: 2, drier: 0, none: 3, total: 7 }), null);          // poche col calcolo
  assert.match(rainAdvice({ same: 3, wetter: 4, drier: 1, none: 0, total: 8 }), /più bagnata.*bassa/);
  assert.match(rainAdvice({ same: 2, wetter: 0, drier: 3, none: 0, total: 5 }), /più asciutta.*alta/);
  assert.equal(rainAdvice({ same: 8, wetter: 3, drier: 2, none: 0, total: 13 }), null);         // pari: niente consiglio
  const a = { received: '2026-12-12T15:00:00Z', route: 'sole', day: '2026-12-12', time: '15:00', state: 'umida' };
  const b = { ...a, received: '2026-12-12T16:00:00Z', state: 'colate' };
  const text = `${JSON.stringify(a)}\n${JSON.stringify(b)}\n`;
  const left = withoutObs(text, obsKey(a));
  assert.deepEqual(parseObsLines(left).map(r => r.state), ['colate']);
  assert.ok(left.endsWith('\n'));
});
