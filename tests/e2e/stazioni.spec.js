// Pioggia misurata dalle stazioni meteo (MeteoHub): Home, pagina «Stazioni meteo», pagina della
// falesia, uso senza rete. MeteoHub è finto: risponde il test, con misure delle ultime ore.
import { test, expect, devices } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { routes, guide } from './content.js';
import { storageId } from '../../site-config.mjs';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

const on = !!guide.stationNetwork;
const ago = h => new Date(Date.now() - h * 3600_000).toISOString().slice(0, 19);
const c = guide.mapCenter;
const station = (name, dLat, dLng, prod) => ({ stat: { lat: c.lat + dLat, lon: c.lng + dLng, details: [{ var: 'B01019', val: name }] }, prod });
const rain = list => ({ var: 'B13011', trange: '1,0,60', val: list.map(([h, val]) => ({ ref: ago(h), val })) });
const temp = (k, h = 0.2) => ({ var: 'B12101', trange: '254,0,0', val: [{ ref: ago(h), val: k }] });
// vento ogni 10 minuti nelle ultime 2 ore: m/s e gradi
const every10 = val => Array.from({ length: 12 }, (_, i) => ({ ref: ago((i + 1) / 6), val }));
const wind = (ms, deg) => [{ var: 'B11002', trange: '254,0,0', val: every10(ms) }, { var: 'B11001', trange: '254,0,0', val: every10(deg) }];
// Vicina: 2,4 mm 30 ore fa e 0,8 mm 5 ore fa, vento 5 m/s da sud-est; Lontana: 6 mm 50 ore fa
const HUB = {
  data: [
    station('Vicina<b>', 0.02, 0.01, [rain([[30, 2.4], [5, 0.8], [0.3, 0]]), temp(283.15), ...wind(5, 135),
      { var: 'B11041', trange: '2,0,3600', val: [{ ref: ago(1), val: 12.5 }] }]),
    station('Lontana', -0.06, 0.05, [rain([[50, 6]]), temp(281.15)]),
  ],
};
let calls = 0;
// Radar della Protezione Civile finto: un'immagine trasparente, e l'elenco degli indirizzi chiesti
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
let radar = [];

test.beforeEach(async ({ context, page }) => {
  calls = 0;
  radar = [];
  await context.route(/radar-geowebcache\.protezionecivile\.it/, r => {
    radar.push(r.request().url());
    return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
  });
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|api\.open-meteo\.com|workers\.dev/, r => r.abort());
  await context.route(/meteohub\.agenziaitaliameteo\.it/, r => {
    calls++;
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(HUB) });
  });
  page.on('pageerror', e => { throw e; });
});

test('senza rete di stazioni nella guida non compare niente', async ({ page }) => {
  test.skip(on, 'questa guida ha le stazioni');
  await page.goto('./');
  await expect(page.locator('[data-stations-rain]')).toHaveCount(0);
  await page.goto('stazioni/');
  await expect(page.locator('main')).toContainText('non ha ancora stazioni meteo');
  expect(calls).toBe(0);
});

test('home: pioggia misurata, 24 ore e 3 giorni, link alla mappa; poi senza rete', async ({ page, context }) => {
  test.skip(!on, 'guida senza stazioni meteo');
  await page.goto('./');
  const box = page.locator('[data-stations-rain]');
  await expect(box).toBeVisible();
  await expect(box.locator('[data-st-headline]')).toHaveText(/^Ha piovuto (oggi|ieri) alle \d{1,2}:00$/);
  await expect(box.locator('[data-st-sub]')).toHaveText('Nelle ultime 24 ore fino a 0,8 mm (Vicina<b>).');
  // Il titolo sta anche sul bottone della mappa; il dettaglio si apre toccando la riga
  await expect(page.locator('[data-home-rain]')).toHaveText(/Ha piovuto (oggi|ieri) alle/);
  await expect(box).toContainText('MeteoHub – Agenzia ItaliaMeteo (CC BY)');
  await box.locator('summary').click();
  const rows = box.locator('[data-st-row]');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Vicina<b>'); // il nome è testo, non HTML
  // si apre sulle ultime 24 ore; gli ultimi 3 giorni a un tocco
  await expect(box.getByRole('button', { name: '24 ore', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows.first()).toContainText('0,8 mm');
  await expect(rows.nth(1)).toContainText('0 mm');
  await box.getByRole('button', { name: '3 giorni', exact: true }).click();
  await expect(rows.first()).toContainText('3,2 mm');
  await expect(rows.nth(1)).toContainText('6 mm');
  // vento delle ultime 24 ore: solo le stazioni che lo misurano, con la nota
  await expect(box.locator('[data-st-windnote]')).toBeHidden();
  await box.getByRole('button', { name: 'Vento 24 ore' }).click();
  await expect(box.getByRole('button', { name: 'Vento 24 ore' })).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Vicina<b>');
  await expect(rows.first()).toContainText('da sud-est');
  await expect(rows.first()).toContainText('18 km/h');
  await expect(rows.first()).toContainText('raffiche fino a 45 km/h');
  await expect(box.locator('[data-st-windnote]')).toHaveText(/Lo misura solo 1 stazione/);
  await box.getByRole('button', { name: '24 ore', exact: true }).click();
  await expect(rows).toHaveCount(2);
  await expect(box.locator('[data-st-windnote]')).toBeHidden();
  await expect(box).toContainText('MeteoHub – Agenzia ItaliaMeteo (CC BY)');
  expect(calls).toBe(1);
  // le misure restano sul telefono: ricaricando non si richiedono
  await page.reload();
  await expect(box.locator('[data-st-row]')).toHaveCount(2);
  expect(calls).toBe(1);
  // misure vecchie e niente rete: si mostra l'ultima lettura con la sua ora
  const key = `${storageId}_stazioni_live`;
  await page.evaluate(k => { const d = JSON.parse(localStorage.getItem(k)); d.at -= 3600_000; localStorage.setItem(k, JSON.stringify(d)); }, key);
  await context.unroute(/meteohub\.agenziaitaliameteo\.it/);
  await context.route(/meteohub\.agenziaitaliameteo\.it/, r => r.abort());
  await page.reload();
  await expect(box.locator('[data-st-stamp]')).toContainText('senza rete');
  await expect(box.locator('[data-st-row]')).toHaveCount(2);
  // dal bottone sulla mappa il dettaglio si apre da solo
  await page.locator('[data-home-rain]').click();
  await box.getByRole('link', { name: /Mappa delle stazioni/ }).click();
  await expect(page).toHaveURL(/stazioni\/$/);
});

test('pagina «Stazioni meteo»: bollini sulla mappa, scelta della stazione, aria', async ({ page }) => {
  test.skip(!on, 'guida senza stazioni meteo');
  await page.goto('stazioni/');
  const root = page.locator('[data-stations-page]');
  const pins = root.locator('.st-pin');
  await expect(pins).toHaveCount(2);
  await expect(pins.first()).toHaveText('3,2 mm');
  const panel = root.locator('[data-st-panel]');
  await expect(panel.locator('[data-st-name]')).toHaveText('Vicina<b>');
  await expect(panel.locator('[data-st-r24]')).toHaveText('0,8 mm');
  await expect(panel.locator('[data-st-t]')).toHaveText('10 °C');
  await expect(panel.locator('[data-st-last]')).toHaveText(/^(oggi|ieri) alle \d{1,2}:00$/);
  await pins.nth(1).click();
  await expect(panel.locator('[data-st-name]')).toHaveText('Lontana');
  await expect(panel.locator('[data-st-r72]')).toHaveText('6 mm');
  await expect(panel.locator('[data-st-u]')).toHaveText('non misurata');
  await root.getByRole('button', { name: "Temperatura dell'aria" }).click();
  await expect(pins.first()).toHaveText('10 °C');
  await expect(pins.first().locator('path')).toHaveCount(2); // termometro al posto della goccia
  await expect(page.locator('[data-st-status]')).toContainText('misure delle');
  await expect(root.locator('[data-st-credit]')).toContainText('MeteoHub');
});

test('pagina «Stazioni meteo»: radar della Protezione Civile, giorni indietro e pioggia caduta', async ({ page }) => {
  test.skip(!on, 'guida senza stazioni meteo');
  await page.goto('stazioni/');
  const root = page.locator('[data-stations-page]');
  await expect(root.locator('.st-pin')).toHaveCount(2);
  const toggle = root.locator('[data-radar-toggle]');
  const bar = page.locator('[data-radar-bar]');
  await expect(bar).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-radar-label]')).toHaveText(/^Radar delle \d\d:\d\d · adesso$/);
  await expect(bar).toContainText('Radar-DPC');
  // le stazioni non scelte diventano pallini
  await expect(root.locator('.st-pin-dot')).toHaveCount(1);
  await expect.poll(() => radar.some(u => /radar:sri\/sri\/EPSG:900913\/EPSG:900913:\d+\/\d+\/\d+\?format=image\/png&TIME=\d{4}-\d\d-\d\dT\d\d:\d[05]:00Z$/.test(u))).toBe(true);
  // ieri: il cursore va dalle 0 alle 24
  await bar.locator('[data-radar-day="1"]').click();
  await expect(bar.locator('[data-radar-day="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(bar.locator('.rb-ends')).toHaveText('0:0024:00');
  await bar.locator('[data-radar-range]').fill('18');
  await expect(bar.locator('[data-radar-label]')).toHaveText(/^Radar delle 03:00 di /);
  // ▶ fa scorrere le immagini, ❚❚ le ferma
  await bar.locator('[data-radar-play]').click();
  await expect(bar.locator('[data-radar-play]')).toHaveAttribute('aria-label', 'Ferma');
  await bar.locator('[data-radar-play]').click();
  await expect(bar.locator('[data-radar-play]')).toHaveAttribute('aria-label', /^Fai scorrere/);
  // pioggia caduta: totale di 24 ore, poi 3 ore
  await bar.locator('[data-radar-mode="sum"]').click();
  await expect(bar).toContainText('Pioggia caduta nelle ultime 24 ore');
  await bar.locator('[data-radar-sum="3"]').click();
  await expect(bar).toContainText('Pioggia caduta nelle ultime 3 ore');
  await expect.poll(() => radar.some(u => /radar:srt3\/srt\/EPSG:900913\/EPSG:900913:\d+\/\d+\/\d+\?format=image\/png$/.test(u))).toBe(true);
  // spento: niente barra, etichette di nuovo intere
  await toggle.click();
  await expect(bar).toBeHidden();
  await expect(root.locator('.st-pin-dot')).toHaveCount(0);
  await expect(page.locator('.rb-layer')).toHaveCount(0, { timeout: 6000 });
});

test('pagina della falesia: le due stazioni più vicine', async ({ page }) => {
  test.skip(!on, 'guida senza stazioni meteo');
  const crag = routes.find(r => {
    const f = new URL(`../../dist/via/${r.id}/index.html`, import.meta.url);
    return r.data.type === 'falesia' && existsSync(f) && readFileSync(f, 'utf8').includes('data-stations-near');
  });
  test.skip(!crag, 'nessuna falesia con coordinate');
  await page.goto(`via/${crag.id}/`);
  const box = page.locator('[data-stations-near]');
  await expect(box).toBeVisible();
  await expect(box).toContainText('Pioggia caduta qui vicino');
  await expect(box.locator('[data-st-headline]')).toHaveText(/^Ha piovuto (oggi|ieri) alle \d{1,2}:00\.$/);
  await expect(box.locator('[data-st-row]')).toHaveCount(2);
  await expect(box.getByRole('link', { name: /Tutte le stazioni sulla mappa/ })).toHaveAttribute('href', /stazioni\/$/);
});

test('pagina «Stazioni meteo» aperta dalla Home («Ultime 24 ore»): radar già acceso', async ({ page }) => {
  test.skip(!on, 'guida senza stazioni meteo');
  await page.goto('stazioni/#radar');
  await expect(page.locator('[data-radar-toggle]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-radar-bar]')).toBeVisible();
  await expect.poll(() => radar.some(u => u.includes('radar:sri'))).toBe(true);
});
