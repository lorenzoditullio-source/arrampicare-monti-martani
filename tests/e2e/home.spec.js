// Home (v. 2.11): mappa in alto con i bottoni, linguette Oggi · Pareti · Guida, «Mappa grande»,
// scheda del pin, barra in basso a tre voci.
import { test, expect, devices } from '@playwright/test';
import { guide, points, routes, sectors, chapters } from './content.js';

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
  },
};
const mapOn = guide.sections?.map !== false;

test.beforeEach(async ({ context, page }) => {
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|meteohub\.agenziaitaliameteo\.it/, r => r.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  await context.route(/api\.open-meteo\.com/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FORECAST) }));
  if (guide.reportsUrl) await context.route(guide.reportsUrl.replace(/\/?$/, '*'), r => r.abort());
  page.on('pageerror', e => { throw e; });
});

test('linguette: Oggi, Pareti, Guida; «indietro» torna a quella di prima', async ({ page }) => {
  await page.goto('./');
  const tab = name => page.getByRole('tab', { name: new RegExp(`^${name}`) });
  await expect(tab('Oggi')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#oggi')).toBeVisible();
  await expect(page.locator('#pareti')).toBeHidden();
  await tab('Pareti').click();
  await expect(page).toHaveURL(/#pareti$/);
  await expect(page.locator('#pareti')).toBeVisible();
  await expect(page.locator('#pareti [data-home-area]')).toHaveCount(sectors.length);
  await tab('Guida').click();
  await expect(page.locator('#guida')).toBeVisible();
  // I capitoli dell'introduzione stanno solo nella linguetta Guida
  await expect(page.locator('#guida a[href*="introduzione/#"]')).toHaveCount(chapters.length);
  await expect(page.locator('#oggi a[href*="introduzione/"]')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('#pareti')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#oggi')).toBeVisible();
  // Da link diretto si apre la linguetta giusta
  await page.goto('./#guida');
  await expect(page.locator('#guida')).toBeVisible();
  // Tastiera: le frecce passano da una linguetta all'altra
  await tab('Guida').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Pareti')).toHaveAttribute('aria-selected', 'true');
});

test('barra in basso a tre voci e piè di pagina ridotto nella Home', async ({ page }) => {
  await page.goto('./');
  const nav = page.locator('nav.fixed[aria-label="Sezioni"] a');
  await expect(nav).toHaveCount(guide.sections?.climbs === false ? 2 : 3);
  await expect(nav.first()).toHaveText('Home');
  await expect(page.locator('nav[aria-label="Sezioni"]').first()).not.toContainText('Introduzione');
  await expect(page.locator('footer [data-disclaimer-link]')).toHaveCount(0);
  await expect(page.locator('footer [data-template-credit]')).toBeVisible();
  await page.goto('vie/');
  await expect(page.locator('footer [data-disclaimer-link]')).toBeVisible();
});

test('bottoni sulla mappa: meteo di oggi e avvisi che aprono la linguetta Guida', async ({ page }) => {
  test.skip(!mapOn, 'guida senza mappa');
  await page.goto('./');
  await expect(page.locator('[data-home-weather]')).toHaveText('18° / 6° · pioggia 5%');
  const chip = page.locator('[data-home-alerts]');
  test.skip(await chip.count() === 0, 'nessun avviso attivo');
  const n = await page.locator('[data-home-alert-list] > a').count();
  await expect(chip).toHaveText(n === 1 ? '1 avviso' : `${n} avvisi`);
  await expect(page.locator('[data-home-alerts-badge]')).toHaveText(String(n));
  await chip.click();
  await expect(page.locator('#guida')).toBeVisible();
  await expect(page.locator('#avvisi-title')).toBeInViewport();
  // Il titolo non finisce sotto le linguette ferme in alto
  const { title, tabs } = await page.evaluate(() => ({
    title: document.getElementById('avvisi-title').getBoundingClientRect().top,
    tabs: document.querySelector('[data-home-tabs]').getBoundingClientRect().bottom,
  }));
  expect(title).toBeGreaterThanOrEqual(tabs - 1);
});

test('mappa: non si trascina, «Mappa grande» a tutto schermo, scheda del pin, «indietro»', async ({ page }) => {
  test.skip(!mapOn, 'guida senza mappa');
  await page.goto('./');
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(points.length);
  // Sul telefono la mappa piccola non prende il dito: si scorre la pagina
  expect(await page.locator('#guide-map').evaluate(el => el.classList.contains('leaflet-touch-drag'))).toBe(false);
  await page.locator('[data-map-full-open]').click();
  const box = page.locator('[data-home-map]');
  await expect(box).toHaveClass(/is-full/);
  const size = await box.boundingBox();
  expect(size.height).toBeGreaterThanOrEqual(page.viewportSize().height - 1);
  await expect(page.locator('[data-map-locate]')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Satellite' })).toBeVisible();
  // Pin di un parcheggio: niente «Vedi le schede», sì «Naviga»
  const park = points.findIndex(p => p.data.kind === 'parcheggio');
  if (park >= 0) {
    await page.locator('.leaflet-marker-icon').nth(park).dispatchEvent('click');
    const sheet = page.locator('#pin-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-pin-kind]')).toHaveText('Parcheggio');
    await expect(sheet.locator('[data-pin-routes]')).toBeHidden();
    await expect(sheet.locator('[data-pin-nav]')).toBeVisible();
    // «indietro» chiude la scheda, poi la mappa grande
    await page.goBack();
    await expect(sheet).toBeHidden();
    await expect(box).toHaveClass(/is-full/);
  }
  await page.goBack();
  await expect(box).not.toHaveClass(/is-full/);
  await expect(page).toHaveURL(/\/$/);
  // Con la ✕
  await page.locator('[data-map-full-open]').click();
  await page.locator('[data-map-full-close]').click();
  await expect(box).not.toHaveClass(/is-full/);
});

test('pareti: l\'area toccata si vede sulla mappa, «schede» apre l\'elenco', async ({ page }) => {
  test.skip(!mapOn, 'guida senza mappa');
  const idx = points.findIndex(p => p.data.kind === 'settore' && p.data.sector);
  test.skip(idx < 0, 'nessun pin di settore');
  const sector = points[idx].data.sector.id ?? points[idx].data.sector;
  await page.goto('./#pareti');
  const area = page.locator(`[data-home-area="${sector}"]`);
  await area.locator('[data-home-area-show]').click();
  await expect(area.locator('[data-home-area-show]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.leaflet-marker-icon').nth(idx)).toHaveClass(/home-pin-on/);
  const count = routes.filter(r => (r.data.sector?.id ?? r.data.sector) === sector).length;
  await area.locator('.home-area-go').click();
  await expect(page).toHaveURL(new RegExp(`vie/\\?settore=${sector}`));
  expect(count).toBeGreaterThan(0);
});

test('il menu «⋯» passa sopra i bottoni della mappa; niente bottone «Mappa» galleggiante', async ({ page }) => {
  test.skip(!mapOn, 'guida senza mappa');
  await page.goto('./');
  await expect(page.locator('[data-home-map-float]')).toHaveCount(0);
  // Meteo (e pioggia) in alto a destra, avvisi in basso a sinistra
  const weather = page.locator('[data-home-weather]');
  await expect(weather).toBeVisible();
  const map = await page.locator('[data-home-map]').boundingBox();
  const w = await weather.boundingBox();
  expect(map.x + map.width - (w.x + w.width)).toBeLessThan(20);
  const alerts = page.locator('[data-home-alerts]');
  if (await alerts.count()) {
    const a = await alerts.boundingBox();
    expect(a.x - map.x).toBeLessThan(20);
    expect(a.y).toBeGreaterThan(map.y + map.height / 2);
  }
  // Con il menu aperto, nessun bottone della mappa ci passa sopra (prima ci finivano sopra)
  await page.locator('#more-menu-btn').click();
  await expect(page.locator('#more-menu')).toBeVisible();
  const { covered, overlap } = await page.evaluate(() => {
    const menu = document.getElementById('more-menu');
    const r = menu.getBoundingClientRect();
    const covered = [];
    for (let x = r.left + 20; x <= r.right - 20; x += 16) {
      for (let y = r.top + 20; y <= r.bottom - 20; y += 16) {
        const el = document.elementFromPoint(x, y);
        if (!menu.contains(el)) covered.push(`${Math.round(x)},${Math.round(y)} ${el?.className}`);
      }
    }
    const overlap = [...document.querySelectorAll('.home-chips > a:not([hidden])')].some(c => {
      const b = c.getBoundingClientRect();
      return b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top;
    });
    return { covered, overlap };
  });
  expect(overlap).toBe(true);
  expect(covered).toEqual([]);
});

// Sul computer mappa e pannello stanno affiancati
test.describe('computer', () => {
  const { defaultBrowserType: _d, ...desktop } = devices['Desktop Chrome'];
  test.use({ ...desktop, viewport: { width: 1400, height: 900 } });

  // Livello di zoom della mappa: Leaflet lo tiene nella scala di .leaflet-proxy (2^zoom)
  const mapZoom = page => page.evaluate(() => {
    const m = (document.querySelector('.leaflet-proxy')?.style.transform || '').match(/scale\(([^)]+)\)/);
    return m ? Math.round(Math.log2(Number(m[1]))) : null;
  });

  test('la rotella ingrandisce la mappa; con la mappa in cima alla pagina la fa scorrere', async ({ page }) => {
    test.skip(!mapOn || points.length < 2, 'guida senza mappa o con un solo punto');
    await page.goto('./');
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(points.length);
    const map = await page.locator('[data-home-map]').boundingBox();
    const before = await mapZoom(page);
    expect(before).not.toBeNull();
    await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
    await page.mouse.wheel(0, -200);
    await expect.poll(() => mapZoom(page)).toBeGreaterThan(before);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // Più stretto la mappa sta sopra e la pagina sotto: la rotella fa scorrere la pagina
    await page.setViewportSize({ width: 900, height: 900 });
    await page.reload();
    await expect(page.locator('[data-home-resize]')).toBeHidden();
    await expect(page.locator('.leaflet-marker-icon')).toHaveCount(points.length);
    const small = await page.locator('[data-home-map]').boundingBox();
    const zoom = await mapZoom(page);
    await page.mouse.move(small.x + small.width / 2, small.y + small.height / 2);
    await page.mouse.wheel(0, 300);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await page.waitForTimeout(600);   // il tempo di un eventuale zoom animato
    expect(await mapZoom(page)).toBe(zoom);
  });

  test('il bordo tra mappa e pannello si trascina, resta alla visita dopo e torna com’era col doppio clic', async ({ page }) => {
    test.skip(!mapOn, 'guida senza mappa');
    await page.goto('./');
    const handle = page.locator('[data-home-resize]');
    await expect(handle).toBeVisible();
    const side = async () => Math.round((await page.locator('.home-side').boundingBox()).width);
    const start = await side();
    expect(start).toBe(480);   // 30rem
    // Trascina il bordo fino alla x indicata
    const dragTo = async x => {
      const h = await handle.boundingBox();
      await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, h.y + h.height / 2, { steps: 6 });
      await page.mouse.up();
    };
    const h0 = await handle.boundingBox();
    await dragTo(h0.x + h0.width / 2 - 150);
    await expect.poll(side).toBe(start + 150);
    await expect(handle).toHaveAttribute('aria-valuenow', String(start + 150));
    // La mappa prende il resto: il suo bordo destro è dove comincia il pannello
    const map = await page.locator('[data-home-map]').boundingBox();
    const panel = await page.locator('.home-side').boundingBox();
    expect(Math.round(map.x + map.width)).toBe(Math.round(panel.x));

    // Alla visita dopo la misura resta
    await page.reload();
    await expect.poll(side).toBe(start + 150);
    // Con le frecce: a destra il pannello si stringe, a sinistra si allarga
    await handle.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(side).toBe(start + 150 - 32);
    await page.keyboard.press('ArrowLeft');
    await expect.poll(side).toBe(start + 150);
    // Limiti: almeno 352 px, al massimo il 60% della pagina e non oltre 800 px
    await dragTo(1390);
    await expect.poll(side).toBe(352);
    await dragTo(10);
    await expect.poll(side).toBe(800);

    // Doppio clic: di nuovo la misura di partenza, anche alla visita dopo
    await handle.dblclick();
    await expect.poll(side).toBe(start);
    await page.reload();
    await expect.poll(side).toBe(start);
  });
});
