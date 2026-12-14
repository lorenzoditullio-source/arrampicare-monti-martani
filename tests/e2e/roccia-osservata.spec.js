// «Com'era la roccia?» sul telefono: dalla pagina della via e dalla finestra del perché in
// Home, con giorno e ora scelti (anche giorni passati), il calcolo della guida per quell'ora
// e l'invio al servizio delle segnalazioni (finto: nessuna segnalazione vera parte).
import { test, expect, devices } from '@playwright/test';
import { routes, guide } from './content.js';
import { DAY, at, shift, mockRockWeather } from './rock-mock.js';
import { exposureAzimuth } from '../../src/lib/sun.js';
import { storageId } from '../../site-config.mjs';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

const reportsOn = !!guide.reportsUrl && guide.sections?.report !== false;
const crag = routes.find(x => x.data.type === 'falesia' && Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null)
  || routes.find(x => Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null);

let sent;
test.beforeEach(async ({ context, page }) => {
  await mockRockWeather(context, page);
  sent = [];
  if (reportsOn) {
    await context.route(guide.reportsUrl.replace(/\/?$/, '*'), r => {
      if (r.request().method() === 'POST') sent.push(r.request().postDataJSON());
      return r.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
    });
  }
});

test('pagina della via: com\'era la roccia, anche per un giorno passato', async ({ page }) => {
  test.skip(!reportsOn, 'servizio delle segnalazioni non configurato');
  test.skip(!crag, 'nessuna scheda con punto e esposizione');
  await page.clock.install({ time: at('10:00') });
  await page.goto(`via/${crag.id}/`);
  const ask = page.locator('#sole-meteo [data-rock-ask]');
  await expect(ask).toBeVisible();
  await expect(ask.locator('[data-obs-state]')).toHaveCount(4);
  await ask.getByRole('button', { name: 'Umida' }).click();

  const dialog = page.locator('#rock-obs-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-obs-name]')).toHaveText(crag.data.name);
  await expect(dialog.locator('input[name="state"][value="umida"]')).toBeChecked();
  await expect(dialog.locator('[data-obs-day]')).toHaveValue(DAY);
  await expect(dialog.locator('[data-obs-day]')).toHaveAttribute('min', shift(-14));
  await expect(dialog.locator('[data-obs-day]')).toHaveAttribute('max', DAY);
  await expect(dialog.locator('[data-obs-time]')).toHaveValue('10:00');
  await expect(dialog.locator('[data-obs-calc]')).toContainText('La guida calcolava, per quell\'ora:');

  // Nel futuro no
  await dialog.locator('[data-obs-time]').fill('18:30');
  await dialog.getByRole('button', { name: 'Invia' }).click();
  await expect(dialog.locator('[data-obs-error]')).toHaveText('Il giorno e l\'ora non possono essere nel futuro.');
  expect(sent).toHaveLength(0);

  // Il giorno della pioggia, alle 9: il calcolo la dà bagnata
  await dialog.locator('[data-obs-day]').fill(shift(-2));
  await dialog.locator('[data-obs-time]').fill('09:00');
  await expect(dialog.locator('[data-obs-calc]')).toContainText('bagnata');
  await dialog.locator('textarea[name="note"]').fill('asciutta solo in alto');
  await dialog.getByRole('button', { name: 'Invia' }).click();
  await expect(dialog.locator('[data-obs-done-title]')).toHaveText('Grazie! La risposta è arrivata.');
  expect(sent).toHaveLength(1);
  const p = sent[0];
  expect(p).toMatchObject({ v: 1, kind: 'roccia', route: crag.id, routeName: crag.data.name, type: 'condizioni', name: '', photos: [] });
  expect(p.obs).toMatchObject({ day: shift(-2), time: '09:00', state: 'umida', note: 'asciutta solo in alto' });
  expect(p.obs.pred).toMatchObject({ kind: 'wet', verdict: 'no' });
  expect(p.obs.pred.rain24).toBeGreaterThan(0);
  // il testo serve anche al servizio di prima, che ne fa una segnalazione «Condizioni»
  expect(p.text).toMatch(/^Roccia umida a .+ il 10\/12\/2026 alle 09:00\. La guida calcolava: bagnata\. Nota: asciutta solo in alto$/);

  await dialog.getByRole('button', { name: 'Chiudi' }).last().click();
  await expect(dialog).toBeHidden();
  await expect(ask.locator('[data-rock-ask-last]')).toHaveText('✓ Hai risposto: umida, il 10/12 alle 09:00. Puoi rispondere ancora.');
  // ricaricando la pagina la risposta data resta
  await page.reload();
  await expect(page.locator('#sole-meteo [data-rock-ask-last]')).toBeVisible();
});

test('senza rete la risposta resta sul telefono', async ({ context, page }) => {
  test.skip(!reportsOn, 'servizio delle segnalazioni non configurato');
  test.skip(!crag, 'nessuna scheda con punto e esposizione');
  await context.route(guide.reportsUrl.replace(/\/?$/, '*'), r => r.abort());
  await page.clock.install({ time: at('15:00') });
  await page.goto(`via/${crag.id}/`);
  await page.locator('#sole-meteo [data-rock-ask]').getByRole('button', { name: 'Colate' }).click();
  const dialog = page.locator('#rock-obs-dialog');
  await dialog.getByRole('button', { name: 'Invia' }).click();
  await expect(dialog.locator('[data-obs-done-title]')).toHaveText('Salvata sul telefono');
  const queue = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), `${storageId}_report_queue`);
  expect(queue).toHaveLength(1);
  expect(queue[0].payload).toMatchObject({ kind: 'roccia', obs: { state: 'colate', day: DAY } });
});

test('home: com\'era la roccia dalla finestra del perché', async ({ page }) => {
  test.skip(!reportsOn, 'servizio delle segnalazioni non configurato');
  test.skip(guide.sections?.whereToday === false, 'senza «Dove vado oggi?»');
  await page.clock.install({ time: at('12:00') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  const first = box.locator('.where-pick').first();
  await first.click();
  const sheet = page.locator('#where-sheet');
  const ask = sheet.locator('[data-rock-ask]');
  await expect(ask).toBeVisible();
  const name = await sheet.locator('[data-where-sheet-title]').textContent();
  await ask.getByRole('button', { name: 'Asciutta' }).click();
  const dialog = page.locator('#rock-obs-dialog');
  await expect(dialog.locator('[data-obs-name]')).toHaveText(name);
  await expect(dialog.locator('[data-obs-where-wrap]')).toBeHidden();
  await expect(dialog.locator('[data-obs-calc]')).toContainText('La guida calcolava');
  await dialog.getByRole('button', { name: 'Invia' }).click();
  await expect(dialog.locator('[data-obs-done-title]')).toHaveText('Grazie! La risposta è arrivata.');
  expect(sent[0]).toMatchObject({ kind: 'roccia', routeName: name, obs: { state: 'asciutta', day: DAY, time: '12:00' } });
  expect(routes.some(r => r.id === sent[0].route)).toBe(true);
  await dialog.getByRole('button', { name: 'Chiudi' }).last().click();
  await expect(ask.locator('[data-rock-ask-last]')).toContainText('Hai risposto: asciutta');
});

test('senza servizio delle segnalazioni niente domanda', async ({ page }) => {
  test.skip(reportsOn, 'servizio delle segnalazioni configurato');
  test.skip(!crag, 'nessuna scheda con punto e esposizione');
  await page.goto(`via/${crag.id}/`);
  await expect(page.locator('[data-rock-ask]')).toHaveCount(0);
  await expect(page.locator('#rock-obs-dialog')).toHaveCount(0);
});
