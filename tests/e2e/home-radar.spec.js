// Home (v. 2.21): il radar si accende con il pulsante «Radar» sulla mappa; quando piove sulle
// pareti compare la scritta «Piove su N pareti su M», che accende il radar se la tocchi. Il servizio della guida (/radar) e le
// immagini del radar sono finti: nessuna richiesta vera.
import { test, expect, devices } from '@playwright/test';
import { guide, points } from './content.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const crags = points.filter(p => p.data.kind === 'settore').slice(0, 12);
const mapOn = guide.sections?.map !== false && crags.length > 0;
const frame = (() => { const t = Date.now() - 15 * 60000; return new Date(t - (t % 300000)).toISOString().replace('.000Z', 'Z'); })();
let asked = [];
let tiles = [];

// Risposta finta del servizio: mm all'ora per ogni parete chiesta
async function service(context, mm) {
  if (!guide.reportsUrl) return;
  const glob = guide.reportsUrl.replace(/\/?$/, '/radar*');
  await context.route(glob, r => {
    asked.push(r.request().url());
    const n = new URL(r.request().url()).searchParams.get('p').split(';').length;
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ t: frame, mm: Array.from({ length: n }, (_, i) => mm(i)) }) });
  });
}

test.beforeEach(async ({ context, page }) => {
  asked = [];
  tiles = [];
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|meteohub\.agenziaitaliameteo\.it|api\.open-meteo\.com/, r => r.abort());
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  await context.route(/radar-geowebcache\.protezionecivile\.it/, r => { tiles.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'image/png', body: PNG }); });
  page.on('pageerror', e => { throw e; });
});

const toggle = page => page.locator('[data-home-radar-toggle]');

test('pulsante «Radar»: accende e spegne il radar, ▶, ✕', async ({ page, context }) => {
  test.skip(!mapOn, 'guida senza mappa');
  await service(context, () => 0);
  await page.goto('./');
  const map = page.locator('[data-home-map]');
  const bar = page.locator('[data-home-radar-bar]');
  // Spento all'inizio: niente immagini del radar
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(500);
  await expect(bar).toBeHidden();
  expect(tiles).toHaveLength(0);
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(map).toHaveClass(/rb-on/);
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-home-radar-label]')).toHaveText(/^Radar delle \d\d:\d\d · adesso$/);
  await expect(bar).toContainText('Radar-DPC');
  await expect.poll(() => tiles.some(u => u.includes('radar:sri'))).toBe(true);
  if (guide.stationNetwork) {
    await expect(bar.getByRole('link', { name: /Ultime 24 ore/ })).toHaveAttribute('href', /stazioni\/#radar$/);
  }
  // ▶ fa scorrere le 2 ore prima; si ferma con lo stesso tasto
  const play = bar.locator('[data-home-radar-play]');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Ferma');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', /Fai scorrere/);
  // Lo stesso pulsante lo spegne; poi si riaccende e la ✕ lo spegne
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(bar).toBeHidden();
  await expect(map).not.toHaveClass(/rb-on/);
  await toggle(page).click();
  await bar.getByRole('button', { name: 'Spegni il radar' }).click();
  await expect(bar).toBeHidden();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  // Non pioveva sulle pareti: nessuna scritta
  await expect(page.locator('[data-home-radar-pill]')).toBeHidden();
});

test('piove su alcune pareti: la scritta avvisa, il radar resta spento finché non lo accendi', async ({ page, context }) => {
  test.skip(!mapOn || !guide.reportsUrl, 'guida senza mappa o senza servizio');
  await service(context, i => (i === 0 ? 0 : 2.5));
  await page.goto('./');
  const pill = page.locator('[data-home-radar-pill]');
  const total = crags.length;
  const expected = total === 1 ? 'Piove sulla parete' : total === 2 ? 'Piove su 1 parete su 2' : `Piove su ${total - 1} pareti su ${total}`;
  await expect(pill).toHaveText(expected);
  // Una sola richiesta al servizio, con i punti delle pareti
  expect(asked).toHaveLength(1);
  expect(new URL(asked[0]).searchParams.get('p').split(';')).toHaveLength(total);
  await expect(page.locator('[data-home-radar-bar]')).toBeHidden();
  expect(tiles).toHaveLength(0);
  // Toccando la scritta si accende il radar, all'ora indicata dal servizio
  await pill.click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-home-radar-bar]')).toBeVisible();
  await expect.poll(() => tiles.some(u => u.includes('radar:sri') && u.includes(`TIME=${frame}`))).toBe(true);
});

test('servizio che non risponde: niente scritta, il pulsante funziona lo stesso', async ({ page, context }) => {
  test.skip(!mapOn, 'guida senza mappa');
  if (guide.reportsUrl) await context.route(guide.reportsUrl.replace(/\/?$/, '/*'), r => r.abort());
  await page.goto('./');
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-home-radar-pill]')).toBeHidden();
  await toggle(page).click();
  await expect(page.locator('[data-home-radar-bar]')).toBeVisible();
});

test('senza rete il pulsante «Radar» non c\'è', async ({ page }) => {
  test.skip(!mapOn, 'guida senza mappa');
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  await page.goto('./');
  await expect(page.locator('[data-home-map]')).toBeVisible();
  await page.waitForTimeout(800);
  await expect(toggle(page)).toHaveCount(0);
});
