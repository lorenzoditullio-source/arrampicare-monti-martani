// Personalizzazione della guida: colore principale, nome dell'app, icone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACCENTS, ACCENT_NAMES, accentVars, appNameOf, HEADER_COLORS } from '../../src/lib/theme.js';
import { iconPaths, CUSTOM_ICONS } from '../../src/lib/icons.js';

test('colore principale: variabili CSS per ogni tavolozza, arancio uguale a global.css', () => {
  assert.deepEqual(ACCENT_NAMES, ['arancio', 'verde', 'blu', 'rosso', 'viola', 'ottanio']);
  for (const name of ACCENT_NAMES) {
    const vars = accentVars(name);
    assert.equal(vars.split(';').length, 11, name);
    assert.match(vars, /^--acc-50: \d+ \d+ \d+; /);
    assert.equal(Object.keys(ACCENTS[name].shades).length, 11);
  }
  assert.match(accentVars('verde'), /--acc-600: 22 163 74/);
  // nome sconosciuto: arancio
  assert.equal(accentVars('fucsia'), accentVars('arancio'));
  // i valori predefiniti del foglio di stile sono quelli dell'arancio
  const css = readFileSync(new URL('../../src/styles/global.css', import.meta.url), 'utf8');
  for (const part of accentVars('arancio').split('; ')) assert.ok(css.includes(part), part);
});

test('nome dell\'app: quello scelto, altrimenti «Guida» + titolo breve', () => {
  assert.equal(appNameOf({ shortTitle: 'Monti Martani', appName: 'Guida Martani' }), 'Guida Martani');
  assert.equal(appNameOf({ shortTitle: 'Monti Martani', appName: '  ' }), 'Guida Monti Martani');
  assert.equal(appNameOf({ shortTitle: 'Valle Sacra' }), 'Guida Valle Sacra');
  assert.deepEqual(Object.keys(HEADER_COLORS), ['scuro', 'chiaro']);
});

test('icone: senza immagine quelle della guida, con l\'immagine tutte le misure ricavate', () => {
  const def = iconPaths({ icon: '' });
  assert.equal(def.i192, 'icons/icon-192.png');
  assert.equal(def.faviconType, 'image/svg+xml');
  assert.equal(def.pdfLogo, 'icons/icon-512.png'); // logo del PDF del diario: PNG, si disegna su una tela
  const own = iconPaths({ icon: 'icona-abc.png' });
  const made = CUSTOM_ICONS.map(t => `icons/${t.file}`);
  for (const k of ['favicon', 'small', 'apple', 'i192', 'i512', 'm192', 'm512', 'logo', 'pdfLogo']) assert.ok(made.includes(own[k]), k);
  assert.equal(own.faviconType, 'image/png');
  assert.ok(CUSTOM_ICONS.some(t => t.maskable && t.size === 512));
});
