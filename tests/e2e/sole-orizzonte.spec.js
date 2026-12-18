// Sole sulla parete con le montagne intorno (orizzonte calcolato nell'editor dalle quote
// TINITALY): nella scheda di una via lunga le due barre «Uscita» e «Attacco».
import { test, expect, devices } from '@playwright/test';
import { routes } from './content.js';
import { exposureAzimuth, sunOnWall } from '../../src/lib/sun.js';
import { horizonOf } from '../../src/lib/horizon.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

const sunny = r => Number.isFinite(r.data.gps?.lat) && exposureAzimuth(r.data.exposure) !== null;
// una via lunga in cui il 21 dicembre il sole all'attacco e in uscita è davvero diverso (in altre
// vie con l'orizzonte le due ore coincidono e la scheda mostra giustamente una barra sola)
const winter = new Date(2026, 11, 21);
const twoBars = r => {
  const hz = horizonOf(r.data.horizon);
  if (!hz?.top) return false;
  const at = horizon => sunOnWall({ lat: r.data.gps.lat, lng: r.data.gps.lng, azimuth: exposureAzimuth(r.data.exposure), day: winter, horizon });
  const base = at(hz.base), top = at(hz.top);
  return JSON.stringify(base.intervals) !== JSON.stringify(top.intervals) && top.intervals[0]?.[0] < base.intervals[0]?.[0];
};
const withTop = routes.find(r => sunny(r) && twoBars(r));
const without = routes.find(r => sunny(r) && !r.data.horizon);

test.beforeEach(async ({ context, page }) => {
  await context.route(/open-meteo\.com|goatcounter|meteohub|opentopomap|arcgisonline/, r => r.abort());
  await page.clock.install({ time: new Date('2026-12-21T12:00:00+01:00') });
});

test('via lunga con l\'orizzonte: due barre, frase con attacco e uscita, credito TINITALY', async ({ page }) => {
  test.skip(!withTop, 'nessuna via con l\'orizzonte di attacco e uscita');
  await page.goto(`via/${withTop.id}/`);
  const box = page.locator('[data-sun]');
  await expect(box).toBeVisible();
  await box.locator('[data-sun-day-btn="inverno"]').click();
  // d'inverno il sole è basso: all'attacco arriva dopo che in uscita
  await expect(box.locator('[data-sun-top-row]')).toBeVisible();
  await expect(box.locator('[data-sun-top-row] .sun-row-label')).toHaveText('Uscita');
  await expect(box.locator('[data-sun-base-label]')).toHaveText('Attacco');
  await expect(box.locator('[data-sun-text]')).toHaveText(/^In inverno \(21 dicembre\): all'attacco .+; in uscita .+/);
  await expect(box.locator('[data-sun-bar-top] .sun-seg')).not.toHaveCount(0);
  const start = sel => box.locator(`${sel} .sun-seg`).first().evaluate(el => parseFloat(el.style.left));
  expect(await start('[data-sun-bar-top]')).toBeLessThan(await start('[data-sun-bar]'));
  await expect(box.locator('[data-sun-bar-top]')).toHaveAttribute('aria-label', /^Uscita\. /);
  const note = box.locator('[data-sun-note="orizzonte"]');
  await expect(note).toHaveText(/^Stima dall.esposizione \([^()]+\), dalla data e dalle montagne intorno\. Non vede gli alberi\. Quote: TINITALY, INGV \(CC BY 4\.0\)\.$/);
  await expect(note.locator('a')).toHaveAttribute('href', 'https://tinitaly.pi.ingv.it/');
  // la barra non esce dalla pagina
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('scheda senza orizzonte: una barra sola e la stima di sempre', async ({ page }) => {
  test.skip(!without, 'tutte le schede hanno l\'orizzonte');
  await page.goto(`via/${without.id}/`);
  const box = page.locator('[data-sun]');
  await expect(box).toBeVisible();
  await expect(box.locator('[data-sun-top-row]')).toHaveCount(0);
  await expect(box.locator('[data-sun-bar]')).toBeVisible();
  await expect(box.locator('[data-sun-note]')).toHaveText(/non tiene conto di alberi e montagne vicine\.$/);
  await expect(box.locator('[data-sun-text]')).not.toHaveText(/attacco/);
});
