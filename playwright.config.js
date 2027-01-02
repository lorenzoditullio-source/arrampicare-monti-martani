// Test nel browser del sito e dell'editor (npm run test:e2e).
// In GitHub Actions girano dopo la build e prima della pubblicazione.
import { defineConfig, devices } from '@playwright/test';
import { base, storageId } from './site-config.mjs';   // stesso percorso della build
import { INTRO_VERSION } from './src/lib/intro.js';
const port = 4329;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}${base}`,
    // «Prima di usarla» già letto: coprirebbe la Home in ogni prova (lo provano i suoi test)
    storageState: { cookies: [], origins: [{ origin: `http://localhost:${port}`, localStorage: [{ name: `${storageId}_intro_seen`, value: INTRO_VERSION }] }] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Nessuna richiesta vera verso internet: quello che serve ai test (GitHub, meteo, stazioni,
    // mappe…) lo rispondono i test con page.route/context.route; il resto fallisce subito
    proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 950 } } },
  ],
  webServer: {
    // Serve la build già fatta (npm run build) come la servirebbe GitHub Pages
    command: `npx astro preview --port ${port} --host 127.0.0.1`,
    url: `http://localhost:${port}${base}`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
