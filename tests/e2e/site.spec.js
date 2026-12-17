// Test del sito pubblico (smartphone): navigazione, filtri, schede, offline.
import { test, expect, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { overallClass } from '../../src/lib/route-info.js';
import { multipitch, routeWithSketch, routes, points, chapters, sectors, countBy, routeWithPitches, apostropheCaption, guide, cragWithRoutes, cragWithSectors, routeWithMapy, routeWithZone, routeWithDescent, routeWithVariant } from './content.js';
import { storageId } from '../../site-config.mjs';
import { gradeIndex } from '../../src/lib/grades.js';
import { cragStats, gradeInfo, rangeLabel } from '../../src/lib/crag.js';
import { cragSectorList } from '../../src/lib/crag-sectors.js';
import { topoLines } from '../../src/lib/topo.js';
import { disclaimerOf } from '../../src/lib/disclaimer.js';

// Una scheda è nell'intervallo se ha almeno un grado tra min e max (le falesie hanno un intervallo)
const inRange = (d, min, max) => { const g = gradeInfo(d); return g.max !== null && g.max >= min && g.min <= max; };

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
test.use({ ...iphone });

test.beforeEach(async ({ context, page }) => {
  // Riquadri di mappa finti: un'immagine vera di 1×1 px, con CORS come i server reali
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG_1PX }));
  // Statistiche (GoatCounter): nessuna richiesta vera durante i test
  await context.route(/goatcounter\.com|gc\.zgo\.at/, r => r.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  page.on('pageerror', e => { throw e; });
});

test('home: grafica, font, mappa con tutti i pin', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(28, 25, 23)');
  expect(await page.$eval('body', e => getComputedStyle(e).fontFamily)).toContain('Inter');
  await expect(page.locator('.leaflet-marker-icon')).toHaveCount(points.length);
  await expect(page.locator('main')).not.toContainText(/src\/|Calibrazione/);
  await expect(page.locator('footer [data-template-credit]')).toHaveAttribute('href', /guida-arrampicata-template$/);
});

test('avvertenze: riga in ogni scheda, pagina dal fondo della pagina', async ({ page }) => {
  await page.goto(`via/${routes[0].id}/`);
  const line = page.locator('[data-disclaimer]:visible');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(disclaimerOf(guide).short);
  await page.locator('footer [data-disclaimer-link]').click();
  await expect(page.getByRole('heading', { name: 'Avvertenze', level: 1 })).toBeVisible();
  await expect(page.locator('[data-disclaimer-page] p')).toHaveCount(disclaimerOf(guide).paragraphs.length);
});

test('scheda del pin della mappa porta all\'elenco del settore', async ({ page }) => {
  const idx = points.findIndex(p => p.data.kind === 'settore' && p.data.sector);
  test.skip(idx < 0, 'nessun pin di settore');
  const sector = points[idx].data.sector;
  await page.goto('./');
  await page.locator('.leaflet-marker-icon').nth(idx).dispatchEvent('click');
  const sheet = page.locator('#pin-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-pin-title]')).toHaveText(points[idx].data.title);
  await expect(sheet.locator('[data-pin-nav]')).toHaveAttribute('href', /google\.com\/maps/);
  await sheet.locator('[data-pin-routes]').click();
  await expect(page).toHaveURL(new RegExp(`vie/\\?settore=${sector}`));
  // il filtro si applica dopo il caricamento della pagina: si aspetta che l'elenco si stringa
  const cards = page.locator('[data-route-card]:not([data-hidden])');
  await expect.poll(() => cards.count()).toBeLessThanOrEqual(countBy(d => d.sector === sector));
  expect(await cards.count()).toBeGreaterThan(0);
});

test('elenco: filtri, ricerca e "Segna come salita"', async ({ page }) => {
  await page.goto('vie/');
  const visible = page.locator('[data-route-card]:not([data-hidden])');
  await expect(visible).toHaveCount(routes.length);
  const sec = sectors[sectors.length - 1].id;
  // Sul telefono settore, ordine e filtri stanno nel pannello «Filtri e ordine»
  await page.click('#filters-open');
  await page.selectOption('#sector-select', sec);
  await expect(visible).toHaveCount(countBy(d => d.sector === sec));
  await expect(page).toHaveURL(new RegExp(`settore=${sec}`));
  await page.selectOption('#sector-select', 'all');
  await page.locator('#filters-panel [data-filters-close].w-full').click();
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

test('elenco sul telefono: pannello «Filtri e ordine» con contatore e riassunto', async ({ page }) => {
  await page.goto('vie/');
  const panel = page.locator('#filters-panel');
  await expect(page.locator('#sector-select')).toBeHidden();
  await expect(page.locator('#filters-badge')).toBeHidden();
  await page.click('#filters-open');
  await expect(panel).toHaveAttribute('role', 'dialog');
  const sec = sectors[sectors.length - 1];
  await page.selectOption('#sector-select', sec.id);
  await page.selectOption('#routes-sort', 'nome');
  const n = countBy(d => d.sector === sec.id);
  const show = panel.locator('[data-filters-close].w-full');
  await expect(show).toHaveText(`Mostra ${n} ${n === 1 ? 'scheda' : 'schede'}`);
  await expect(show).toBeInViewport();
  await show.click();
  await expect(page.locator('#sector-select')).toBeHidden();
  await expect(page.locator('#filters-badge')).toHaveText('2');
  const secLabel = (await page.locator('#sector-select option:checked').innerText()).replace(/\s*\(\d+\)$/, '');
  // Il numero delle schede è già sopra: nel riassunto solo settore e ordine
  await expect(page.locator('#filters-summary')).toHaveText(`${secLabel} · Nome`);
  await expect(page.locator('#routes-count')).toHaveText(String(n));
  // Esc chiude il pannello
  await page.click('#filters-open');
  await page.keyboard.press('Escape');
  await expect(page.locator('#sector-select')).toBeHidden();
});

test('elenco: presentazione del settore scelto, chiusa e ricordata', async ({ page }) => {
  const withIntro = sectors.filter(s => (s.data.description || '').trim() || (s.data.warning || '').trim());
  test.skip(!withIntro.length, 'nessun settore con presentazione');
  const sec = withIntro[0];
  const shown = page.locator('[data-sector-intro]:not([hidden])');
  await page.goto('vie/');
  await expect(shown).toHaveCount(0);
  await page.goto(`vie/?settore=${sec.id}`);
  await expect(shown).toHaveCount(1);
  const intro = page.locator(`[data-sector-intro="${sec.id}"]`);
  await expect(intro).toHaveAttribute('open', '');
  await expect(intro).toContainText(sec.data.name);
  await intro.locator('summary').click();
  await expect(intro).not.toHaveAttribute('open', '');
  // La chiusura si salva un attimo dopo il tocco: si ricarica solo dopo
  await expect.poll(() => page.evaluate(k => localStorage.getItem(k), `${storageId}_sector_intro_closed`)).toBe('true');
  await page.reload();
  await expect(intro).toBeVisible();
  await expect(intro).not.toHaveAttribute('open', '');
  await page.click('#filters-open');
  await page.selectOption('#sector-select', 'all');
  await expect(shown).toHaveCount(0);
});

test('scheda: tiri, schizzo, lightbox, navigazione', async ({ page }) => {
  const r = routeWithPitches;
  await page.goto('vie/');
  await page.locator(`[data-route-card][data-route-id="${r.id}"] h2 a`).click();
  await expect(page).toHaveURL(new RegExp(`via/${r.id}/$`));
  await expect(page).toHaveTitle(`${r.data.name} (${r.data.gradeMax}) — ${guide.shortTitle}`);
  // Relazione a percorso: attacco, tutti i tiri con la descrizione, discesa
  await expect(page.locator('[data-pitch]')).toHaveCount(r.data.pitches.length);
  await expect(page.locator('[data-descent]')).toBeVisible();
  await expect(page.locator('[data-pitch-progress]')).toHaveText(`0 di ${r.data.pitches.length}`);
  // Tocco sul titolo: il tiro si evidenzia (di nuovo: si toglie)
  await page.click('[data-pitch-select="1"]');
  await expect(page.locator('[data-pitch="1"]')).toHaveClass(/is-selected/);
  await expect(page.locator('[data-pitch-select="1"]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-pitch-toggle="1"]');
  await expect(page.locator('[data-pitch-toggle="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-pitch="1"]')).toHaveClass(/is-done/);
  await expect(page.locator('[data-pitch-progress]')).toHaveText(`1 di ${r.data.pitches.length}`);
  await page.click('[data-pitch-select="1"]');
  await expect(page.locator('[data-pitch="1"]')).not.toHaveClass(/is-selected/);
  // Anche un tocco sulla descrizione del tiro lo evidenzia (e lo toglie)
  const desc = page.locator('[data-pitch="0"] p');
  if (await desc.count()) {
    await desc.click();
    await expect(page.locator('[data-pitch="0"]')).toHaveClass(/is-selected/);
    await desc.click();
    await expect(page.locator('[data-pitch="0"]')).not.toHaveClass(/is-selected/);
  }
  // Settore senza il numero dell'itinerario davanti
  await expect(page.locator('header .text-orange-700').first()).not.toHaveText(/^\s*\d/);
  // Materiale e (se c'è) come arrivare in fondo
  await expect(page.locator('#materiale')).toBeVisible();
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

test('foto ingrandita: con la rete arriva la piena risoluzione, fuori dal download offline', async ({ page, request }) => {
  await page.goto('via/via-placche/');
  const fig = page.locator('figure[data-lightbox-full]').first();
  test.skip(!(await fig.count()), 'nessuna foto più larga di 1400 px');
  const [base, full] = await fig.evaluate(f => [f.dataset.lightbox, f.dataset.lightboxFull]);
  expect(full).not.toBe(base);
  await fig.click();
  await expect(page.locator('#photo-lightbox')).toBeVisible();
  await expect.poll(() => page.$eval('#lightbox-img', i => new URL(i.src).pathname)).toBe(full);
  const offline = await (await request.get('offline-images.json')).json();
  const list = JSON.stringify(offline);
  expect(list).toContain(base);
  expect(list).not.toContain(full);
});

test('schizzo: varianti descritte con bollino, elenco sotto i tiri e linea evidenziata', async ({ page }) => {
  test.skip(!routeWithVariant, 'nessuna via con una variante descritta');
  const r = routeWithVariant;
  const named = r.data.sketchParts.flatMap(p => (p.lines || []).filter(l => l.kind === 'variante' && l.name));
  await page.goto(`via/${r.id}/`);
  const cards = page.locator('[data-variant-card]');
  await expect(cards).toHaveCount(named.length);
  await expect(cards.first()).toContainText('V1');
  await expect(cards.first()).toContainText(named[0].name);
  if (named[0].from) await expect(cards.first()).toContainText(`parte da ${named[0].from}`);
  await expect(page.locator('[data-sketch] [data-variant-badge="0"]').first()).toBeAttached();
  // Toccata nell'elenco: la linea si evidenzia; di nuovo: si spegne
  await page.click('[data-variant-select="0"]');
  await expect(cards.first()).toHaveClass(/is-selected/);
  await expect(page.locator('[data-sketch] path[data-variant="0"].is-on').first()).toBeAttached();
  await page.click('[data-variant-select="0"]');
  await expect(page.locator('[data-sketch] path[data-variant="0"].is-on')).toHaveCount(0);
  // Anche nella scheda da stampare
  await page.goto(`via/${r.id}/stampa/`);
  await expect(page.locator('.ps-variants li').first()).toContainText(`V1 · ${named[0].name}`);
});

test('schizzo: sosta → tiro, tiri saliti, "sei qui" e tutto schermo', async ({ page }) => {
  const r = routeWithSketch;
  test.skip(!r, 'nessuna via con lo schizzo');
  const soste = r.data.sketchParts[0].stations.filter(s => s.kind === 'sosta' && Number.isInteger(s.pitchIndex));
  const [first, second] = soste.map(s => s.pitchIndex).sort((a, b) => a - b);
  await page.goto(`via/${r.id}/`);
  const sketch = page.locator('[data-sketch]');
  await expect(sketch.getByRole('img', { name: `Schizzo di ${r.data.name}` })).toBeVisible();
  await expect(sketch.locator('[data-legend="sosta"]')).toBeVisible();
  // Tocco su una sosta: si apre il tiro che finisce lì
  await sketch.locator(`.sketch-station[data-sketch-pitch="${second}"] .sketch-dot`).click();
  await expect(page.locator(`[data-pitch="${second}"]`)).toHaveClass(/is-selected/);
  await expect(sketch.locator(`.sketch-station[data-sketch-pitch="${second}"]`)).toHaveClass(/is-open/);
  // Il tiro scelto si vede sullo schizzo: tratto giallo
  const selSeg = sketch.locator(`path[data-seg="${second}"]`);
  if (await selSeg.count()) expect(await selSeg.evaluate(p => getComputedStyle(p).stroke)).toBe('rgb(250, 204, 21)');
  await page.click(`[data-pitch-select="${second}"]`);
  // Primo tiro spuntato: tratto grigio, spunta sulla sosta, "sei qui" che pulsa
  await page.click(`[data-pitch-toggle="${first}"]`);
  const st = sketch.locator(`.sketch-station[data-sketch-pitch="${first}"]`);
  await expect(st).toHaveClass(/is-done/);
  await expect(st).toHaveClass(/is-here/);
  await expect(st.locator('.sketch-here')).toBeVisible();
  await expect(sketch.locator('[data-sketch-here]')).toContainText('Sei alla sosta');
  await expect(sketch.locator('[data-legend="saliti"]')).toBeVisible();
  const seg = sketch.locator(`path[data-seg="${first}"]`);
  if (await seg.count()) expect(await seg.evaluate(p => getComputedStyle(p).stroke)).toBe('rgb(214, 211, 209)');
  // Tutto schermo: zoom, tocco su una sosta, spunta da lì, chiusura con Esc
  const viewport = page.locator('meta[name="viewport"]');
  await page.click('[data-sketch-full-open]');
  const full = page.locator('dialog[data-sketch-full]');
  await expect(full).toBeVisible();
  // Su iPhone la pagina non si ingrandisce col pizzico: i pulsanti restano dentro lo schermo
  await expect(viewport).toHaveAttribute('content', /maximum-scale=1\.0/);
  for (const sel of ['[data-sketch-full-close]', '[data-sketch-zoom="in"]']) {
    const b = await full.locator(sel).boundingBox();
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize().width);
  }
  await expect(full.locator('[data-sketch-full-title]')).toContainText(r.data.name);
  await expect(full.locator('[data-full-pitch]').first()).toBeVisible();
  await full.locator('[data-sketch-zoom="in"]').click();
  await expect.poll(() => full.locator('[data-sketch-full-canvas]').evaluate(c => new DOMMatrix(getComputedStyle(c).transform).a)).toBeGreaterThan(1.2);
  await full.locator(`[data-full-pitch="${second}"]`).click();
  await expect(full.locator('[data-sketch-full-info]')).toContainText(r.data.pitches[second].num);
  await full.locator(`[data-full-tick="${second}"]`).click();
  await expect(page.locator(`[data-pitch-toggle="${second}"]`)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(full).toBeHidden();
  await expect(viewport).not.toHaveAttribute('content', /maximum-scale/);
  await expect(sketch.locator(`.sketch-station[data-sketch-pitch="${second}"]`)).toHaveClass(/is-done/);
});

// Tocco un po' accanto a metà di una linea dello schizzo (le linee sono sottili: si prendono anche col dito)
async function tapLine(page, sel, off = 4) {
  const line = page.locator(`${sel}:visible`).first();
  // Al centro dello schermo: in alto la barra della guida coprirebbe la linea
  await line.evaluate(p => p.scrollIntoView({ block: 'center' }));
  const pt = await line.evaluate(p => {
    const q = p.getPointAtLength(p.getTotalLength() / 2);
    const m = p.getScreenCTM();
    return { x: q.x * m.a + q.y * m.c + m.e, y: q.x * m.b + q.y * m.d + m.f };
  });
  await page.mouse.click(pt.x + off, pt.y);
}

test('schizzo: toccata la linea di un tiro o di una variante si evidenzia, anche a tutto schermo', async ({ page }) => {
  const r = routeWithSketch;
  test.skip(!r, 'nessuna via con lo schizzo');
  await page.goto(`via/${r.id}/`);
  const sketch = page.locator('[data-sketch]');
  const hits = sketch.locator('.sketch-hit[data-hit-seg]:visible');
  test.skip(!(await hits.count()), 'lo schizzo non ha tratti per tiro');
  const i = Number(await hits.nth(Math.min(1, (await hits.count()) - 1)).getAttribute('data-hit-seg'));
  await tapLine(page, `[data-sketch] .sketch-hit[data-hit-seg="${i}"]`);
  await expect(page.locator(`[data-pitch="${i}"]`)).toHaveClass(/is-selected/);
  expect(await sketch.locator(`path[data-seg="${i}"]:visible`).first().evaluate(p => getComputedStyle(p).stroke)).toBe('rgb(250, 204, 21)');
  // A tutto schermo: la linea toccata mostra il tiro; di nuovo: lo toglie
  await page.click('[data-sketch-full-open]');
  const full = page.locator('dialog[data-sketch-full]');
  await expect(full).toBeVisible();
  await tapLine(page, `dialog[data-sketch-full] .sketch-hit[data-hit-seg="${i}"]`);
  await expect(full.locator('[data-sketch-full-info]')).toContainText(r.data.pitches[i].num);
  await expect(full.locator(`[data-full-pitch="${i}"]`)).toHaveAttribute('aria-pressed', 'true');
  await tapLine(page, `dialog[data-sketch-full] .sketch-hit[data-hit-seg="${i}"]`);
  await expect(full.locator('[data-sketch-full-info]')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(full).toBeHidden();
  // Variante: toccata la sua linea si accende e la sua scheda si evidenzia
  if (!routeWithVariant) return;
  if (routeWithVariant.id !== r.id) await page.goto(`via/${routeWithVariant.id}/`);
  // Resta scelto solo l'ultimo elemento toccato: prima un tiro, poi la variante, poi di nuovo il tiro
  const k = Number(await page.locator('[data-pitch-select]').first().getAttribute('data-pitch-select'));
  await page.click(`[data-pitch-select="${k}"]`);
  await expect(page.locator(`[data-pitch="${k}"]`)).toHaveClass(/is-selected/);
  await tapLine(page, '[data-sketch] .sketch-hit[data-hit-variant="0"]', 3);
  await expect(page.locator('[data-variant-card]').first()).toHaveClass(/is-selected/);
  await expect(page.locator('[data-sketch] path[data-variant="0"].is-on').first()).toBeAttached();
  await expect(page.locator('[data-pitch].is-selected')).toHaveCount(0);
  await expect(page.locator('[data-sketch] .sketch-station.is-open')).toHaveCount(0);
  await page.click(`[data-pitch-select="${k}"]`);
  await expect(page.locator(`[data-pitch="${k}"]`)).toHaveClass(/is-selected/);
  await expect(page.locator('[data-variant-card].is-selected')).toHaveCount(0);
  await expect(page.locator('[data-sketch] path[data-variant].is-on')).toHaveCount(0);
  // Anche dall'elenco: la variante toccata spegne il tiro
  await page.click('[data-variant-select="0"]');
  await expect(page.locator('[data-pitch].is-selected')).toHaveCount(0);
});

test('schizzo in più parti: il tiro scelto nella relazione apre la sua parte', async ({ page }) => {
  const r = multipitch.find(x => (x.data.sketchParts || []).filter(p => (p.stations || []).some(s => Number.isInteger(s.pitchIndex))).length > 1);
  test.skip(!r, 'nessuna via con lo schizzo in più parti');
  const k = r.data.sketchParts.findIndex((p, i) => i > 0 && (p.stations || []).some(s => Number.isInteger(s.pitchIndex)));
  const i = r.data.sketchParts[k].stations.find(s => Number.isInteger(s.pitchIndex)).pitchIndex;
  await page.goto(`via/${r.id}/`);
  await page.locator(`[data-pitch-select="${i}"]`).click();
  await expect(page.locator(`.sketch-station[data-sketch-pitch="${i}"]`).first()).toBeVisible();
  await expect(page.locator(`.sketch-station[data-sketch-pitch="${i}"]`).first()).toHaveClass(/is-open/);
});

test('schizzo con foto e disegno: tasto per passare dall\'una all\'altro, anche a tutto schermo, ricordato', async ({ page }) => {
  const r = multipitch.find(x => (x.data.sketchParts || []).some(p => p.photo && p.wall?.show === 'entrambi' && ((p.wall.zones || []).length || (p.wall.lines || []).length)));
  test.skip(!r, 'Nessuna via con foto e disegno insieme');
  const k = r.data.sketchParts.filter(p => p.photo || (p.route || []).length || (p.stations || []).length).findIndex(p => p.wall?.show === 'entrambi');
  const start = r.data.sketchParts.find(p => p.wall?.show === 'entrambi').wall.start === 'disegno' ? 'disegno' : 'foto';
  const other = start === 'foto' ? 'disegno' : 'foto';
  await page.goto(`via/${r.id}/`);
  if (k > 0) await page.click(`[data-sketch-tab="${k}"]`);
  const fig = page.locator(`[data-sketch-part="${k}"]`);
  const sw = page.locator('[data-sketch] [data-sketch-view-switch]');
  await expect(sw.locator(`[data-sketch-view-btn="${start}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(fig.locator(`[data-sketch-view="${start}"]`)).toBeVisible();
  await expect(fig.locator(`[data-sketch-view="${other}"]`)).toBeHidden();
  await sw.locator(`[data-sketch-view-btn="${other}"]`).click();
  await expect(fig.locator(`[data-sketch-view="${other}"]`)).toBeVisible();
  await expect(fig.locator(`[data-sketch-view="${start}"]`)).toBeHidden();
  await expect(fig.locator('[data-sketch-view="disegno"] g.sketch-wall')).toHaveCount(1);
  // A tutto schermo: stessa vista e stesso tasto
  await page.click('[data-sketch-full-open]');
  const full = page.locator('[data-sketch-full]');
  await expect(full.locator('[data-sketch-full-view]')).toBeVisible();
  await expect(full.locator(`[data-sketch-full-canvas] [data-sketch-view="${other}"]`)).toBeVisible();
  await full.locator(`[data-sketch-full-view] [data-sketch-view-btn="${start}"]`).click();
  await expect(full.locator(`[data-sketch-full-canvas] [data-sketch-view="${start}"]`)).toBeVisible();
  await full.locator('[data-sketch-full-close]').click();
  await expect(fig.locator(`[data-sketch-view="${start}"]`)).toBeVisible();
  // La scelta resta quando si riapre la scheda
  await sw.locator(`[data-sketch-view-btn="${other}"]`).click();
  await page.reload();
  if (k > 0) await page.click(`[data-sketch-tab="${k}"]`);
  await expect(fig.locator(`[data-sketch-view="${other}"]`)).toBeVisible();
});

test('vecchi link, introduzione e pagina 404', async ({ page }) => {
  const last = routes[routes.length - 1];
  await page.goto(`./#/via/${last.id}`);
  await expect(page).toHaveURL(new RegExp(`via/${last.id}/$`));
  const ch = chapters[chapters.length - 1];
  await page.goto(`introduzione/#${ch.id}`);
  await expect(page.locator(`[id="${ch.id}"] h2`)).toHaveText(ch.data.title);
  if (guide.bibliography?.some(b => /\*/.test(b))) await expect(page.locator('#bibliografia em').first()).toBeVisible();
  page.removeAllListeners('pageerror');
  const res = await page.goto('via/non-esiste/');
  expect(res.status()).toBe(404);
  await expect(page.locator('h1')).toContainText('non esiste');
});

test('offline: pagine mai visitate, foto e mappe scaricate, pannello di stato', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // Pagine salvate, foto e mappe ancora no
  await expect(page.locator('#offline-label')).toHaveText('Copia parziale');
  await page.click('#offline-status-badge');
  const dialog = page.locator('#offline-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-offline-pages]')).toHaveText('✓ Salvate');
  await expect(dialog.locator('[data-offline-tiles]')).toHaveText(/^0\/\d+$/);
  await dialog.locator('form button').click();
  // «Scarica per l'offline» sta nella linguetta Guida della Home
  await page.locator('[data-home-tab="guida"]').click();
  await page.click('#offline-photos-btn');
  await expect(page.locator('#offline-photos-label')).toHaveText(/^✓/, { timeout: 90_000 });
  await expect(page.locator('#offline-label')).toHaveText('Pronta offline');
  const tiles = await page.evaluate(async n => ({
    list: (await (await fetch('offline-tiles.json')).json()).length,
    saved: (await (await caches.open(n)).keys()).length,
  }), `${storageId}-tiles-offline-v1`);
  expect(tiles.list).toBeGreaterThan(0);
  expect(tiles.saved).toBe(tiles.list);
  await page.click('#offline-status-badge');
  await expect(dialog.locator('[data-offline-tiles]')).toHaveText(`${tiles.list}/${tiles.list}`);
  await expect(dialog.locator('[data-offline-tiles]')).toHaveAttribute('data-ok', 'true');
  await dialog.locator('form button').click();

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
  await expect(page.locator('#offline-label')).toHaveText('Senza rete');
  const sec = sectors[0].id;
  await page.goto(`vie/?settore=${sec}`);
  await expect(page.locator('[data-route-card]:not([data-hidden])')).toHaveCount(countBy(d => d.sector === sec));
  // Mappa dell'avvicinamento senza rete: i riquadri scaricati si vedono
  if (routeWithMapy) {
    await page.goto(`via/${routeWithMapy.id}/`);
    await expect.poll(async () => page.$$eval('[data-approach-map] .leaflet-tile', ts => ts.length && ts.every(t => t.complete && t.naturalWidth > 0)), { timeout: 10_000 }).toBe(true);
  }
  await context.setOffline(false);
});

test('offline con la rete che cade: download interrotto, doppio tocco, errori del server, pagine nuove', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // pagina controllata dal service worker
  const photos = await page.evaluate(async () => (await (await fetch('offline-images.json')).json()));
  test.skip(photos.length < 2, 'servono almeno due foto');
  // Una foto non arriva (rete caduta proprio lì); si conta quante volte si chiedono i riquadri
  const lost = photos[1];
  const isLost = url => url.pathname === lost; // stessa funzione per route e unroute
  await context.route(isLost, r => r.abort('internetdisconnected'));
  let tileRequests = 0;
  // solo le richieste del download (fetch), non i riquadri della mappa mostrata in pagina
  page.on('request', req => { if (req.resourceType() === 'fetch' && /tile\.opentopomap\.org|arcgisonline\.com/.test(req.url())) tileRequests++; });
  // Doppio tocco: parte un solo download
  await page.locator('[data-home-tab="guida"]').click();
  await page.locator('#offline-photos-btn').dblclick();
  await expect(page.locator('#offline-photos-label')).toHaveText(/Completa la copia offline \(1 file mancanti\)/, { timeout: 90_000 });
  await expect(page.locator('#offline-label')).toHaveText('Copia parziale');
  const tilesTotal = await page.evaluate(async () => (await (await fetch('offline-tiles.json')).json()).length);
  expect(tileRequests).toBeLessThanOrEqual(tilesTotal);
  // La foto mancante non è stata sostituita da un'altra misura della stessa foto
  const stored = await page.evaluate(async ([u, n]) => !!(await (await caches.open(n)).match(new URL(u, location.href).href)), [lost, `${storageId}-images-v2`]);
  expect(stored).toBe(false);
  await page.click('#offline-status-badge');
  await expect(page.locator('#offline-dialog [data-offline-photos]')).toHaveText(`${photos.length - 1}/${photos.length}`);
  await page.locator('#offline-dialog form button').click();
  await context.unroute(isLost);

  // Errore momentaneo del server: si vede la copia salvata, non la pagina d'errore
  const r = routes[0];
  await context.route(new RegExp(`/via/${r.id}/$`), route => route.fulfill({ status: 503, body: 'Servizio non disponibile' }));
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('h1')).toHaveText(r.data.name);
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, rt => rt.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG_1PX }));
  await context.route(/goatcounter\.com|gc\.zgo\.at/, rt => rt.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());

  // Una pagina di una versione più nuova arrivata dalla rete non sostituisce la copia salvata
  // (i suoi CSS e script non sarebbero nella copia offline)
  await context.route(new RegExp(`/via/${r.id}/$`), route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>x</title><h1>Versione nuova</h1><link rel="stylesheet" href="_astro/non-esiste.css">' }));
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('h1')).toHaveText('Versione nuova');
  await context.unroute(new RegExp(`/via/${r.id}/$`));
  await context.setOffline(true);
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('h1')).toHaveText(r.data.name);
  await expect(page.locator('header.site-header')).toHaveCSS('background-color', 'rgb(28, 25, 23)');
  await context.setOffline(false);
});

test('offline: un PDF mai aperto mostra un messaggio invece della pagina bianca', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  // Il documento del metodo (o qualunque PDF non ancora salvato), aperto come pagina
  await page.goto('docs/metodologia-condizioni-roccia.pdf');
  await expect(page.locator('h1')).toHaveText('Senza rete il documento non si apre');
  await expect(page.locator('p')).toHaveText('Riprova quando hai campo.');
  // «Torna alla guida» riporta alla Home salvata sul telefono
  await page.getByRole('link', { name: 'Torna alla guida' }).click();
  await expect(page.locator('[data-home-tab="guida"]')).toBeVisible();
  // Chi chiede il PDF dal codice (condivisione della scheda) riceve un errore, non la pagina
  const status = await page.evaluate(async () => (await fetch('docs/metodologia-condizioni-roccia.pdf').catch(() => null))?.status ?? 0);
  expect(status === 0 || status === 504).toBe(true);
  await context.setOffline(false);
});

test('tema scuro: selettore automatico → scuro → chiaro, ricordato', async ({ page }) => {
  await page.goto('./');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme-pref', 'auto');
  // Sul telefono il tema sta nel menu ⋯, che resta aperto
  await page.click('#more-menu-btn');
  await page.click('[data-more-theme]');
  await expect(page.locator('[data-more-theme-label]')).toHaveText('Scuro');
  await expect(page.locator('#more-menu')).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(12, 10, 9)');
  await page.goto('vie/');
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('[data-route-card]').first()).toHaveCSS('background-color', 'rgb(28, 25, 23)');
  await page.click('#more-menu-btn');
  await page.click('[data-more-theme]');
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('filtri avanzati: grado e esposizione, anche dall\'indirizzo', async ({ page }) => {
  const min = gradeIndex('6a'), max = gradeIndex('6c+');
  const expected = routes.filter(r => inRange(r.data, min, max)).length;
  await page.goto('vie/');
  await page.click('#filters-open');
  await page.locator('#advanced-filters summary').click();
  await page.selectOption('#grade-min', String(min));
  await page.selectOption('#grade-max', String(max));
  const visible = page.locator('[data-route-card]:not([data-hidden])');
  await expect(visible).toHaveCount(expected);
  await expect(page).toHaveURL(new RegExp(`gmin=${min}&gmax=${max}`));
  await page.click('[data-exposure-filter="O"]');
  const withWest = routes.filter(r => inRange(r.data, min, max) && /ovest/i.test(r.data.exposure)).length;
  await expect(visible).toHaveCount(withWest);
  await page.reload();
  await expect(visible).toHaveCount(withWest);
  await expect(page.locator('#filters-badge')).toBeVisible();
  await page.click('#filters-open');
  await expect(page.locator('#advanced-count')).toContainText('attivi');
  await page.click('#advanced-reset');
  await expect(visible).toHaveCount(routes.length);
});

test('difficoltà complessiva: nella scheda, sulla card e nel filtro dell\'elenco', async ({ page }) => {
  const withOverall = multipitch.filter(r => r.data.overallGrade);
  test.skip(!withOverall.length, 'Nessuna via con la difficoltà complessiva');
  const r = withOverall[0];
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('header [data-overall]')).toContainText(r.data.overallGrade);
  // Campi vuoti: non compaiono (niente «—»)
  if (!r.data.beauty) await expect(page.locator('[data-beauty]')).toHaveCount(0);
  if (!r.data.checkedOn) await expect(page.locator('[data-checked-on]')).toHaveCount(0);
  await expect(page.locator('#materiale dd', { hasText: /^—$/ })).toHaveCount(0);
  if (!r.data.rope) await expect(page.locator('#materiale dt', { hasText: 'Corda' })).toHaveCount(0);

  const cls = overallClass(r.data.overallGrade);
  const expected = routes.filter(x => x.data.type === 'multipitch' && overallClass(x.data.overallGrade) === cls).length;
  await page.goto('vie/');
  await expect(page.locator(`[data-route-card][data-route-id="${r.id}"]`)).toContainText(r.data.overallGrade);
  await page.click('#filters-open');
  await page.locator('#advanced-filters summary').click();
  await page.click(`[data-overall-filter="${cls}"]`);
  const visible = page.locator('[data-route-card]:not([data-hidden])');
  await expect(visible).toHaveCount(expected);
  await expect(page).toHaveURL(new RegExp(`dc=${cls}`));
  await page.reload();
  await expect(visible).toHaveCount(expected);
  await page.click('#filters-open');
  await expect(page.locator('[data-overall-filter="' + cls + '"]')).toHaveAttribute('aria-pressed', 'true');
  // Stelle minime: solo le schede con il voto
  await page.selectOption('#beauty-min', '1');
  await expect(visible).toHaveCount(routes.filter(x => x.data.beauty && overallClass(x.data.overallGrade) === cls && x.data.type === 'multipitch').length);
  await expect(page).toHaveURL(/stelle=1/);
  await page.click('#advanced-reset');
  await expect(visible).toHaveCount(routes.length);
});

test('falesia: gradi dalla più facile alla più difficile e grafico che filtra l\'elenco', async ({ page }) => {
  test.skip(!cragWithRoutes, 'nessuna falesia con elenco vie');
  const r = cragWithRoutes;
  const stats = cragStats(r.data.cragRoutes);
  await page.goto(`via/${r.id}/`);
  await expect(page).toHaveTitle(`${r.data.name} (${rangeLabel(stats)}) — ${guide.shortTitle}`);
  await expect(page.locator('[data-crag-range]')).toContainText(stats.easiest.name);
  await expect(page.locator('[data-crag-range]')).toContainText(stats.hardest.name);
  await expect(page.locator('[data-grade-bar]')).toHaveCount(stats.bars.length);
  const rows = page.locator('[data-crag-row]:visible');
  await expect(rows).toHaveCount(r.data.cragRoutes.length);
  const bar = stats.bars.find(b => b.count > 0);
  await page.locator(`[data-grade-bar="${bar.index}"]`).click();
  await expect(page.locator(`[data-grade-bar="${bar.index}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(bar.count);
  await expect(page.locator('[data-crag-title]')).toHaveText(`Vie di ${bar.grade} (${bar.count})`);
  await page.click('[data-crag-clear]');
  await expect(rows).toHaveCount(r.data.cragRoutes.length);
  await expect(page.locator('[data-crag-clear]')).toBeHidden();
});

test('falesia: settori con vie numerate, filtro dell\'elenco e scheda del settore', async ({ page }) => {
  test.skip(!cragWithSectors, 'nessuna falesia con settori');
  const r = cragWithSectors;
  const sectors = cragSectorList(r.data).filter(s => !s.other);
  await page.goto(`via/${r.id}/`);
  const btns = page.locator('[data-sector-btn]');
  await expect(btns).toHaveCount(cragSectorList(r.data).length);
  // Titoli dei settori nell'elenco e vie numerate da 1 dentro ogni settore
  await expect(page.locator('[data-sector-head]')).toHaveCount(cragSectorList(r.data).length);
  const s = sectors[1] || sectors[0];
  const rowsOf = page.locator(`[data-crag-row][data-sector="${s.key}"]`);
  await expect(rowsOf.first().locator('.crag-num')).toHaveText('1');
  await expect(rowsOf.last().locator('.crag-num')).toHaveText(String(s.routes.length));
  // Toccando il settore restano solo le sue vie e compare la sua scheda
  await page.click(`[data-sector-btn="${s.key}"]`);
  await expect(page.locator(`[data-sector-btn="${s.key}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-crag-row]:visible')).toHaveCount(s.routes.length);
  await expect(page.locator(`[data-sector-card="${s.key}"]`)).toBeVisible();
  await expect(page.locator('[data-crag-title]')).toHaveText(`${s.name} (${s.routes.length})`);
  // Spunta: il settore conta le vie salite
  await rowsOf.first().locator('[data-toggle-completed]').click();
  await expect(page.locator(`[data-sector-btn="${s.key}"] [data-progress-text]:visible`)).toHaveText(`1/${s.routes.length}`);
  await page.click('[data-sector-clear]');
  await expect(page.locator('[data-crag-row]:visible')).toHaveCount(r.data.cragRoutes.length);
  await expect(page.locator('[data-sector-card]:visible')).toHaveCount(0);
});

test('falesia: foto del settore con le vie numerate, collegate all\'elenco e a tutto schermo', async ({ page }) => {
  const found = routes.filter(x => x.data.type === 'falesia').flatMap(x => cragSectorList(x.data).filter(s => s.photo && topoLines(s).length).map(s => ({ r: x, s })))[0];
  test.skip(!found, 'nessun settore con vie disegnate sulla foto');
  const { r, s } = found;
  const lines = topoLines(s);
  await page.goto(`via/${r.id}/`);
  await page.click(`[data-sector-btn="${s.key}"]`);
  const fig = page.locator(`[data-topo="${s.key}"]`);
  await expect(fig).toBeVisible();
  await expect(fig.locator('[data-topo-route]')).toHaveCount(lines.length);
  await expect(fig.locator('.topo-num-text').first()).toHaveText(String(lines[0].num));
  // Numero toccato: si accende la riga della via
  await fig.locator(`[data-topo-route="${lines[0].index}"] .topo-num`).click();
  await expect(page.locator(`[data-crag-index="${lines[0].index}"]`)).toHaveClass(/is-topo-on/);
  // Via spuntata: grigia anche sulla foto
  await page.locator(`[data-crag-index="${lines[0].index}"] [data-toggle-completed]`).click();
  await expect(fig.locator(`[data-topo-route="${lines[0].index}"]`)).toHaveClass(/is-done/);
  // Tutto schermo e ritorno
  await fig.locator('[data-topo-full]').click();
  await expect(page.locator('.topo-figure.is-full')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.topo-figure.is-full')).toHaveCount(0);
  await expect(page.locator(`[data-sector-card="${s.key}"] [data-topo]`)).toBeVisible();
});

test('falesia: i progetti hanno una barra rossa nel grafico', async ({ page }) => {
  const r = routes.find(x => x.data.type === 'falesia' && cragStats(x.data.cragRoutes)?.projects);
  test.skip(!r, 'nessuna falesia con progetti');
  const n = cragStats(r.data.cragRoutes).projects;
  await page.goto(`via/${r.id}/`);
  const bar = page.locator('[data-grade-bar="progetto"]');
  await expect(bar).toHaveClass(/band-difficile/);
  await bar.click();
  await expect(page.locator('[data-crag-row]:visible')).toHaveCount(n);
  await expect(page.locator('[data-crag-title]')).toHaveText(`Progetti (${n})`);
});

test('falesia: spunte sulle vie, riepilogo, grafico e «Solo vie da fare»', async ({ page }) => {
  test.skip(!cragWithRoutes, 'nessuna falesia con elenco vie');
  const r = cragWithRoutes;
  const n = r.data.cragRoutes.length;
  await page.goto(`via/${r.id}/`);
  // Niente più "Segna come salita" per tutta la falesia
  await expect(page.locator(`[data-toggle-completed="${r.id}"]`)).toHaveCount(0);
  const summary = page.locator('[data-crag-summary]');
  await expect(summary).toContainText(`0/${n}`);
  const first = page.locator('[data-crag-row]').first();
  await first.locator('[data-toggle-completed]').click();
  await expect(first.locator('[data-toggle-completed]')).toHaveAttribute('aria-pressed', 'true');
  await expect(summary).toContainText(`1/${n}`);
  await expect(summary.locator('[data-crag-next]')).toContainText('La più facile che ti manca');
  // La barra del suo grado mostra 1 salita
  const gi = await first.getAttribute('data-crag-row');
  await expect(page.locator(`[data-grade-bar="${gi}"] [data-bar-label]`)).toHaveText(/^1\//);
  // Solo vie da fare: la via spuntata sparisce
  await page.click('[data-crag-todo]');
  await expect(page.locator('[data-crag-row]:visible')).toHaveCount(n - 1);
  // Il contatore nel menu e l'elenco ricordano la spunta
  await page.reload();
  await expect(page.locator('[data-crag-summary]')).toContainText(`1/${n}`);
  await page.goto('vie/');
  await expect(page.locator(`[data-route-card][data-route-id="${r.id}"] [data-progress-of]`)).toContainText(`1/${n}`);
  await page.click('#only-completed');
  await expect(page.locator('[data-route-card]:not([data-hidden])')).toHaveCount(1);
});

test('le mie salite: totali, vie lunghe, esporta e importa', async ({ page }) => {
  const v = routeWithPitches;
  await page.goto(`via/${v.id}/`);
  await page.click(`[data-toggle-completed="${v.id}"]`);
  await page.goto('salite/');
  await expect(page.locator('[data-total-done]')).toHaveText('1');
  // Al singolare: «1 via salita su …»
  await expect(page.locator('[data-total-label]')).toHaveText(/^via salita su \d+$/);
  await expect(page.locator('[data-backup-status]')).toContainText('Non hai ancora salvato');
  const row = page.locator(`[data-long-row="${v.id}"]`);
  await expect(row.locator('[data-pitch-text]')).toContainText('salita');
  await page.click('[data-long-todo]');
  await expect(row).toBeHidden();
  await page.click('[data-long-todo]');

  // Esporta: scarica il file e segna la data della copia
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#backup-export')]);
  expect(download.suggestedFilename()).toMatch(new RegExp(`^salite-${storageId}-\\d{4}-\\d{2}-\\d{2}\\.json$`));
  const file = JSON.parse(readFileSync(await download.path(), 'utf8'));
  expect(file.completed).toContain(v.id);
  await expect(page.locator('[data-backup-status]')).toContainText('Ultima copia');

  // Togli la spunta, poi importa il file con «Unisci»
  await row.locator('[data-toggle-completed]').click();
  await expect(page.locator('[data-total-done]')).toHaveText('0');
  await page.setInputFiles('#backup-file', { name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.locator('#import-dialog')).toContainText('1 nuova');
  await page.click('#import-dialog button[value="merge"]');
  await expect(page.locator('[data-total-done]')).toHaveText('1');
  await expect(row.locator('[data-toggle-completed]')).toHaveAttribute('aria-pressed', 'true');

  // «Sostituisci», poi un altro file annullato con Esc: le salite non cambiano
  await page.setInputFiles('#backup-file', { name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await page.click('#import-dialog button[value="replace"]');
  await expect(page.locator('[data-total-done]')).toHaveText('1');
  // Come i browser che con Esc lasciano la scelta precedente (Chrome la azzera da solo):
  // Esc chiude senza toccare returnValue, così il test vede se la pagina la azzera
  await page.evaluate(() => {
    document.addEventListener('cancel', e => { e.preventDefault(); e.target.close(); }, true);
  });
  await page.setInputFiles('#backup-file', { name: 'vuota.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, completed: [], pitches: {} })) });
  await expect(page.locator('#import-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#import-dialog')).toBeHidden();
  await expect(page.locator('[data-total-done]')).toHaveText('1');

  // Un file sbagliato non cambia nulla
  await page.setInputFiles('#backup-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(page.locator('#toast-message')).toContainText('non è una copia');
  await expect(page.locator('[data-total-done]')).toHaveText('1');
});

test('come si usa: istruzioni per installare sulla Home, dalla linguetta Guida', async ({ page }) => {
  await page.goto('./');
  await page.locator('[data-home-tab="guida"]').click();
  await page.locator('[data-home-install]').click();
  await expect(page).toHaveURL(/aiuto\/#installa$/);
  // Su iPhone si apre la scheda iPhone con il passo "Aggiungi alla schermata Home"
  await expect(page.locator('#tab-iphone')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#panel-iphone')).toContainText('Aggiungi alla schermata Home');
  await page.click('#tab-android');
  await expect(page.locator('#panel-android')).toBeVisible();
  await expect(page.locator('#panel-iphone')).toBeHidden();
  // Le sezioni si aprono anche da link diretto
  await page.goto('aiuto/#salite');
  await expect(page.locator('details#salite')).toHaveAttribute('open', '');
  // La scheda della via rimanda alla sezione su stampa e PDF, che si apre
  await page.locator('details#via summary').click();
  await page.locator('details#via a[href="#stampa"]').click();
  await expect(page.locator('details#stampa')).toHaveAttribute('open', '');
  await expect(page.locator('details#stampa')).toContainText('Salva, stampa o condividi');
  // Il pulsante "Installa" in alto porta alle istruzioni
  await page.goto('vie/');
  await page.click('#install-app-btn');
  await expect(page).toHaveURL(/aiuto\/#installa$/);
});

test('avvicinamento: mappa con parcheggio, attacco, Mapy.cz e «Dove sono»', async ({ page, context }) => {
  test.skip(!routeWithMapy, 'nessuna scheda con parcheggio e attacco preciso');
  const r = routeWithMapy;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: r.data.gps.lat - 0.001, longitude: r.data.gps.lng });
  await page.goto(`via/${r.id}/`);
  const map = page.locator('[data-approach-map]');
  await expect(map).toBeVisible();
  await expect(map.locator('.leaflet-marker-icon')).toHaveCount(2); // parcheggio e attacco
  const mapy = page.locator('[data-approach-mapy]');
  const href = new URL(await mapy.getAttribute('href'));
  expect(href.hostname).toBe('mapy.com');
  expect(href.searchParams.get('end')).toBe(`${r.data.gps.lng},${r.data.gps.lat}`);
  expect(href.searchParams.get('routeType')).toBe('foot_hiking');
  await expect(page.locator('[data-approach-parking]')).toHaveAttribute('href', /google\.com\/maps\/dir/);
  // Dove sono: posizione simulata a circa 110 m dall'attacco
  await page.click('[data-approach-locate]');
  await expect(page.locator('[data-locate-status]')).toContainText(/Sei a circa \d+ m dall'attacco/);
  await expect(page.locator('[data-approach-locate]')).toHaveAttribute('aria-pressed', 'true');
  await page.click('[data-approach-locate]');
  await expect(page.locator('[data-locate-status]')).toBeHidden();
  // Satellite
  await page.click('[data-approach-layer="sat"]');
  await expect(page.locator('[data-approach-layer="sat"]')).toHaveAttribute('aria-pressed', 'true');
});

test('discesa: sentiero di discesa sulla mappa e nella relazione', async ({ page }) => {
  test.skip(!routeWithDescent, 'nessuna via con il sentiero di discesa disegnato');
  await page.goto(`via/${routeWithDescent.id}/`);
  await expect(page.locator('[data-descent-track]')).toContainText('Sentiero di discesa');
  await expect(page.locator('[data-legend-descent]')).toBeVisible();
  await expect(page.locator('[data-approach-map] path.approach-descent')).toHaveCount(1);
  await expect(page.locator('[data-approach-gpx]')).toBeVisible();
});

test('scheda da stampare: tiri da spuntare, codice QR, mappa, PDF e stampa', async ({ page, request }) => {
  const r = routeWithPitches;
  await page.goto(`via/${r.id}/`);
  await expect(page.locator('[data-print-link]')).toHaveAttribute('href', new RegExp(`via/${r.id}/stampa/$`));
  await page.click('[data-print-link]');
  await expect(page).toHaveURL(new RegExp(`via/${r.id}/stampa/$`));
  await expect(page.locator('.ps-title')).toHaveText(r.data.name);
  await expect(page.locator('.ps-pitches li')).toHaveCount(r.data.pitches.length);
  await expect(page.locator('.ps-qr-code svg')).toHaveCount(1);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  // La mappa è pronta (o sono passati 5 secondi): è il segnale che aspetta chi crea i PDF
  await expect(page.locator('html[data-print-ready="true"]')).toHaveCount(1, { timeout: 8000 });
  // Il PDF creato dopo la build: un vero file PDF, che si salva col nome della via
  const pdf = page.locator('[data-print-pdf]');
  await expect(pdf).toHaveAttribute('href', new RegExp(`via/${r.id}/scheda-${r.id}\\.pdf$`));
  const resp = await request.get(await pdf.getAttribute('href'));
  expect(resp.ok()).toBe(true);
  expect((await resp.body()).subarray(0, 5).toString()).toBe('%PDF-');
  // Telefono senza condivisione dei file: il pulsante scarica il PDF
  await expect(pdf).toHaveText(/Scarica il PDF/);
  const [download] = await Promise.all([page.waitForEvent('download'), pdf.click()]);
  expect(download.suggestedFilename()).toBe(`${r.data.name}.pdf`);
  // Se la stampa del browser non si apre (app installata sul telefono) si suggerisce il PDF
  await page.evaluate(() => { window.print = () => {}; });
  await page.click('[data-print-now]');
  await expect(page.locator('[data-print-hint]')).toContainText('Scarica il PDF');
  // In stampa la barra dei comandi sparisce
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-toolbar')).toBeHidden();
  await expect(page.locator('[data-print-sheet]')).toBeVisible();
  await page.emulateMedia({ media: 'screen' });
  // Telefono che sa condividere i file (iPhone, Android): il PDF va al menu del sistema
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.canShare = data => !!data?.files?.length;
    navigator.share = async data => { window.__shared.push(data.files.map(f => ({ name: f.name, type: f.type, size: f.size }))); };
  });
  await page.goto(`via/${r.id}/stampa/`);
  await expect(pdf).toHaveText(/Salva, stampa o condividi/);
  await expect(page.locator('[data-print-hint]')).toContainText('Salva su File');
  await pdf.click();
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  const [shared] = await page.evaluate(() => window.__shared[0]);
  expect(shared.name).toBe(`${r.data.name}.pdf`);
  expect(shared.type).toBe('application/pdf');
  expect(shared.size).toBeGreaterThan(10_000);
  // Falesia: elenco delle vie con le caselle da spuntare
  if (cragWithRoutes) {
    await page.goto(`via/${cragWithRoutes.id}/stampa/`);
    await expect(page.locator('.ps-table tbody tr:not(.ps-sector-row)')).toHaveCount(cragWithRoutes.data.cragRoutes.length);
  }
});

test('intestazione: condividi la guida con un amico (link della home con la campagna)', async ({ page }) => {
  await page.addInitScript(() => {
    window.__shared = [];
    navigator.share = data => { window.__shared.push(data); return Promise.resolve(); };
  });
  await page.goto(`via/${routeWithPitches.id}/`);
  // Sul telefono «Condividi la guida» sta nel menu ⋯
  const btn = page.locator('#more-menu [data-share-guide]');
  await expect(page.locator('header button[data-share-guide][aria-label="Condividi la guida con un amico"]')).toHaveCount(1);
  await page.click('#more-menu-btn');
  await expect(btn).toBeVisible();
  await btn.click();
  const shared = await page.evaluate(() => window.__shared);
  expect(shared).toHaveLength(1);
  const u = new URL(shared[0].url);
  // la guida intera, non la scheda aperta
  expect(u.pathname).toBe(new URL(page.url()).pathname.replace(/via\/.*$/, ''));
  expect(u.searchParams.get('utm_campaign')).toBe('passaparola');
  expect(u.searchParams.get('utm_source')).toBe('amico');
  expect(shared[0].text).toContain(guide.shareText || guide.area);
  // senza condivisione del telefono il link si copia
  await page.evaluate(() => { delete navigator.share; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
  await page.click('#more-menu-btn');
  await btn.click();
  await expect(page.getByText('Link copiato negli appunti!')).toBeVisible();
});

test('contatore visite: icona con il numero in fondo alla pagina e nella scheda', async ({ page, context }) => {
  test.skip(!guide.goatcounter, 'statistiche GoatCounter non configurate');
  const r = routeWithPitches;
  const asked = [], ends = [], starts = [];
  // Risposte come quelle di GoatCounter (numeri con il separatore scelto nelle sue impostazioni)
  await context.route(/goatcounter\.com\/counter\//, route => {
    const u = new URL(route.request().url());
    const path = decodeURIComponent(u.pathname);
    asked.push(path);
    ends.push(u.searchParams.get('end'));
    starts.push(u.searchParams.get('start'));
    const count = path.endsWith('/TOTAL.json') ? '1\u202f234' : '234';
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ count_unique: count, count }) });
  });
  await page.goto(`via/${r.id}/`);
  const total = page.locator('footer [data-visits]');
  await expect(total).toBeVisible();
  await expect(total).toContainText('1.234');
  await expect(total).toHaveAttribute('title', 'Visite alla guida');
  const here = page.locator('main [data-visits]:not(footer [data-visits])');
  await expect(here).toHaveCount(1);
  await expect(here).toContainText('234');
  // La pagina chiesta è quella che GoatCounter registra (il link canonical)
  const canonical = new URL(await page.locator('link[rel="canonical"]').getAttribute('href')).pathname;
  expect(asked).toContain(`/counter/${canonical}.json`);
  // Con la data di fine (dopo oggi) il numero non resta fermo nella memoria di GoatCounter
  const today = new Date().toISOString().slice(0, 10);
  for (const end of ends) expect(end > today, `end=${end}`).toBe(true);
  // inizio a novembre 2026 (prima del conteggio), che cambia ogni ora: numero fresco
  for (const start of starts) expect(start).toMatch(/^2026-11-(0[1-9]|1\d|2[0-4])$/);
  // Senza la spunta su GoatCounter (risposta 403) l'icona resta nascosta
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  // Di nuovo i riquadri di mappa finti: senza, la pagina aspetta i server veri delle mappe
  // e in GitHub Actions a volte non finisce mai di caricarsi
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG_1PX }));
  await context.route(/goatcounter\.com\/counter\//, route => route.fulfill({ status: 403, body: 'Need to enable the setting' }));
  await context.route(/gc\.zgo\.at/, route => route.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  await page.goto(`via/${r.id}/?senza-contatore`);
  await expect(page.locator('h1')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('[data-visits]').first()).toBeHidden();
});

test('avvicinamento: coordinate non precise mostrate come zona indicativa', async ({ page }) => {
  test.skip(!routeWithZone, 'nessuna scheda con coordinate indicative');
  await page.goto(`via/${routeWithZone.id}/`);
  await expect(page.locator('[data-approach]')).toContainText('Zona indicativa');
  await expect(page.locator('[data-approach-mapy]')).toHaveCount(0);
  await expect(page.locator('[data-approach-parking]')).toBeVisible();
});

test('segnalazioni, condivisione e Google', async ({ page, request }) => {
  const r = routeWithPitches;
  await page.goto(`via/${r.id}/`);
  const report = page.getByRole('link', { name: 'Segnala un errore' });
  if (guide.contactEmail) {
    const href = await report.getAttribute('href');
    expect(href).toContain(`mailto:${guide.contactEmail}`);
    expect(decodeURIComponent(href)).toContain(r.data.name);
  } else {
    await expect(report).toHaveCount(0);
  }
  await expect(page.locator('[data-donate]')).toHaveCount(guide.donationUrl ? 1 : 0);
  const og = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(og).toMatch(/^https?:\/\//);
  const ld = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  expect(ld.name).toBe(r.data.name);
  const sitemap = await request.get('sitemap-0.xml');
  expect(sitemap.ok()).toBe(true);
  const xml = await sitemap.text();
  expect(xml).toContain(`/via/${r.id}/`);
  expect(xml).not.toContain('/admin/');
  const withPhoto = routes.find(x => x.data.photo);
  if (withPhoto) {
    await page.goto(`via/${withPhoto.id}/`);
    const srcset = await page.locator('figure[data-lightbox] img').first().getAttribute('srcset');
    expect(srcset.split(',').length).toBeGreaterThan(1);
  }
});
