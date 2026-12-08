// @ts-check
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import sitemap from '@astrojs/sitemap';
import serviceWorker from './integrations/service-worker.mjs';
// Indirizzo di pubblicazione e identificativo della guida, ricavati dal repository
// (vedi site-config.mjs). SITE_URL e BASE_PATH si possono cambiare dal workflow
// (es. per un dominio personalizzato usare BASE_PATH=/).
import { site, base, repository, storageId } from './site-config.mjs';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  vite: {
    define: {
      // Prefisso dei dati salvati sul telefono (src/lib/store.js) e repository dell'editor
      __GUIDE_STORE__: JSON.stringify(storageId),
      __GUIDE_REPOSITORY__: JSON.stringify(repository),
    },
  },
  build: { format: 'directory' },
  image: {
    // Le foto vengono ottimizzate in fase di build (WebP ridimensionati)
    service: { entrypoint: 'astro/assets/services/sharp' },
  },
  // preact: usato solo dall'editor in /admin/
  integrations: [
    preact(),
    // sitemap-index.xml per Google: tutte le pagine pubbliche, senza editor, 404 e schede da stampare
    sitemap({ filter: page => !/\/(admin|404|stampa)\/?$/.test(new URL(page).pathname) && !new URL(page).pathname.includes('/admin/') }),
    serviceWorker({ storageId }),
  ],
});
