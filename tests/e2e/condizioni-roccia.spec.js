// Condizioni della roccia (metodo di Grip Conditions) sul telefono: in «Dove vado oggi?»
// (striscia delle ore, ore migliori, avviso delle colate, finestra del perché con la
// citazione) e nella pagina della via (oggi e i due giorni dopo). Il meteo ora per ora è
// finto: tanta pioggia tre giorni fa, poi sereno.
import { test, expect, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { storageId } from '../../site-config.mjs';
import { routes, guide } from './content.js';
import { at, FORECAST, mockRockWeather } from './rock-mock.js';
import { exposureAzimuth } from '../../src/lib/sun.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

test.beforeEach(({ context, page }) => mockRockWeather(context, page));

// Il documento del metodo (PDF): i collegamenti ci sono solo se la guida ha il file
const METHOD_DOC = 'docs/metodologia-condizioni-roccia.pdf';
const hasDoc = existsSync(`public/${METHOD_DOC}`);
const DOC_HREF = /\/docs\/metodologia-condizioni-roccia\.pdf$/;
const rockRoute = () => routes.find(x => x.data.type === 'falesia' && Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null)
  || routes.find(x => Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null);


test('home: «Dove vado oggi?» con la striscia delle ore, le colate e il perché', async ({ page }) => {
  test.skip(guide.sections?.whereToday === false, 'senza «Dove vado oggi?»');
  // Tre giorni dopo la pioggia: il giorno prima una parete a est è ancora umida fino al
  // pomeriggio, e con la roccia umida la guida non la propone
  await page.clock.install({ time: new Date(at('10:00').getTime() + 86400000) });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  // Dopo 30 mm (corretti in più se la guida lo chiede): l'avviso delle colate sul calcare
  await expect(box.locator('.where-note.drip')).toContainText(/Negli ultimi 3 giorni sono caduti \d+ mm\./);
  await expect(box.locator('.where-note.drip')).toContainText('colate e buchi');
  const picks = box.locator('.where-pick');
  await expect(picks.first()).toBeVisible();
  const first = picks.first();
  const strip = first.locator('[data-where-rock] .rock-strip');
  await expect(strip).toBeVisible();
  expect(await strip.locator('.rock-h').count()).toBeGreaterThanOrEqual(8);
  await expect(strip).toHaveAttribute('aria-label', /^Condizioni ora per ora: dalle \d+ alle \d+ /);
  // le ore prima delle 10 sono già passate
  expect(await strip.locator('.rock-h.past').count()).toBeGreaterThan(0);
  // Le ore migliori stanno subito sotto il nome della falesia
  await expect(first.locator('[data-where-hours]')).toHaveText(/^Ore migliori: \d+–\d+( \(già passate\))?$|^Nessuna ora buona per la roccia$/);
  expect(await first.locator('.where-main > *').nth(1).getAttribute('data-where-hours')).not.toBeNull();
  await expect(first.locator('.where-only-phone .where-chip.drip')).toHaveText('Controlla le colate');
  await expect(box.locator('.rock-legend').first()).toBeVisible();
  // La citazione concordata con l'autore del metodo
  const credit = box.locator('a[href="https://www.gripconditions.com/progetto"]');
  await expect(credit).toHaveText('Grip Conditions');

  // Il perché: il riquadro della roccia con la striscia, i suoi motivi e la citazione
  await first.click();
  const sheet = page.locator('#where-sheet');
  await expect(sheet).toBeVisible();
  const rock = sheet.locator('[data-where-sheet-rock]');
  await expect(rock).toBeVisible();
  await expect(rock.locator('.rock-strip')).toBeVisible();
  await expect(rock.locator('[data-where-sheet-rock-reasons] li').first()).toBeVisible();
  await expect(rock).toContainText('Controlla le colate');
  // La citazione sta in «Come è calcolato», chiuso finché non lo si apre
  const how = sheet.locator('[data-where-sheet-how]');
  await expect(how).not.toHaveAttribute('open', '');
  await expect(how.locator('[data-where-sheet-credit]')).toBeHidden();
  await how.locator('summary').click();
  await expect(how.locator('[data-where-sheet-credit]')).toBeVisible();
  await expect(how.locator('[data-where-sheet-credit]')).toContainText('Calcolo delle condizioni con il metodo di Grip Conditions');
  await expect(how.locator('a[href="https://www.gripconditions.com/progetto"]')).toHaveText('Grip Conditions');
  // nessun motivo della roccia ripetuto fuori dal riquadro
  await expect(sheet.locator('[data-where-sheet-reasons]')).not.toContainText('Controlla le colate');

  // Domani: niente ore passate
  await page.keyboard.press('Escape');
  await box.locator('[data-where-day="1"]').click();
  await expect(box.locator('[data-where-title]')).toHaveText('Dove vado domani?');
  const tomorrow = box.locator('.where-pick [data-where-rock] .rock-strip').first();
  await expect(tomorrow).toBeVisible();
  await expect(tomorrow.locator('.rock-h.past')).toHaveCount(0);
});

test('home: nel pomeriggio «Oggi» ha le stesse schede del mattino, con ore migliori e striscia', async ({ page }) => {
  test.skip(guide.sections?.whereToday === false, 'senza «Dove vado oggi?»');
  // Le proposte di oggi alle 10 e alle 15:30: si calcolano sull'intera giornata, come domani
  const namesAt = async hhmm => {
    await page.clock.setFixedTime(at(hhmm));
    await page.goto('./');
    const box = page.locator('[data-where]');
    await expect(box).toHaveAttribute('data-where-state', 'ok');
    await box.locator('[data-where-day="0"]').click();
    await expect(box.locator('[data-where-title]')).toHaveText('Dove vado oggi?');
    const picks = box.locator('.where-pick');
    const n = await picks.count();
    for (let i = 0; i < n; i++) {
      await expect(picks.nth(i).locator('[data-where-hours]')).toBeVisible();
      await expect(picks.nth(i).locator('[data-where-rock] .rock-strip')).toBeVisible();
    }
    return (await box.locator('.where-pick .text-\\[15px\\]').allTextContents()).sort();
  };
  const morning = await namesAt('10:00');
  const afternoon = await namesAt('15:30');
  expect(afternoon).toEqual(morning);
});

test('pagina della via: condizioni della roccia per oggi e i due giorni dopo', async ({ page }) => {
  const r = routes.find(x => x.data.type === 'falesia' && Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null)
    || routes.find(x => Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null);
  test.skip(!r, 'nessuna scheda con punto e esposizione');
  await page.clock.install({ time: at('10:00') });
  await page.goto(`via/${r.id}/`);
  const box = page.locator('[data-rock-cond]');
  await expect(box).toBeVisible();
  await expect(box).toHaveAttribute('data-rock-state', 'ok');
  await expect(box.locator('[data-rock-day]')).toHaveCount(3);
  await expect(box.locator('[data-rock-day]').nth(0)).toContainText('Oggi');
  await expect(box.locator('[data-rock-day]').nth(1)).toContainText('Domani');
  await expect(box.locator('[data-rock-day]').nth(2)).toContainText('Lunedì');
  await expect(box.locator('[data-rock-best]')).toHaveText(/^Oggi (perfetta|accettabile) dalle \d+ alle \d+(\.|; (domani|lunedì) ancora meglio, dalle \d+ alle \d+\.|; meglio (domani|lunedì), dalle \d+ alle \d+\.)$|^(Meglio|Accettabile) (domani|lunedì), dalle \d+ alle \d+\.$|^Nei prossimi 3 giorni nessuna finestra buona/);
  expect(await box.locator('[data-rock-day]').nth(0).locator('.rock-h.past').count()).toBeGreaterThan(0);
  await expect(box.locator('[data-rock-day]').nth(1).locator('.rock-h.past')).toHaveCount(0);
  await expect(box.locator('[data-rock-seep]')).toBeVisible();
  await expect(box.locator('[data-rock-seep]')).toContainText('Negli ultimi 3 giorni');
  await expect(box.locator('[data-rock-stamp]')).toHaveText(/^meteo delle 10:0\d$/);
  await expect(box.locator('[data-rock-credit] a')).toHaveAttribute('href', 'https://www.gripconditions.com/progetto');
});

test('pagina della via: nella stima del sole niente parentesi una dentro l’altra', async ({ page }) => {
  const r = routes.find(x => /\(/.test(x.data.exposure || '') && Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null);
  test.skip(!r, 'nessuna esposizione con una parentesi');
  await page.goto(`via/${r.id}/`);
  const note = page.locator('p', { hasText: /^Stima dall.esposizione/ }).first();
  await expect(note).toHaveText(/^Stima dall.esposizione \([^()]+\)(,| e) dalla data/);
});

test('senza il meteo ora per ora: niente condizioni della roccia, il resto funziona', async ({ context, page }) => {
  await context.unroute(/api\.open-meteo\.com/);
  await context.route(/api\.open-meteo\.com/, r => (/hourly=temperature_2m/.test(r.request().url()) ? r.abort()
    : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FORECAST) })));
  await page.clock.install({ time: at('10:00') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  if (await box.count()) {
    await expect(box).toHaveAttribute('data-where-state', 'ok');
    await expect(box.locator('[data-where-rock]')).toHaveCount(0);
    await expect(box.locator('[data-where-hours]')).toHaveCount(0);
    await expect(box.locator('a[href*="gripconditions"]')).toHaveCount(0);
  }
  const r = routes.find(x => Number.isFinite(x.data.gps?.lat));
  test.skip(!r, 'nessuna scheda con punto');
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('[data-weather]').first()).toHaveAttribute('data-weather-state', /.+/);
  await expect(page.locator('[data-rock-cond]')).toBeHidden();
});

test('pagina della via: ore passate con le misure delle stazioni vicine, vento compreso', async ({ context, page }) => {
  test.skip(!guide.stationNetwork, 'nessuna rete di stazioni');
  const r = routes.find(x => x.data.type === 'falesia' && Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null)
    || routes.find(x => Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null);
  test.skip(!r, 'nessuna scheda con punto e esposizione');
  // recenti.json finto: due stazioni a 1-3 km dal centro, nessuna pioggia nelle ultime 3 settimane
  // (il modello finto ne dà 30 mm tre giorni fa) e correzione automatica ×1,9
  const n = 21 * 24;
  const last = at('10:00').getTime() - 3600_000;
  const from = new Date(last - (n - 1) * 3600_000).toISOString().slice(0, 13);
  const series = () => ({ po: Array(n).fill(0), to: Array(n).fill(8), uo: Array(n).fill(60) });
  const c = guide.mapCenter;
  const recent = {
    updated: at('07:00').toISOString(), from, hours: n, exclude: [],
    stations: [
      // la Vicina misura anche il vento: metà di quello del modello
      { name: 'Vicina', la: c.lat + 0.01, lo: c.lng, z: 500, ...series(), vo: Array(n).fill(5), go: Array(n).fill(12), wm: Array(n).fill(10) },
      { name: 'Altra', la: c.lat, lo: c.lng + 0.03, z: 300, ...series() },
    ],
    factor: { value: 1.9, base: 1.6, est: 1.9, obs: 40, mod: 20, rainy: 20, updated: at('07:00').toISOString(), note: null, history: [] },
  };
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\/recenti\.json/, rt => rt.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(recent),
  }));
  await page.clock.install({ time: at('10:00') });
  await page.goto(`via/${r.id}/`);
  const box = page.locator('[data-rock-cond]');
  await expect(box).toHaveAttribute('data-rock-state', 'ok');
  await expect(box.locator('[data-rock-measured]')).toHaveText('Ore passate con le misure di 2 stazioni vicine (dati: MeteoHub – Agenzia ItaliaMeteo, CC BY).');
  await expect(box.locator('[data-rock-measured] a')).toHaveAttribute('href', 'https://meteohub.agenziaitaliameteo.it');
  await expect(box.locator('[data-rock-wind]')).toHaveText('Vento delle ore passate corretto con la stazione che lo misura.');
  // le stazioni non hanno visto la pioggia del modello: niente avviso delle colate
  await expect(box.locator('[data-rock-seep]')).toBeHidden();
  if (guide.rainAuto) await expect(box.locator('[data-rock-factor]')).toHaveText('Pioggia prevista corretta ×1,9 in base alle stazioni.');
  else await expect(box.locator('[data-rock-factor]')).toHaveCount(0);
});

test('documento del metodo nel perché di «Dove vado oggi?»; senza rete un avviso nella finestra', async ({ context, page }) => {
  test.skip(guide.sections?.whereToday === false, 'senza «Dove vado oggi?»');
  await page.clock.install({ time: new Date(at('10:00').getTime() + 86400000) });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  if (!hasDoc) {
    await expect(page.locator('[data-doc-link]')).toHaveCount(0);
    return;
  }
  await box.locator('.where-pick').first().click();
  const sheet = page.locator('#where-sheet');
  await expect(sheet.locator('[data-where-sheet-rock]')).toBeVisible();
  // Sta in «Come è calcolato», sotto la spiegazione: si vede quando lo si apre
  const how = sheet.locator('[data-where-sheet-how]');
  const link = how.locator('[data-where-sheet-doc]');
  await expect(link).toBeHidden();
  await how.locator('summary').click();
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', DOC_HREF);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toContainText('Il metodo spiegato per intero');
  await expect(link).toContainText(/PDF · \d+ pagine · \d+,\d MB/);
  // Senza rete, con il documento mai aperto: un avviso dentro la finestra (non sotto di lei)
  // e nessuna pagina nuova
  // Prima la copia offline finisce di installarsi: senza rete a metà non riproverebbe più
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const pages = context.pages().length;
  await context.setOffline(true);
  await link.click();
  const toast = sheet.locator('#toast-box');
  await expect(toast).toContainText('Senza rete il documento non si apre');
  await expect(toast).not.toHaveClass(/opacity-0/);
  expect(context.pages().length).toBe(pages);
  // Chiusa la finestra, l'avviso torna nella pagina
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.locator('body > #toast-box')).toHaveCount(1);
  await expect(page.locator('#toast-box')).toHaveClass(/opacity-0/);
  // Già aperto una volta (il service worker ne tiene una copia): senza rete si apre lo stesso
  await page.evaluate(() => navigator.serviceWorker.ready);
  const href = await link.evaluate(a => a.href);
  await page.evaluate(async ([name, u]) => (await caches.open(name)).put(u, new Response('PDF salvato', { headers: { 'Content-Type': 'text/plain' } })), [`${storageId}-pdf-v1`, href]);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await box.locator('.where-pick').first().click();
  await how.locator('summary').click();
  const [doc] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await expect(doc.locator('body')).toHaveText('PDF salvato');
  await expect(page.locator('#toast-box')).toHaveClass(/opacity-0/);
  await doc.close();
  await context.setOffline(false);
});

test('documento del metodo sotto le condizioni della roccia e in «Come si usa»', async ({ page }) => {
  const r = rockRoute();
  if (r) {
    await page.clock.install({ time: at('10:00') });
    await page.goto(`via/${r.id}/`);
    const box = page.locator('[data-rock-cond]');
    await expect(box).toHaveAttribute('data-rock-state', 'ok');
    if (hasDoc) {
      const link = box.locator('[data-rock-doc]');
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', DOC_HREF);
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveText(/^Il metodo per intero \(PDF, \d+,\d MB\)/);
    } else await expect(page.locator('[data-doc-link]')).toHaveCount(0);
  }
  await page.goto('aiuto/#roccia');
  const help = page.locator('details#roccia');
  await expect(help).toHaveAttribute('open', '');
  if (hasDoc) {
    const card = help.locator('[data-doc-link]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('href', DOC_HREF);
    await expect(card).toHaveAttribute('target', '_blank');
    await expect(card).toContainText(/PDF · \d+ pagine · \d+,\d MB/);
  } else await expect(page.locator('[data-doc-link]')).toHaveCount(0);
});
