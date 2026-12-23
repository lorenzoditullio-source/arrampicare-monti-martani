// Test dell'editor (/admin/) con un GitHub simulato: nessuna chiamata reale.
// I passi sono in sequenza e condividono la stessa sessione del browser.
import { test, expect, devices } from '@playwright/test';
import YAML from 'yaml';
import { readFileSync, readdirSync } from 'node:fs';
import { createGitHubMock, useMockedServices, TEST_TOKEN } from './github-mock.js';
import { routes, allRoutes, chapters, points, multipitch, routeWithPitches, cragWithRoutes, cragWithSectors, routeWithZone } from './content.js';
import { cragSectorList } from '../../src/lib/crag-sectors.js';
import { cragStats } from '../../src/lib/crag.js';
import { validate, issueBody } from '../../worker/segnalazioni/worker.js';
import { storageId } from '../../site-config.mjs';
import { utm, horizonOf } from '../../src/lib/horizon.js';
import { demTiff } from '../dem-tiff.js';

test.describe.configure({ mode: 'serial' });

const PASSWORD = 'Falesia della Rocca 2026';
const NEW_PASSWORD = 'Nuova password sicura 7';
const mock = createGitHubMock();
const { state } = mock;
let context;
let page;
const errors = [];

/** Clicca e aspetta che il GitHub simulato riceva un nuovo commit. */
async function saveAndWait(locator) {
  const before = state.count();
  await locator.click();
  await expect.poll(() => state.count(), { timeout: 30_000 }).toBeGreaterThan(before);
}
const yamlOf = path => YAML.parse(state.file(path) || '{}');
/** Scheda del pannello a destra dell'editor degli schizzi (Tiri, Calate, Aspetto, Foto e parete). */
const panel = name => page.getByRole('tablist', { name: 'Pannelli dello schizzo' }).getByRole('tab', { name: new RegExp(`^${name}`) }).click();

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext({ viewport: { width: 1400, height: 950 } });
  await useMockedServices(context, mock);
  page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
});

test.afterAll(async () => {
  await context.close();
});

test('configurazione iniziale: password robusta e chiave cifrata', async () => {
  await page.goto('admin/');
  await expect(page.getByRole('heading', { name: "Configura l'accesso" })).toBeVisible();
  await page.fill('input[autocomplete="off"]', TEST_TOKEN);
  const pw = page.locator('input[autocomplete="new-password"]');
  await pw.nth(0).fill('corta');
  await pw.nth(1).fill('corta');
  await page.click('button:has-text("Salva e entra")');
  await expect(page.getByRole('alert')).toContainText('almeno 12 caratteri');
  await pw.nth(0).fill(PASSWORD);
  await pw.nth(1).fill(PASSWORD);
  await page.click('button:has-text("Salva e entra")');
  await expect(page.getByRole('heading', { name: 'Vie e falesie' })).toBeVisible({ timeout: 60_000 });
  const access = JSON.parse(state.file('public/admin/accesso.json'));
  expect(access.iterations).toBe(600000);
  expect(JSON.stringify(access)).not.toContain(TEST_TOKEN);
  // L'editor elenca tutte le schede, anche quelle nascoste
  await expect(page.locator('main a[href^="#/vie/"]:not([href="#/vie/nuova"])')).toHaveCount(allRoutes.length);
});

test('login: password errata respinta, password giusta accettata', async () => {
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.fill('input[type=password]', 'password sbagliata 1');
  await page.click('button:has-text("Entra")');
  await expect(page.getByText('Password errata')).toBeVisible();
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button:has-text("Entra")');
  await expect(page.getByRole('heading', { name: 'Vie e falesie' })).toBeVisible({ timeout: 60_000 });
});

test('modifica di una via con un nuovo tiro', async () => {
  const r = routeWithPitches;
  const path = `src/content/vie/${r.id}.yaml`;
  await page.click(`a[href="#/vie/${r.id}"]`);
  await expect(page.locator('h1')).toHaveText(r.data.name);
  await page.locator('label:has-text("Descrizione breve") textarea').fill('Descrizione modificata dall\'editor.');
  await page.click('button:has-text("Aggiungi tiro")');
  const last = page.locator('section:has(h2:has-text("Tiri")) .rounded-2xl.border').last();
  await last.locator('label:has-text("Grado") input').fill('V');
  await last.locator('label:has-text("Descrizione") textarea').fill('Tiro di prova.');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(path);
  expect(y.summary).toBe('Descrizione modificata dall\'editor.');
  expect(y.pitches).toHaveLength(r.data.pitches.length + 1);
  expect(y.pitchesCount).toBe(r.data.pitches.length + 1);
  expect(state.file(path).startsWith('#')).toBe(true);
  expect(state.messages().at(-1)).toBe(`Aggiornata scheda: ${r.data.name}`);
  await expect(page.getByText('Sito aggiornato')).toBeVisible({ timeout: 20_000 });
});

test('anteprima della scheda prima di salvare', async () => {
  await page.locator('label:has-text("Nome della via") input').fill('Nome in anteprima');
  await page.click('button:has-text("Anteprima")');
  const dialog = page.getByRole('dialog', { name: 'Nome in anteprima' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Anteprima — non ancora pubblicata')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Nome in anteprima' })).toBeVisible();
  await expect(dialog.getByText('Tiro di prova.')).toBeHidden();
  await dialog.getByRole('button', { name: 'Computer' }).click();
  await dialog.getByRole('button', { name: 'Chiudi' }).click();
  await expect(dialog).toBeHidden();
  await page.locator('label:has-text("Nome della via") input').fill(routeWithPitches.data.name);
});

test('cronologia: confronto e ripristino di una versione precedente', async () => {
  const r = routeWithPitches;
  const path = `src/content/vie/${r.id}.yaml`;
  await page.click('button:has-text("Mostra la cronologia")');
  const items = page.locator('section:has(h2:has-text("Versioni precedenti")) li');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText('Versione pubblicata');
  await items.nth(1).getByRole('button', { name: 'Cosa cambia' }).click();
  await expect(items.nth(1)).toContainText('descrizione');
  await expect(items.nth(1)).toContainText('tiri');
  await items.nth(1).getByRole('button', { name: 'Ripristina nel modulo' }).click();
  await expect(page.getByText('Controllala e premi')).toBeVisible();
  await expect(page.locator('label:has-text("Descrizione breve") textarea')).toHaveValue(r.data.summary);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(path);
  expect(y.summary).toBe(r.data.summary);
  expect(y.pitches).toHaveLength(r.data.pitches.length);
});

test('pubblicazione sostituita da un salvataggio successivo: non risulta fallita', async () => {
  await page.locator('label:has-text("Esposizione") input').fill('Sud-Ovest (verificata)');
  state.cancelNextCommit = true;
  const before = state.count();
  await page.locator('button:has-text("Salva e pubblica")').first().click();
  await expect.poll(() => state.count(), { timeout: 30_000 }).toBeGreaterThan(before);
  // Un altro salvataggio arriva subito dopo e prende il posto della pubblicazione annullata
  state.externalEdit('src/content/nota-test.txt', 'salvataggio successivo', 'Salvataggio successivo');
  await expect(page.getByText('Sito aggiornato')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Pubblicazione fallita')).toBeHidden();
  await page.reload();
  await expect(page.locator('h1')).toHaveText(routeWithPitches.data.name, { timeout: 60_000 });
});

test('avviso sulle condizioni salvato nella scheda', async () => {
  const r = routeWithPitches;
  await page.click('button:has-text("Aggiungi avviso")');
  const box = page.locator('section:has(h2:has-text("Avvisi sulle condizioni"))');
  await box.locator('label:has-text("Testo dell\'avviso") textarea').fill('Sentiero di avvicinamento franato, seguire la variante.');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  // La scheda può avere già degli avvisi: conta quello aggiunto (l'ultimo)
  expect(y.alerts).toHaveLength((r.data.alerts || []).length + 1);
  expect(y.alerts.at(-1)).toMatchObject({ level: 'attenzione', text: 'Sentiero di avvicinamento franato, seguire la variante.' });
  expect(y.alerts.at(-1).date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('altre informazioni: difficoltà complessiva, bellezza, corda e data di verifica (solo se compilate)', async () => {
  const r = routeWithPitches;
  const path = `src/content/vie/${r.id}.yaml`;
  const box = page.locator('section:has(h2:has-text("Difficoltà e dati tecnici"))');
  await box.locator('label:has-text("Difficoltà complessiva") select').selectOption('AD+');
  await box.locator('label:has-text("Scala della chiodatura") select').selectOption('R3');
  // La via può avere già un voto: si sceglie un numero di stelle diverso (toccare quello già scelto lo toglie)
  const stars = r.data.beauty === 4 ? 3 : 4;
  await box.getByRole('radio', { name: `${stars} stelle` }).click();
  await box.locator('label:has-text("Corda") input').fill('2 × 60 m');
  await box.locator('label:has-text("Anno di apertura") input').fill('1981');
  await box.locator('label:has-text("Informazioni verificate il") input').fill('2026-05-01');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  let y = yamlOf(path);
  expect(y).toMatchObject({ overallGrade: 'AD+', boltScale: 'R3', beauty: stars, rope: '2 × 60 m', firstAscentYear: 1981, checkedOn: '2026-05-01' });
  // I campi non toccati restano come erano (vuoti non si scrivono)
  expect(y.commitment).toBe(r.data.commitment);
  expect(y.retreat).toBe(r.data.retreat);
  // Toccando di nuovo la stessa stella il voto si toglie; la scala vuota non si scrive
  await box.getByRole('radio', { name: `${stars} stelle` }).click();
  await expect(box.getByText('Nessun voto: non compare nella scheda')).toBeVisible();
  await box.locator('label:has-text("Scala della chiodatura") select').selectOption('');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  y = yamlOf(path);
  expect(y.beauty).toBeUndefined();
  expect(y.boltScale).toBeUndefined();
  expect(y.overallGrade).toBe('AD+');
});

test('sole e montagne: «Calcola l\'orizzonte» scarica le quote, mostra le ore e salva i profili', async () => {
  const r = routeWithPitches;
  test.skip(!(Number.isFinite(r.data.gps?.lat) && Number.isFinite(r.data.gps?.lng)), 'la via di prova non ha le coordinate');
  const path = `src/content/vie/${r.id}.yaml`;
  // quote finte: un altopiano 100 m più in alto a est del punto
  const { e, n } = utm(r.data.gps.lat, r.data.gps.lng);
  const z = x => (x - e > 100 ? 600 : 500);
  const asked = [];
  await page.route('https://tinitaly.pi.ingv.it/**', route => {
    const url = route.request().url();
    asked.push(url);
    const farBox = url.includes('scalefactor');
    const buf = farBox ? demTiff({ e0: e - 15000, n0: n + 15000, w: 300, h: 300, cell: 100, z }) : demTiff({ e0: e - 2000, n0: n + 2000, w: 400, h: 400, cell: 10, z });
    route.fulfill({ status: 200, contentType: 'image/tiff', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(buf) });
  });
  const box = page.locator('[data-horizon]');
  await box.scrollIntoViewIfNeeded();
  await box.locator('[data-horizon-rise]').fill('120');
  await box.locator('[data-horizon-compute]').click();
  await expect(box.locator('[data-horizon-result]')).toContainText('Quota del punto nel modello: 500 m');
  expect(asked).toHaveLength(2);
  await expect(box.locator('[data-horizon-compute]')).toHaveText('Ricalcola');
  // correzione a mano: resta salvata
  await box.locator('[data-horizon-scale]').fill('80');
  await expect(box).toContainText('montagne più basse (80%)');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  let y = yamlOf(path);
  expect(y.horizon).toMatchObject({ rise: 120, scale: 80, quota: 500, lat: r.data.gps.lat, lng: r.data.gps.lng });
  expect(y.horizon.base.split(',')).toHaveLength(72);
  expect(Number(y.horizon.base.split(',')[18])).toBeGreaterThan(35); // il costone a est
  expect(Number(y.horizon.top.split(',')[18])).toBe(0); // dall'uscita non copre più
  // il file salvato si legge come profilo valido
  expect(horizonOf(y.horizon)).not.toBeNull();
  // «Togli» cancella il dato dalla scheda
  await box.locator('[data-horizon-clear]').click();
  await expect(box.locator('[data-horizon-result]')).toHaveCount(0);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  y = yamlOf(path);
  expect(y.horizon).toBeUndefined();
  await page.unroute('https://tinitaly.pi.ingv.it/**');
});

test('bozza automatica: le modifiche non salvate si recuperano dopo la chiusura', async () => {
  const r = routeWithPitches;
  await page.locator('label:has-text("Materiale") input').fill('Bozza: 12 rinvii e cordini');
  await page.waitForTimeout(900);
  page.removeAllListeners('dialog');
  page.on('dialog', d => d.accept());
  await page.goto('about:blank');
  await page.goto(`admin/#/vie/${r.id}`);
  await expect(page.getByText("C'è una bozza non salvata")).toBeVisible({ timeout: 30_000 });
  await page.click('button:has-text("Riprendi la bozza")');
  await expect(page.locator('label:has-text("Materiale") input')).toHaveValue('Bozza: 12 rinvii e cordini');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  expect(yamlOf(`src/content/vie/${r.id}.yaml`).gear).toBe('Bozza: 12 rinvii e cordini');
  await page.reload();
  await expect(page.locator('h1')).toHaveText(r.data.name, { timeout: 30_000 });
  await expect(page.getByText("C'è una bozza non salvata")).toBeHidden();
});

test('chiave scaduta durante la sessione: si torna alla password, non alla prima configurazione', async () => {
  await page.goto('admin/');
  await page.evaluate(k => sessionStorage.setItem(k, 'github_pat_SCADUTO'), `${storageId}_admin_token`);
  await page.reload();
  await expect(page.locator('input[type=password]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Entra' })).toBeVisible();
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button:has-text("Entra")');
  await expect(page.getByRole('heading', { name: 'Vie e falesie' })).toBeVisible({ timeout: 60_000 });
});

test('ingresso: con la chiave scaduta si apre la guida per rinnovarla', async () => {
  await page.goto('admin/');
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  const guide = page.locator('[data-key-guide]');
  // Di solito è chiusa: si apre toccandola
  await expect(guide.getByText('Regenerate token')).toBeHidden();
  await guide.locator('summary').click();
  await expect(guide.getByText('Regenerate token')).toBeVisible();
  await guide.locator('summary').click();
  // Password giusta ma chiave scaduta: messaggio chiaro e guida già aperta
  const expired = r => r.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"Bad credentials"}' });
  await context.route('https://api.github.com/**', expired);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button:has-text("Entra")');
  await expect(page.getByRole('alert')).toContainText('La password è giusta, ma la chiave GitHub è scaduta');
  await expect(guide.getByText('Regenerate token')).toBeVisible();
  await guide.getByRole('button', { name: 'Inserisci la chiave nuova' }).click();
  await expect(page.getByRole('heading', { name: "Configura l'accesso" })).toBeVisible();
  await page.getByRole('button', { name: 'Annulla' }).click();
  await context.unroute('https://api.github.com/**', expired);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button:has-text("Entra")');
  await expect(page.getByRole('heading', { name: 'Vie e falesie' })).toBeVisible({ timeout: 60_000 });
});

test('scadenza della chiave: avviso 30 giorni prima', async () => {
  const soon = new Date(Date.now() + 10 * 24 * 3600 * 1000);
  state.tokenExpiration = soon.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
  await page.goto('admin/#/guida');
  await page.reload();
  await expect(page.getByText('La chiave GitHub scade')).toBeVisible({ timeout: 30_000 });
  state.tokenExpiration = null;
});

test('copertina: email per le segnalazioni e link donazioni validati', async () => {
  await page.goto('admin/#/guida');
  await page.locator('label:has-text("Link per le donazioni") input').fill('paypal.me/esempio');
  const before = state.count();
  await page.locator('button:has-text("Salva e pubblica")').first().click();
  await expect(page.getByText('deve iniziare con https://')).toBeVisible();
  expect(state.count()).toBe(before);
  await page.locator('label:has-text("Link per le donazioni") input').fill('https://paypal.me/esempio');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  expect(yamlOf('src/content/guida/info.yaml').donationUrl).toBe('https://paypal.me/esempio');
});

test('copertina: statistiche GoatCounter anche incollando l\'indirizzo intero', async () => {
  await page.goto('admin/#/guida');
  const field = page.locator('label:has-text("Codice GoatCounter") input');
  await field.fill('https://Esempio-Guida.goatcounter.com/');
  await expect(field).toHaveValue('esempio-guida');
  await expect(page.locator('[data-goatcounter-preview]')).toContainText('esempio-guida.goatcounter.com');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  expect(yamlOf('src/content/guida/info.yaml').goatcounter).toBe('esempio-guida');
});

test('stazioni meteo: confronto della pioggia, correzione suggerita e automatica', async () => {
  const total = { hours: 1300, obs: 34.6, mod: 16, ratio: 2.16, rainyObs: 66, rainyMod: 25, hits: 21, tBias: -0.2, uBias: -3 };
  const t = { tBias: -0.2, uBias: -3, tHours: 600, uHours: 600 };
  state.seedBranch('stazioni-meteo', {
    'riepilogo.json': Buffer.from(JSON.stringify({
      network: 'dpcn-umbria', updated: '2026-12-15T09:00:00Z', days: 60, from: '2026-12-06T00', to: '2026-12-15T09',
      total,
      stations: [
        { name: 'Castagnacupa', la: 42.67, lo: 12.654, hours: 650, obs: 10, mod: 6, ratio: 1.67, rainyObs: 20, rainyMod: 7, hits: 6, ...t },
        { name: 'Terni', la: 42.56, lo: 12.65, hours: 650, obs: 24.6, mod: 10, ratio: 2.46, rainyObs: 46, rainyMod: 18, hits: 15, ...t },
      ],
      suggested: 2,
    })),
    'recenti.json': Buffer.from(JSON.stringify({
      updated: new Date().toISOString(), from: '2026-11-24T10', hours: 504, exclude: [],
      stations: [{ name: 'Castagnacupa', suspect: false }, { name: 'Terni', suspect: true }],
      factor: {
        value: 1.72, base: 1.6, est: 1.85, obs: 48, mod: 24, rainy: 34, updated: new Date().toISOString(), note: null,
        history: Array.from({ length: 15 }, (_, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, i < 8 ? 1.6 : 1.72, i === 9]),
      },
    })),
  });
  await page.goto('admin/#/vie');
  await page.goto('admin/#/guida');
  const field = page.locator('[data-station-network]');
  await field.fill('');
  await expect(page.locator('[data-stations-box]')).toHaveCount(0);
  await field.fill('DPCN-umbria');
  await expect(field).toHaveValue('dpcn-umbria');
  const rain = page.locator('[data-rain-factor]');
  await rain.selectOption('1.6');
  // correzione automatica calcolata dal workflow, non ancora scelta
  const auto = page.locator('[data-factor-box]');
  await expect(auto.locator('[data-factor-value]')).toHaveText('×1,72');
  await expect(auto.locator('[data-factor-sub]')).toContainText('48 mm misurati in 34 ore di pioggia · 2 stazioni');
  await expect(auto.locator('[data-factor-bars] span')).toHaveCount(3);
  await expect(auto.locator('[data-factor-suspect]')).toContainText('«Terni» segna 0 mm');
  await expect(auto.locator('[data-factor-auto]')).toBeVisible();
  const box = page.locator('[data-stations-box]');
  await expect(box).toContainText('Dal 6/12/2026 al 15/12/2026, 2 stazioni.');
  await expect(box).toContainText('Pioggia misurata 34,6 mm, il modello ne stimava 16 mm (misurata = 2,16 × modello).');
  await expect(box).toContainText('Ore di pioggia: 66 misurate, il modello ne ha prese 21 e ne ha segnate 4 in più.');
  await expect(box).toContainText('temperatura del modello -0,2 °C, umidità -3 punti');
  await expect(box.locator('[data-stations-advice]')).toContainText('Le stazioni suggeriscono «Doppia»');
  await box.locator('[data-stations-use]').click();
  await expect(page.locator('[data-rain-factor]')).toHaveValue('2');
  await expect(box.locator('[data-stations-advice]')).toContainText('La correzione scelta («Doppia») va bene.');
  await expect(box.locator('[data-stations-use]')).toHaveCount(0);
  // stazione per stazione: mappa con il rapporto vera/modello e spunta «Usa»
  await expect(box.locator('[data-stations-map] .st-ed-pin')).toHaveCount(2);
  await expect(box.locator('[data-station-row="Terni"]')).toContainText('×2,5');
  await expect(box.locator('[data-station-row="Terni"]')).toContainText('15 su 46');
  await box.locator('[data-station-row="Castagnacupa"] [data-station-use]').uncheck();
  await expect(box).toContainText('Dal 6/12/2026 al 15/12/2026, 1 stazione.');
  await expect(box).toContainText('Pioggia misurata 24,6 mm, il modello ne stimava 10 mm (misurata = 2,46 × modello).');
  await expect(box.locator('.st-ed-off')).toHaveCount(1);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const g = yamlOf('src/content/guida/info.yaml');
  expect(g.stationNetwork).toBe('dpcn-umbria');
  expect(g.rainFactor).toBe(2);
  expect(g.stationExclude).toEqual(['Castagnacupa']);
  expect(g.rainAuto).toBeUndefined();

  // «Automatica»: il valore viene dal workflow; «Fissa» lo tiene come correzione fissa
  await auto.locator('[data-factor-auto]').click();
  await expect(rain).toHaveValue('auto');
  await expect(page.locator('[data-rain-hint]')).toContainText('Calcolata ogni 3 ore');
  await expect(page.locator('[data-rain-hint]')).toContainText('si usa «Doppia»');
  await expect(box.locator('[data-stations-use]')).toHaveCount(0);
  await auto.locator('[data-factor-fix]').click();
  await expect(rain).toHaveValue('1.72');
  await expect(rain.locator('option:checked')).toHaveText('×1,72');
  await rain.selectOption('auto');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const g2 = yamlOf('src/content/guida/info.yaml');
  expect(g2.rainAuto).toBe(true);
  expect(g2.rainFactor).toBe(1.72);
});

test('personalizza la guida: nome dell\'app, colore, barra, sezioni e icona in un solo salvataggio', async () => {
  await page.goto('admin/#/guida');
  await expect(page.getByRole('heading', { name: 'Personalizza la guida' })).toBeVisible({ timeout: 30_000 });
  // una sola voce nel menu: niente più «Impostazioni» né «Copertina e crediti»
  const nav = page.getByRole('navigation', { name: "Sezioni dell'editor" }).first();
  await expect(nav.getByRole('link', { name: 'Impostazioni' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Copertina e crediti' })).toHaveCount(0);
  await page.locator('label:has-text("Nome dell\'app sul telefono") input').fill('Guida di Prova');
  await expect(page.locator('[data-app-name-preview]')).toHaveText('Guida di Prova');
  await page.getByRole('group', { name: 'Colore principale' }).getByRole('button', { name: 'Verde' }).click();
  await page.getByRole('group', { name: 'Barra in alto' }).getByRole('button', { name: 'Chiara' }).click();
  await page.locator('[data-section="climbs"]').uncheck();
  // icona: un PNG quadrato di 256 px disegnato al momento
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'); g.fillStyle = '#0f766e'; g.fillRect(0, 0, 256, 256);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.locator('[data-icon-input]').setInputFiles({ name: 'icona.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.locator('[data-icon-preview]')).toHaveAttribute('src', /^data:image\/png/);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const g = yamlOf('src/content/guida/info.yaml');
  expect(g.appName).toBe('Guida di Prova');
  expect(g.accent).toBe('verde');
  expect(g.header).toBe('chiaro');
  expect(g.sections.climbs).toBe(false);
  expect(g.icon).toMatch(/^icona-[a-z0-9]+\.png$/);
  expect(state.file(`src/content/guida/${g.icon}`)).not.toBeNull();
  // #/impostazioni apre lo stesso pannello, alla parte «Accesso e sicurezza»
  await page.goto('admin/#/impostazioni');
  await expect(page.getByRole('heading', { name: '7 · Accesso e sicurezza' })).toBeInViewport();
});

test('validazione: senza nome non si salva', async () => {
  await page.goto(`admin/#/vie/${routeWithPitches.id}`);
  await expect(page.locator('h1')).toHaveText(routeWithPitches.data.name, { timeout: 30_000 });
  await page.locator('label:has-text("Nome della via") input').fill('');
  const before = state.count();
  await page.locator('button:has-text("Salva e pubblica")').first().click();
  await expect(page.getByText('Manca il nome della via').first()).toBeVisible();
  expect(state.count()).toBe(before);
  await page.locator('label:has-text("Nome della via") input').fill(routeWithPitches.data.name);
});

test('foto caricata dal dispositivo e salvata nello stesso commit', async () => {
  const r = routeWithPitches;
  await page.locator('section:has(h2:has-text("Foto")) button').first().click();
  if (await page.getByRole('dialog', { name: 'Scegli una foto' }).isHidden()) {
    await page.click('button:has-text("Cambia")');
  }
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('#photo-upload-input', { name: 'Parete Nord Test.png', mimeType: 'image/png', buffer: png });
  await expect(page.getByText('(nuova, da salvare)')).toBeVisible();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.photo.src).toBe('../../assets/foto/parete-nord-test.jpg');
  const jpg = state.buffer('src/assets/foto/parete-nord-test.jpg');
  expect(jpg && jpg[0] === 0xff && jpg[1] === 0xd8).toBe(true);
});

test('foto HEIC di iPhone: convertita in JPG anche se il browser non la legge (e senza tipo, come su Windows)', async () => {
  const r = routeWithPitches;
  await page.goto(`admin/#/vie/${r.id}`);
  await page.locator('section:has(h2:has-text("Foto")) button').first().click();
  if (await page.getByRole('dialog', { name: 'Scegli una foto' }).isHidden()) {
    await page.click('button:has-text("Cambia")');
  }
  await expect(page.locator('#photo-upload-input')).toHaveAttribute('accept', /\.heic/);
  const heic = readFileSync(new URL('./fixtures/parete-iphone.heic', import.meta.url));
  await page.setInputFiles('#photo-upload-input', { name: 'IMG_0042.HEIC', mimeType: '', buffer: heic });
  await expect(page.getByText('(nuova, da salvare)')).toBeVisible({ timeout: 30_000 });
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  expect(yamlOf(`src/content/vie/${r.id}.yaml`).photo.src).toBe('../../assets/foto/img-0042.jpg');
  const jpg = state.buffer('src/assets/foto/img-0042.jpg');
  expect(jpg[0] === 0xff && jpg[1] === 0xd8).toBe(true);
  // stessa misura e stessi colori della foto originale (cielo azzurro in alto, roccia sotto)
  const px = await page.evaluate(b64 => new Promise(res => {
    const i = new Image();
    i.onload = () => {
      const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(i, 0, 0);
      res({ w: i.naturalWidth, h: i.naturalHeight, sky: [...x.getImageData(320, 20, 1, 1).data], rock: [...x.getImageData(320, 400, 1, 1).data] });
    };
    i.src = `data:image/jpeg;base64,${b64}`;
  }), jpg.toString('base64'));
  expect([px.w, px.h]).toEqual([640, 480]);
  expect(px.sky[2]).toBeGreaterThan(px.sky[0] + 60);
  expect(Math.abs(px.rock[0] - 182)).toBeLessThan(20);
  // un file che non è una foto: messaggio chiaro
  await page.locator('section:has(h2:has-text("Foto")) button').first().click();
  if (await page.getByRole('dialog', { name: 'Scegli una foto' }).isHidden()) await page.click('button:has-text("Cambia")');
  await page.setInputFiles('#photo-upload-input', { name: 'appunti.txt', mimeType: '', buffer: Buffer.from('non sono una foto') });
  await expect(page.getByText('Scegli un file immagine (JPG, PNG, WebP o HEIC)').first()).toBeVisible({ timeout: 15_000 });
  // un HEIC rovinato: si prova a convertirlo, poi si spiega cosa fare
  await page.setInputFiles('#photo-upload-input', { name: 'rovinata.heic', mimeType: 'image/heic', buffer: heic.subarray(0, 400) });
  await expect(page.getByText('Non riesco a leggere questa foto HEIC').first()).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
});

test('nuova via', async () => {
  await page.goto('admin/#/vie/nuova');
  await expect(page.locator('h1')).toHaveText('Nuova scheda');
  await page.locator('label:has-text("Nome della via") input').fill('Spigolo di Prova E2E');
  await page.locator('label:has-text("Grado max") input').fill('5c');
  await page.locator('section:has(h2:has-text("Tiri")) label:has-text("Grado") input').first().fill('5c');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf('src/content/vie/spigolo-di-prova-e2e.yaml');
  expect(y.name).toBe('Spigolo di Prova E2E');
  expect(y.type).toBe('multipitch');
  await expect(page.getByText('/via/spigolo-di-prova-e2e/')).toBeVisible();
});

test('falesia: gradi calcolati dall\'elenco, senza grado massimo nel file', async () => {
  const r = cragWithRoutes;
  test.skip(!r, 'nessuna falesia con elenco vie');
  const stats = cragStats(r.data.cragRoutes);
  await page.goto(`admin/#/vie/${r.id}`);
  await expect(page.locator('label:has-text("Grado max")')).toHaveCount(0);
  await expect(page.locator('[data-grade-range]').first()).toContainText(stats.hardest.grade);
  await expect(page.getByRole('heading', { name: 'Vie per grado' })).toBeVisible();
  // Una nuova via più difficile allarga l'intervallo
  await page.click('button:has-text("Aggiungi via")');
  const last = page.locator('section:has(h2:has-text("Vie della falesia")) label:has-text("Nome") input').last();
  await last.fill('Via di prova 9a');
  await page.locator('section:has(h2:has-text("Vie della falesia")) label:has-text("Grado") input').last().fill('9a');
  await expect(page.locator('[data-grade-range]').first()).toContainText('9a');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.gradeMax).toBeUndefined();
  expect(y.gradeObbl).toBeUndefined();
  expect(y.cragRoutes.at(-1)).toMatchObject({ name: 'Via di prova 9a', grade: '9a' });
});

test('falesia: settori rinominati (anche nelle vie), posizione sulla mappa ed esposizione', async () => {
  const r = cragWithSectors;
  test.skip(!r, 'nessuna falesia con settori');
  const sectors = cragSectorList(r.data).filter(s => !s.other);
  const first = sectors[0];
  await page.goto(`admin/#/vie/${r.id}`);
  const section = page.locator('section:has(h2:has-text("Settori della falesia"))');
  await expect(section.locator('h2')).toContainText(`(${sectors.length})`);
  const cards = section.locator('[data-sector-editor]');
  await expect(cards).toHaveCount(sectors.length);
  const card = cards.first();
  await expect(card).toContainText(`${first.routes.length} ${first.routes.length === 1 ? 'via' : 'vie'}: 1 ${first.routes[0].route.name}`);
  // Nome cambiato: si conferma uscendo dal campo e cambia anche nelle vie
  await card.getByLabel('Nome del settore').fill('Settore di prova');
  await card.getByLabel('Nome del settore').press('Enter');
  await expect(page.locator('#crag-sector-names option[value="Settore di prova"]')).toHaveCount(1);
  // Un nome già usato non si accetta
  if (sectors.length > 1) {
    await cards.nth(1).getByLabel('Nome del settore').fill('settore di PROVA');
    await cards.nth(1).getByLabel('Nome del settore').press('Enter');
    await expect(cards.nth(1).getByLabel('Nome del settore')).toHaveValue(sectors[1].name);
  }
  await card.locator('label:has-text("Esposizione") input').fill('Nord');
  await card.getByRole('button', { name: 'Segna sulla mappa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Scegli il punto sulla mappa' });
  await dialog.locator('.leaflet-container').click({ position: { x: 200, y: 160 } });
  await dialog.getByRole('button', { name: 'Usa questo punto' }).click();
  await expect(card).toContainText('Cambia sulla mappa');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.cragSectors[0]).toMatchObject({ name: 'Settore di prova', exposure: 'Nord' });
  expect(typeof y.cragSectors[0].gps.lat).toBe('number');
  expect(y.cragSectors.map(s => s.name)).toEqual(['Settore di prova', ...sectors.slice(1).map(s => s.name)]);
  expect(y.cragRoutes.filter(c => c.sectorTag === 'Settore di prova')).toHaveLength(first.routes.length);
  expect(y.cragRoutes.some(c => c.sectorTag === first.name)).toBe(false);
});

test('falesia: vie disegnate e numerate sulla foto del settore', async () => {
  const r = cragWithSectors;
  test.skip(!r, 'nessuna falesia con settori');
  await page.goto(`admin/#/vie/${r.id}`);
  const section = page.locator('section:has(h2:has-text("Settori della falesia"))');
  const card = section.locator('[data-sector-editor]').first();
  // Foto del settore dalla libreria, poi il disegno
  if (!(await card.locator('[data-topo-open]').count())) {
    await card.locator('button:has-text("Scegli dalla libreria")').click();
    await page.getByRole('dialog', { name: 'Scegli una foto' }).locator('button:has(img)').first().click();
  }
  await card.locator('[data-topo-open]').click();
  const dialog = page.getByRole('dialog', { name: /^Vie sulla foto/ });
  await expect(dialog).toBeVisible();
  const draw = dialog.locator('[data-topo-draw]');
  // Aspetta la foto: le proporzioni del disegno sono le sue
  await expect.poll(() => dialog.locator('[data-topo-canvas] img').evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
  await page.waitForTimeout(200);
  // Prima via: tre punti dal piede alla catena, poi uno tolto e rimesso
  await dialog.locator('[data-topo-pick]').first().click();
  const box = await draw.boundingBox();
  await draw.click({ position: { x: box.width * 0.2, y: box.height * 0.9 } });
  await draw.click({ position: { x: box.width * 0.25, y: box.height * 0.5 } });
  await draw.click({ position: { x: box.width * 0.22, y: box.height * 0.1 } });
  await expect(dialog.locator('[data-topo-point]')).toHaveCount(3);
  await dialog.getByRole('button', { name: "Togli l'ultimo punto" }).click();
  await expect(dialog.locator('[data-topo-point]')).toHaveCount(2);
  // Un punto si sposta trascinandolo
  const p1 = await dialog.locator('[data-topo-point="1"]').boundingBox();
  await page.mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.15, { steps: 5 });
  await page.mouse.up();
  await expect(dialog.locator('[data-topo-point]')).toHaveCount(2);
  await expect(dialog).toContainText('1 di');
  // Seconda via
  await dialog.getByRole('button', { name: 'Via successiva →' }).click();
  await draw.click({ position: { x: box.width * 0.6, y: box.height * 0.95 } });
  await draw.click({ position: { x: box.width * 0.62, y: box.height * 0.2 } });
  await expect(dialog).toContainText('2 di');
  await dialog.getByRole('button', { name: 'Fatto' }).click();
  await expect(card).toContainText('2 di');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  const first = cragSectorList(y).filter(s => !s.other)[0];
  const lines = first.routes.map(x => x.route.topo).filter(Boolean);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toHaveLength(2);
  // Il piede è in basso (y grande), la catena è stata spostata in alto a destra
  expect(lines[0][0][1]).toBeGreaterThan(800);
  expect(lines[0][1][0]).toBeGreaterThan(260);
  expect(lines[0][1][1]).toBeLessThan(250);
  expect(y.cragSectors[0].photo.src).toMatch(/assets\/foto\//);
});

test('avvicinamento: sentiero disegnato, attacco spostato, GPX importato e salvati', async () => {
  const r = routeWithZone || routes.find(x => x.data.gps?.lat);
  await page.goto(`admin/#/vie/${r.id}/avvicinamento`);
  await expect(page.getByRole('heading', { name: /^Avvicinamento (e discesa )?sulla mappa$/ })).toBeVisible();
  const map = page.locator('[data-approach-editor-map]');
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  // Tre punti del sentiero, aggiunti a quelli che la via ha già (dipende dai dati veri)
  const had = r.data.approachTrack?.length || 0;
  await page.getByRole('button', { name: /Disegna sentiero|Sentiero di accesso/ }).click();
  for (const [fx, fy] of [[0.12, 0.88], [0.22, 0.8], [0.3, 0.9]]) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await expect(page.locator('[data-track-count]')).toHaveText(String(had + 3));
  await expect(page.locator('[data-track-distance]')).not.toHaveText('—');
  // Attacco nel punto esatto: si tocca un punto libero della mappa (sopra un segnaposto o
  // una linea il tocco non sposta l'attacco; dove siano dipende dai dati della via)
  await page.getByRole('button', { name: /Sposta attacco/ }).click();
  const before = await page.locator('[data-attacco-coords]').textContent();
  const freeSpot = async () => {
    await page.waitForTimeout(400); // la mappa può ricentrarsi dopo ogni modifica
    return page.evaluate(({ x, y, w, h }) => {
      for (const [fx, fy] of [[0.72, 0.3], [0.55, 0.2], [0.85, 0.55], [0.6, 0.65], [0.4, 0.3], [0.9, 0.15], [0.7, 0.85]]) {
        const px = x + w * fx, py = y + h * fy;
        const el = document.elementFromPoint(px, py);
        if (el && !el.closest('.leaflet-marker-icon, .leaflet-interactive, .leaflet-control, .leaflet-tooltip, .leaflet-popup, button')) return [px, py];
      }
      return [x + w * 0.72, y + h * 0.3];
    }, { x: box.x, y: box.y, w: box.width, h: box.height });
  };
  await page.mouse.click(...await freeSpot());
  await expect(page.locator('[data-attacco-coords]')).not.toHaveText(before);
  await page.locator('label:has-text("Tempo") input').fill('15 min');
  // Annulla l'ultimo passo e rifallo
  await page.getByRole('button', { name: '↶ Annulla' }).click();
  await expect(page.locator('[data-attacco-coords]')).toHaveText(before);
  await page.mouse.click(...await freeSpot());
  await expect(page.locator('[data-attacco-coords]')).not.toHaveText(before);
  await expect(page.locator('[data-try-mapy]')).toHaveAttribute('href', /^https:\/\/mapy\.com\/fnc\/v1\/route\?/);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  // Dopo il salvataggio: il sentiero esatto si apre in Mapy.cz dal file GPX pubblicato
  await expect(page.locator('[data-try-mapy-track]')).toHaveAttribute('href', new RegExp(`^https://mapy\\.com/fnc/v1/gpx\\?url=https%3A%2F%2F.+gpx%2F${r.id}\\.gpx$`));
  let y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.approachTrack).toHaveLength(had + 3);
  expect(y.approachTime).toBe('15 min');
  expect(y.gps.lat).not.toBe(r.data.gps.lat);
  expect(y.parking).toBe(r.data.parking);

  // Traccia GPX registrata, usata tutta: sostituisce il sentiero (semplificata)
  const [la, ln] = [y.gps.lat, y.gps.lng];
  const trkpts = Array.from({ length: 60 }, (_, i) => `<trkpt lat="${(la - 0.003 + i * 0.00005).toFixed(6)}" lon="${(ln - 0.002 + (i % 3) * 0.000002).toFixed(6)}"/>`).join('');
  await page.setInputFiles('[data-gpx-input]', { name: 'registrata.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(`<gpx><trk><trkseg>${trkpts}</trkseg></trk></gpx>`) });
  const choice = page.locator('[data-gpx-choice]');
  await expect(choice).toContainText('registrata');
  await choice.getByLabel('Usarla tutta come sentiero').check();
  await choice.getByRole('button', { name: 'Continua' }).click();
  await expect(choice).toHaveCount(0); // traccia salvata nel catalogo
  await expect(choice).toHaveCount(0);
  await expect(page.locator('[data-track-count]')).not.toHaveText(String(had + 3));
  const n = Number(await page.locator('[data-track-count]').textContent());
  expect(n).toBeGreaterThan(0);
  expect(n).toBeLessThan(60);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.approachTrack).toHaveLength(n);
});

test('discesa: sentiero di discesa disegnato e salvato (vie lunghe)', async () => {
  // meglio una via senza discesa disegnata: i clic non cadono sui punti che ci sono già
  const r = multipitch.find(x => x.data.gps?.lat && !(x.data.descentTrack || []).length) || multipitch.find(x => x.data.gps?.lat) || multipitch[0];
  await page.goto(`admin/#/vie/${r.id}/avvicinamento`);
  await expect(page.getByRole('heading', { name: 'Avvicinamento e discesa sulla mappa' })).toBeVisible();
  const map = page.locator('[data-approach-editor-map]');
  await map.scrollIntoViewIfNeeded();
  const box = await map.boundingBox();
  // la via può avere già un sentiero di discesa: si contano i punti aggiunti
  const before = (r.data.descentTrack || []).length;
  await page.getByRole('button', { name: /Sentiero di discesa/ }).click();
  for (const [fx, fy] of [[0.6, 0.2], [0.68, 0.4], [0.62, 0.62], [0.5, 0.8]]) await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
  await expect(page.locator('[data-descent-count]')).toHaveText(String(before + 4));
  await expect(page.locator('[data-descent-distance]')).not.toHaveText('—');
  // Il sentiero di accesso non cambia
  const accessBefore = await page.locator('[data-track-count]').textContent();
  // Un punto tolto
  await page.getByRole('button', { name: '↶ Annulla' }).click();
  await expect(page.locator('[data-descent-count]')).toHaveText(String(before + 3));
  await expect(page.locator('[data-track-count]')).toHaveText(accessBefore);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.descentTrack).toHaveLength(before + 3);
  expect(state.messages().at(-1)).toMatch(/^Avvicinamento e discesa aggiornati/);
  // Discesa da un GPX registrato
  const [la, ln] = y.descentTrack[0];
  const trkpts = Array.from({ length: 40 }, (_, i) => `<trkpt lat="${(la - i * 0.00006).toFixed(6)}" lon="${(ln + (i % 4) * 0.00004).toFixed(6)}"/>`).join('');
  await page.setInputFiles('[data-gpx-input]', { name: 'discesa.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(`<gpx><trk><trkseg>${trkpts}</trkseg></trk></gpx>`) });
  await page.locator('[data-gpx-choice]').getByLabel('Usarla tutta come discesa').check();
  await page.locator('[data-gpx-choice]').getByRole('button', { name: 'Continua' }).click();
  await expect(page.locator('[data-gpx-choice]')).toHaveCount(0); // traccia salvata nel catalogo
  await expect(page.locator('[data-descent-count]')).not.toHaveText(String(before + 3));
  await expect(page.locator('[data-track-count]')).toHaveText(accessBefore);
});

test('GPX da ricalcare: catalogo su GitHub senza orari, tratto preso con due tocchi, punti agganciati, salvato', async () => {
  // Una via senza sentiero disegnato (non toccata dai test di prima)
  const r = routes.find(x => x.data.type !== 'multipitch' && x.data.gps?.lat && !(x.data.approachTrack || []).length && x.id !== routeWithZone?.id)
    || routes.find(x => x.data.gps?.lat && x.id !== routeWithZone?.id);
  const [la, ln] = [r.data.gps.lat, r.data.gps.lng];
  // Traccia registrata: ~1,1 km verso nord-est che passa dall'attacco e prosegue oltre
  const gpxPts = Array.from({ length: 46 }, (_, i) => [la - 0.0045 + i * 0.0002, ln - 0.003 + i * 0.00013 + (i % 2) * 0.00002]);
  const gpx = (name, pts, t0 = '2026-10-12T07:30:00Z') => Buffer.from(`<?xml version="1.0"?><gpx version="1.1"><metadata><name>${name}</name></metadata><trk><trkseg>${
    pts.map(([a, b], i) => `<trkpt lat="${a.toFixed(6)}" lon="${b.toFixed(6)}"><time>${new Date(Date.parse(t0) + i * 20000).toISOString()}</time></trkpt>`).join('')}</trkseg></trk></gpx>`);
  const offLine = p => Math.min(...gpxPts.slice(1).map((q, i) => {
    // distanza in metri da un tratto della traccia (piano locale)
    const k = Math.cos((la * Math.PI) / 180) * 111320, m = 110540;
    const [ax, ay] = [(gpxPts[i][1] - p[1]) * k, (gpxPts[i][0] - p[0]) * m];
    const [bx, by] = [(q[1] - p[1]) * k, (q[0] - p[0]) * m];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy)));
    return Math.hypot(ax + t * dx, ay + t * dy);
  }));

  await page.goto(`admin/#/vie/${r.id}/avvicinamento`);
  await expect(page.getByRole('heading', { name: /^Avvicinamento (e discesa )?sulla mappa$/ })).toBeVisible();
  await expect(page.locator('[data-ricalco]')).toContainText('Tracce GPX da ricalcare');

  // Il file scelto: «Cosa vuoi farne?» → ricalcarla
  await page.setInputFiles('[data-gpx-input]', { name: 'giro.gpx', mimeType: 'application/gpx+xml', buffer: gpx('Giro di prova', gpxPts) });
  const choice = page.locator('[data-gpx-choice]');
  await expect(choice).toContainText('Giro di prova');
  await expect(choice).toContainText('registrata il 12 ott');
  await expect(choice.getByLabel('Ricalcarla sulla mappa')).toBeChecked();
  await choice.getByRole('button', { name: 'Continua' }).click();
  await expect(page.locator('[data-ricalco-traccia="Giro di prova"]')).toBeVisible();
  await expect(page.locator('path.traccia-ricalco')).toHaveCount(1);
  await expect(page.locator('[data-tratto-hint]')).toContainText('dove inizia');
  await expect(page.getByRole('button', { name: 'Prendi un tratto' })).toHaveAttribute('aria-pressed', 'true');

  const map = page.locator('[data-approach-editor-map]');
  await map.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  // Punto della linea viola sullo schermo (lontano dai segnaposto), a una frazione della sua lunghezza
  // (dy: scostamenti provati in ordine, in px; il primo punto libero da segnaposto e pulsanti vince)
  const onLine = (fractions, dy = 0) => page.evaluate(({ frs, dys }) => {
    const path = document.querySelector('path.traccia-ricalco');
    const len = path.getTotalLength(), ctm = path.getScreenCTM();
    for (const fr of frs) for (const d of dys) {
      const p = path.getPointAtLength(len * fr);
      const q = new DOMPoint(p.x, p.y).matrixTransform(ctm);
      const el = document.elementFromPoint(q.x, q.y + d);
      if (el && el.closest('[data-approach-editor-map]') && !el.closest('.leaflet-marker-icon, .leaflet-control, button')) return [q.x, q.y + d];
    }
    return null;
  }, { frs: fractions, dys: [dy].flat() });
  const start = await onLine([0.1, 0.12, 0.08, 0.15, 0.05]);
  // (l'attacco della scheda è a metà della traccia: il suo segnaposto copre la linea lì attorno)
  const end = await onLine([0.72, 0.7, 0.75, 0.68, 0.78]);
  expect(start && end).toBeTruthy();
  await page.mouse.click(...start);
  await expect(page.locator('[data-tratto-hint]')).toContainText('Inizio scelto');
  await page.mouse.click(...end);
  const card = page.locator('[data-tratto]');
  await expect(card).toBeVisible();
  await expect(page.locator('path.tratto-scelto')).toHaveCount(1);
  // circa 6/10 della traccia (~1,1 km)
  const meters = Number((await page.locator('[data-tratto-length]').textContent()).replace(/\D/g, ''));
  expect(meters).toBeGreaterThan(400);
  expect(meters).toBeLessThan(900);
  await card.getByLabel('Metti l\'attacco alla fine del tratto').check();
  await card.getByRole('button', { name: 'Usalo come sentiero di accesso' }).click();
  await expect(card).toHaveCount(0);
  const n = Number(await page.locator('[data-track-count]').textContent());
  expect(n).toBeGreaterThan(0);

  // Un punto disegnato a mano 8 px accanto alla linea viola si aggancia a lei
  // (oltre l'attacco: sopra o sotto la linea, dove il segnaposto «Attacco» non la copre)
  const near = await onLine([0.85, 0.88, 0.82, 0.9, 0.93, 0.96, 0.8], [8, -8]);
  expect(near).toBeTruthy();
  await page.mouse.click(...near);
  await expect(page.locator('[data-track-count]')).toHaveText(String(n + 1));
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.approachTrack).toHaveLength(n + 1);
  // sulla linea viola (che nel catalogo è alleggerita di qualche metro): un punto non agganciato sarebbe a 15-30 m
  for (const p of y.approachTrack) expect(offLine(p)).toBeLessThan(5);
  expect(offLine([y.gps.lat, y.gps.lng])).toBeLessThan(5);
  // La traccia non è nella scheda: è un file a parte nel catalogo su GitHub, senza orari
  expect(JSON.stringify(y)).not.toContain('Giro di prova');
  const catalogo = () => state.paths('tracce/').map(path => ({ path, text: state.file(path) }));
  const fileOf = name => catalogo().filter(f => f.text.includes(`<name>${name}</name>`));
  expect(fileOf('Giro di prova')).toHaveLength(1);
  const giro = fileOf('Giro di prova')[0];
  expect(giro.path).toMatch(/^tracce\/giro-di-prova-[a-z0-9]{4}\.gpx$/);
  expect(giro.text).toContain('<time>2026-10-12T12:00:00Z</time>');
  expect(giro.text).not.toMatch(/T07:|T08:/);
  expect(state.messages()).toContain('Traccia GPX aggiunta: «Giro di prova»');

  // Catalogo: la traccia è tra le vicine; due file insieme, uno vicino e uno lontano
  await page.getByRole('button', { name: /^Catalogo/ }).click();
  const dialog = page.locator('[data-tracce-dialog]');
  // l'attacco ora è sulla traccia
  await expect(dialog.locator('[data-traccia="Giro di prova"]')).toContainText('passa dall\'attacco');
  await expect(dialog.locator('[data-traccia="Giro di prova"]').getByRole('checkbox')).toBeChecked();
  const nearPts = gpxPts.slice(10, 30).map(([a, b]) => [a + 0.0003, b - 0.0002]);
  const farPts = gpxPts.map(([a, b]) => [a + 0.09, b + 0.05]);
  await page.setInputFiles('[data-tracce-input]', [
    { name: 'vicina.gpx', mimeType: 'application/gpx+xml', buffer: gpx('Cresta est', nearPts, '2026-09-28T08:00:00Z') },
    { name: 'lontana.gpx', mimeType: 'application/gpx+xml', buffer: gpx('Lontana', farPts) },
  ]);
  await expect(dialog.locator('[data-tracce-msg]')).toContainText('2 tracce aggiunte');
  expect(state.messages()).toContain('2 tracce GPX aggiunte: «Cresta est», «Lontana»');
  expect(fileOf('Cresta est')[0].text).not.toMatch(/T08:/);
  await expect(dialog).toContainText('Vicine a questa scheda');
  await expect(dialog).toContainText('Altre tracce');
  await expect(dialog.locator('[data-traccia="Lontana"]')).toContainText(/a \d+,\d km da qui/);
  // Le nuove tracce vicine si vedono subito sulla mappa, le lontane no
  await expect(dialog.locator('[data-traccia="Cresta est"]').getByRole('checkbox')).toBeChecked();
  await expect(dialog.locator('[data-traccia="Lontana"]').getByRole('checkbox')).not.toBeChecked();
  // Stesso file una seconda volta: niente doppioni
  await page.setInputFiles('[data-tracce-input]', { name: 'vicina.gpx', mimeType: 'application/gpx+xml', buffer: gpx('Cresta est', nearPts, '2026-09-28T08:00:00Z') });
  await expect(dialog.locator('[data-tracce-msg]')).toContainText('era già nel catalogo');
  // Rinomina e togli
  await dialog.getByRole('button', { name: 'Nome e altro: Lontana' }).click();
  await dialog.getByLabel('Nome', { exact: true }).fill('Traccia di Marco');
  await dialog.getByRole('button', { name: 'Salva il nome' }).click();
  await expect(dialog.locator('[data-traccia="Traccia di Marco"]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Chiudi' }).click();
  expect(fileOf('Traccia di Marco')).toHaveLength(1);
  expect(fileOf('Lontana')).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Nome e altro: Cresta est' }).click();
  await dialog.getByRole('button', { name: 'Togli dal catalogo' }).click();
  await expect(dialog.locator('[data-traccia="Cresta est"]')).toHaveCount(0);
  expect(fileOf('Cresta est')).toHaveLength(0);
  await expect(dialog.locator('[data-tracce-shown]')).toContainText('1 traccia');
  await dialog.getByRole('button', { name: 'Fatto' }).click();
  await expect(dialog).toHaveCount(0);

  // Il catalogo si legge da GitHub: un file cambiato là (es. da un altro dispositivo) si vede
  // dopo aver ricaricato la pagina, e la traccia resta mostrata su questa mappa
  state.externalEdit(giro.path, giro.text.replaceAll('Giro di prova', 'Giro del sabato'), 'Traccia rinominata altrove');
  await page.reload();
  await expect(page.getByRole('heading', { name: /^Avvicinamento (e discesa )?sulla mappa$/ })).toBeVisible();
  await expect(page.locator('[data-ricalco-traccia="Giro del sabato"]')).toBeVisible();
  await expect(page.locator('[data-ricalco-traccia]')).toHaveCount(1);
  // Nascosta da questa mappa: resta nel catalogo
  await page.getByRole('button', { name: 'Non mostrare «Giro del sabato» su questa mappa' }).click();
  await expect(page.locator('path.traccia-ricalco')).toHaveCount(0);
  await expect(page.locator('[data-ricalco]')).toContainText(/\d+ nel catalogo/);
});

test('schizzo: linee, sosta che crea il tiro, calata, simboli, foto spostata, aspetto', async () => {
  const r = multipitch[0];
  const pitches0 = r.data.pitches.length;
  // Quello che c'è già nello schizzo (lo si può cambiare con l'editor): il test controlla solo le aggiunte
  const before = r.data.sketchParts?.[0] || {};
  const kinds0 = (before.lines || []).map(l => l.kind);
  const calate0 = (before.stations || []).filter(s => s.kind === 'calata').length;
  const marks0 = (before.marks || []).length;
  const crux0 = (before.crux || []).length;
  // Tiri che non hanno ancora la sosta sullo schizzo: le prime soste si collegano a quelli
  const linked = new Set((r.data.sketchParts || []).flatMap(p => p.stations).filter(s => s.kind === 'sosta' && Number.isInteger(s.pitchIndex)).map(s => s.pitchIndex));
  const free = r.data.pitches.filter((_, i) => !linked.has(i)).length;
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  const area = page.locator('[data-sketch-area]');
  let box;
  const P = (x, y) => [box.x + (x / 240) * box.width, box.y + (y / 230) * box.height];
  const tool = async name => {
    await page.click(`[aria-label="Strumento"] button:has-text("${name}")`);
    await area.scrollIntoViewIfNeeded();
    box = await area.boundingBox();
  };
  const drag = async pts => {
    await page.mouse.move(...P(...pts[0]));
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...P(...p), { steps: 6 });
    await page.mouse.up();
  };

  // Linea della via (dall'alto verso il basso: si salva dal basso verso l'alto) e una variante
  await tool('Linee');
  await drag([[104, 25], [100, 60], [112, 95], [120, 130], [110, 165], [100, 215]]);
  // C'era già una linea della via: si sceglie di sostituirla
  if ((before.route || []).length >= 2) await page.getByRole('dialog', { name: "C'è già la linea della via" }).getByRole('button', { name: 'Sostituisci quella di prima' }).click();
  await page.click('[aria-label="Tipo di linea"] button:has-text("Variante")');
  await drag([[120, 130], [135, 110], [118, 70]]);
  // La variante appena disegnata resta selezionata: si descrive e prende il bollino sullo schizzo
  await page.fill('[data-variant-fields] [data-variant-field="name"]', 'Variante di prova');
  await page.fill('[data-variant-fields] [data-variant-field="grade"]', '6a');
  await page.fill('[data-variant-fields] [data-variant-field="desc"]', 'Sale dritta in placca');
  await expect(page.locator('[data-sketch-canvas] [data-variant-badge]').last()).toBeAttached();
  // Il bollino si sposta come le etichette: trascinato, poi rimesso su un lato e di nuovo trascinato
  await tool('Seleziona');
  const badge = page.locator('[data-label-handle^="variant-"]').last();
  await expect(badge).toHaveAttribute('aria-label', /Bollino della variante V\d/);
  const bb = await badge.boundingBox();
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 + 40, bb.y + bb.height / 2 + 10, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-label-pos]')).toContainText('Bollino spostato a mano');
  await page.locator('[data-label-pos]').getByRole('button', { name: 'Bollino a sinistra' }).click();
  await expect(page.locator('[data-label-pos]')).toContainText('Lato scelto da te');
  const bb2 = await badge.boundingBox();
  expect(bb2.x).toBeLessThan(bb.x + 20);
  await page.mouse.move(bb2.x + bb2.width / 2, bb2.y + bb2.height / 2);
  await page.mouse.down();
  await page.mouse.move(bb2.x + bb2.width / 2 + 50, bb2.y + bb2.height / 2 + 10, { steps: 6 });
  await page.mouse.up();
  await tool('Linee');
  // Forma della parete disegnata lungo il tratto, come nella simbologia delle guide
  await page.click('[aria-label="Forme della parete"] button:has-text("Colatoio")');
  await drag([[190, 40], [192, 80], [188, 120]]);
  await expect(page.locator('[data-sketch-canvas] [data-line="colatoio"]')).toHaveCount(1);
  // Sosta: oltre l'ultimo tiro nasce un tiro nuovo nella relazione
  await tool('Sosta + tiro');
  for (let i = 0; i <= free; i++) await page.mouse.click(...P(60 + i * 12, 40 + i * 8));
  await expect(page.locator('[data-pitch-card]')).toHaveCount(pitches0 + 1);
  await page.locator(`[data-pitch-card="${pitches0}"] label:has-text("Grado") input`).fill('V+');
  await page.locator(`[data-pitch-card="${pitches0}"] label:has-text("Lunghezza") input`).fill('25 m');
  // Calata in doppia, simbolo, passo chiave
  await tool('Calata');
  await page.mouse.click(...P(200, 60));
  await page.locator('[data-calata-card] label:has-text("Corda doppia") input').fill('30 m');
  await tool('Simboli');
  await page.click('[aria-label="Simbolo"] button[title^="CL clessidra"]');
  await page.mouse.click(...P(90, 150));
  // Chiodi normali contati: «P8»
  await page.click(`[aria-label="Simbolo"] button[title="Chiodo normale d'alpinismo"]`);
  await page.fill('[data-mark-count]', '8');
  await page.mouse.click(...P(70, 180));
  await expect(page.locator('[data-sketch-canvas] [data-mark="chiodo"] text')).toHaveText('8');
  await tool('Passo chiave');
  await page.fill('input[placeholder="es. V+"]', 'VI');
  await page.mouse.click(...P(150, 150));
  // Foto di sfondo, ingrandita e spostata (il disegno la segue)
  await panel('Foto e parete');
  await page.click('button:has-text("Usa una foto come sfondo"), button:has-text("Cambia foto")');
  await page.getByRole('dialog', { name: 'Scegli una foto' }).locator('button:has(img)').first().click();
  await tool('Sposta foto');
  await page.click('button[aria-label="Ingrandisci la foto"]');
  await page.click('button[aria-label="Ingrandisci la foto"]');
  await drag([[120, 115], [140, 135]]);
  // Aspetto: spessore 5, continuo, colori per difficoltà, scritte dei tiri
  await panel('Aspetto');
  await page.click('button[aria-label="Spessore 5"]');
  await page.click('button:has-text("Continuo")');
  await page.click('button[role="switch"]:has-text("Colora ogni tiro")');
  await page.click('button[role="switch"]:has-text("Scrivi tiro")');
  await page.click('[data-pitchbar-switch]');
  await expect(page.locator('[data-sketch-canvas] [data-pitchbar]')).toHaveCount(1);
  // Testo più grande e pallini delle soste più piccoli
  await page.click('button[aria-label="Testo grande"]');
  await page.click('button[aria-label="Pallini piccolo"]');
  await expect(page.locator('[data-sketch-canvas] [data-seg-label] text').first()).toHaveAttribute('font-size', '9.6');
  await expect(page.locator('[data-sketch-canvas] path[data-seg]').first()).toBeVisible();

  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.route).toBeUndefined();
  expect(y.svgPath).toBeUndefined();
  expect(y.sketchPhoto).toBeUndefined();
  const [part] = y.sketchParts;
  expect(part.route.length).toBeGreaterThanOrEqual(3);
  expect(part.route[0][1]).toBeGreaterThan(part.route.at(-1)[1]);
  expect(part.lines.map(l => l.kind)).toEqual([...kinds0, 'variante', 'colatoio']);
  expect(part.lines.find(l => l.name === 'Variante di prova')).toMatchObject({ kind: 'variante', grade: '6a', desc: 'Sale dritta in placca' });
  const variant = part.lines.find(l => l.name === 'Variante di prova');
  expect(variant.badgeAt).toHaveLength(2);
  expect(variant.badgePos).toBeUndefined();
  expect(part.photo.zoom).toBeCloseTo(1.56, 2);
  expect(Math.abs(part.photo.ox) + Math.abs(part.photo.oy)).toBeGreaterThan(0);
  const calate = part.stations.filter(s => s.kind === 'calata');
  expect(calate).toHaveLength(calate0 + 1);
  expect(calate.at(-1)).toMatchObject({ rappel: '30 m' });
  expect(part.marks || []).toHaveLength(marks0 + 2);
  expect(part.marks.at(-2)).toMatchObject({ type: 'clessidra' });
  expect(part.marks.at(-1)).toMatchObject({ type: 'chiodo', n: 8 });
  expect(part.crux || []).toHaveLength(crux0 + 1);
  expect(part.crux.at(-1)).toMatchObject({ grade: 'VI' });
  expect(y.pitches.length).toBe(pitches0 + 1);
  expect(y.pitchesCount).toBe(pitches0 + 1);
  expect(y.pitches.at(-1)).toMatchObject({ num: `L${pitches0 + 1}`, grade: 'V+', length: '25 m' });
  expect(part.stations.some(s => s.kind === 'sosta' && s.pitchIndex === pitches0)).toBe(true);
  expect(y.sketchStyle).toMatchObject({ width: 5, dashed: false, color: '#f97316', byGrade: true, labels: true, pitchBar: true, textSize: 4, dotSize: 2 });
  expect(state.messages().at(-1)).toMatch(/^Schizzo e tiri aggiornati/);
});

test('schizzo: foto intera nella cornice e spostata fino al bordo destro', async () => {
  const r = multipitch[0];
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  await panel('Foto e parete');
  await page.click('button:has-text("Usa una foto come sfondo"), button:has-text("Cambia foto")');
  await page.getByRole('dialog', { name: 'Scegli una foto' }).locator('button:has(img)').first().click();
  await page.click('[aria-label="Strumento"] button:has-text("Sposta foto")');
  const canvas = page.locator('[data-sketch-canvas]');
  const img = canvas.locator('img').first();
  await expect.poll(() => img.evaluate(i => i.complete && i.naturalWidth > 0)).toBe(true);
  // Margine: 2 px o il 2,5 % (lo zoom si salva con due decimali, arrotondato per difetto: con una
  // foto verticale lo zoom è circa 0,5 e un centesimo in meno vale quasi il 2 %)
  const near = (a, b) => Math.abs(a - b) <= Math.max(2, Math.max(a, b) * 0.025);
  // Foto e cornice misurate insieme (la pagina può scorrere tra un passo e l'altro)
  const boxes = async () => { await canvas.scrollIntoViewIfNeeded(); return [await canvas.boundingBox(), await img.boundingBox()]; };
  // «Foto intera»: tutta la foto dentro la cornice, che tocca su due lati
  await page.click('button:has-text("Foto intera")');
  await expect.poll(async () => {
    const [a, b] = await boxes();
    const inside = b.x >= a.x - 2 && b.y >= a.y - 2 && b.x + b.width <= a.x + a.width + 2 && b.y + b.height <= a.y + a.height + 2;
    return inside && (near(b.width, a.width) || near(b.height, a.height));
  }).toBe(true);
  // «Riempi la cornice» e foto trascinata tutta a sinistra: si arriva al bordo destro della foto
  await page.click('button:has-text("Riempi la cornice")');
  const [a1, b1] = await boxes();
  const wide = b1.width > a1.width + 4;
  await page.mouse.move(a1.x + a1.width * 0.8, a1.y + a1.height / 2);
  await page.mouse.down();
  await page.mouse.move(a1.x + 2, a1.y + a1.height / 2, { steps: 8 });
  await page.mouse.up();
  const [a2, b2] = await boxes();
  if (wide) expect(near(b2.x + b2.width, a2.x + a2.width)).toBe(true);
  else expect(near(b2.width, a2.width)).toBe(true);
  // Annulla riporta tutto com'era
  for (let i = 0; i < 4; i++) await page.click('button:has-text("↶ Annulla")').catch(() => {});
});

test('schizzo: etichette spostate a mano o su un lato, misure più piccole, «Come si usa»', async () => {
  const r = multipitch[0];
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  // Guida dello strumento scelto: una riga sullo schizzo, i passi con «?»
  const help = page.locator('[data-tool-help]');
  await page.click('[aria-label="Strumento"] button:has-text("Linee")');
  await expect(page.locator('[data-tool-hint]')).toContainText('Trascina');
  await expect(help).toHaveCount(0);
  await page.getByRole('button', { name: 'Come si usa' }).click();
  await expect(help).toContainText('Come si usa «Linee»');
  await expect(help).toContainText('dal basso verso l');
  await page.click('[aria-label="Strumento"] button:has-text("Seleziona")');
  await expect(help).toContainText('Come si usa «Seleziona»');
  await page.getByRole('button', { name: "Chiudi l'aiuto" }).click();
  await expect(help).toHaveCount(0);
  // Etichetta di una sosta trascinata a mano
  const canvas = page.locator('[data-sketch-canvas]');
  await canvas.scrollIntoViewIfNeeded();
  // Un'etichetta di sosta tutta dentro lo schizzo (quelle sul bordo sono tagliate)
  const area = await canvas.boundingBox();
  let key = null, b = null;
  for (const h of await page.locator('[data-label-handle^="station-"]').all()) {
    const bb = await h.boundingBox();
    if (bb && bb.x > area.x + 4 && bb.y > area.y + 4 && bb.x + bb.width < area.x + area.width - 60 && bb.y + bb.height < area.y + area.height - 50) { key = await h.getAttribute('data-label-handle'); b = bb; break; }
  }
  expect(key).not.toBeNull();
  const i = Number(key.split('-')[1]);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  const pos = page.locator('[data-label-pos]');
  await expect(pos).toContainText('spostata a mano');
  // Lato scelto con le frecce
  await page.click('button[aria-label="Etichetta sopra"]');
  await expect(page.locator('button[aria-label="Etichetta sopra"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(pos).toContainText('Lato scelto da te');
  // Misure più piccole di quelle di prima
  await panel('Aspetto');
  await page.click('button[aria-label="Simboli minimo"]');
  await page.click('button[aria-label="Testo piccolissimo"]');
  await expect(page.locator('button[aria-label="Simboli minimo"]')).toHaveAttribute('aria-pressed', 'true');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.sketchParts[0].stations[i].labelPos).toBe('n');
  expect(y.sketchParts[0].stations[i].labelAt).toBeUndefined();
  expect(y.sketchStyle.markSize).toBe(-1);
  expect(y.sketchStyle.textSize).toBe(0);
  // «Auto» rimette l'etichetta dove c'è posto
  await page.locator(`[data-label-handle="${key}"]`).click();
  await page.locator('[data-label-pos] button:has-text("Auto")').click();
  await expect(page.locator('[data-label-pos] button:has-text("Auto")')).toHaveAttribute('aria-pressed', 'true');
  await page.click('button:has-text("↶ Annulla")');
});

test('schizzo: disegno della parete dalla foto, gomma e ritorno alla foto', async () => {
  const r = multipitch[0];
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  // Serve una foto: se manca la si sceglie dalla libreria
  await panel('Foto e parete');
  if (await page.locator('button:has-text("Usa una foto come sfondo")').count()) {
    await page.click('button:has-text("Usa una foto come sfondo")');
    await page.getByRole('dialog', { name: 'Scegli una foto' }).locator('button:has(img)').first().click();
  }
  const canvas = page.locator('[data-sketch-canvas]');
  // Gli strumenti della parete sono nella modalità «Parete»; senza disegno la gomma non serve
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Parete' }).click();
  await expect(page.locator('[aria-label="Strumento"] button:has-text("Gomma")')).toBeDisabled();
  const hadWall = (await page.locator('button:has-text("Rifai il disegno della parete")').count()) > 0;
  await page.click('button:has-text("Disegna la parete dalla foto"), button:has-text("Rifai il disegno della parete")');
  const dialog = page.locator('[data-wall-dialog]');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-wall-preview="ready"]')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Molto' }).click();
  await expect(dialog.locator('[data-wall-preview="ready"]')).toBeVisible({ timeout: 30_000 });
  // cespugli scelti a parte dal dettaglio della roccia
  await dialog.getByRole('group', { name: 'Cespugli sulla roccia' }).getByRole('button', { name: 'Nessuno' }).click();
  await expect(dialog.getByRole('group', { name: 'Cespugli sulla roccia' }).getByRole('button', { name: 'Nessuno' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('[data-wall-preview="ready"]')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Scuro' }).click();
  await dialog.getByRole('button', { name: 'Usa questo disegno' }).click();
  if (hadWall) await page.getByRole('dialog', { name: 'Sostituire il disegno della parete?' }).getByRole('button', { name: 'Sostituisci il disegno' }).click();
  await expect(dialog).toBeHidden();
  // Lo schizzo mostra il disegno al posto della foto
  await expect(canvas.locator('g.sketch-wall')).toHaveCount(1);
  await expect(canvas.locator('img')).toHaveCount(0);
  // Foto sotto per ricalcare (solo nell'editor)
  await page.locator('[data-photo-under] input[type="checkbox"]').check();
  await expect(canvas.locator('img')).toHaveCount(1);
  await expect(canvas.locator('g.sketch-wall')).toHaveAttribute('opacity', '0.7');
  await page.locator('[data-photo-under] input[type="checkbox"]').uncheck();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  let y = yamlOf(`src/content/vie/${r.id}.yaml`);
  const w0 = y.sketchParts[0].wall;
  expect(w0.style).toBe('scuro');
  expect(w0.detail).toBe(3);
  expect(w0.trees).toBe(0);
  expect(w0.zones.length).toBeGreaterThan(0);
  const before = w0.zones.length + w0.lines.length;
  // Gomma: si tocca lo schizzo finché qualcosa sparisce
  await page.click('[aria-label="Strumento"] button:has-text("Gomma")');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const status = page.locator('p[role="status"]').first();
  let erased = false;
  for (const fy of [0.5, 0.35, 0.65, 0.25, 0.8]) {
    for (const fx of [0.5, 0.3, 0.7, 0.4, 0.6]) {
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      if (/tolta/.test(await status.textContent())) { erased = true; break; }
    }
    if (erased) break;
  }
  expect(erased).toBe(true);
  // Nella guida: foto e disegno insieme, appena fatto il disegno su una foto
  if (!hadWall) expect(w0.show).toBe('entrambi');
  const guide = page.locator('[data-guide-view]');
  // «Qui stai vedendo: Foto»: solo nell'editor, la guida non cambia
  await guide.getByRole('group', { name: 'Stai vedendo' }).getByRole('button', { name: /Foto/ }).click();
  await expect(canvas.locator('g.sketch-wall')).toHaveCount(0);
  await expect(canvas.locator('img')).toHaveCount(1);
  await expect(page.locator('[aria-label="Strumento"] button:has-text("Gomma")')).toBeDisabled();
  // «Solo la foto»: il disegno resta salvato ma nella guida non si vede
  await guide.getByRole('radio', { name: /Solo la foto/ }).check();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  y = yamlOf(`src/content/vie/${r.id}.yaml`);
  const w1 = y.sketchParts[0].wall;
  expect(w1.off).toBe(true);
  expect(w1.show).toBeUndefined();
  expect(w1.zones.length + w1.lines.length).toBeLessThan(before);
  // «Foto e disegno», aperta sul disegno
  await guide.getByRole('radio', { name: /Foto e disegno/ }).check();
  await guide.getByRole('group', { name: 'La scheda si apre con' }).getByRole('button', { name: 'Disegno' }).click();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const w2 = yamlOf(`src/content/vie/${r.id}.yaml`).sketchParts[0].wall;
  expect(w2).toMatchObject({ show: 'entrambi', start: 'disegno' });
  expect(w2.off).toBeUndefined();
  // Modalità Parete con la foto in vista: «Vedi il disegno» la riporta sul disegno
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Via' }).click();
  await guide.getByRole('group', { name: 'Stai vedendo' }).getByRole('button', { name: /Foto/ }).click();
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Parete' }).click();
  await expect(canvas.locator('g.sketch-wall')).toHaveCount(1);
  await page.click('button:has-text("↶ Annulla")');
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Via' }).click();
});

test('schizzo: disegno della parete in stile China, con primo piano sfumato', async () => {
  const r = multipitch[0];
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  await panel('Foto e parete');
  const canvas = page.locator('[data-sketch-canvas]');
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Parete' }).click();
  // (il test di prima ha già fatto un disegno su questa via)
  await page.click('button:has-text("Rifai il disegno della parete")');
  const dialog = page.locator('[data-wall-dialog]');
  await expect(dialog.locator('[data-wall-preview="ready"]')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('group', { name: 'Stile' }).getByRole('button', { name: 'China' }).click();
  // con la china i comandi parlano di linee e alberi; la sfumatura è accesa
  await expect(dialog.getByRole('group', { name: 'Alberi e cespugli' })).toBeVisible();
  await expect(dialog.locator('[data-wall-fade]')).toBeChecked();
  await dialog.getByRole('group', { name: 'Alberi e cespugli' }).getByRole('button', { name: 'Molti' }).click();
  await expect(dialog.locator('[data-wall-preview="ready"] [data-wall-style="china"]')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Usa questo disegno' }).click();
  await page.getByRole('dialog', { name: 'Sostituire il disegno della parete?' }).getByRole('button', { name: 'Sostituisci il disegno' }).click();
  await expect(dialog).toBeHidden();
  await expect(canvas.locator('g.sketch-wall[data-wall-style="china"]')).toHaveCount(1);
  await expect(canvas.locator('[data-wall-ridge]').first()).toBeAttached();
  await expect(canvas.locator('g.sketch-wall [mask]').first()).toBeAttached();
  // Sfumatura tolta dal pannello: il disegno resta, senza maschera
  await page.locator('[data-tab-panel], [role="tabpanel"]').locator('[data-wall-fade]').uncheck();
  await expect(canvas.locator('g.sketch-wall [mask]')).toHaveCount(0);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const w = yamlOf(`src/content/vie/${r.id}.yaml`).sketchParts[0].wall;
  expect(w.style).toBe('china');
  expect(w.trees).toBe(3);
  expect(w.fade).toBeUndefined();
  expect(w.ridge.length).toBeGreaterThan(0);
  // Di nuovo Classico dal pannello: il profilo della china non resta nel file
  await page.getByRole('group', { name: 'Stile del disegno' }).getByRole('button', { name: 'Classico' }).click();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const w2 = yamlOf(`src/content/vie/${r.id}.yaml`).sketchParts[0].wall;
  expect(w2.style).toBe('classico');
  expect(w2.ridge).toBeUndefined();
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Via' }).click();
});

test('schizzo: correggere il disegno della parete con pennelli, riquadro, linea, spruzzo e gomma', async () => {
  const r = multipitch[0];
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  await panel('Foto e parete');
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Parete' }).click();
  await page.click('button:has-text("Rifai il disegno della parete")');
  const dialog = page.locator('[data-wall-dialog]');
  const board = dialog.locator('[data-wall-preview]');
  await expect(dialog.locator('[data-wall-preview="ready"]')).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('group', { name: 'Dettaglio della roccia' }).getByRole('button', { name: 'Medio' }).click();
  const tools = dialog.getByRole('group', { name: 'Strumenti per correggere il disegno' });
  const note = dialog.locator('[data-wall-tool-status]');
  const idle = () => expect(dialog.getByText('Ridisegno…')).toBeHidden({ timeout: 30_000 });
  await idle();
  const box = await board.boundingBox();
  const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
  async function drag(points) {
    await page.mouse.move(...at(...points[0]));
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(...at(...p), { steps: 6 });
    await page.mouse.up();
  }
  // Pennello «È bosco»: il disegno si rifà
  await tools.getByRole('button', { name: 'È bosco' }).click();
  await expect(tools.getByRole('button', { name: 'È bosco' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('Passa il dito sulla roccia che in realtà è bosco')).toBeVisible();
  await drag([[0.55, 0.6], [0.7, 0.62], [0.7, 0.75]]);
  await expect(note).toHaveText('Pennellata «È bosco»: disegno rifatto.');
  await idle();
  await expect(board.locator('[data-wall-steps] polyline')).toHaveCount(1);
  // Ricalcola qui: un riquadro troppo piccolo non vale, uno grande sì
  await tools.getByRole('button', { name: 'Ricalcola qui' }).click();
  await drag([[0.2, 0.2], [0.21, 0.21]]);
  await expect(note).toContainText('Riquadro troppo piccolo');
  await drag([[0.1, 0.15], [0.5, 0.6]]);
  await expect(note).toHaveText('Zona ricalcolata con più dettaglio.');
  await idle();
  // Linea calamitata
  await tools.getByRole('button', { name: 'Linea calamitata' }).click();
  await drag([[0.2, 0.4], [0.35, 0.42], [0.5, 0.45]]);
  await expect(note).toHaveText('Linea agganciata alla foto.');
  // Bosco a spruzzo, poi la gomma toglie il primo alberello
  await tools.getByRole('button', { name: 'Bosco a spruzzo' }).click();
  await drag([[0.15, 0.85], [0.3, 0.85], [0.45, 0.86]]);
  await expect(note).toHaveText(/^Seminat[io] \d+ alberell[io]\.$/);
  await tools.getByRole('button', { name: 'Gomma tratto' }).click();
  await page.mouse.click(...at(0.15, 0.85));
  await expect(note).toHaveText(/^Tolt[oa] /);
  // Annulla l'ultima: torna l'alberello; Ricomincia toglie tutte le correzioni
  await dialog.getByRole('button', { name: "↶ Annulla l'ultima" }).click();
  await expect(note).toHaveText("Annullata l'ultima correzione.");
  // Foto sotto il disegno
  await dialog.locator('[data-wall-under]').fill('60');
  await expect(dialog.getByText('60%')).toBeVisible();
  await expect(board.locator('img')).toHaveCount(1);
  // Rimettendo lo strumento si torna a scorrere: nessuno scelto
  await tools.getByRole('button', { name: 'Gomma tratto' }).click();
  await expect(board).not.toHaveAttribute('data-wall-tool', /./);
  await idle();
  await dialog.getByRole('button', { name: 'Usa questo disegno' }).click();
  await page.getByRole('dialog', { name: 'Sostituire il disegno della parete?' }).getByRole('button', { name: 'Sostituisci il disegno' }).click();
  await expect(dialog).toBeHidden();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const w = yamlOf(`src/content/vie/${r.id}.yaml`).sketchParts[0].wall;
  expect(w.detail).toBe(2);
  // gli alberelli seminati sono piccole zone di bosco, la linea calamitata una linea
  expect(w.zones.filter(z => z.kind === 'veg').length).toBeGreaterThan(2);
  expect(w.lines.length).toBeGreaterThan(0);
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Via' }).click();
});

test('schizzo: eliminare una sosta chiede del tiro, Annulla ripristina, parti', async () => {
  const r = routeWithPitches;
  const before = yamlOf(`src/content/vie/${r.id}.yaml`).pitches.length;
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  await page.click('[aria-label="Strumento"] button:has-text("Seleziona")');
  await panel('Tiri');   // il pannello ricorda l'ultima scheda aperta
  const cards = page.locator('[data-pitch-card]');
  await expect(cards.first()).toBeVisible();   // count() non aspetta che l'elenco dei tiri compaia
  const n = await cards.count();
  const linked = page.locator('[data-station-handle]');
  // Una sosta collegata a un tiro: Canc → "Sosta e tiro"
  const sostaIdx = (await page.evaluate(() => [...document.querySelectorAll('[data-station-handle]')].map(b => b.getAttribute('aria-label')))).findIndex(l => /Seleziona S\d/.test(l));
  test.skip(sostaIdx === -1, 'nessuna sosta collegata');
  await linked.nth(sostaIdx).click();
  await page.keyboard.press('Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: /Sosta e tiro/ }).click();
  await expect(cards).toHaveCount(n - 1);
  await page.click('button:has-text("↶ Annulla")');
  await expect(cards).toHaveCount(n);
  // Aggancio della linea alle soste e punti aggiunti/tolti senza ridisegnare
  const route0 = yamlOf(`src/content/vie/${r.id}.yaml`).sketchParts[0].route || [];
  if (route0.length >= 2) {
    const check = page.locator('[data-glue-check]');
    if ((await check.getAttribute('data-glue-check')) === 'todo') await page.click('button:has-text("Aggancia la linea alle soste")');
    await expect(check).toHaveAttribute('data-glue-check', 'ok');
    // Selezione della linea toccandone il tratto più lungo
    let k = 0;
    route0.forEach((q, i) => { if (i && Math.hypot(q[0] - route0[i - 1][0], q[1] - route0[i - 1][1]) > Math.hypot(route0[k + 1][0] - route0[k][0], route0[k + 1][1] - route0[k][1])) k = i - 1; });
    const area = page.locator('[data-sketch-area]');
    await area.scrollIntoViewIfNeeded();
    const box = await area.boundingBox();
    const P = (x, y) => [box.x + (x / 240) * box.width, box.y + (y / 230) * box.height];
    await page.mouse.click(...P((route0[k][0] + route0[k + 1][0]) / 2 + 0.5, (route0[k][1] + route0[k + 1][1]) / 2));
    const vertices = page.locator('[data-vertex]');
    const v0 = await vertices.count();
    expect(v0).toBeGreaterThanOrEqual(2);
    // Cerchietto trascinato: nasce un punto
    const mid = await page.locator('[data-midpoint]').first().boundingBox();
    await page.mouse.move(mid.x + mid.width / 2, mid.y + mid.height / 2);
    await page.mouse.down();
    await page.mouse.move(mid.x + mid.width / 2 + 25, mid.y + mid.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(vertices).toHaveCount(v0 + 1);
    // Punto tolto: la linea resta selezionata
    await page.click('button:has-text("Elimina punto")');
    await expect(vertices).toHaveCount(v0);
    // Sosta agganciata trascinata: la linea la segue e resta agganciata
    const sosta = page.locator('[data-station-handle]').nth(sostaIdx);
    const sb = await sosta.boundingBox();
    await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb.x + sb.width / 2 - 30, sb.y + sb.height / 2 + 10, { steps: 6 });
    await page.mouse.up();
    await expect(check).toHaveAttribute('data-glue-check', 'ok');
    // Simboli più piccoli
    await panel('Aspetto');
    await page.click('button[aria-label="Simboli piccolo"]');
  }
  // Seconda parte con la stessa foto e lo stesso disegno, con un nome
  await page.click('button:has-text("Aggiungi parte")');
  await page.click('button:has-text("Stessa foto")');
  await expect(page.getByRole('tablist', { name: 'Parti dello schizzo' }).getByRole('tab')).toHaveCount(2);
  await page.fill('input[placeholder="Parte 2"]', 'Parte alta');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.sketchParts.length).toBe(2);
  expect(y.sketchParts[1].label).toBe('Parte alta');
  expect(y.pitches.length).toBe(before);
  if (route0.length >= 2) {
    // Ogni sosta e l'attacco sono punti della linea della via
    const [p0] = y.sketchParts;
    for (const st of p0.stations.filter(q => q.kind !== 'calata')) expect(p0.route.some(q => Math.hypot(q[0] - st.x, q[1] - st.y) < 0.6), JSON.stringify(st)).toBe(true);
    expect(y.sketchStyle.markSize).toBe(2);
  }
});

test('schizzo: Ripeti e ultime modifiche, zoom della vista, tiro collegato, lettere da tastiera', async () => {
  const r = multipitch.filter(m => m !== multipitch[0] && m !== routeWithPitches)
    .find(m => (m.data.sketchParts?.[0]?.route || []).length >= 2 && (m.data.sketchParts[0].stations || []).some(s => s.kind === 'sosta' && Number.isInteger(s.pitchIndex)));
  test.skip(!r, 'nessuna via con linea e soste collegate');
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  // Annulla, Ripeti e l'elenco delle ultime modifiche
  await panel('Aspetto');
  const w2 = page.locator('button[aria-label="Spessore 2"]');
  const w4 = page.locator('button[aria-label="Spessore 4"]');
  await w2.click();
  await w4.click();
  await page.click('button:has-text("↶ Annulla")');
  await expect(w2).toHaveAttribute('aria-pressed', 'true');
  await page.click('button:has-text("↷ Ripeti")');
  await expect(w4).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Ultime modifiche' }).click();
  const menu = page.getByRole('menu', { name: 'Ultime modifiche' });
  await expect(menu.getByRole('menuitem')).toHaveCount(2);
  await expect(menu.getByRole('menuitem').first()).toContainText('sei qui');
  await menu.getByRole('menuitem').nth(1).click();
  await expect(menu).toBeHidden();
  await expect(w2).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Control+Shift+Z');
  await expect(w4).toHaveAttribute('aria-pressed', 'true');
  // Zoom della vista: pulsanti, mappa dello schizzo, rotellina e «Adatta»
  const level = page.locator('[data-zoom-level]');
  await page.getByRole('button', { name: 'Ingrandisci lo schizzo' }).click();
  await page.getByRole('button', { name: 'Ingrandisci lo schizzo' }).click();
  await expect(level).toHaveText('156%');
  await expect(page.locator('[data-minimap]')).toBeVisible();
  await page.getByRole('button', { name: 'Adatta' }).click();
  await expect(level).toHaveText('100%');
  await expect(page.locator('[data-minimap]')).toHaveCount(0);
  const canvas = page.locator('[data-sketch-canvas]');
  await canvas.scrollIntoViewIfNeeded();
  const cb = await canvas.boundingBox();
  await page.mouse.move(cb.x + cb.width * 0.3, cb.y + cb.height * 0.6);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () => parseInt(await level.textContent(), 10)).toBeGreaterThan(100);
  // Con lo zoom una sosta si seleziona e si sposta lo stesso: il tiro si apre e si cambia al volo
  await page.getByRole('heading', { name: 'Schizzo della via' }).click();
  await page.keyboard.press('0');
  await expect(level).toHaveText('100%');
  await page.keyboard.press('+');
  await expect(level).toHaveText('125%');
  const sostaIdx = (await page.evaluate(() => [...document.querySelectorAll('[data-station-handle]')].map(b => b.getAttribute('aria-label')))).findIndex(l => /Seleziona S\d/.test(l));
  expect(sostaIdx).toBeGreaterThanOrEqual(0);
  await page.locator('[data-station-handle]').nth(sostaIdx).click();
  const quick = page.locator('[data-quick-pitch]');
  await expect(quick).toBeVisible();
  await expect(page.locator('[data-panel-tab="tiri"]')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => page.locator('path[data-lit-pitch]').count()).toBeGreaterThan(0);
  const pitchIdx = Number(await page.locator('path[data-lit-pitch]').first().getAttribute('data-lit-pitch'));
  await quick.locator('label:has-text("Grado") input').fill('6b+');
  await quick.locator('label:has-text("Grado") input').blur();
  await expect(page.locator(`[data-pitch-card="${pitchIdx}"]`)).toContainText('6b+');
  // Lettere da tastiera per gli strumenti
  await page.getByRole('heading', { name: 'Schizzo della via' }).click();
  await page.keyboard.press('l');
  await expect(page.locator('[aria-label="Strumento"] button:has-text("Linee")')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('s');
  await expect(page.locator('[aria-label="Strumento"] button:has-text("Seleziona")')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('0');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const y = yamlOf(`src/content/vie/${r.id}.yaml`);
  expect(y.pitches[pitchIdx].grade).toBe('6b+');
  expect(y.sketchStyle.width).toBe(4);
});

test('schizzo: modalità Parete con zona, contorno corretto, albero, ghiaione e scritta', async () => {
  const r = multipitch.find(m => !m.data.sketchParts?.[0]?.photo);
  test.skip(!r, 'nessuna via lunga senza foto');
  await page.goto(`admin/#/vie/${r.id}/schizzo`);
  await expect(page.getByRole('heading', { name: 'Schizzo della via' })).toBeVisible();
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Parete' }).click();
  await expect(page.locator('[data-panel-tab="parete"]')).toHaveAttribute('aria-selected', 'true');
  const tools = page.getByRole('group', { name: 'Strumento' });
  const area = page.locator('[data-sketch-area]');
  const status = page.locator('p[role="status"]').first();
  let box;
  const P = (x, y) => [box.x + (x / 240) * box.width, box.y + (y / 230) * box.height];
  const tool = async name => {
    await tools.getByRole('button', { name, exact: true }).click();
    await area.scrollIntoViewIfNeeded();
    box = await area.boundingBox();
  };
  const drag = async pts => {
    await page.mouse.move(...P(...pts[0]));
    await page.mouse.down();
    for (const q of pts.slice(1)) await page.mouse.move(...P(...q), { steps: 5 });
    await page.mouse.up();
  };
  // Zona di roccia scura disegnata a mano libera, poi diventa ghiaione
  await tool('Zona');
  await page.getByRole('group', { name: 'Tipo di zona', exact: true }).getByRole('button', { name: 'Roccia scura' }).click();
  await drag([[40, 150], [90, 140], [100, 190], [60, 205], [35, 185], [40, 152]]);
  await expect(status).toContainText('Zona aggiunta');
  await page.getByRole('group', { name: 'Cambia il tipo di zona' }).getByRole('button', { name: 'Ghiaione' }).click();
  // Contorno corretto: con «Seleziona» un cerchietto trascinato aggiunge un punto
  await tool('Seleziona');
  const vertices = page.locator('[data-wall-vertex]');
  const v0 = await vertices.count();
  expect(v0).toBeGreaterThanOrEqual(3);
  const mid = await page.locator('[data-wall-midpoint]').first().boundingBox();
  await page.mouse.move(mid.x + mid.width / 2, mid.y + mid.height / 2);
  await page.mouse.down();
  await page.mouse.move(mid.x + mid.width / 2 - 15, mid.y + mid.height / 2 + 12, { steps: 5 });
  await page.mouse.up();
  await expect(vertices).toHaveCount(v0 + 1);
  // Albero e scritta
  await tool('Albero');
  await page.mouse.click(...P(180, 200));
  await expect(status).toContainText('Albero aggiunto');
  await tool('Scritta');
  await page.getByLabel('Testo della scritta').fill('LA ROCCA');
  await page.mouse.click(...P(170, 40));
  await expect(status).toContainText('LA ROCCA');
  await expect(page.locator('[data-sketch-canvas] text[data-wall-label]')).toHaveText('LA ROCCA');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const w = yamlOf(`src/content/vie/${r.id}.yaml`).sketchParts[0].wall;
  const scree = w.zones.find(z => z.kind === 'scree');
  expect(scree).toBeTruthy();
  expect(scree.pts.trim().split(/\s+/).length).toBe(v0 + 1);
  expect(w.zones.some(z => z.kind === 'veg')).toBe(true);
  expect(w.labels).toEqual([expect.objectContaining({ text: 'LA ROCCA' })]);
  // Gomma sulla scritta, poi «Annulla» la rimette
  await tool('Gomma');
  await page.mouse.click(...P(170, 40));
  await expect(status).toContainText('Scritta tolta');
  await page.click('button:has-text("↶ Annulla")');
  await expect(page.locator('[data-sketch-canvas] text[data-wall-label]')).toHaveCount(1);
  await page.getByRole('group', { name: 'Cosa disegni' }).getByRole('button', { name: 'Via' }).click();
});

test('mappa: spostamento di un pin e nuovo punto in un solo commit', async () => {
  const p = points.find(x => x.data.kind === 'parcheggio') || points[0];
  await page.goto('admin/#/mappa');
  await expect(page.getByRole('heading', { name: 'Punti della mappa' })).toBeVisible();
  await page.locator('nav[aria-label="Elenco dei punti"] button', { hasText: p.data.title.slice(0, 20) }).click();
  // La mappa scorre verso il punto scelto: si aspetta che sia ferma, poi si tocca un punto
  // libero (non sopra un altro segnaposto, che verrebbe selezionato invece di spostare il pin)
  await page.waitForTimeout(600);
  const map = await page.locator('.leaflet-container').boundingBox();
  const spot = await page.evaluate(({ x, y, w, h }) => {
    for (const [fx, fy] of [[0.3, 0.4], [0.7, 0.3], [0.25, 0.75], [0.75, 0.7], [0.5, 0.2], [0.15, 0.2], [0.85, 0.85]]) {
      const px = x + w * fx, py = y + h * fy;
      const el = document.elementFromPoint(px, py);
      if (el && !el.closest('.leaflet-marker-icon, .leaflet-control, .leaflet-popup, button')) return [px, py];
    }
    return [x + w * 0.3, y + h * 0.4];
  }, { x: map.x, y: map.y, w: map.width, h: map.height });
  await page.mouse.click(...spot);
  await expect(page.getByText('Spostato da')).toBeVisible();
  await page.click('button:has-text("Nuovo punto")');
  await page.locator('aside label:has-text("Titolo") input').fill('Parcheggio di prova');
  await saveAndWait(page.locator('button:has-text("Salva 2 modifiche")'));
  const moved = yamlOf(`src/content/punti/${p.id}.yaml`);
  expect(moved.lat !== p.data.lat || moved.lng !== p.data.lng).toBe(true);
  expect(state.messages().at(-1)).toMatch(/^Mappa: aggiornati 2 punti/);
});

test('mappa: parcheggio usato da una via non si elimina; coordinate scritte a mano', async () => {
  const used = points.find(p => p.data.kind === 'parcheggio' && routes.some(r => r.data.parking === p.id));
  test.skip(!used, 'nessun parcheggio collegato a una via');
  await page.goto('admin/#/mappa');
  await page.locator('nav[aria-label="Elenco dei punti"] button', { hasText: used.data.title.slice(0, 20) }).click();
  await expect(page.locator('[data-parking-in-use]')).toContainText('Lo usano come parcheggio');
  await expect(page.getByRole('button', { name: 'Elimina questo punto' })).toBeDisabled();
  // Non diventa un settore (l'avviso si chiude da solo nei test)
  await page.getByRole('group', { name: 'Tipo di punto' }).getByRole('button', { name: 'Settore' }).click();
  await expect(page.getByRole('group', { name: 'Tipo di punto' }).getByRole('button', { name: 'Parcheggio' })).toHaveAttribute('aria-pressed', 'true');
  // Latitudine scritta tasto per tasto: il punto e lo zero non spariscono
  const lat = page.locator('aside label:has-text("Latitudine") input');
  await lat.fill('');
  await lat.pressSequentially('42.6050');
  await expect(lat).toHaveValue('42.6050');
  await lat.fill('');
  await lat.pressSequentially('42,61');
  await expect(lat).toHaveValue('42,61');
  await expect(page.getByText('Spostato da')).toBeVisible();
  await page.goto('admin/#/vie'); // le modifiche si lasciano (conferma accettata)
});

test('capitolo: testo, anteprima Markdown e salvataggio', async () => {
  const ch = chapters[0];
  await page.goto(`admin/#/capitoli/${ch.id}`);
  const body = page.locator('label:has-text("Contenuto") textarea');
  await body.fill((await body.inputValue()) + '\n\nNuovo paragrafo con **grassetto**.');
  await page.click('button:has-text("Anteprima")');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('strong', { hasText: 'grassetto' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Chiudi' }).click();
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  expect(state.file(`src/content/capitoli/${ch.id}.md`)).toContain('Nuovo paragrafo con **grassetto**.');
});

test('scheda nascosta: fuori dalla guida, etichetta e filtro, capitoli senza collegamenti, poi pubblicata', async () => {
  const r = routes[routes.length - 2];
  const path = `src/content/vie/${r.id}.yaml`;
  const site = page.getByRole('link', { name: 'Vedi sul sito ↗' });
  await page.goto(`admin/#/vie/${r.id}`);
  await expect(page.locator('h1')).toHaveText(r.data.name);
  await expect(site).toBeVisible();
  // «Nella guida: Nascosta»: il riquadro dice cosa succede, il pulsante cambia nome
  await page.locator('[data-visibility]').getByRole('button', { name: 'Nascosta' }).click();
  const banner = page.locator('[data-hidden-banner]');
  await expect(banner).toContainText('Quando salvi, la scheda esce dalla guida');
  // Non ancora salvata: per lasciarla visibile si torna su «Visibile», niente «Pubblica nella guida»
  await expect(banner.getByRole('button', { name: 'Pubblica nella guida' })).toHaveCount(0);
  await saveAndWait(page.getByRole('button', { name: 'Salva e nascondi' }));
  expect(yamlOf(path).hidden).toBe(true);
  expect(state.messages().at(-1)).toBe(`Scheda nascosta: ${r.data.name}`);
  await expect(banner).toContainText('È salvata, ma nella guida non compare');
  await expect(page.locator('h1 [data-hidden-badge]')).toBeVisible();
  // La pagina sul sito non c'è più: si controlla con «Anteprima»
  await expect(site).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Salva · resta nascosta' })).toBeVisible();
  // Schizzo e avvicinamento: stessa etichetta e stesso pulsante; il file GPX sul sito non c'è
  for (const sub of r.data.type === 'multipitch' ? ['schizzo', 'avvicinamento'] : ['avvicinamento']) {
    await page.goto(`admin/#/vie/${r.id}/${sub}`);
    await expect(page.locator('h1 [data-hidden-badge]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Salva · resta nascosta' })).toBeVisible();
  }
  await expect(page.locator('[data-try-mapy-track]')).toHaveCount(0);

  // Elenco: etichetta, conteggio e filtro «Nascoste»
  await page.goto('admin/#/vie');
  // (contando anche le schede già nascoste nella guida)
  const nHidden = allRoutes.filter(x => x.data.hidden && x.id !== r.id).length + 1;
  await expect(page.getByText(nHidden === 1 ? '1 nascosta' : `${nHidden} nascoste`, { exact: true })).toBeVisible();
  const rows = page.locator('[data-route-row]');
  const total = await rows.count();
  await expect(page.locator(`[data-route-row="${r.id}"] [data-hidden-badge]`)).toBeVisible();
  await page.locator('[data-filter-hidden]').click();
  await expect(rows).toHaveCount(nHidden);
  await page.locator('[data-filter-hidden]').click();
  await expect(rows).toHaveCount(total);

  // Un capitolo non può rimandare a una scheda nascosta (la sua pagina non c'è)
  const ch = chapters[chapters.length - 1];
  await page.goto(`admin/#/capitoli/${ch.id}`);
  const body = page.locator('label:has-text("Contenuto") textarea');
  const before = await body.inputValue();
  await body.fill(`${before}\n\nVedi la [scheda](/via/${r.id}/).`);
  const commits = state.count();
  await page.locator('button:has-text("Salva e pubblica")').first().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Da correggere' })).toContainText(`«${r.data.name}», che è una scheda nascosta`);
  expect(state.count()).toBe(commits);
  await body.fill(before);
  await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('draft:capitoli/')).forEach(k => localStorage.removeItem(k)));

  // «Pubblica nella guida»: torna visibile in un solo passo
  await page.goto(`admin/#/vie/${r.id}`);
  await saveAndWait(banner.getByRole('button', { name: 'Pubblica nella guida' }));
  expect('hidden' in yamlOf(path)).toBe(false);
  expect(state.messages().at(-1)).toBe(`Pubblicata nella guida: ${r.data.name}`);
  await expect(banner).toHaveCount(0);
  await expect(site).toBeVisible();
  await expect(page.locator('h1')).toHaveText(r.data.name);
});

test('conflitto: una modifica fatta altrove non viene sovrascritta', async () => {
  const r = routes[routes.length - 1];
  const path = `src/content/vie/${r.id}.yaml`;
  await page.goto(`admin/#/vie/${r.id}`);
  await expect(page.locator('h1')).toHaveText(r.data.name);
  state.externalEdit(path, state.file(path) + '\n# modificato su GitHub\n');
  await page.getByRole('region', { name: 'Difficoltà e dati tecnici' }).getByLabel('Esposizione').fill('Esposizione di prova');
  await page.locator('button:has-text("Salva e pubblica")').first().click();
  await expect(page.getByText("modificato da un'altra parte")).toBeVisible();
  expect(state.file(path)).toContain('# modificato su GitHub');
  expect(state.file(path)).not.toContain('Esposizione di prova');
});

test('settori: nuovo settore, eliminazione solo se non usato', async () => {
  await page.goto('admin/#/settori');
  await expect(page.getByRole('heading', { name: 'Settori', exact: true })).toBeVisible();
  // un settore con vie collegate non si può eliminare
  await expect(page.locator('section').filter({ hasText: 'schede ·' }).first().getByRole('button', { name: 'Elimina settore' })).toBeDisabled();
  await page.click('button:has-text("Nuovo settore")');
  const card = page.locator('section:has(h2:has-text("Nuovo settore"))');
  await card.locator('label:has-text("Nome breve") input').fill('Rocca di Prova');
  await card.locator('label:has-text("Nome completo") input').fill('Rocca di Prova (900 m)');
  await card.locator('label:has-text("Esposizione") input').fill('Sud');
  await card.locator('label:has-text("Avvicinamento") input').fill('10 min');
  await card.locator('label:has-text("Parcheggio") input').fill('Piazzale di prova');
  await saveAndWait(card.getByRole('button', { name: 'Crea settore' }));
  const y = yamlOf('src/content/settori/rocca-di-prova.yaml');
  expect(y.shortName).toBe('Rocca di Prova');
  expect(state.file('src/content/settori/rocca-di-prova.yaml')).toMatch(/^# Settore/);
  // il nuovo settore compare nel menu delle schede
  await page.goto(`admin/#/vie/${routes[0].id}`);
  await expect(page.locator('label:has-text("Settore") select option', { hasText: 'Rocca di Prova' })).toHaveCount(1);
  // ed essendo vuoto si può eliminare
  await page.goto('admin/#/settori');
  const created = page.locator('section').filter({ has: page.locator('h2', { hasText: 'Rocca di Prova' }) });
  await saveAndWait(created.getByRole('button', { name: 'Elimina settore' }));
  expect(state.file('src/content/settori/rocca-di-prova.yaml')).toBeNull();
});

test('cambio password e nuovo accesso', async () => {
  await page.goto('admin/#/impostazioni');
  const oldBlob = await page.evaluate(k => localStorage.getItem(k), `${storageId}_admin_access`);
  await page.locator('input[autocomplete="current-password"]').fill(PASSWORD);
  await page.locator('input[autocomplete="new-password"]').nth(0).fill(NEW_PASSWORD);
  await page.locator('input[autocomplete="new-password"]').nth(1).fill(NEW_PASSWORD);
  await page.click('button:has-text("Cambia password")');
  await expect(page.getByText('Password cambiata')).toBeVisible();
  await page.click('button:has-text("Esci dall\'editor")');
  await page.fill('input[type=password]', NEW_PASSWORD);
  await page.click('button:has-text("Entra")');
  await expect(page.getByRole('heading', { name: 'Personalizza la guida' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: '7 · Accesso e sicurezza' })).toBeVisible();
  // Ricaricando prima che la pubblicazione arrivi il sito serve ancora il file vecchio:
  // vale la copia nuova del dispositivo, e la nuova password funziona
  await context.route('**/admin/accesso.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: oldBlob }));
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.fill('input[type=password]', NEW_PASSWORD);
  await page.click('button:has-text("Entra")');
  await expect(page.getByRole('heading', { name: 'Personalizza la guida' })).toBeVisible({ timeout: 60_000 });
  await context.route('**/admin/accesso.json', r => r.fulfill({ status: 404, body: '' }));
});

test('smartphone: editor senza scorrimento orizzontale', async ({ browser }) => {
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const m = await browser.newContext({ ...iphone });
  await useMockedServices(m, mock);
  const mp = await m.newPage();
  mp.on('pageerror', e => errors.push(e.message));
  await mp.goto('admin/');
  await mp.evaluate(([k, a]) => localStorage.setItem(k, a), [`${storageId}_admin_access`, state.file('public/admin/accesso.json')]);
  await mp.reload();
  await mp.fill('input[type=password]', NEW_PASSWORD);
  await mp.click('button:has-text("Entra")');
  await expect(mp.getByRole('heading', { name: 'Vie e falesie' })).toBeVisible({ timeout: 60_000 });
  for (const hash of [`#/vie/${routes[0].id}`, '#/mappa', `#/vie/${multipitch[0].id}/schizzo`]) {
    await mp.goto(`admin/${hash}`);
    await mp.waitForTimeout(400);
    expect(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), hash).toBe(true);
  }
  await m.close();
});

test('foto: pulizia delle foto non usate (si può tenerne qualcuna)', async () => {
  await page.goto('admin/#/foto');
  const box = page.locator('[data-photo-cleanup]');
  await expect(box).toBeVisible();
  const unused = await page.locator('figcaption:has-text("Non usata") .font-mono').allTextContents();
  test.skip(unused.length < 2, 'servono almeno due foto non usate');
  await box.getByRole('button', { name: /Togli le foto non usate/ }).click();
  const dialog = page.locator('[data-cleanup-dialog]');
  await expect(dialog.locator('input[type="checkbox"]')).toHaveCount(unused.length);
  // la prima si tiene
  await dialog.locator('label', { hasText: unused[0] }).locator('input').uncheck();
  await dialog.getByRole('button', { name: `Togli ${unused.length - 1} foto` }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  expect(state.buffer(`src/assets/foto/${unused[0]}`)).not.toBeNull();
  for (const n of unused.slice(1)) expect(state.buffer(`src/assets/foto/${n}`)).toBeNull();
  expect(state.messages().at(-1)).toContain('Tolte foto non usate');
  // le foto usate dalle schede non si toccano
  await expect(page.locator('figcaption:has-text("Non usata")')).toHaveCount(1);
});

test('completezza delle schede: lista di controllo e «Meno complete prima»', async () => {
  const r = routeWithPitches;
  await page.goto(`admin/#/vie/${r.id}`);
  const box = page.locator('[data-completeness]');
  await expect(box.locator('[data-completeness-score]')).toHaveText(new RegExp(`^\\d+ su 10$`));
  await page.goto('admin/#/vie');
  await page.selectOption('[data-routes-order]', 'complete');
  const scores = await page.locator('[data-score]').allTextContents();
  const nums = scores.map(t => Number(t.replace(/[^\d/]/g, '').split('/')[0]));
  expect(nums).toEqual([...nums].sort((a, b) => a - b));
});

test('segnalazioni: elenco, pubblica come avviso, archivia', async () => {
  const r = routeWithPitches;
  const { report } = validate({ v: 1, route: r.id, routeName: r.data.name, type: 'chiodi', where: 'L1', text: 'Manca la piastrina del secondo spit', name: 'Anna', photos: [] });
  state.issues.push({ number: 41, title: 'x', body: issueBody(report, [], 'esempio/guida'), labels: ['segnalazione'], state: 'open', created_at: '2026-12-07T10:00:00Z', comments: [] });
  state.issues.push({ number: 42, title: 'issue scritta a mano', body: 'Non viene dal modulo', labels: ['segnalazione'], state: 'open', created_at: '2026-12-06T10:00:00Z', comments: [] });
  await page.goto('admin/#/segnalazioni');
  const item = page.locator('[data-report="41"]');
  await expect(item).toContainText(r.data.name);
  await expect(item).toContainText('Chiodi o soste · L1');
  await expect(page.locator('[data-report]')).toHaveCount(1);
  await item.getByRole('button', { name: /Manca la piastrina/ }).click();
  await item.getByRole('button', { name: 'Pubblica come avviso' }).click();
  await expect(page).toHaveURL(new RegExp(`#/vie/${r.id}$`));
  await expect(page.locator('[data-prefill-alert]')).toBeVisible();
  const box = page.locator('section:has(h2:has-text("Avvisi sulle condizioni"))');
  await expect(box.locator('label:has-text("Testo dell\'avviso") textarea').first()).toHaveValue('Chiodi o soste (L1): Manca la piastrina del secondo spit');
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  expect(yamlOf(`src/content/vie/${r.id}.yaml`).alerts[0]).toMatchObject({ level: 'attenzione', text: 'Chiodi o soste (L1): Manca la piastrina del secondo spit' });

  await page.goto('admin/#/segnalazioni');
  await page.locator('[data-report="41"] > button').click();
  await page.locator('[data-report="41"]').getByRole('button', { name: 'Archivia' }).click();
  const confirmBox = page.locator('[data-report="41"] [data-archive-confirm]');
  await expect(confirmBox).toBeVisible();
  await expect(confirmBox.locator('input[type="checkbox"]')).toHaveCount(0); // senza foto non c'è la scelta
  await confirmBox.getByRole('button', { name: 'Archivia' }).click();
  await expect(page.locator('[data-report]')).toHaveCount(0);
  expect(state.issues.find(i => i.number === 41)).toMatchObject({ state: 'closed' });
  expect(state.issues.find(i => i.number === 41).comments).toHaveLength(1);
});

test('segnalazioni: foto nella galleria della scheda e cancellate archiviando', async () => {
  const r = routeWithPitches;
  const jpeg = readFileSync(new URL(`../../src/assets/foto/${readdirSync(new URL('../../src/assets/foto/', import.meta.url)).find(f => f.endsWith('.jpg'))}`, import.meta.url));
  const paths = ['foto/2026-12-07-10-00-00-prova-abcde-1.jpg', 'foto/2026-12-07-10-00-00-prova-abcde-2.jpg'];
  state.seedBranch('segnalazioni', { [paths[0]]: jpeg, [paths[1]]: jpeg, 'foto/altra.jpg': jpeg, 'foto/senza-permesso-1.jpg': jpeg });
  const { report } = validate({ v: 1, route: r.id, routeName: r.data.name, type: 'roccia', where: 'L2', text: 'Blocco instabile a metà tiro', photos: ['/9j/AA=='], photoOk: true });
  const { report: noOk } = validate({ v: 1, route: r.id, routeName: r.data.name, type: 'roccia', text: 'Foto senza permesso', photos: ['/9j/AA=='] });
  state.issues.push({ number: 52, title: 'y', body: issueBody(noOk, ['foto/senza-permesso-1.jpg'], 'esempio/guida'), labels: ['segnalazione'], state: 'open', created_at: '2026-12-06T10:00:00Z', comments: [] });
  state.issues.push({ number: 51, title: 'x', body: issueBody(report, paths, 'esempio/guida', new Date('2026-12-07T10:00:00Z')), labels: ['segnalazione'], state: 'open', created_at: '2026-12-07T10:00:00Z', comments: [] });
  const galleryBefore = yamlOf(`src/content/vie/${r.id}.yaml`).gallery || [];

  await page.goto('admin/#/vie'); // il test prima finisce già sulle segnalazioni: così l'elenco si ricarica
  await page.goto('admin/#/segnalazioni');
  // senza permesso: niente pulsante per la galleria, solo l'avviso
  await page.locator('[data-report="52"] > button').click();
  await expect(page.locator('[data-report="52"] [data-no-photo-ok]')).toBeVisible();
  await expect(page.locator('[data-report="52"]').getByRole('button', { name: 'Metti nella galleria della scheda' })).toHaveCount(0);
  const item = page.locator('[data-report="51"]');
  await page.locator('[data-report="51"] > button').click();
  await expect(item.locator('[data-report-photo]')).toHaveCount(2);
  await item.locator('[data-report-photo="0"]').getByRole('button', { name: 'Metti nella galleria della scheda' }).click();
  await expect(page).toHaveURL(new RegExp(`#/vie/${r.id}$`));
  await expect(page.locator('[data-prefill-photo]')).toBeVisible();
  await expect(page.locator('[data-prefill-alert]')).toHaveCount(0);
  await saveAndWait(page.locator('button:has-text("Salva e pubblica")').first());
  const gallery = yamlOf(`src/content/vie/${r.id}.yaml`).gallery;
  expect(gallery).toHaveLength(galleryBefore.length + 1);
  const added = gallery[gallery.length - 1];
  expect(added.caption).toBe('Roccia instabile (L2)');
  expect(added.src).toMatch(new RegExp(`segnalazione-${r.id}-2026-12-07-1\\.jpg$`));
  expect(state.buffer(`src/assets/foto/${added.src.split('/').pop()}`)).not.toBeNull();

  await page.goto('admin/#/segnalazioni');
  await page.locator('[data-report="51"] > button').click();
  await page.locator('[data-report="51"]').getByRole('button', { name: 'Archivia' }).click();
  const confirmBox = page.locator('[data-report="51"] [data-archive-confirm]');
  await expect(confirmBox.locator('input[type="checkbox"]')).toBeChecked();
  await confirmBox.getByRole('button', { name: 'Archivia' }).click();
  await expect(page.locator('[data-report]')).toHaveCount(1);
  await expect.poll(() => state.branchFiles('segnalazioni').sort()).toEqual(['foto/altra.jpg', 'foto/senza-permesso-1.jpg']);
  expect(state.issues.find(i => i.number === 51).comments[0]).toContain('Foto cancellate');
  // La copia nella guida resta
  expect(state.buffer(`src/assets/foto/${added.src.split('/').pop()}`)).not.toBeNull();
});

test('segnalazioni: roccia osservata, confronto con il calcolo e file da scaricare', async () => {
  const r = routeWithPitches;
  const pred = (kind, wetState) => ({ verdict: kind === 'top' ? 'perfect' : 'no', kind, wetState, score: 80, grip: 70, rockT: 14, T: 11, RH: 60, wind: 5, rain24: 0, rain72: 4, seep: false, factor: 1.6 });
  const rows = [
    { received: '2026-12-10T15:00:00Z', route: r.id, routeName: r.data.name, where: '', day: '2026-12-10', time: '15:00', state: 'asciutta', note: '', rock: 'calcare', alt: 500, az: 180, pred: pred('top', 'asciutta') },
    { received: '2026-12-11T10:00:00Z', route: r.id, routeName: r.data.name, where: 'L1', day: '2026-12-11', time: '10:00', state: 'bagnata', note: 'base fradicia', rock: 'calcare', alt: 500, az: 180, pred: pred('hum', 'umida') },
    { received: '2026-12-12T09:00:00Z', route: 'non-esiste', routeName: 'Parete vecchia', where: '', day: '2026-12-12', time: '09:00', state: 'colate', note: '', rock: 'calcare', alt: null, az: null, pred: null },
  ];
  state.seedBranch('segnalazioni', { 'roccia/osservazioni-2026.jsonl': Buffer.from(rows.map(x => JSON.stringify(x)).join('\n') + '\n') });
  await page.goto('admin/#/vie');
  await page.goto('admin/#/segnalazioni');
  await page.locator('[data-reports-tab="roccia"]').click();
  const panel = page.locator('[data-rock-obs]');
  await expect(panel.locator('[data-obs-item]')).toHaveCount(3);
  await expect(panel.locator('[data-obs-count="same"]')).toContainText('1');
  await expect(panel.locator('[data-obs-count="wetter"]')).toContainText('1');
  await expect(panel.locator('[data-obs-count="none"]')).toContainText('1');
  await expect(panel).toContainText('D\'accordo con il calcolo 50% delle volte (1 su 2).');
  // la più recente in alto; il nome dalla scheda, o quello mandato se la scheda non c'è più
  await expect(panel.locator('[data-obs-item]').first()).toContainText('Parete vecchia');
  await expect(panel.locator('[data-obs-item]').nth(1)).toContainText(`${r.data.name} · L1`);
  await expect(panel.locator('[data-obs-item]').nth(1)).toContainText('Detto: bagnata · Calcolo: umida');
  await expect(panel.locator('[data-obs-item]').nth(1)).toContainText('«base fradicia»');
  await panel.locator('[data-obs-off]').check();
  await expect(panel.locator('[data-obs-item]')).toHaveCount(1);
  await panel.locator('[data-obs-off]').uncheck();

  const [download] = await Promise.all([page.waitForEvent('download'), panel.locator('[data-obs-download]').click()]);
  expect(download.suggestedFilename()).toMatch(/^roccia-osservata-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync(await download.path(), 'utf8').replace(/^\ufeff/, '').trim().split('\n');
  expect(csv).toHaveLength(4);
  expect(csv[1]).toMatch(/^2026-12-10;15:00;/);
  expect(csv.join('\n')).not.toContain('fradicia');

  // Una risposta per scherzo si toglie dall'archivio
  await panel.locator('[data-obs-item]').first().getByRole('button', { name: /Togli/ }).click();
  await panel.locator('[data-obs-item]').first().getByRole('button', { name: 'Togli', exact: true }).click();
  await expect(panel.locator('[data-obs-item]')).toHaveCount(2);
  await expect.poll(() => state.branchText('segnalazioni', 'roccia/osservazioni-2026.jsonl')).not.toContain('non-esiste');
  expect(state.branchText('segnalazioni', 'roccia/osservazioni-2026.jsonl').trim().split('\n')).toHaveLength(2);
});

test('nessun errore JavaScript durante i test', async () => {
  expect(errors).toEqual([]);
});
