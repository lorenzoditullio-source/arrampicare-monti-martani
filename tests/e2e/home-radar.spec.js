// Home (v. 2.20): quando piove sulle pareti il radar compare da solo sulla mappa, con la scritta
// «Piove su N pareti su M» e la barra sotto la mappa. Il servizio della guida (/radar) e le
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

test('piove su alcune pareti: radar sulla mappa, scritta, barra, ▶ e «nascondi»', async ({ page, context }) => {
  test.skip(!mapOn || !guide.reportsUrl, 'guida senza mappa o senza servizio');
  await service(context, i => (i === 0 ? 0 : 2.5));
  await page.goto('./');
  const pill = page.locator('[data-home-radar-pill]');
  const total = crags.length;
  const expected = total === 1 ? 'Piove sulla parete' : total === 2 ? 'Piove su 1 parete su 2' : `Piove su ${total - 1} pareti su ${total}`;
  await expect(pill).toHaveText(expected);
  await expect(page.locator('[data-home-map]')).toHaveClass(/rb-on/);
  const bar = page.locator('[data-home-radar-bar]');
  await expect(bar).toBeVisible();
  await expect(bar.locator('[data-home-radar-label]')).toContainText('Radar delle');
  await expect(bar).toContainText('Radar-DPC');
  // «Ultime 24 ore»: la mappa delle stazioni con il radar acceso
  if (guide.stationNetwork) {
    await expect(bar.getByRole('link', { name: /Ultime 24 ore/ })).toHaveAttribute('href', /stazioni\/#radar$/);
  }
  // Una sola richiesta al servizio, con i punti delle pareti
  expect(asked).toHaveLength(1);
  expect(new URL(asked[0]).searchParams.get('p').split(';')).toHaveLength(total);
  // Le immagini del radar sono quelle dell'ora indicata dal servizio
  await expect.poll(() => tiles.some(u => u.includes('radar:sri') && u.includes(`TIME=${frame}`))).toBe(true);
  // ▶ fa scorrere le 2 ore prima; si ferma con lo stesso tasto
  const play = bar.locator('[data-home-radar-play]');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', 'Ferma');
  await play.click();
  await expect(play).toHaveAttribute('aria-label', /Fai scorrere/);
  // ✕ nasconde il radar
  await bar.getByRole('button', { name: 'Nascondi il radar' }).click();
  await expect(bar).toBeHidden();
  await expect(pill).toBeHidden();
  await expect(page.locator('[data-home-map]')).not.toHaveClass(/rb-on/);
});

test('non piove sulle pareti: niente radar', async ({ page, context }) => {
  test.skip(!mapOn || !guide.reportsUrl, 'guida senza mappa o senza servizio');
  await service(context, () => 0);
  await page.goto('./');
  await expect.poll(() => asked.length).toBe(1);
  await page.waitForTimeout(500);
  await expect(page.locator('[data-home-radar-bar]')).toBeHidden();
  await expect(page.locator('[data-home-radar-pill]')).toBeHidden();
  expect(tiles).toHaveLength(0);
});

test('senza servizio (o se non risponde) e senza pioggia misurata: niente radar', async ({ page, context }) => {
  test.skip(!mapOn, 'guida senza mappa');
  if (guide.reportsUrl) await context.route(guide.reportsUrl.replace(/\/?$/, '/*'), r => r.abort());
  await page.goto('./');
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-home-radar-bar]')).toBeHidden();
  expect(tiles).toHaveLength(0);
});
