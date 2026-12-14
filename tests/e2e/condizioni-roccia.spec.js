// Condizioni della roccia (metodo di Grip Conditions) sul telefono: in «Dove vado oggi?»
// (striscia delle ore, ore migliori, avviso delle colate, finestra del perché con la
// citazione) e nella pagina della via (oggi e i due giorni dopo). Il meteo ora per ora è
// finto: tanta pioggia tre giorni fa, poi sereno.
import { test, expect, devices } from '@playwright/test';
import { routes, guide } from './content.js';
import { storageId } from '../../site-config.mjs';
import { exposureAzimuth } from '../../src/lib/sun.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

const DAY = '2026-12-12';
const at = hhmm => new Date(`${DAY}T${hhmm}:00+01:00`);
const shift = n => new Date(Date.parse(`${DAY}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const midnight = d => Date.parse(`${d}T00:00:00+01:00`) / 1000;

// Meteo dei giorni (riquadro «Oggi» e «Dove vado oggi?»)
const FORECAST = {
  elevation: 600,
  daily: {
    time: [-2, -1, 0, 1, 2].map(shift),
    weather_code: [63, 1, 0, 0, 2],
    temperature_2m_max: [9, 11, 12, 12, 11],
    temperature_2m_min: [4, 2, 3, 3, 2],
    precipitation_probability_max: [90, 5, 0, 0, 10],
    wind_speed_10m_max: [15, 10, 8, 8, 12],
    precipitation_sum: [30, 0, 0, 0, 0],
  },
};

// Meteo ora per ora: tre settimane prima e quattro giorni; il 10 dicembre 30 mm in 10 ore
function hourly() {
  const start = midnight(shift(-21));
  const n = 25 * 24;
  const h = { time: [], temperature_2m: [], relative_humidity_2m: [], dew_point_2m: [], precipitation: [], precipitation_probability: [], snowfall: [], snow_depth: [], wind_speed_10m: [], wind_gusts_10m: [], wind_direction_10m: [], cloud_cover: [], shortwave_radiation: [], direct_normal_irradiance: [], diffuse_radiation: [], freezing_level_height: [] };
  for (let i = 0; i < n; i++) {
    const unix = start + i * 3600;
    const hour = i % 24;
    const rain = Math.floor(i / 24) === 19 && hour < 10 ? 3 : 0; // DAY - 2
    const day = hour >= 8 && hour <= 16 && !rain;
    const T = 6 + (hour >= 10 && hour <= 16 ? 6 : 0);
    h.time.push(unix);
    h.temperature_2m.push(T);
    h.relative_humidity_2m.push(rain ? 98 : 55);
    h.dew_point_2m.push(rain ? T - 0.3 : T - 8);
    h.precipitation.push(rain);
    h.precipitation_probability.push(rain ? 90 : 0);
    h.snowfall.push(0); h.snow_depth.push(0);
    h.wind_speed_10m.push(8); h.wind_gusts_10m.push(15); h.wind_direction_10m.push(0);
    h.cloud_cover.push(rain ? 100 : 0);
    h.shortwave_radiation.push(day ? 400 : 0);
    h.direct_normal_irradiance.push(day ? 600 : 0);
    h.diffuse_radiation.push(day ? 80 : 0);
    h.freezing_level_height.push(2500);
  }
  const days = Array.from({ length: 25 }, (_, d) => midnight(shift(d - 21)));
  return { latitude: 42.6, longitude: 12.6, elevation: 600, hourly: h, daily: { time: days, sunrise: days.map(t => t + 7.4 * 3600), sunset: days.map(t => t + 16.75 * 3600) } };
}
const HOURLY = hourly();

test.beforeEach(async ({ context, page }) => {
  // Niente statistiche, mappe o segnalazioni vere; il meteo è quello qui sopra
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|workers\.dev/, r => r.abort());
  await context.route(/api\.open-meteo\.com/, r => r.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(/hourly=/.test(r.request().url()) ? HOURLY : FORECAST),
  }));
  page.on('pageerror', e => { throw e; });
  // l'avviso delle novità risulta già visto (altrimenti si aprirebbe sopra)
  await page.addInitScript(k => {
    new MutationObserver(() => {
      const news = document.getElementById('news-dialog')?.dataset.news;
      if (news && localStorage.getItem(k) !== news) localStorage.setItem(k, news);
    }).observe(document, { childList: true, subtree: true });
  }, `${storageId}_news_seen`);
});

test('home: «Dove vado oggi?» con la striscia delle ore, le colate e il perché', async ({ page }) => {
  test.skip(guide.sections?.whereToday === false, 'senza «Dove vado oggi?»');
  await page.clock.install({ time: at('10:00') });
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
  await expect(first.locator('[data-where-rock]')).toContainText(/Ore migliori: \d+–\d+|Nessuna ora buona/);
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
  await expect(rock.locator('[data-where-sheet-credit]')).toContainText('Calcolo delle condizioni con il metodo di Grip Conditions');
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
  await expect(box.locator('[data-rock-best]')).toHaveText(/^(Meglio|Accettabile) (oggi|domani|lunedì), dalle \d+ alle \d+\.$|^Nei prossimi 3 giorni nessuna finestra buona/);
  expect(await box.locator('[data-rock-day]').nth(0).locator('.rock-h.past').count()).toBeGreaterThan(0);
  await expect(box.locator('[data-rock-day]').nth(1).locator('.rock-h.past')).toHaveCount(0);
  await expect(box.locator('[data-rock-seep]')).toBeVisible();
  await expect(box.locator('[data-rock-seep]')).toContainText('Negli ultimi 3 giorni');
  await expect(box.locator('[data-rock-stamp]')).toHaveText(/^meteo delle 10:0\d$/);
  await expect(box.locator('[data-rock-credit] a')).toHaveAttribute('href', 'https://www.gripconditions.com/progetto');
});

test('senza il meteo ora per ora: niente condizioni della roccia, il resto funziona', async ({ context, page }) => {
  await context.unroute(/api\.open-meteo\.com/);
  await context.route(/api\.open-meteo\.com/, r => (/hourly=/.test(r.request().url()) ? r.abort()
    : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FORECAST) })));
  await page.clock.install({ time: at('10:00') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  if (await box.count()) {
    await expect(box).toHaveAttribute('data-where-state', 'ok');
    await expect(box.locator('[data-where-rock]')).toHaveCount(0);
    await expect(box.locator('a[href*="gripconditions"]')).toHaveCount(0);
  }
  const r = routes.find(x => Number.isFinite(x.data.gps?.lat));
  test.skip(!r, 'nessuna scheda con punto');
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('[data-weather]').first()).toHaveAttribute('data-weather-state', /.+/);
  await expect(page.locator('[data-rock-cond]')).toBeHidden();
});
