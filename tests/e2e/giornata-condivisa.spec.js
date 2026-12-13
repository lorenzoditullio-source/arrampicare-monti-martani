// Giornata condivisa con i compagni (telefono): «Manda ai compagni» nel Diario, il link
// aperto da un compagno (chi sei, vie da aggiungere, compagni), link rotto, via che la guida
// non ha e link incollato sotto il Diario.
import { test, expect, devices } from '@playwright/test';
import { routes } from './content.js';
import { storageId } from '../../site-config.mjs';
import { cragClimbIds } from '../../src/lib/climbs.js';
import { addDays } from '../../src/lib/ascents.js';
import { encodeDay, decodeDay, dayCodeFrom } from '../../src/lib/share-day.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
test.use({ ...iphone });

test.beforeEach(async ({ context, page }) => {
  // Niente statistiche, meteo, mappe o segnalazioni vere durante i test
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|api\.open-meteo\.com|workers\.dev/, r => r.abort());
  page.on('pageerror', e => { throw e; });
  // Il menu «Condividi» del telefono: si tiene il messaggio che si sarebbe mandato
  await page.addInitScript(() => { navigator.share = async d => { window.__shared = d; }; });
});

// Una falesia con almeno tre vie con il nome
const crag = routes.find(r => r.data.type === 'falesia' && (r.data.cragRoutes || []).filter(c => (c.name || '').trim()).length >= 3);
const cragRoutes = crag ? cragClimbIds(crag.id, crag.data.cragRoutes)
  .map((id, i) => ({ id, name: crag.data.cragRoutes[i].name }))
  .filter(c => (c.name || '').trim()) : [];

const key = name => `${storageId}_${name}`;
const todayOf = page => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});
// Salite sul telefono: { id: { date, partners, role } }; ricarica la pagina. Resta l'avviso
// delle novità già visto alla prima apertura (altrimenti si aprirebbe sopra il diario)
async function seed(page, ascents, extra = {}) {
  await page.evaluate(({ ascents, extra, k }) => {
    const seen = localStorage.getItem(`${k.prefix}_news_seen`);
    localStorage.clear();
    if (seen) localStorage.setItem(`${k.prefix}_news_seen`, seen);
    localStorage.setItem(k.completed, JSON.stringify(Object.keys(ascents)));
    localStorage.setItem(k.ascents, JSON.stringify(ascents));
    for (const [name, v] of Object.entries(extra)) localStorage.setItem(`${k.prefix}_${name}`, JSON.stringify(v));
  }, { ascents, extra, k: { completed: key('completed'), ascents: key('ascents'), prefix: storageId } });
  await page.reload();
}
const stored = page => page.evaluate(k => ({
  completed: JSON.parse(localStorage.getItem(k[0]) || '[]'),
  ascents: JSON.parse(localStorage.getItem(k[1]) || '{}'),
  me: JSON.parse(localStorage.getItem(k[2]) || '""'),
}), [key('completed'), key('ascents'), key('mio_nome')]);
const toast = page => page.locator('#toast-message');

test('manda la giornata e il compagno la aggiunge al suo diario', async ({ page }) => {
  test.skip(!crag, 'nessuna falesia con almeno tre vie');
  const [a, b, c] = cragRoutes;
  await page.goto('salite/');
  const today = await todayOf(page);

  // --- Anna: due vie oggi in falesia con Marco e Sara ---
  await seed(page, {
    [a.id]: { date: today, partners: ['Marco', 'Sara'], role: 'primo' },
    [b.id]: { date: today, partners: ['Marco', 'Sara'], role: 'secondo' },
  });
  const group = page.locator('.diary-group').first();
  await expect(group).toContainText(crag.data.name);
  await group.getByRole('button', { name: 'Manda ai compagni' }).click();
  const send = page.locator('#share-day-sheet');
  await expect(send).toBeVisible();
  await expect(send.locator('[data-share-subject]')).toContainText(`${crag.data.name} · `);
  await expect(send.locator('[data-share-subject]')).toContainText('· 2 vie');
  await expect(send.locator('[data-share-preview]')).toContainText(`${crag.data.name}: `);
  await expect(send.locator('[data-share-preview]')).toContainText('tocca il link per aggiungerla al tuo');
  await expect(send.locator('[data-share-send]')).toHaveText('Manda il link');
  await page.locator('#share-name').fill('Anna');
  await send.locator('[data-share-send]').click();
  await expect(send).toBeHidden();
  const shared = await page.evaluate(() => window.__shared);
  const link = shared.text.split('\n').pop();
  expect(link).toMatch(/\/salite\/#giornata=[A-Za-z0-9_-]+$/);
  // Dentro il link: la giornata, chi la manda e i compagni
  const day = decodeDay(dayCodeFrom(link));
  expect(day).toMatchObject({ date: today, from: 'Anna', partners: ['Marco', 'Sara'], place: crag.data.name });
  expect(day.routes.map(r => r.id).sort()).toEqual([a.id, b.id].sort());
  expect((await stored(page)).me).toBe('Anna');
  await page.waitForFunction(() => !history.state?.overlay);

  // --- Marco: una delle due vie già segnata oggi (senza compagni), la terza un altro giorno ---
  await seed(page, {
    [a.id]: { date: today, partners: [], role: '' },
    [c.id]: { date: addDays(today, -30), partners: [], role: 'primo' },
  });
  // Il link si apre da un'altra app: la pagina si carica da capo
  await page.goto('./');
  await page.goto(link);
  const sheet = page.locator('#day-in-sheet');
  await expect(sheet).toBeVisible();
  // Il codice esce dall'indirizzo: ricaricando la finestra non si riapre
  await expect(page).not.toHaveURL(/#giornata=/);
  await expect(sheet.locator('#day-in-title')).toHaveText('Anna ti ha mandato una giornata');
  await expect(sheet.locator('[data-who]')).toHaveText(['Marco', 'Sara', 'Nessuno di questi']);
  const rowA = sheet.locator('.share-route', { hasText: a.name });
  const rowB = sheet.locator('.share-route', { hasText: b.name });
  await expect(rowA).toContainText('Già nel diario quel giorno: aggiungo i compagni.');
  await expect(rowA.locator('input')).toBeDisabled();
  await expect(rowB.locator('input')).toBeChecked();
  // iPhone fuori dall'app: l'avviso per chi usa l'icona sulla schermata Home
  await expect(sheet.locator('[data-day-in-ios]')).toBeVisible();

  // Senza dire chi è: lo si chiede
  const add = sheet.locator('[data-day-in-add]');
  await expect(add).toHaveText('Aggiungi 1 via al diario');
  await add.click();
  await expect(sheet.locator('[data-day-in-companions]')).toContainText('Prima tocca il tuo nome');
  await sheet.locator('[data-who="Marco"]').click();
  await expect(sheet.locator('[data-day-in-companions]')).toHaveText('Nel tuo diario: con Anna e Sara.');
  await add.click();
  await expect(sheet).toBeHidden();
  await expect(toast(page)).toHaveText('Una via aggiunta al diario ✓');
  const mine = await stored(page);
  expect(mine.completed.sort()).toEqual([a.id, b.id, c.id].sort());
  expect(mine.ascents[b.id]).toEqual({ date: today, partners: ['Anna', 'Sara'], role: '' });
  expect(mine.ascents[a.id]).toEqual({ date: today, partners: ['Anna', 'Sara'], role: '' });
  expect(mine.ascents[c.id].date).toBe(addDays(today, -30)); // non spuntata: resta com'era
  expect(mine.me).toBe('Marco');
  await expect(page.locator('#diario')).toContainText('con Anna e Sara');
  await page.waitForFunction(() => !history.state?.overlay);
  await page.reload();
  await expect(sheet).toBeHidden();

  // Lo stesso link di nuovo, con la pagina già aperta: niente da aggiungere; «indietro»
  // chiude la finestra
  await page.goto(link);
  await expect(sheet).toBeVisible();
  await expect(add).toHaveText('Niente da aggiungere');
  await expect(add).toBeDisabled();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/salite\/$/);
});

test('link rotto, via che la guida non ha e link incollato', async ({ page, context }) => {
  test.skip(!crag, 'nessuna falesia con almeno tre vie');
  const [a] = cragRoutes;
  await page.goto('salite/');
  const today = await todayOf(page);

  // Link tagliato a metà
  await page.goto(`salite/#giornata=${encodeDay({ date: today, routes: [{ id: a.id, name: a.name }] }).slice(0, 20)}`);
  await expect(toast(page)).toHaveText('Il link della giornata è incompleto: chiedi di rimandarlo');
  await expect(page.locator('#day-in-sheet')).toBeHidden();

  // Una via che questa guida non ha (tolta, o guida da aggiornare); nessun compagno da scegliere
  const code = encodeDay({ date: today, from: 'Anna', partners: [], place: crag.data.name, routes: [{ id: a.id, name: a.name }, { id: 'via-che-non-esiste', name: 'Via sparita', grade: '6a' }] });
  await page.goto(`salite/#giornata=${code}`);
  const sheet = page.locator('#day-in-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-day-in-who-box]')).toBeHidden();
  await expect(sheet.locator('[data-day-in-companions]')).toHaveText('Nel tuo diario: con Anna.');
  const missing = sheet.locator('.share-route', { hasText: 'Via sparita' });
  await expect(missing).toContainText('Non c’è in questa guida');
  await expect(missing.locator('input')).toBeDisabled();
  await sheet.getByRole('button', { name: 'No, grazie' }).click();
  await expect(sheet).toBeHidden();
  await page.waitForFunction(() => !history.state?.overlay);

  // Link incollato sotto il Diario: prima dagli appunti, poi scritto nel campo
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(c => navigator.clipboard.writeText(`Guarda qui ${location.origin}/salite/#giornata=${c}`), code);
  await page.getByRole('button', { name: /Incolla il link/ }).click();
  await expect(sheet).toBeVisible();
  await sheet.locator('[data-day-in-add]').click();
  await expect(toast(page)).toHaveText('Una via aggiunta al diario ✓');
  expect((await stored(page)).ascents[a.id]).toEqual({ date: today, partners: ['Anna'], role: '' });
  await page.waitForFunction(() => !history.state?.overlay);

  await page.evaluate(() => navigator.clipboard.writeText('niente di utile'));
  await page.getByRole('button', { name: /Incolla il link/ }).click();
  const input = page.locator('[data-day-paste-input]');
  await expect(input).toBeVisible();
  await input.fill('https://esempio.it/');
  await page.locator('[data-day-paste-box]').getByRole('button', { name: 'Apri' }).click();
  await expect(page.locator('[data-day-paste-error]')).toHaveText('Questo non è il link di una giornata.');
  await input.fill(`https://esempio.it/salite/#giornata=${code}`);
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-day-in-add]')).toHaveText('Niente da aggiungere');
});
