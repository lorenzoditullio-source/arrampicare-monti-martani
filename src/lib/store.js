// Prefisso dei dati che la guida salva sul telefono (localStorage, sessionStorage e copie
// offline). Viene da site-config.mjs (guida.config.json o nome del repository) e lo scrive
// la build al posto di __GUIDE_STORE__. Due guide sullo stesso indirizzo github.io hanno
// così dati separati. Fuori dalla build (test unitari) vale «guida».
/* global __GUIDE_STORE__ */
export const STORE = typeof __GUIDE_STORE__ === 'string' ? __GUIDE_STORE__ : 'guida';

/** Nome di una chiave salvata sul telefono, es. storeKey('theme') → «martani_theme» */
export const storeKey = name => `${STORE}_${name}`;

/** Nome di una copia offline (Cache Storage), es. storeCache('images-v2') → «martani-images-v2» */
export const storeCache = name => `${STORE}-${name}`;
