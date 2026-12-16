// Prove da utente sul telefono: ricerca scritta in modi diversi, tasto «indietro» con i
// pannelli aperti, salti dentro la pagina, schermi stretti e testo grande, tema scuro,
// mappa della home e due pagine della guida aperte insieme.
import { test, expect, devices } from '@playwright/test';
import { routes, points, sectors, routeWithSketch, routeWithPitches } from './content.js';
import { ALERT_LEVELS } from '../../src/lib/alerts.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
test.use({ ...iphone });

test.beforeEach(async ({ context, page }) => {
  // Riquadri di mappa finti; niente statistiche, meteo o segnalazioni vere durante i test
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG_1PX }));
  await context.route(/goatcounter\.com|gc\.zgo\.at|api\.open-meteo\.com|workers\.dev/, r => r.abort());
  page.on('pageerror', e => { throw e; });
});

const shownCard = (page, id) => page.locator(`[data-route-card][data-route-id="${id}"]:not([data-hidden])`);

test('ricerca: apostrofi, accenti, maiuscole e nomi delle vie nelle falesie', async ({ page }) => {
  await page.goto('vie/');
  const search = page.locator('#routes-search');
  // Apostrofo dritto o tipografico, spazio o niente al suo posto: si trova lo stesso
  const withApostrophe = routes.find(r => /['’]/.test(r.data.name));
  if (withApostrophe) {
    const name = withApostrophe.data.name;
    for (const q of [name.replace(/'/g, '’'), name.replace(/’/g, "'"), name.replace(/['’]\s*/g, ' '), name.replace(/['’]\s*/g, '')]) {
      await search.fill(q);
      await expect(shownCard(page, withApostrophe.id), q).toHaveCount(1);
    }
  }
  // Senza accenti
  const withAccent = routes.find(r => /[àèéìíòóùú]/i.test(r.data.name));
  if (withAccent) {
    await search.fill(withAccent.data.name.normalize('NFD').replace(/[̀-ͯ]/g, ''));
    await expect(shownCard(page, withAccent.id)).toHaveCount(1);
  }
  // Il nome di una via della falesia (in maiuscolo) trova la falesia
  const crag = routes.find(r => r.data.type === 'falesia' && (r.data.cragRoutes || []).some(c => (c.name || '').trim().length >= 4));
  if (crag) {
    const one = crag.data.cragRoutes.find(c => (c.name || '').trim().length >= 4);
    await search.fill(one.name.toUpperCase());
    await expect(shownCard(page, crag.id)).toHaveCount(1);
  }
  // Nessun risultato: il suggerimento ha una sola coppia di virgolette
  await search.fill('zzzqqq');
  await expect(page.locator('#routes-suggest')).toHaveText(/^Prova senza «zzzqqq» \(\d+ schede?\)$/);
});

test('ricerca: prima le schede con la parola nel nome, poi quelle del settore, poi le altre', async ({ page }) => {
  await page.goto('vie/');
  // Una parola che sta nel nome di alcune schede e solo nel resto del testo di altre
  const q = await page.evaluate(() => {
    const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();
    const cards = [...document.querySelectorAll('[data-route-card]')];
    const words = new Set(cards.flatMap(c => norm(c.dataset.name).split(' ').filter(w => w.length >= 5)));
    let best = null;
    for (const w of words) {
      const inName = cards.filter(c => norm(c.dataset.name).includes(w)).length;
      const elsewhere = cards.filter(c => !norm(c.dataset.name).includes(w) && c.dataset.search.includes(w)).length;
      if (inName && elsewhere && (!best || inName + elsewhere > best.n)) best = { w, n: inName + elsewhere };
    }
    return best?.w ?? null;
  });
  test.skip(!q, 'nessuna parola adatta nei contenuti');
  const order = () => page.evaluate(() => [...document.querySelectorAll('#routes-grid [data-route-card]')].map(c => c.dataset.routeId));
  const before = await order();
  const search = page.locator('#routes-search');
  await search.fill(q);
  const ranks = await page.evaluate(q => {
    const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9+]+/g, ' ').trim();
    // come la ricerca: anche senza spazi
    const hit = t => t.includes(q) || t.replace(/ /g, '').includes(q);
    return [...document.querySelectorAll('#routes-grid [data-route-card]:not([data-hidden])')]
      .map(c => (hit(norm(c.dataset.name)) ? 0 : hit(c.dataset.searchSector) ? 1 : 2));
  }, q);
  expect(ranks[0]).toBe(0);
  expect(ranks.at(-1)).toBeGreaterThan(0);
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  // Senza ricerca torna l'ordine della guida
  await search.fill('');
  expect(await order()).toEqual(before);
});

test('tasto «indietro»: chiude schizzo a tutto schermo, «In parete» e foto, restando sulla scheda', async ({ page }) => {
  const r = routeWithSketch || routeWithPitches;
  test.skip(!r, 'nessuna via lunga');
  await page.goto('vie/');
  await page.goto(`via/${r.id}/`);
  const routeUrl = page.url();

  const full = page.locator('dialog[data-sketch-full]');
  const openSketch = page.locator('[data-sketch-full-open]:visible').first();
  if (await openSketch.count()) {
    await openSketch.click();
    await expect(full).toHaveJSProperty('open', true);
    await page.goBack();
    await expect(full).toHaveJSProperty('open', false);
    expect(page.url()).toBe(routeUrl);
    // Chiuso con «Chiudi» non resta un passo in più nella cronologia
    await openSketch.click();
    await full.locator('[data-sketch-full-close]').click();
    await expect(full).toHaveJSProperty('open', false);
  }

  const wall = page.locator('#wall-dialog');
  if (await page.locator('[data-wall-open]').count()) {
    await page.locator('[data-wall-open]').click();
    await expect(wall).toHaveJSProperty('open', true);
    await page.goBack();
    await expect(wall).toHaveJSProperty('open', false);
    expect(page.url()).toBe(routeUrl);
  }

  const photo = page.locator('[data-lightbox]:visible').first();
  if (await photo.count()) {
    await photo.click();
    await expect(page.locator('#photo-lightbox')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#photo-lightbox')).toBeHidden();
    expect(page.url()).toBe(routeUrl);
  }

  // E alla fine «indietro» torna all'elenco, senza passi in più
  await page.goBack();
  await expect(page).toHaveURL(/\/vie\/$/);
});

test('tasto «indietro» con i filtri aperti: chiude il pannello e tiene i filtri scelti', async ({ page }) => {
  await page.goto('./');
  const home = page.url();
  await page.goto('vie/');
  const sec = sectors[sectors.length - 1].id;
  await page.click('#filters-open');
  await page.selectOption('#sector-select', sec);
  await page.goBack();
  await expect(page.locator('#filters-panel')).not.toHaveClass(/is-open/);
  await expect(page).toHaveURL(new RegExp(`vie/\\?settore=${sec}$`));
  await page.goBack();
  expect(page.url()).toBe(home);
});

test('salti nella scheda: Schizzo · Tiri · Discesa non allungano la cronologia', async ({ page }) => {
  const r = routeWithPitches || routes[0];
  await page.goto('vie/');
  await page.goto(`via/${r.id}/`);
  const links = page.locator('nav.route-jump a');
  const n = await links.count();
  test.skip(n === 0, 'scheda senza etichette');
  const before = await page.evaluate(() => history.length);
  for (let i = 0; i < n; i++) {
    const hash = await links.nth(i).getAttribute('href');
    await links.nth(i).click();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(page.locator(hash)).toBeInViewport();
  }
  expect(await page.evaluate(() => history.length)).toBe(before);
  await page.goBack();
  await expect(page).toHaveURL(/\/vie\/$/);
});

test('prima pagina: il link agli avvisi porta al titolo, sotto la barra in alto', async ({ page }) => {
  await page.goto('./');
  const link = page.locator('a[href="#avvisi-title"]');
  test.skip(await link.count() === 0, 'nessun avviso recente');
  await link.click();
  await expect(page).toHaveURL(/#avvisi-title$/);
  await expect(page.locator('#avvisi-title')).toBeInViewport();
  const { title, header } = await page.evaluate(() => ({
    title: document.getElementById('avvisi-title').getBoundingClientRect().top,
    header: document.querySelector('header').getBoundingClientRect().bottom,
  }));
  expect(title).toBeGreaterThanOrEqual(header);
});

test('schermi stretti: nessuna pagina più larga dello schermo, anche con il testo grande', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const crag = routes.find(r => r.data.type === 'falesia');
  const paths = ['./', 'vie/', `via/${(routeWithPitches || routes[0]).id}/`, crag && `via/${crag.id}/`, 'salite/', 'aiuto/', 'introduzione/'].filter(Boolean);
  for (const path of paths) {
    await page.goto(path);
    for (const size of ['100%', '125%']) {
      const width = await page.evaluate(s => { document.documentElement.style.fontSize = s; return document.documentElement.scrollWidth; }, size);
      expect(width, `${path} con il testo al ${size}`).toBeLessThanOrEqual(320);
    }
  }
});

test('mappa della home: i numeri dei settori stanno sopra i parcheggi', async ({ page }) => {
  await page.goto('./');
  const icons = page.locator('.leaflet-marker-icon');
  await expect(icons).toHaveCount(points.length);
  const z = await icons.evaluateAll(els => els.map(e => Number(e.style.zIndex)));
  const sectorZ = z.filter((_, i) => points[i].data.kind === 'settore');
  const parkingZ = z.filter((_, i) => points[i].data.kind !== 'settore');
  test.skip(!sectorZ.length || !parkingZ.length, 'servono settori e parcheggi');
  expect(Math.min(...sectorZ)).toBeGreaterThan(Math.max(...parkingZ));
});

test('tema scuro: riquadri degli avvisi e link colorati leggibili', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('./');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const classes = [
    ...Object.values(ALERT_LEVELS).flatMap(l => [l.box, l.badge]),
    'text-emerald-800', 'text-blue-800', 'bg-blue-50 text-blue-900', 'bg-white text-rose-800',
  ];
  // Contrasto tra testo e sfondo (sfondi semitrasparenti sopra quello della pagina)
  const ratios = await page.evaluate(list => {
    const rgba = c => { const n = c.match(/[\d.]+/g).map(Number); return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; };
    const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = rgb => rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const pageBg = rgba(getComputedStyle(document.body).backgroundColor);
    return list.map(cls => {
      const el = document.createElement('p');
      el.className = cls;
      el.textContent = 'Prova';
      document.querySelector('main').append(el);
      const s = getComputedStyle(el);
      const bg = over(rgba(s.backgroundColor), pageBg);
      const fg = over(rgba(s.color), bg);
      el.remove();
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      return { cls, ratio: (hi + 0.05) / (lo + 0.05) };
    });
  }, classes);
  for (const { cls, ratio } of ratios) expect(ratio, cls).toBeGreaterThanOrEqual(4.5);
});

test('due pagine aperte: una via segnata in una si vede anche nell\'altra', async ({ context, page }) => {
  await page.goto('vie/');
  const other = await context.newPage();
  other.on('pageerror', e => { throw e; });
  const r = routes[0];
  await other.goto(`via/${r.id}/`);
  await other.locator('[data-toggle-completed]:visible').first().click();
  await expect(other.locator('[data-toggle-completed]:visible').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#only-completed')).toContainText('(1)');
  await expect(page.locator(`[data-route-card][data-route-id="${r.id}"] [data-toggle-completed]`)).toHaveAttribute('aria-pressed', 'true');
  await other.close();
});
