// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import serviceWorker from './integrations/service-worker.mjs';

// Indirizzo di pubblicazione. Con GitHub Pages "di progetto" il sito sta in
// https://<utente>.github.io/<repository>/ : SITE e BASE_PATH si possono
// cambiare dal workflow (es. per un dominio personalizzato usare BASE_PATH=/).
const site = process.env.SITE_URL || 'https://lorenzoditullio-source.github.io';
const base = process.env.BASE_PATH || '/arrampicare-monti-martani/';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  image: {
    // Le foto vengono ottimizzate in fase di build (WebP ridimensionati)
    service: { entrypoint: 'astro/assets/services/sharp' },
  },
  // preact: usato solo dall'editor in /admin/
  integrations: [preact(), serviceWorker()],
});
