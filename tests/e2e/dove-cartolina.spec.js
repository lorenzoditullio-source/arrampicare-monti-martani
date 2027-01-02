// Novità v. 2.5 sul telefono: «Dove vado oggi?» nella Home (proposte con sole e meteo,
// finestra del perché, domani con il temporale, tipo ricordato, senza meteo e di sera) e
// «Cartolina della salita» (via lunga e falesia, formati, opzioni, Condividi del telefono,
// link dal Diario, computer senza Condividi).
import { test, expect, devices } from '@playwright/test';
import { routes } from './content.js';
import { storageId } from '../../site-config.mjs';
import { cragClimbIds } from '../../src/lib/climbs.js';
import { postcardFileName } from '../../src/lib/postcard.js';
import { longDay } from '../../src/lib/ascents.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone, timezoneId: 'Europe/Rome' });

// Un sabato d'inverno: due giorni asciutti prima, oggi sereno e fresco, domani temporali
const DAY = '2026-12-12';
const at = hhmm => new Date(`${DAY}T${hhmm}:00+01:00`);
const shift = n => new Date(Date.parse(`${DAY}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const FORECAST = {
  elevation: 600,
  daily: {
    time: [-2, -1, 0, 1, 2].map(shift),
    weather_code: [1, 2, 0, 95, 3],
    temperature_2m_max: [11, 12, 12, 9, 10],
    temperature_2m_min: [2, 3, 3, 4, 2],
    precipitation_probability_max: [0, 5, 5, 90, 20],
    wind_speed_10m_max: [8, 10, 10, 35, 12],
    precipitation_sum: [0, 0, 0, 18, 0.4],
  },
};

test.beforeEach(async ({ context, page }) => {
  // Niente statistiche, mappe o segnalazioni vere; il meteo è quello qui sopra
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|workers\.dev/, r => r.abort());
  // Misure delle stazioni per il calcolo della roccia (ramo «stazioni-meteo»): mai quelle vere
  await context.route(/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/stazioni-meteo\//, r => r.abort());
  await context.route(/api\.open-meteo\.com/, r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(FORECAST) }));
  page.on('pageerror', e => { throw e; });
  // Il menu «Condividi» del telefono: si tiene il file che si sarebbe mandato
  await page.addInitScript(() => {
    navigator.canShare = d => !!d?.files?.length;
    navigator.share = async d => { const f = d.files?.[0]; window.__shared = { n: d.files?.length, name: f?.name, type: f?.type, size: f?.size }; };
  });
});

const key = name => `${storageId}_${name}`;
const todayOf = page => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});
// Salite sul telefono ({ id: { date, partners, role } }), poi ricarica; l'avviso delle novità
// risulta già visto (altrimenti si aprirebbe sopra la cartolina)
async function seed(page, ascents) {
  await page.evaluate(({ ascents, k }) => {
    const intro = localStorage.getItem(k.intro); // benvenuto già letto
    localStorage.clear();
    if (intro) localStorage.setItem(k.intro, intro);
    const news = document.getElementById('news-dialog')?.dataset.news;
    if (news) localStorage.setItem(k.seen, news);
    localStorage.setItem(k.completed, JSON.stringify(Object.keys(ascents)));
    localStorage.setItem(k.ascents, JSON.stringify(ascents));
  }, { ascents, k: { intro: key('intro_seen'), seen: key('news_seen'), completed: key('completed'), ascents: key('ascents') } });
  await page.reload();
}

// --- Dove vado oggi? ------------------------------------------------------------------

test('home: «Dove vado oggi?» con meteo, perché, domani e tipo ricordato', async ({ page }) => {
  await page.clock.install({ time: at('10:00') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  await expect(box.locator('[data-where-title]')).toHaveText('Dove vado oggi?');
  await expect(box.locator('[data-where-stamp]')).toHaveText(/^stima delle 10:0\d$/);
  await expect(box).toContainText(/Previsioni Open-Meteo delle 10:0\d/);
  // Fino a 3 proposte; se oggi non va bene niente, la guida lo dice
  const picks = box.locator('.where-pick');
  const n = await picks.count();
  expect(n).toBeLessThanOrEqual(3);
  if (!n) await expect(box).toContainText(/Oggi nessuna (falesia|via lunga) è davvero adatta/);

  // Sole o ombra in poche parole, con il bottone accanto: si può chiedere il contrario e tornare
  // alla scelta automatica
  await expect(box.locator('.where-mood')).toHaveText(/^(Freddo: pareti al sole|Caldo: pareti all’ombra|Temperature miti: sole e ombra vanno bene) · /);
  const prefer = box.locator('[data-where-prefer]').first();
  const wanted = await prefer.getAttribute('data-where-prefer');
  await prefer.click();
  await expect(box.locator('.where-mood')).toContainText(wanted === 'sole' ? 'Cerchi il sole' : 'Cerchi l’ombra');
  await box.locator('[data-where-prefer="auto"]').click();
  await expect(box.locator('[data-where-prefer="auto"]')).toHaveCount(0);

  // I posti da rimandare non si mostrano: solo le proposte
  await expect(box.locator('.where-later')).toHaveCount(0);
  await expect(box).not.toContainText('Meglio un altro giorno');

  // Perché la prima proposta: motivi, scheda; «indietro» chiude
  if (n) {
    const first = picks.first();
    const id = await first.getAttribute('data-where-open');
    const name = (await first.locator('.font-extrabold').first().innerText()).trim();
    await first.click();
    const sheet = page.locator('#where-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.locator('[data-where-sheet-title]')).toHaveText(name);
    await expect(sheet.locator('[data-where-sheet-verdict]')).toHaveText(/^(Ottima|Buona) per oggi$/);
    await expect(sheet.locator('[data-where-sheet-reasons] li').first()).toBeVisible();
    await expect(sheet.locator('[data-where-sheet-open]')).toHaveAttribute('href', new RegExp(`via/${id}/$`));
    // Ordine: motivi, poi «Come è calcolato» (chiuso); i due bottoni si vedono subito, fermi in basso
    expect(await sheet.evaluate(d => {
      const reasons = d.querySelector('[data-where-sheet-reasons]');
      return !!(reasons.compareDocumentPosition(d.querySelector('[data-where-sheet-how]')) & Node.DOCUMENT_POSITION_FOLLOWING);
    })).toBe(true);
    await expect(sheet.locator('[data-where-sheet-how]')).not.toHaveAttribute('open', '');
    await expect(sheet.locator('[data-where-sheet-open]')).toBeInViewport();
    await expect(sheet.locator('[data-where-sheet-nav]')).toBeInViewport();
    await page.goBack();
    await expect(sheet).toBeHidden();
    await page.waitForFunction(() => !history.state?.overlay);
  }

  // Domani: temporali in arrivo
  await box.locator('[data-where-day="1"]').click();
  await expect(box.locator('[data-where-title]')).toHaveText('Dove vado domani?');
  await expect(box.locator('.where-note.storm')).toContainText('Domani pioggia o temporali probabili (90%)');

  // Falesia o vie lunghe: la scelta resta alla visita dopo (il giorno torna «oggi»)
  const longRoutes = box.locator('[data-where-type="multipitch"]');
  if (await longRoutes.count()) {
    await longRoutes.click();
    await expect(longRoutes).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(box).toHaveAttribute('data-where-state', 'ok');
    await expect(longRoutes).toHaveAttribute('aria-pressed', 'true');
    await expect(box.locator('[data-where-title]')).toHaveText('Dove vado oggi?');
  }
});

test('home: «Dove vado oggi?» senza meteo e quando è già sera', async ({ context, page }) => {
  await context.route(/api\.open-meteo\.com/, r => r.abort());
  await page.clock.install({ time: at('17:30') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'noweather');
  // Di sera si passa da soli a domani; si torna a oggi con il pulsante
  await expect(box.locator('[data-where-title]')).toHaveText('Dove vado domani?');
  await expect(box).toContainText('Oggi è già buio: ti mostro le proposte per domani.');
  await expect(box).toContainText('Senza meteo: conto il sole sulla parete e la stagione.');
  // Tornando a oggi col buio: niente proposte per ore passate, solo l'invito a guardare domani
  await box.locator('[data-where-day="0"]').click();
  await expect(box.locator('[data-where-title]')).toHaveText('Dove vado oggi?');
  await expect(box.locator('[data-where-dark]')).toContainText('Oggi è già buio.');
  await expect(box.locator('[data-where-open]')).toHaveCount(0);
  await box.locator('[data-where-day-go="1"]').click();
  await expect(box.locator('[data-where-title]')).toHaveText('Dove vado domani?');
  await expect(box.locator('[data-where-open]').first()).toBeVisible();
});

test('home: «Dove vado oggi?» con l’ultima ora di luce', async ({ context, page }) => {
  await context.route(/api\.open-meteo\.com/, r => r.abort());
  await page.clock.install({ time: at('16:10') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'noweather');
  await expect(box).toContainText('Oggi è quasi sera: ti mostro le proposte per domani.');
  await box.locator('[data-where-day="0"]').click();
  await expect(box).toContainText('Oggi resta meno di un’ora di luce.');
  await expect(box.locator('[data-where-dark]')).toHaveCount(0);
});

// --- Cartolina della salita -------------------------------------------------------------

const longRoute = routes.find(r => r.data.type === 'multipitch');
// Una falesia con almeno due vie con il nome
const crag = routes.find(r => r.data.type === 'falesia' && (r.data.cragRoutes || []).filter(c => (c.name || '').trim()).length >= 2);
const cragRoutes = crag ? cragClimbIds(crag.id, crag.data.cragRoutes)
  .map((id, i) => ({ id, name: crag.data.cragRoutes[i].name }))
  .filter(c => (c.name || '').trim()) : [];

const cardSheet = page => page.locator('#card-sheet');
// Immagine pronta: niente «Preparo la cartolina…» e pulsanti attivi
async function ready(page) {
  const sheet = cardSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-card-wait]')).toBeHidden();
  await expect(sheet.locator('[data-card-save]')).toBeEnabled();
  return sheet;
}
const canvasSize = page => page.evaluate(() => { const c = document.querySelector('[data-card-canvas]'); return [c.width, c.height]; });
// Colori diversi in una griglia di punti: l'immagine è disegnata, non vuota
const canvasColors = page => page.evaluate(() => {
  const c = document.querySelector('[data-card-canvas]');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let y = 0; y < c.height; y += 37) for (let x = 0; x < c.width; x += 37) {
    const i = (y * c.width + x) * 4;
    seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
  }
  return seen.size;
});

test('cartolina di una via lunga: formati, opzioni, Condividi e «indietro»', async ({ page }) => {
  test.skip(!longRoute, 'nessuna via lunga');
  const date = shift(-6);
  await page.goto(`via/${longRoute.id}/`);
  await seed(page, { [longRoute.id]: { date, partners: ['Marco', 'Sara'], role: 'alternato' } });
  const open = page.locator('[data-ascent-card] [data-card-open]');
  await expect(open).toHaveText(/Crea la cartolina della salita/);
  await open.click();
  let sheet = await ready(page);
  await expect(sheet.locator('#card-title')).toHaveText('Cartolina della salita');
  await expect(sheet.locator('[data-card-subject]')).toHaveText(longRoute.data.name);
  await expect(sheet.locator('[data-card-partners]')).toContainText('Marco');
  await expect(sheet.locator('[data-card-opt="role"]')).not.toBeChecked();
  // Storia (verticale) all'inizio
  await expect(sheet.locator('[data-card-format="storia"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await canvasSize(page)).toEqual([1080, 1920]);
  expect(await canvasColors(page)).toBeGreaterThan(20);
  // Le linee invisibili per toccare i tiri restano trasparenti anche fuori dalla pagina:
  // nella copia dello schizzo per la cartolina facevano macchie nere accanto alla linea
  for (const fill of await page.locator('.sketch-hit').evaluateAll(els => els.map(el => el.getAttribute('fill')))) expect(fill).toBe('none');

  // Quadrata: resta scelta anche dopo
  await sheet.locator('[data-card-format="quadrata"]').click();
  sheet = await ready(page);
  expect(await canvasSize(page)).toEqual([1080, 1080]);
  expect(await page.evaluate(k => localStorage.getItem(k), key('cartolina'))).toContain('quadrata');

  // Senza data: anche il nome del file non ce l'ha
  await sheet.locator('[data-card-opt="role"]').check();
  sheet = await ready(page);
  await sheet.locator('[data-card-opt="date"]').uncheck();
  sheet = await ready(page);
  await sheet.locator('[data-card-share]').click();
  await expect.poll(() => page.evaluate(() => window.__shared)).toMatchObject({ n: 1, name: postcardFileName(longRoute.data.name), type: 'image/jpeg' });
  expect((await page.evaluate(() => window.__shared)).size).toBeGreaterThan(20000);

  // «indietro» chiude la finestra e resta sulla scheda
  await page.goBack();
  await expect(cardSheet(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`via/${longRoute.id}/`));

  // Riaperta: formato quadrato ricordato, opzioni di nuovo come all'inizio
  await page.waitForFunction(() => !history.state?.overlay);
  await open.click();
  sheet = await ready(page);
  await expect(sheet.locator('[data-card-format="quadrata"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.locator('[data-card-opt="date"]')).toBeChecked();
  await sheet.locator('[data-card-close]').click();
  await expect(cardSheet(page)).toBeHidden();
});

test('cartolina della giornata in falesia: da «Oggi qui» e dal link del Diario', async ({ page }) => {
  test.skip(!crag, 'nessuna falesia con almeno due vie');
  const [a, b] = cragRoutes;
  await page.goto('salite/');
  const today = await todayOf(page);
  const past = '2026-11-21';
  await seed(page, {
    [a.id]: { date: today, partners: ['Marco', 'Sara'], role: 'primo' },
    [b.id]: { date: past, partners: ['Luca'], role: '' },
  });

  // Dal Diario: il pulsante «Cartolina» della giornata passata apre la falesia con la cartolina
  const link = page.locator(`[data-diary-card][href*="via/${crag.id}/?cartolina=${past}"]`);
  await expect(link).toBeVisible();
  await link.click();
  let sheet = await ready(page);
  await expect(sheet.locator('#card-title')).toHaveText('Cartolina della giornata');
  await expect(sheet.locator('[data-card-subject]')).toContainText(crag.data.name);
  await expect(sheet.locator('[data-card-partners]')).toContainText('Luca');
  await expect(page).not.toHaveURL(/cartolina=/);
  expect(await canvasColors(page)).toBeGreaterThan(20);
  await sheet.locator('[data-card-close]').click();
  await expect(cardSheet(page)).toBeHidden();
  // Ricaricando la pagina la finestra non si riapre
  await page.reload();
  await expect(page.locator('[data-crag-day]')).toBeVisible();
  await expect(cardSheet(page)).toBeHidden();

  // «Oggi qui»: la cartolina di oggi, con le vie salite oggi
  await page.locator('[data-crag-day] [data-card-open]').click();
  sheet = await ready(page);
  const day = longDay(today, today);
  await expect(sheet.locator('[data-card-subject]')).toHaveText(`${crag.data.name} · ${day[0].toLowerCase()}${day.slice(1)}`);
  await expect(sheet.locator('[data-card-partners]')).toContainText('Marco');
  await sheet.locator('[data-card-share]').click();
  await expect.poll(() => page.evaluate(() => window.__shared?.name)).toBe(postcardFileName(crag.data.name, today));
});

test.describe('computer', () => {
  const { defaultBrowserType: _d, ...desktop } = devices['Desktop Chrome'];
  test.use({ ...desktop, viewport: { width: 1280, height: 860 } });

  test('home: mappa a sinistra, «Dove vado oggi?» nella colonna a destra', async ({ page }) => {
    await page.clock.install({ time: at('10:00') });
    await page.goto('./');
    const box = page.locator('[data-where]');
    await expect(box).toHaveAttribute('data-where-state', 'ok');
    const map = await page.locator('[data-home-map]').boundingBox();
    const card = await box.boundingBox();
    expect(card.x).toBeGreaterThanOrEqual(map.x + map.width);
    await expect(box.locator('.where-mood')).toBeVisible();
    const picks = box.locator('.where-pick');
    if (await picks.count()) await expect(picks.first().locator('.where-badge:visible')).toHaveCount(1);
    await expect(box).not.toContainText('Meglio un altro giorno');
  });

  test('cartolina: senza Condividi si scarica l\'immagine', async ({ page }) => {
    test.skip(!longRoute, 'nessuna via lunga');
    const date = shift(-6);
    // Sul computer non c'è il menu «Condividi» del telefono
    await page.addInitScript(() => { navigator.share = undefined; navigator.canShare = undefined; });
    await page.goto(`via/${longRoute.id}/`);
    await seed(page, { [longRoute.id]: { date, partners: [], role: '' } });
    await page.locator('[data-ascent-card] [data-card-open]').click();
    const sheet = await ready(page);
    await expect(sheet.locator('[data-card-share]')).toBeHidden();
    await expect(sheet.locator('[data-card-save]')).toHaveText(/Scarica l’immagine/);
    // Niente compagni: la riga dei compagni non c'è
    await expect(sheet.locator('[data-card-row="partners"]')).toBeHidden();
    const [download] = await Promise.all([page.waitForEvent('download'), sheet.locator('[data-card-save]').click()]);
    expect(download.suggestedFilename()).toBe(postcardFileName(longRoute.data.name, date));
  });
});

// --- Vie adatte: niente vie già fatte, il proprio grado o poco più, prima le più belle ---

test('home: «Dove vado oggi?» propone vie del proprio grado e toglie quelle già fatte', async ({ page }) => {
  await page.clock.install({ time: at('10:00') });
  await page.goto('./');
  const box = page.locator('[data-where]');
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  const crags = box.locator('[data-where-type="falesia"]');
  if (await crags.count()) await crags.click();
  const level = box.locator('[data-where-level]');
  // Niente spuntato: prima le vie più belle
  await expect(level).toContainText('Prima le vie più belle');
  await expect(level.locator('[data-where-done]')).not.toBeChecked();
  // Il riquadro sta dopo le proposte (o dopo «Oggi nessuna … è davvero adatta»), che restano in alto
  expect(await box.evaluate(b => {
    const top = b.querySelector('.where-rows, .where-none');
    return !!top && !!(top.compareDocumentPosition(b.querySelector('[data-where-level]')) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);

  // Si spunta una via di 6a: il livello va dal 5a al 6b; quella via sparisce dalle proposte
  const crag = routes.find(r => r.data.type === 'falesia' && r.data.cragRoutes?.some(c => c.grade === '6a'));
  const i = crag.data.cragRoutes.findIndex(c => c.grade === '6a');
  const doneId = cragClimbIds(crag.id, crag.data.cragRoutes)[i];
  const doneName = crag.data.cragRoutes[i].name;
  await seed(page, { [doneId]: { date: '2026-11-01' } });
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  await expect(level).toContainText(/Per te: dal \S+ al \S+\./);
  if (process.env.SHOT) await box.screenshot({ path: process.env.SHOT });
  const tries = box.locator('.where-try');
  for (const t of await tries.all()) await expect(t).not.toContainText(doneName);

  // Con la spunta tornano anche le vie già fatte, e la scelta resta
  await level.locator('[data-where-done]').check();
  await expect(box.locator('[data-where-done]')).toBeChecked();
  await page.reload();
  await expect(box).toHaveAttribute('data-where-state', 'ok');
  await expect(box.locator('[data-where-done]')).toBeChecked();
});
