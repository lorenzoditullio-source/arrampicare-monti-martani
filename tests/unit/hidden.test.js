// Schede nascoste (hidden: true): salvate ma fuori dalla guida
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { buildRouteData, hiddenTexts } from '../../src/admin/lib/route-data.js';
import { routeLinks, hiddenRoutesLinked, listWords, stringifyYaml } from '../../src/admin/lib/content.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const vie = new URL('../../src/content/vie/', import.meta.url);
const files = dir => readdirSync(join(ROOT, dir)).flatMap(f => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? files(p) : [p];
});

test('il sito prende le schede solo da getRoutes (che toglie quelle nascoste)', () => {
  const direct = files('src')
    .filter(f => /\.(astro|js|mjs|ts|jsx)$/.test(f) && !f.startsWith('src/admin/') && f !== 'src/lib/data.js')
    .filter(f => /getCollection\(\s*['"]vie['"]|getEntry\(\s*['"]vie['"]|getEntries\(/.test(readFileSync(join(ROOT, f), 'utf8')));
  assert.deepEqual(direct, [], 'Usa getRoutes() di src/lib/data.js: le schede nascoste non devono comparire nel sito');
  const data = readFileSync(join(ROOT, 'src/lib/data.js'), 'utf8');
  assert.match(data, /routes\.filter\(r => !r\.data\.hidden\)/);
  assert.match(readFileSync(join(ROOT, 'src/content.config.ts'), 'utf8'), /hidden: z\.boolean\(\)\.default\(false\)/);
});

test('hidden si scrive solo se vero, subito dopo il nome', () => {
  const route = YAML.parse(readFileSync(new URL(readdirSync(vie).find(f => f.endsWith('.yaml')), vie), 'utf8'));
  const visible = buildRouteData({ ...route, hidden: undefined });
  assert.equal('hidden' in visible, false);
  assert.equal('hidden' in buildRouteData({ ...route, hidden: false }), false);
  const hidden = buildRouteData({ ...route, hidden: true });
  assert.equal(hidden.hidden, true);
  const keys = Object.keys(hidden);
  assert.equal(keys[keys.indexOf('name') + 1], 'hidden');
  assert.match(stringifyYaml(hidden), /\nhidden: true\n/);
});

test('le schede della guida oggi: hidden, se c\'è, è vero o falso', () => {
  for (const f of readdirSync(vie).filter(n => n.endsWith('.yaml'))) {
    const d = YAML.parse(readFileSync(new URL(f, vie), 'utf8'));
    if ('hidden' in d) assert.equal(typeof d.hidden, 'boolean', f);
  }
});

const store = {
  vie: [
    { id: 'via-bella', data: { name: 'Via Bella', hidden: true } },
    { id: 'via-bella-2', data: { name: 'Via Bella 2' } },
    { id: 'altra', data: { name: 'Altra', summary: 'Come la [Via Bella](/guida/via/via-bella/)' } },
  ],
  capitoli: [
    { id: 'accesso', data: { title: 'Accesso' }, body: 'Vedi la [scheda](/guida/via/via-bella/) e poi via/via-bella-2/.' },
    { id: 'storia', data: { title: 'Storia' }, body: 'Niente link qui: via/via-bellaX.' },
  ],
  settori: [{ id: 's', data: { name: 'Settore' } }],
  punti: [],
  guida: { data: { title: 'Guida' } },
};

test('collegamenti alla pagina di una scheda: capitoli e altre schede, id intero', () => {
  assert.deepEqual(routeLinks(store, 'via-bella'), ['il capitolo «Accesso»', 'la scheda «Altra»']);
  assert.deepEqual(routeLinks(store, 'via-bella-2'), ['il capitolo «Accesso»']);
  assert.deepEqual(routeLinks(store, 'nessuna'), []);
});

test('un capitolo che rimanda a una scheda nascosta', () => {
  assert.deepEqual(hiddenRoutesLinked(store, store.capitoli[0].body), ['Via Bella']);
  assert.deepEqual(hiddenRoutesLinked(store, 'via/via-bella-2/'), []);
  assert.deepEqual(hiddenRoutesLinked(store, ''), []);
});

test('elenco a parole', () => {
  assert.equal(listWords(['A']), 'A');
  assert.equal(listWords(['A', 'B']), 'A e B');
  assert.equal(listWords(['A', 'B', 'C']), 'A, B e C');
});

test('pulsante e messaggio della modifica secondo lo stato della scheda', () => {
  assert.deepEqual(hiddenTexts({ isNew: true, hidden: false, name: 'X' }), { label: 'Salva e pubblica', message: 'Nuova scheda: X' });
  assert.deepEqual(hiddenTexts({ isNew: true, hidden: true, name: 'X' }), { label: 'Salva nascosta', message: 'Nuova scheda nascosta: X' });
  assert.deepEqual(hiddenTexts({ wasHidden: false, hidden: false, name: 'X' }), { label: 'Salva e pubblica', message: 'Aggiornata scheda: X' });
  assert.deepEqual(hiddenTexts({ wasHidden: false, hidden: true, name: 'X' }), { label: 'Salva e nascondi', message: 'Scheda nascosta: X' });
  assert.deepEqual(hiddenTexts({ wasHidden: true, hidden: true, name: 'X' }), { label: 'Salva · resta nascosta', message: 'Aggiornata scheda nascosta: X' });
  assert.deepEqual(hiddenTexts({ wasHidden: true, hidden: false, name: 'X' }), { label: 'Salva e pubblica', message: 'Pubblicata nella guida: X' });
});
