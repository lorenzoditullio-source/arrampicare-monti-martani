// Salite con data, compagni e ruolo (telefono): spunta con il messaggio «Aggiungi compagni»,
// finestra «Quando e con chi?», giornata in falesia, «Annulla», scheda della via lunga,
// Diario di «Le mie salite», PDF del diario e copia di sicurezza con le date.
import { test, expect, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { routes, routeWithPitches } from './content.js';
import { storageId } from '../../site-config.mjs';
import { cragClimbIds } from '../../src/lib/climbs.js';
import { addDays, longDay } from '../../src/lib/ascents.js';

const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
test.use({ ...iphone });

test.beforeEach(async ({ context, page }) => {
  // Riquadri di mappa finti; niente statistiche, meteo o segnalazioni vere durante i test
  await context.route(/tile\.opentopomap\.org|arcgisonline\.com/, r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG_1PX }));
  await context.route(/goatcounter\.com|gc\.zgo\.at|api\.open-meteo\.com|workers\.dev/, r => r.abort());
  page.on('pageerror', e => { throw e; });
});

// Una falesia con almeno due vie con il nome
const crag = routes.find(r => r.data.type === 'falesia' && (r.data.cragRoutes || []).filter(c => (c.name || '').trim()).length >= 2);
// Una seconda via lunga, per le vie senza data
const otherLong = routes.find(r => r.data.type === 'multipitch' && r.id !== routeWithPitches?.id);

// Oggi secondo il telefono (la pagina usa l'ora del telefono)
const todayOf = page => page.evaluate(() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
});
const ascentsOf = page => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}'), `${storageId}_ascents`);
const toast = page => page.locator('#toast-message');
const toastAction = page => page.locator('#toast-action');

test('falesia: spunta, compagni dal messaggio, giornata in falesia e «Annulla»', async ({ page }) => {
  test.skip(!crag, 'nessuna falesia con almeno due vie');
  const ids = cragClimbIds(crag.id, crag.data.cragRoutes);
  const names = crag.data.cragRoutes.map(c => c.name);
  const [a, b] = ids.map((id, i) => ({ id, name: names[i] })).filter(c => (c.name || '').trim());
  await page.goto(`via/${crag.id}/`);
  const today = await todayOf(page);
  const sheet = page.locator('#ascent-sheet');
  const day = page.locator('[data-crag-day]');
  await expect(day).toBeHidden();

  // Spunta: data di oggi, il messaggio offre «Aggiungi compagni»
  await page.click(`[data-toggle-completed="${a.id}"]`);
  await expect(toast(page)).toHaveText('Segnata come salita! ✓');
  await expect(toastAction(page)).toHaveText('Aggiungi compagni');
  await expect(page.locator(`[data-ascent-line="${a.id}"]`)).toHaveText('salita oggi');
  await expect(day).toContainText('Oggi qui: 1 via salita');
  await expect(day).toContainText('Aggiungi compagni');
  expect((await ascentsOf(page))[a.id]).toEqual({ date: today, partners: [], role: '' });

  // Finestra «Quando e con chi?»: data di oggi, in falesia niente comando alternato
  await toastAction(page).click();
  await expect(sheet).toBeVisible();
  await expect(toastAction(page)).toBeHidden();
  await expect(sheet.locator('[data-ascent-subject]')).toContainText(a.name);
  await expect(page.locator('#ascent-date')).toHaveValue(today);
  await expect(sheet.locator('[data-ascent-set-day="0"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet.locator('[data-ascent-group-box]')).toBeHidden();
  await expect(sheet.locator('[data-ascent-role]:visible')).toHaveText(['Da primo', 'Da secondo']);
  // Compagni: Invio o virgola dopo ogni nome; ← cancella l'ultimo
  const input = page.locator('#ascent-partner');
  await input.fill('Marco');
  await input.press('Enter');
  await input.pressSequentially('Sara,');
  await expect(sheet.locator('.ascent-chip')).toHaveText(['Marco', 'Sara']);
  await input.press('Backspace');
  await expect(sheet.locator('.ascent-chip')).toHaveText(['Marco']);
  await input.pressSequentially('Sara');
  // Ruolo: un secondo tocco lo toglie
  const lead = sheet.locator('[data-ascent-role="primo"]');
  await lead.click();
  await lead.click();
  await expect(lead).toHaveAttribute('aria-pressed', 'false');
  await lead.click();
  await expect(lead).toHaveAttribute('aria-pressed', 'true');
  // «Salva» aggiunge anche il nome scritto e non ancora confermato
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(sheet).toBeHidden();
  await expect(toast(page)).toHaveText('Salvato ✓');
  await expect(day).toContainText('con Marco e Sara');
  expect((await ascentsOf(page))[a.id]).toEqual({ date: today, partners: ['Marco', 'Sara'], role: 'primo' });

  // Seconda via lo stesso giorno: stessi compagni, ruolo da scegliere
  await page.click(`[data-toggle-completed="${b.id}"]`);
  await expect(toast(page)).toHaveText('Segnata come salita, con Marco e Sara ✓');
  await expect(toastAction(page)).toHaveText('Modifica');
  await expect(day).toContainText('Oggi qui: 2 vie salite');
  expect((await ascentsOf(page))[b.id]).toEqual({ date: today, partners: ['Marco', 'Sara'], role: '' });

  // «Modifica»: un compagno in più, anche per l'altra via di oggi
  await toastAction(page).click();
  await expect(sheet.locator('[data-ascent-group-box]')).toBeVisible();
  await expect(sheet.locator('[data-ascent-group-title]')).toHaveText('Stessa data e compagni per l’altra via di oggi qui');
  await expect(sheet.locator('[data-ascent-group-names]')).toHaveText(a.name);
  await expect(sheet.locator('[data-ascent-group]')).toBeChecked();
  await input.fill('Luca');
  await input.press('Enter');
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(toast(page)).toHaveText('Salvato, anche per l’altra via ✓');
  await expect(day).toContainText('con Marco, Sara e Luca');
  let saved = await ascentsOf(page);
  expect(saved[a.id]).toEqual({ date: today, partners: ['Marco', 'Sara', 'Luca'], role: 'primo' });
  expect(saved[b.id]).toEqual({ date: today, partners: ['Marco', 'Sara', 'Luca'], role: '' });

  // Il tasto «indietro» chiude la finestra e resta sulla pagina
  const url = page.url();
  await page.click(`[data-ascent-line="${a.id}"]`);
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  expect(page.url()).toBe(url);

  // Tutta la giornata: la data per tutte e due le vie, il ruolo di ognuna resta
  await day.locator('[data-ascent-edit-day]').click();
  await expect(sheet.locator('[data-ascent-subject]')).toContainText('2 vie di oggi');
  await expect(sheet.locator('[data-ascent-role-box]')).toBeHidden();
  await sheet.locator('[data-ascent-set-day="-1"]').click();
  await expect(page.locator('#ascent-date')).toHaveValue(addDays(today, -1));
  // Una data nel futuro non si salva
  await page.locator('#ascent-date').fill(addDays(today, 3));
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(sheet.locator('[data-ascent-date-error]')).toHaveText('La data non può essere nel futuro.');
  await expect(sheet).toBeVisible();
  await sheet.locator('[data-ascent-set-day="-1"]').click();
  await expect(sheet.locator('[data-ascent-date-error]')).toBeHidden();
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(toast(page)).toHaveText('Salvato per le 2 vie ✓');
  await expect(day).toContainText('Ieri qui: 2 vie salite');
  await expect(page.locator(`[data-ascent-line="${b.id}"]`)).toHaveText('salita ieri');
  saved = await ascentsOf(page);
  expect(saved[a.id]).toEqual({ date: addDays(today, -1), partners: ['Marco', 'Sara', 'Luca'], role: 'primo' });

  // Togliere la spunta cancella data e compagni, ma si può annullare
  await page.click(`[data-toggle-completed="${a.id}"]`);
  await expect(toast(page)).toHaveText('Rimossa dalle vie salite');
  await expect(page.locator(`[data-ascent-line="${a.id}"]`)).toBeHidden();
  await expect(day).toContainText('Ieri qui: 1 via salita');
  await toastAction(page).click();
  await expect(toast(page)).toHaveText('Rimessa tra le vie salite ✓');
  await expect(page.locator(`[data-toggle-completed="${a.id}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator(`[data-ascent-line="${a.id}"]`)).toHaveText('salita ieri');
  expect((await ascentsOf(page))[a.id]).toEqual({ date: addDays(today, -1), partners: ['Marco', 'Sara', 'Luca'], role: 'primo' });

  // Dopo aver ricaricato la pagina tutto è ancora lì
  await page.reload();
  await expect(day).toContainText('Ieri qui: 2 vie salite');
  await expect(day).toContainText('con Marco, Sara e Luca');
});

test('via lunga e diario: scheda «Salita oggi», ruolo, vie senza data, PDF e copia di sicurezza', async ({ page }) => {
  test.skip(!routeWithPitches || !otherLong, 'servono due vie lunghe');
  const v = routeWithPitches;
  await page.goto(`via/${v.id}/`);
  const today = await todayOf(page);
  const sheet = page.locator('#ascent-sheet');
  const card = page.locator(`[data-ascent-card="${v.id}"]`);
  await expect(card).toBeHidden();

  await page.locator(`[data-toggle-completed="${v.id}"]:visible`).first().click();
  await expect(toast(page)).toHaveText('Segnata come salita! ✓');
  await expect(card).toBeVisible();
  const longToday = longDay(today, today);
  await expect(card).toContainText(`Salita oggi, ${longToday[0].toLowerCase()}${longToday.slice(1)}`);
  await expect(card).toContainText('Aggiungi compagni');

  // Via lunga: anche «A comando alternato»
  await card.locator('[data-ascent-edit]').click();
  await expect(sheet.locator('[data-ascent-role]:visible')).toHaveText(['Da primo', 'A comando alternato', 'Da secondo']);
  await sheet.locator('[data-ascent-role="alternato"]').click();
  await page.locator('#ascent-partner').fill('Elena');
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(card).toContainText('con Elena · a comando alternato');
  // Chiusa, la finestra toglie il suo passo dalla cronologia (history.back): si cambia pagina
  // solo dopo, altrimenti il «torna indietro» ancora in corso annulla il caricamento
  await page.waitForFunction(() => !history.state?.overlay);

  // Diario: la giornata di oggi con la via, i compagni e il ruolo
  await page.goto('salite/');
  const diary = page.locator('#diario');
  await expect(diary.locator('[data-diary-summary]')).toHaveText('1 giornata');
  await expect(diary.locator('h3').first()).toHaveText(longToday);
  await expect(diary).toContainText('oggi · 1 via');
  await expect(diary).toContainText('con Elena');
  const row = diary.locator(`[data-ascent-edit="${v.id}"]`);
  await expect(row).toContainText(v.data.name);
  await expect(row).toContainText('a comando alternato');
  await expect(diary.locator('[data-diary-actions]')).toBeVisible();

  // Copia di sicurezza: dentro anche data, compagni e ruolo
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#backup-export')]);
  const file = JSON.parse(readFileSync(await download.path(), 'utf8'));
  expect(file.version).toBe(2);
  expect(file.ascents[v.id]).toEqual({ date: today, partners: ['Elena'], role: 'alternato' });

  // Un file vecchio (senza date) che aggiunge una via: la via arriva senza data,
  // quella che c'era tiene data e compagni
  const old = { app: file.app, version: 1, exportedAt: file.exportedAt, completed: [v.id, otherLong.id], pitches: {} };
  await page.setInputFiles('#backup-file', { name: 'vecchia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await page.click('#import-dialog button[value="replace"]');
  await expect(page.locator('[data-total-done]')).toHaveText('2');
  await expect(page.locator('[data-total-label]')).toHaveText(/^vie salite su \d+$/);
  await expect(row).toContainText('a comando alternato');
  await expect(diary).toContainText('Senza data');
  const undated = diary.locator(`.diary-undated[data-ascent-edit="${otherLong.id}"]`);
  await expect(undated).toContainText(otherLong.data.name);
  await expect(undated).toContainText('Aggiungi data');
  await expect(diary.locator('[data-diary-summary]')).toHaveText('1 giornata');

  // «Aggiungi data»: data vuota, «Ieri» e salva
  await undated.click();
  await expect(sheet).toBeVisible();
  await expect(page.locator('#ascent-date')).toHaveValue('');
  await sheet.locator('[data-ascent-set-day="-1"]').click();
  await sheet.getByRole('button', { name: 'Salva' }).click();
  await expect(toast(page)).toHaveText('Salvato ✓');
  await expect(diary).not.toContainText('Senza data');
  await expect(diary.locator('[data-diary-summary]')).toHaveText('2 giornate');
  await expect(diary).toContainText('ieri · 1 via');
  // La giornata più recente viene prima
  await expect(diary.locator('h3')).toHaveText([longToday, longDay(addDays(today, -1), today)]);

  // PDF del diario: si scarica (sul computer, o se il telefono non sa condividere file).
  // Il logo della guida è già pronto, preparato dopo l'apertura della pagina
  await expect(diary.locator('[data-diary-pdf]')).toHaveAttribute('data-logo-ready', '');
  const [pdf] = await Promise.all([page.waitForEvent('download'), diary.locator('[data-diary-pdf]').click()]);
  expect(pdf.suggestedFilename()).toBe(`diario-salite-${storageId}-${today}.pdf`);
  const bytes = readFileSync(await pdf.path());
  expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const text = bytes.toString('latin1');
  expect(text).toContain('(Diario delle salite) Tj');
  // «A comando alternato» va a capo nella colonna del ruolo
  expect(text).toContain('(A comando) Tj');
  expect(text).toContain('(alternato) Tj');
  expect(text).toContain('(Elena) Tj');
  expect(text).toMatch(/\/Count 1 >>/);
  // Il logo: un JPEG di 300×300 disegnato dal browser, grande accanto al titolo
  expect(text).toMatch(/\/Subtype \/Image \/Width 300 \/Height 300 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \[\/ASCIIHexDecode \/DCTDecode\]/);
  expect(text).toContain('q 64 0 0 64 40 743.89 cm /Im1 Do Q');
  const [, hex] = /\/Subtype \/Image [^>]*>>\nstream\n([0-9a-f\n]+)>\nendstream/.exec(text);
  const { data, info } = await sharp(Buffer.from(hex.replace(/\n/g, ''), 'hex')).raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([300, 300]);
  const pixel = (x, y) => [...data.subarray((y * 300 + x) * info.channels, (y * 300 + x) * info.channels + 3)];
  expect(Math.min(...pixel(1, 1))).toBeGreaterThan(235); // angolo arrotondato: resta il bianco della pagina
  expect(Math.min(...pixel(150, 150), ...pixel(60, 240))).toBeLessThan(200); // dentro c'è il disegno dell'icona
  await expect(toast(page)).toHaveText(`PDF salvato: ${pdf.suggestedFilename()}`);
});

test('nessuna salita: diario vuoto, senza il pulsante del PDF', async ({ page }) => {
  await page.goto('salite/');
  const diary = page.locator('#diario');
  await expect(diary.locator('[data-diary-empty]')).toBeVisible();
  await expect(diary.locator('[data-diary-list]')).toBeHidden();
  await expect(diary.locator('[data-diary-actions]')).toBeHidden();
});
