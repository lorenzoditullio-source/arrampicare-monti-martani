// Controlli dell'editor (devono rispecchiare lo schema della guida)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseYamlFile } from '../../src/admin/lib/content.js';
import { validateRoute, validatePoint, validateGuide, goatcounterCode } from '../../src/admin/lib/validate.js';

// Settori letti dai file: i test restano validi quando se ne aggiungono con l'editor
const sectors = readdirSync(new URL('../../src/content/settori/', import.meta.url))
  .filter(n => n.endsWith('.yaml')).map(n => n.replace('.yaml', ''));
const vie = new URL('../../src/content/vie/', import.meta.url);
const punti = new URL('../../src/content/punti/', import.meta.url);

test('tutte le vie della guida superano i controlli dell\'editor', () => {
  for (const f of readdirSync(vie).filter(n => n.endsWith('.yaml'))) {
    const { data } = parseYamlFile(readFileSync(new URL(f, vie), 'utf8'));
    assert.deepEqual(validateRoute(data, sectors), [], f);
  }
});

test('tutti i punti della mappa superano i controlli', () => {
  for (const f of readdirSync(punti).filter(n => n.endsWith('.yaml'))) {
    const { data } = parseYamlFile(readFileSync(new URL(f, punti), 'utf8'));
    assert.deepEqual(validatePoint(data, sectors), [], f);
  }
});

test('errori tipici vengono segnalati', () => {
  const base = { ordine: 10, type: 'multipitch', sector: sectors[0], sectorLabel: 'X', name: 'Via', gradeMax: '6a', difficultyLevel: 'facile', protectionCategory: 'sport', pitches: [{ num: 'L1', grade: '6a' }] };
  assert.deepEqual(validateRoute(base, sectors), []);
  assert.ok(validateRoute({ ...base, name: '' }, sectors).some(e => /nome/.test(e)));
  assert.ok(validateRoute({ ...base, sector: 'penna-rocka' }, sectors).some(e => /settore/.test(e)));
  assert.ok(validateRoute({ ...base, pitches: [] }, sectors).some(e => /almeno un tiro/.test(e)));
  assert.ok(validateRoute({ ...base, gps: { lat: 42.6 } }, sectors).some(e => /latitudine sia longitudine/.test(e)));
  assert.ok(validateRoute({ ...base, svgPath: [{ x: 1, y: 1, pitchIndex: 3 }] }, sectors).some(e => /tiro che non esiste/.test(e)));
  const part = extra => ({ ...base, sketchParts: [{ stations: [], ...extra }] });
  assert.ok(validateRoute(part({ stations: [{ x: 1, y: 1, kind: 'sosta', pitchIndex: 3 }] }), sectors).some(e => /tiro che non esiste/.test(e)));
  assert.ok(validateRoute(part({ stations: [{ x: 1, y: 1, kind: 'sosta', pitchIndex: 0 }, { x: 2, y: 2, kind: 'sosta', pitchIndex: 0 }] }), sectors).some(e => /2 soste/.test(e)));
  assert.ok(validateRoute(part({ lines: [{ kind: 'variante', points: [[1, 1]] }] }), sectors).some(e => /meno di due punti/.test(e)));
  // La sosta di confine può stare in due parti
  assert.deepEqual(validateRoute({ ...base, sketchParts: [{ stations: [{ x: 1, y: 1, kind: 'sosta', pitchIndex: 0 }] }, { stations: [{ x: 5, y: 5, kind: 'sosta', pitchIndex: 0 }] }] }, sectors), []);
  assert.deepEqual(validateRoute(part({ route: [[1, 1], [2, 2]], stations: [{ x: 2, y: 2, kind: 'sosta', pitchIndex: 0 }, { x: 1, y: 3, kind: 'calata', rappel: '30 m' }] }), sectors), []);
});

test('sentiero di discesa: punti validi e almeno due', () => {
  const base = { ordine: 10, type: 'multipitch', sector: sectors[0], sectorLabel: 'X', name: 'Via', gradeMax: '6a', difficultyLevel: 'facile', protectionCategory: 'sport', pitches: [{ num: 'L1', grade: '6a' }] };
  assert.deepEqual(validateRoute({ ...base, descentTrack: [[42.6, 12.6], [42.61, 12.61]] }, sectors), []);
  assert.ok(validateRoute({ ...base, descentTrack: [[42.6, 12.6]] }, sectors).some(e => /almeno due punti/.test(e)));
  assert.ok(validateRoute({ ...base, descentTrack: [[142.6, 12.6], [42.6, 12.6]] }, sectors).some(e => /discesa: il punto 1/.test(e)));
});

test('codice GoatCounter: si ricava da codice, indirizzo o codice da inserire nel sito', () => {
  assert.equal(goatcounterCode('monti-martani'), 'monti-martani');
  assert.equal(goatcounterCode('  Monti-Martani '), 'monti-martani');
  assert.equal(goatcounterCode('monti-martani.goatcounter.com'), 'monti-martani');
  assert.equal(goatcounterCode('https://monti-martani.goatcounter.com/'), 'monti-martani');
  assert.equal(goatcounterCode('https://monti-martani.goatcounter.com/settings/main'), 'monti-martani');
  assert.equal(goatcounterCode('<script data-goatcounter="https://monti-martani.goatcounter.com/count" async src="//gc.zgo.at/count.js"></script>'), 'monti-martani');
  assert.equal(goatcounterCode(''), '');
  // Mentre si scrive l'indirizzo a mano il testo resta com'è finché non è completo
  assert.equal(goatcounterCode('https://monti'), 'https://monti');
  const guide = { title: 't', shortTitle: 't', edition: 'e', license: 'l', author: 'a', area: 'a', tagline: 't', mapCenter: { lat: 42.6, lng: 12.6, zoom: 12 } };
  assert.deepEqual(validateGuide({ ...guide, goatcounter: 'monti-martani' }), []);
  assert.match(validateGuide({ ...guide, goatcounter: 'https://monti' })[0], /Codice GoatCounter non valido/);
});

test('guida: zoom della mappa intero ed email come li vuole la pubblicazione', () => {
  const { data } = parseYamlFile(readFileSync(new URL('../../src/content/guida/info.yaml', import.meta.url), 'utf8'));
  assert.deepEqual(validateGuide(data), []);
  assert.ok(validateGuide({ ...data, mapCenter: { ...data.mapCenter, zoom: 13.5 } }).some(e => e.includes('intero')));
  for (const bad of ['info@site.c', 'a..b@x.it', '.a@x.it', 'a@x']) {
    assert.ok(validateGuide({ ...data, contactEmail: bad }).some(e => e.includes('Email')), bad);
  }
  for (const good of ['info@monti.it', 'nome.cognome+guida@posta.example.org']) {
    assert.deepEqual(validateGuide({ ...data, contactEmail: good }), [], good);
  }
});

test('via: un parcheggio che non esiste più si segnala prima di salvare', () => {
  const f = readdirSync(vie).find(n => n.endsWith('.yaml'));
  const { data } = parseYamlFile(readFileSync(new URL(f, vie), 'utf8'));
  assert.ok(validateRoute({ ...data, parking: 'non-esiste' }, sectors, ['p1']).some(e => e.includes('parcheggio')));
});

test('data di oggi secondo l\'orologio locale (avvisi creati dopo mezzanotte)', async () => {
  const { localDay } = await import('../../src/lib/alerts.js');
  assert.equal(localDay(new Date(2026, 11, 7, 0, 30)), '2026-12-07');
  assert.equal(localDay(new Date(2026, 0, 3, 23, 59)), '2026-01-03');
});
