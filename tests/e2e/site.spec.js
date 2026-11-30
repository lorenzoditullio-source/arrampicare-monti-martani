// Test del sito pubblico (smartphone): navigazione, filtri, schede, offline.
import { test, expect, devices } from '@playwright/test';
import { routes, points, chapters, sectors, countBy, routeWithPitches, apostropheCaption } from './content.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone });

test.beforeEach(async ({ context, page }) => {
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }));
  page.on('pageerror', e => { throw e; });
});

test('home: grafica, font, mappa con tutti i pin', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(28, 25, 23)');
  expect(await page.$eval('body', e => getComputedStyle(e).fontFamily)).toContain('Inter');
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(points.length);
  await expect(page.locator('#map-calibration')).toBeHidden();
});

test('popup della mappa porta all\'elenco del settore', async ({ page }) => {
  const idx = points.findIndex(p => p.data.kind === 'settore' && p.data.sector);
  test.skip(idx < 0, 'nessun pin di settore');
  const sector = points[idx].data.sector;
  await page.goto('./');
  await page.locator('.leaflet-marker-icon').nth(idx).dispatchEvent('click');
  await page.locator('.leaflet-popup a:has-text("Vedi schede")').click();
  await expect(page).toHaveURL(new RegExp(`vie/\\?settore=${sector}`));
  const visible = await page.locator('[data-route-card]:not([data-hidden])').count();
  expect(visible).toBeGreaterThan(0);
  expect(visible).toBeLessThanOrEqual(countBy(d => d.sector === sector));
});

test('elenco: filtri, ricerca e "Segna come salita"', async ({ page }) => {
  await page.goto('vie/');
  const visible = page.locator('[data-route-card]:not([data-hidden])');
  await expect(visible).toHaveCount(routes.length);
  const sec = sectors[sectors.length - 1].id;
  await page.selectOption('#sector-select', sec);
  await expect(visible).toHaveCount(countBy(d => d.sector === sec));
  await expect(page).toHaveURL(new RegExp(`settore=${sec}`));
  await page.selectOption('#sector-select', 'all');
  await page.fill('#routes-search', '"<b>xyz');
  await expect(page.locator('#routes-empty')).toBeVisible();
  await page.click('#routes-reset');
  await page.click('[data-filter="falesia"]');
  await expect(visible).toHaveCount(countBy(d => d.type === 'falesia'));
  await page.click('[data-filter="all"]');
  await page.locator('[data-route-card]').first().locator('[data-toggle-completed]').click();
  await expect(page.locator('#only-completed')).toContainText('(1)');
  await expect(page).toHaveURL(/\/vie\/$/);
});

test('scheda: tiri, schizzo, lightbox, navigazione', async ({ page }) => {
  const r = routeWithPitches;
  await page.goto('vie/');
  await page.locator(`[data-route-card][data-route-id="${r.id}"] h2 a`).click();
  await expect(page).toHaveURL(new RegExp(`via/${r.id}/$`));
  await expect(page).toHaveTitle(`${r.data.name} (${r.data.gradeMax}) — Monti Martani`);
  await expect(page.locator('details[data-pitch="0"]')).toHaveAttribute('open', '');
  await page.locator('details[data-pitch="1"] summary').click();
  await page.click('[data-pitch-toggle="1"]');
  await expect(page.locator('[data-pitch-toggle="1"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.$eval('details[data-pitch="1"]', d => d.open)).toBe(true);
  await page.reload();
  await expect(page.locator('[data-pitch-toggle="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.goBack();
  await expect(page.locator('#routes-search')).toBeVisible();

  test.skip(!apostropheCaption, 'nessuna didascalia con apostrofo');
  await page.goto(`via/${apostropheCaption.route.id}/`);
  await page.locator(`[data-caption="${apostropheCaption.caption.replace(/"/g, '\\"')}"]`).first().click();
  await expect(page.locator('#photo-lightbox')).toBeVisible();
  await expect(page.locator('#lightbox-caption')).toHaveText(apostropheCaption.caption);
  expect(await page.$eval('#lightbox-img', i => i.src)).toMatch(/\.webp$/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#photo-lightbox')).toBeHidden();
  await expect(page.locator('text=Naviga ↗')).toBeVisible();
});

test('vecchi link, introduzione e pagina 404', async ({ page }) => {
  const last = routes[routes.length - 1];
  await page.goto(`./#/via/${last.id}`);
  await expect(page).toHaveURL(new RegExp(`via/${last.id}/$`));
  const ch = chapters[chapters.length - 1];
  await page.goto(`introduzione/#${ch.id}`);
  await expect(page.locator(`[id="${ch.id}"] h2`)).toHaveText(ch.data.title);
  await expect(page.locator('#bibliografia em')).toBeVisible();
  page.removeAllListeners('pageerror');
  const res = await page.goto('via/non-esiste/');
  expect(res.status()).toBe(404);
  await expect(page.locator('h1')).toContainText('non esiste');
});

test('offline: pagine mai visitate e foto scaricate', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.locator('#offline-label')).toHaveText('Pronta offline');
  await page.click('#offline-photos-btn');
  await expect(page.locator('#offline-photos-label')).toHaveText(/^✓/, { timeout: 90_000 });

  await context.setOffline(true);
  const r = routes[routes.length - 1];
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('h1')).toHaveText(r.data.name);
  await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(28, 25, 23)');
  const imagesOk = await page.$$eval('img[loading=lazy]', imgs => imgs.slice(0, 2).every(i => i.complete && i.naturalWidth > 0));
  expect(imagesOk).toBe(true);
  // La simulazione offline di Playwright non genera l'evento "offline" per le pagine già
  // caricate: lo inviamo noi per verificare che il badge reagisca.
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.locator('#offline-label')).toHaveText('Offline');
  const sec = sectors[0].id;
  await page.goto(`vie/?settore=${sec}`);
  await expect(page.locator('[data-route-card]:not([data-hidden])')).toHaveCount(countBy(d => d.sector === sec));
  await context.setOffline(false);
});
