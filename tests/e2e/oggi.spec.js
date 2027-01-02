// Test delle novità v. 2.3: «Oggi» nella Home, sole e meteo, elenco ordinabile con etichette
// dei filtri, «In parete», riquadro delle novità.
import { test, expect, devices } from '@playwright/test';
import { routes, routeWithPitches, guide, news } from './content.js';
import { exposureAzimuth } from '../../src/lib/sun.js';
import { readdirSync, statSync } from 'node:fs';
import { storageId } from '../../site-config.mjs';
import { fileURLToPath } from 'node:url';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

const isoDay = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(Date.now() + offset * 86400000));
const FORECAST = {
  daily: {
    time: [isoDay(0), isoDay(1), isoDay(2)],
    weather_code: [0, 63, 95],
    temperature_2m_max: [18, 14, 12],
    temperature_2m_min: [6, 7, 5],
    precipitation_probability_max: [5, 70, 90],
    wind_speed_10m_max: [10, 15, 30],
    wind_gusts_10m_max: [10, 32, 55],
    wind_direction_10m_dominant: [0, 150, 270],
  },
  // Ore: oggi asciutto, domani pioggia fino alle 11, dopodomani pioggia dalle 15
  hourly: (() => {
    const time = [], precipitation = [], precipitation_probability = [], weather_code = [];
    [0, 1, 2].forEach(d => {
      for (let h = 0; h < 24; h++) {
        time.push(`${isoDay(d)}T${String(h).padStart(2, '0')}:00`);
        const wet = (d === 1 && h < 11) || (d === 2 && h >= 15);
        precipitation.push(wet ? 1.2 : 0);
        precipitation_probability.push(wet ? 80 : 5);
        weather_code.push(wet ? 63 : 1);
      }
    });
    return { time, precipitation, precipitation_probability, weather_code };
  })(),
};
let forecastCalls = 0; // solo il meteo dei giorni (non quello ora per ora della roccia)

test.beforeEach(async ({ context, page }) => {
  forecastCalls = 0;
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at/, r => r.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  await context.route(/api\.open-meteo\.com/, r => { if (!/hourly=temperature_2m/.test(r.request().url())) forecastCalls++; return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FORECAST) }); });
  page.on('pageerror', e => { throw e; });
});

test('home: «Oggi» con meteo di 3 giorni, consiglio e novità', async ({ page }) => {
  await page.goto('./');
  const today = page.locator('[data-today]');
  await expect(today).toContainText(`Meteo ai ${guide.shortTitle}`);
  await expect(today.locator('.weather-day')).toHaveCount(3);
  await expect(today.locator('.weather-day').first()).toContainText('Oggi');
  await expect(today.locator('.weather-day').nth(1)).toContainText('Domani');
  // vento previsto: velocità, da dove, raffiche solo se più forti del vento
  await expect(today.locator('[data-weather-wind]')).toHaveText(['vento 10 km/h N', 'vento 15 km/h SE', 'vento 30 km/h O']);
  await expect(today.locator('[data-weather-gust]')).toHaveText(['raffiche 32', 'raffiche 55']);
  await expect(today.locator('[data-weather-advice]')).toContainText('Buone condizioni');
  await expect(today).toContainText('Previsioni Open-Meteo');
  // La novità: una riga che si chiude e non torna
  const news = page.locator('[data-home-news]');
  await expect(news.locator('a[href$="novita/"]')).toBeVisible();
  await news.locator('[data-home-news-close]').click();
  await expect(news).toBeHidden();
  // Seconda apertura: la previsione arriva dal telefono, senza chiederla di nuovo
  await page.reload();
  await expect(today.locator('.weather-day')).toHaveCount(3);
  expect(forecastCalls).toBe(1);
});

test('meteo: mattina e pomeriggio, e la pioggia ora per ora toccando il giorno', async ({ page }) => {
  await page.goto('./');
  const box = page.locator('[data-today] [data-weather]');
  const days = box.locator('.weather-day');
  await expect(days).toHaveCount(3);
  await expect(days.nth(1).locator('.wx-half')).toHaveCount(2);
  await expect(days.nth(1).locator('.wx-half').first()).toContainText('mattina');
  await expect(days.nth(1).locator('.wx-half').first()).toContainText('80%');
  await expect(days.nth(1).locator('.wx-half').nth(1)).toContainText('pomeriggio');
  await expect(box.locator('[data-weather-hours]')).toHaveCount(0);
  await days.nth(1).click();
  const hours = box.locator('[data-weather-hours]');
  await expect(hours).toContainText('Domani, ora per ora');
  await expect(hours.locator('.wx-bar')).toHaveCount(12);
  await expect(hours).toContainText('Pioggia fino alle 11 circa, poi asciutto.');
  await expect(days.nth(1)).toHaveAttribute('aria-expanded', 'true');
  // un giorno solo evidenziato: quello aperto, non più oggi
  await expect(days.nth(1)).toHaveClass(/bg-orange-50/);
  await expect(days.nth(0)).not.toHaveClass(/bg-orange-50/);
  await days.nth(2).click();
  await expect(hours).toContainText('Asciutto fino alle 15 circa, poi pioggia.');
  await days.nth(2).click();
  await expect(box.locator('[data-weather-hours]')).toHaveCount(0);
  await expect(days.nth(0)).toHaveClass(/bg-orange-50/);
});

test('meteo: una previsione salvata da una versione vecchia (senza ore) si riscarica', async ({ page }) => {
  const c = guide.mapCenter;
  const key = `${storageId}_meteo_${c.lat.toFixed(2)}_${c.lng.toFixed(2)}`;
  // previsione di 5 minuti fa, ma senza le ore: come quelle salvate prima della v. 2.17
  await page.addInitScript(([k, d]) => localStorage.setItem(k, JSON.stringify({ at: Date.now() - 300000, days: [{ date: d, code: 0, tmax: 1, tmin: 0, rain: 0 }] })), [key, isoDay(0)]);
  await page.goto('./');
  const days = page.locator('[data-today] [data-weather] .weather-day');
  await expect(days).toHaveCount(3);
  await expect(days.nth(1).locator('.wx-half')).toHaveCount(2);
});

test('scheda: sole sulla parete (oggi, estate, inverno) e meteo all\'attacco', async ({ page }) => {
  const r = routes.find(x => Number.isFinite(x.data.gps?.lat) && exposureAzimuth(x.data.exposure) !== null);
  test.skip(!r, 'nessuna scheda con punto e esposizione');
  await page.goto(`via/${r.id}/`);
  const sun = page.locator('[data-sun]');
  await expect(sun).toBeVisible();
  await expect(sun.locator('[data-sun-text]')).toHaveText(/^Oggi: (al sole|in ombra)/);
  await expect(sun.locator('[data-sun-ticks]')).toContainText('alba');
  await sun.locator('[data-sun-day-btn="inverno"]').click();
  await expect(sun.locator('[data-sun-day-btn="inverno"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sun.locator('[data-sun-text]')).toHaveText(/^In inverno \(21 dicembre\):/);
  await expect(page.locator('[data-sun-fact]').first()).toBeVisible();
  await expect(page.locator('#sole-meteo .weather-day')).toHaveCount(3);
  await expect(page.locator('#sole-meteo')).toContainText('vento');
});

test('elenco: ordina per nome, etichette dei filtri, suggerimento e stato ricordato', async ({ page }) => {
  await page.goto('vie/');
  const visible = page.locator('[data-route-card]:visible');
  await page.click('#filters-open');
  await page.selectOption('#routes-sort', 'nome');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/ordina=nome/);
  const names = routes.map(x => x.data.name).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'it'));
  await expect(visible.first().locator('h2')).toHaveText(names[0]);

  // Filtro Multipitch: compare come etichetta, che lo toglie
  await page.locator('[data-filter="multipitch"]').click();
  const chip = page.locator('#active-filters .filter-chip', { hasText: 'Multipitch' });
  await expect(chip).toBeVisible();
  await expect(visible).toHaveCount(routes.filter(x => x.data.type === 'multipitch').length);

  // Ricordato: si apre una scheda, si torna all'elenco senza parametri
  await page.goto('vie/');
  await expect(page).toHaveURL(/ordina=nome/);
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(visible).toHaveCount(routes.length);

  // Nessun risultato: la guida suggerisce quale filtro togliere
  await page.fill('#routes-search', 'zzzqqq');
  await expect(page.locator('#routes-empty')).toBeVisible();
  await expect(page.locator('#routes-suggest')).toBeVisible();
  await page.locator('#routes-suggest').click();
  await expect(visible).toHaveCount(routes.length);
});

test('elenco: «Più vicine a me» con la posizione del telefono', async ({ page, context }) => {
  const withGps = routes.filter(x => Number.isFinite(x.data.gps?.lat));
  test.skip(withGps.length < 2, 'servono almeno due schede con il punto');
  await context.grantPermissions(['geolocation']);
  const near = withGps[withGps.length - 1].data.gps;
  await context.setGeolocation({ latitude: near.lat, longitude: near.lng });
  await page.goto('vie/');
  await page.click('#filters-open');
  await page.selectOption('#routes-sort', 'vicino');
  await page.keyboard.press('Escape');
  const first = page.locator('[data-route-card]:visible').first();
  await expect(first.locator('[data-card-distance]')).toBeVisible();
  await expect(first.locator('[data-card-distance]')).toHaveText(/📍 \d/);
});

test('In parete: un tiro alla volta, spunta e passa al tiro dopo', async ({ page }) => {
  test.skip(!routeWithPitches, 'nessuna via con più tiri');
  const n = routeWithPitches.data.pitches.length;
  await page.goto(`via/${routeWithPitches.id}/`);
  await page.locator('[data-wall-open]').click();
  const dialog = page.locator('#wall-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-wall-count]')).toHaveText(`Tiro 1 di ${n}`);
  await expect(dialog.locator('[data-wall-num]')).toHaveText(routeWithPitches.data.pitches[0].num);
  await expect(dialog.locator('[data-wall-prev]')).toBeDisabled();
  await dialog.locator('[data-wall-done]').click();
  await expect(dialog.locator('[data-wall-count]')).toHaveText(`Tiro 2 di ${n}`);
  await expect(page.locator('[data-pitch-toggle="0"]')).toHaveAttribute('aria-pressed', 'true');
  await dialog.locator('[data-wall-prev]').click();
  await expect(dialog.locator('[data-wall-done]')).toHaveText('✓ Tiro salito');
  await dialog.locator('[data-wall-close]').click();
  await expect(dialog).toBeHidden();
  // Riaprendo si riparte dal primo tiro non salito
  await page.locator('[data-wall-open]').click();
  await expect(dialog.locator('[data-wall-count]')).toHaveText(`Tiro 2 di ${n}`);
});

test('novità: riquadro una volta sola per chi aveva già la guida, pagina Novità', async ({ page }) => {
  // Prima visita: nessun riquadro
  await page.goto('./');
  await page.waitForTimeout(1500);
  await expect(page.locator('#news-dialog')).toBeHidden();
  // Chi aveva una versione precedente lo vede alla prima apertura dopo l'aggiornamento
  await page.evaluate(k => localStorage.setItem(k, 'v. 0.9'), `${storageId}_news_seen`);
  await page.reload();
  const dialog = page.locator('#news-dialog');
  await expect(dialog).toBeVisible({ timeout: 5000 });
  await expect(dialog).toContainText('La guida è stata aggiornata');
  await dialog.locator('[data-news-ok]').click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.waitForTimeout(1500);
  await expect(dialog).toBeHidden();

  await page.goto('novita/');
  await expect(page.locator('h1')).toHaveText('Novità');
  await expect(page.locator('[data-news-entry]').first()).toContainText(news[0].title);
  // Senza servizio delle segnalazioni la voce del modulo non compare
  if (!guide.reportsUrl) await expect(page.locator('[data-news-entry]').first()).not.toContainText('Segnala un problema');
});

test('benvenuto: alla prima apertura dice che cosa contiene la guida, una volta sola', async ({ page }) => {
  await page.goto('./');
  await page.evaluate(k => localStorage.removeItem(k), `${storageId}_intro_seen`);
  await page.reload();
  const dialog = page.locator('#intro-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Che cosa trovi nella guida');
  const falesie = routes.filter(r => r.data.type === 'falesia').length;
  if (falesie) await expect(dialog).toContainText(falesie === 1 ? '1 falesia' : `${falesie} falesie`);
  await dialog.locator('[data-intro-ok]').click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await page.waitForTimeout(500);
  await expect(dialog).toBeHidden();
  // «Come si legge» porta a «Come si usa» e vale come letto
  await page.evaluate(k => localStorage.removeItem(k), `${storageId}_intro_seen`);
  await page.reload();
  await dialog.getByRole('link', { name: 'Come si legge' }).click();
  await expect(page).toHaveURL(/aiuto\/$/);
  await page.goto('./');
  await page.waitForTimeout(500);
  await expect(dialog).toBeHidden();
});

test('come si usa: settori, esempi dalle schede e domande', async ({ page }) => {
  await page.goto('aiuto/');
  await expect(page.locator('#contenuti .start-areas a').first()).toHaveAttribute('href', /vie\/\?settore=/);
  if (routes.some(r => r.data.type === 'multipitch')) await expect(page.locator('#via-lunga .start-link')).toHaveAttribute('href', /via\//);
  if (routes.some(r => r.data.type === 'falesia')) await expect(page.locator('#una-falesia .start-link')).toHaveAttribute('href', /via\//);
  // Una domanda si apre e rimanda alla funzione, che si apre
  await page.locator('#domande summary', { hasText: 'Come trovo una via' }).click();
  await page.locator('#domande a[href="#cercare"]').click();
  await expect(page.locator('details#cercare')).toHaveAttribute('open', '');
});

test('segnalazione: foto grandi (max 2048 px, ~1 MB) e permesso di usarle nella guida', async ({ page, context }) => {
  test.skip(!guide.reportsUrl, 'servizio delle segnalazioni non configurato');
  let sent = null;
  await context.route(guide.reportsUrl.replace(/\/?$/, '*'), r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    sent = JSON.parse(r.request().postData());
    return r.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
  });
  await page.goto(`via/${routeWithPitches.id}/`);
  await page.locator('[data-report-open]').click();
  const dialog = page.locator('#report-dialog');
  const consent = dialog.locator('[data-report-consent]');
  await expect(consent).toBeHidden();   // senza foto non si chiede
  // la foto più pesante del repository: deve essere rimpicciolita e ricompressa
  const dir = new URL('../../src/assets/foto/', import.meta.url);
  const name = readdirSync(dir).filter(f => f.endsWith('.jpg')).sort((a, b) => statSync(new URL(b, dir)).size - statSync(new URL(a, dir)).size)[0];
  const photo = new URL(name, dir);
  await dialog.locator('[data-report-photos]').setInputFiles(fileURLToPath(photo));
  await expect(dialog.locator('[data-report-thumbs] img')).toHaveCount(1);
  await expect(consent).toBeVisible();
  await expect(consent.locator('input')).not.toBeChecked();   // il permesso va dato apposta
  await consent.locator('input').check();
  await dialog.locator('textarea[name="text"]').fill('Prova di segnalazione con foto');
  await dialog.locator('[data-report-submit]').click();
  await expect(dialog.locator('[data-report-done]')).toBeVisible();
  expect(sent.photoOk).toBe(true);
  expect(sent.photos).toHaveLength(1);
  expect(sent.photos[0].startsWith('/9j/')).toBe(true);
  expect(sent.photos[0].length).toBeLessThanOrEqual(1_350_000);
  const side = await page.evaluate(b64 => new Promise(res => { const i = new Image(); i.onload = () => res(Math.max(i.naturalWidth, i.naturalHeight)); i.src = `data:image/jpeg;base64,${b64}`; }), sent.photos[0]);
  expect(side).toBeLessThanOrEqual(2048);
  expect(side).toBeGreaterThan(1280);
});

test('segnalazione: anche le foto HEIC di iPhone', async ({ page, context }) => {
  test.skip(!guide.reportsUrl, 'servizio delle segnalazioni non configurato');
  let sent = null;
  await context.route(guide.reportsUrl.replace(/\/?$/, '*'), r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    sent = JSON.parse(r.request().postData());
    return r.fulfill({ status: 201, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' });
  });
  await page.goto(`via/${routeWithPitches.id}/`);
  await page.locator('[data-report-open]').click();
  const dialog = page.locator('#report-dialog');
  await expect(dialog.locator('[data-report-photos]')).toHaveAttribute('accept', /\.heic/);
  await dialog.locator('[data-report-photos]').setInputFiles(fileURLToPath(new URL('./fixtures/parete-iphone.heic', import.meta.url)));
  await expect(dialog.locator('[data-report-thumbs] img')).toHaveCount(1, { timeout: 30_000 });
  await dialog.locator('textarea[name="text"]').fill('Prova di segnalazione con foto HEIC');
  await dialog.locator('[data-report-submit]').click();
  await expect(dialog.locator('[data-report-done]')).toBeVisible();
  expect(sent.photos).toHaveLength(1);
  expect(sent.photos[0].startsWith('/9j/')).toBe(true);
});
