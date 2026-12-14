// «Passa a un altro dispositivo» (pagina «Le mie salite»): il telefono manda le salite con un
// link o con i codici QR, il computer le riceve, mostra cosa cambia e le unisce; il file
// trascinato sulla pagina; il file al posto del link quando le salite sono troppe.
import { test, expect, devices } from '@playwright/test';
import { routes } from './content.js';
import { storageId } from '../../site-config.mjs';
import { cragClimbIds } from '../../src/lib/climbs.js';

const { defaultBrowserType: _p, ...iphone } = devices['iPhone 13'];
const { defaultBrowserType: _d, ...desktop } = devices['Desktop Chrome'];
const key = name => `${storageId}_${name}`;
const BLOCK = /tile\.opentopomap\.org|arcgisonline\.com|goatcounter\.com|gc\.zgo\.at|workers\.dev|open-meteo\.com/;

// Vie vere della guida: tre vie (lunghe, o di falesia se le lunghe non bastano) e due vie di falesia
const crag = routes.find(r => r.data.type === 'falesia' && r.data.cragRoutes?.length >= 2);
const cragIds = crag ? cragClimbIds(crag.id, crag.data.cragRoutes) : [];
const [F1, F2] = cragIds;
const longIds = routes.filter(r => r.data.type === 'multipitch').map(r => r.id);
const [A, B, C] = [...longIds, ...cragIds.slice(2)];

/** Una pagina «Le mie salite» con le salite date: { completed, ascents, changes } */
async function device(browser, opts, salite) {
  const context = await browser.newContext({ ...opts, timezoneId: 'Europe/Rome' });
  await context.route(BLOCK, r => r.abort());
  await context.addInitScript(({ k, salite }) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    // L'avviso delle novità risulta già visto: la versione si legge appena compare nella pagina
    new MutationObserver((_, obs) => {
      const v = document.getElementById('news-dialog')?.dataset.news;
      if (v) { localStorage.setItem(k.seen, v); obs.disconnect(); }
    }).observe(document, { childList: true, subtree: true });
    localStorage.setItem(k.completed, JSON.stringify(salite.completed));
    localStorage.setItem(k.ascents, JSON.stringify(salite.ascents || {}));
    localStorage.setItem(k.changes, JSON.stringify(salite.changes || {}));
  }, { k: { seen: key('news_seen'), completed: key('completed'), ascents: key('ascents'), changes: key('changes') }, salite });
  const page = await context.newPage();
  page.on('pageerror', e => { throw e; });
  return { context, page };
}
const stored = (page, name) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), key(name));
const asc = (date, partners = []) => ({ date, partners, role: '' });

test.skip(!A || !B || !C || !F1 || !F2, 'servono una falesia con due vie e altre tre vie');

test('link: dal telefono al computer, con le vie nuove, i dettagli più recenti e una via tolta', async ({ browser }) => {
  // Telefono: A con compagni (cambiata dopo), F1 nuova; C tolta sul telefono dopo il computer
  const phone = await device(browser, iphone, {
    completed: [A, F1],
    ascents: { [A]: asc('2026-11-02', ['Marco']), [F1]: asc('2026-12-12') },
    changes: { [A]: 2_000_000_000, [F1]: 2_000_000_000, [C]: 2_000_000_100 },
  });
  await phone.page.addInitScript(() => {
    navigator.share = async d => { window.__shared = d; };
  });
  await phone.page.goto('salite/');
  const card = phone.page.locator('#passa');
  await expect(card.locator('[data-transfer-stats]')).toContainText('2 vie');
  await card.locator('[data-transfer-link]').click();
  await expect.poll(() => phone.page.evaluate(() => window.__shared?.url || '')).toMatch(/\/salite\/#salite=z[A-Za-z0-9_-]+$/);
  const shared = await phone.page.evaluate(() => window.__shared);
  expect(shared.text).toContain('2 vie');
  await expect(card.locator('[data-transfer-last]')).toContainText('mandate con un link');

  // Computer: A senza compagni (cambiata prima), B solo qui, C ancora spuntata
  const pc = await device(browser, desktop, {
    completed: [A, B, C],
    ascents: { [A]: asc('2026-11-01'), [B]: asc('2026-10-10'), [C]: asc('2026-09-09') },
    changes: { [A]: 1_900_000_000, [B]: 1_900_000_000, [C]: 1_900_000_000 },
  });
  await pc.page.goto(new URL(shared.url).pathname + new URL(shared.url).hash);
  const sheet = pc.page.locator('#transfer-in-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-in-rows] li')).toHaveCount(3);
  await expect(sheet.locator('[data-in-rows] li.add')).toContainText('1 via nuova');
  await expect(sheet.locator('[data-in-rows] li.upd')).toContainText('1 via con data o compagni più recenti');
  await expect(sheet.locator('[data-in-rows] li.del')).toContainText('1 via tolta');
  await expect(sheet.locator('[data-in-remove]')).toBeChecked();
  // Il codice non resta nell'indirizzo
  expect(pc.page.url()).not.toContain('#salite=');
  await sheet.locator('[data-in-merge]').click();
  await expect(sheet).toBeHidden();
  await expect(pc.page.locator('#toast-message')).toContainText('1 via nuova');
  expect((await stored(pc.page, 'completed')).sort()).toEqual([A, B, F1].sort());
  expect((await stored(pc.page, 'ascents'))[A].partners).toEqual(['Marco']);
  await expect(pc.page.locator('#passa [data-transfer-last]')).toContainText('ricevute con un link');

  // Lo stesso link aperto di nuovo: niente da unire
  await pc.page.goto(new URL(shared.url).pathname + new URL(shared.url).hash);
  await expect(sheet.locator('[data-in-same]')).toBeVisible();
  await expect(sheet.locator('[data-in-merge]')).toBeHidden();
  await phone.context.close();
  await pc.context.close();
});

test('QR: il telefono mostra i codici, il computer li legge con la fotocamera e unisce', async ({ browser }) => {
  // Tante salite (vie vere e finte): servono più codici QR che cambiano da soli
  const extra = Array.from({ length: 70 }, (_, i) => `${crag.id}/finta-${i}`);
  const phone = await device(browser, iphone, { completed: [A, F1, F2, ...extra], ascents: { [F2]: asc('2026-12-01', ['Sara']) } });
  await phone.page.goto('salite/');
  await phone.page.locator('#passa [data-transfer-qr]').click();
  const qr = phone.page.locator('#transfer-qr-sheet');
  await expect(qr).toBeVisible();
  const n = Number(await qr.getAttribute('data-qr-count'));
  expect(n).toBeGreaterThan(1);
  await expect(qr.locator('[data-qr-dots] i')).toHaveCount(n);
  await expect(qr.locator('[data-qr-note]')).toContainText(`Sono ${n} codici`);
  // Si raccolgono tutti i QR mentre cambiano
  const frames = [];
  for (let i = 1; i <= n; i++) {
    await expect(qr.locator('[data-qr-box]')).toHaveAttribute('data-qr-part', String(i), { timeout: 5000 });
    frames.push(await qr.locator('[data-qr-box]').innerHTML());
  }

  // Computer: una fotocamera finta che mostra i QR del telefono, uno dopo l'altro
  const pc = await device(browser, desktop, { completed: [B] });
  await pc.page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement('canvas');
      c.width = 640; c.height = 480;
      const ctx = c.getContext('2d');
      const imgs = await Promise.all((window.__qrFrames || []).map(svg => new Promise(res => {
        const img = new Image();
        img.onload = () => res(img);
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="440" height="440"'))}`;
      })));
      let i = 0;
      const draw = () => { ctx.fillStyle = '#888'; ctx.fillRect(0, 0, 640, 480); if (imgs.length) ctx.drawImage(imgs[Math.floor(i++ / 8) % imgs.length], 100, 20, 440, 440); };
      draw();
      setInterval(draw, 50);
      return c.captureStream(20);
    };
  });
  await pc.page.goto('salite/');
  await pc.page.evaluate(f => { window.__qrFrames = f; }, frames);
  await pc.page.locator('#passa [data-transfer-scan]').click();
  const sheet = pc.page.locator('#transfer-in-sheet');
  await expect(sheet).toBeVisible({ timeout: 20000 });
  await expect(pc.page.locator('#transfer-scan-sheet')).toBeHidden();
  await expect(sheet.locator('[data-in-rows] li.add')).toContainText('3 vie nuove');
  await sheet.locator('[data-in-merge]').click();
  await expect.poll(() => stored(pc.page, 'completed')).toEqual(expect.arrayContaining([A, B, F1, F2, ...extra]));
  expect((await stored(pc.page, 'ascents'))[F2].partners).toEqual(['Sara']);
  await phone.context.close();
  await pc.context.close();
});

test('fotocamera non permessa: lo dice e propone il link', async ({ browser }) => {
  const pc = await device(browser, desktop, { completed: [] });
  await pc.page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); };
  });
  await pc.page.goto('salite/');
  await pc.page.locator('#passa [data-transfer-scan]').click();
  await expect(pc.page.locator('#transfer-scan-sheet [data-scan-status]')).toContainText('La fotocamera non è permessa');
  await pc.context.close();
});

test('file: troppe salite per un link si salvano in un file, che sul computer si trascina sulla pagina', async ({ browser }) => {
  // Migliaia di salite: il link sarebbe troppo lungo
  const many = Array.from({ length: 3000 }, (_, i) => `${crag.id}/via-di-prova-numero-${i}-${(i * 7919) % 10007}`);
  const pc1 = await device(browser, desktop, { completed: [A, ...many] });
  await pc1.page.goto('salite/');
  await expect(pc1.page.locator('#passa [data-transfer-link-label]')).toHaveText('Copia il link');
  const [download] = await Promise.all([pc1.page.waitForEvent('download'), pc1.page.locator('#passa [data-transfer-link]').click()]);
  expect(download.suggestedFilename()).toMatch(/^salite-.+\.json$/);
  await expect(pc1.page.locator('#toast-message')).toContainText('Sono tante salite per un link');
  const text = await (await download.createReadStream()).toArray().then(c => Buffer.concat(c).toString('utf8'));
  expect(JSON.parse(text).changes).toBeTruthy();

  const pc2 = await device(browser, desktop, { completed: [B] });
  await pc2.page.goto('salite/');
  // Trascinando il file compare il velo, rilasciandolo la finestra
  await pc2.page.evaluate(content => {
    const dt = new DataTransfer();
    dt.items.add(new File([content], 'salite.json', { type: 'application/json' }));
    document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
  }, text);
  await expect(pc2.page.locator('[data-transfer-drop]')).toBeVisible();
  await pc2.page.evaluate(content => {
    const dt = new DataTransfer();
    dt.items.add(new File([content], 'salite.json', { type: 'application/json' }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, text);
  await expect(pc2.page.locator('[data-transfer-drop]')).toBeHidden();
  const sheet = pc2.page.locator('#transfer-in-sheet');
  await expect(sheet.locator('[data-in-title]')).toHaveText('Salite dal file');
  await expect(sheet.locator('[data-in-rows] li.add')).toContainText('1 via nuova');
  await sheet.locator('[data-in-merge]').click();
  await expect.poll(async () => (await stored(pc2.page, 'completed')).length).toBe(2 + many.length);
  await pc1.context.close();
  await pc2.context.close();
});
