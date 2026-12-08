// Indirizzo del sito, repository e identificativo della guida, ricavati da soli.
// Li usano astro.config.mjs, playwright.config.js e l'editor: così una copia della guida
// (da un altro repository) funziona senza cambiare il codice.
//
// - repository: GITHUB_REPOSITORY (GitHub Actions) o l'indirizzo «origin» di git
// - indirizzo:  SITE_URL e BASE_PATH se ci sono, altrimenti https://<utente>.github.io/<repository>/
// - identificativo (storageId): prefisso dei dati salvati sul telefono (spunte, tema, copie
//   offline). Deve essere diverso per ogni guida pubblicata dallo stesso indirizzo github.io,
//   perché lì il telefono tiene i dati insieme. Si legge da guida.config.json; se manca si
//   ricava dal nome del repository. NON cambiarlo dopo la pubblicazione: chi usa la guida
//   perderebbe spunte e preferenze.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** «utente/repository» da un indirizzo git (https, ssh o proxy) */
export function repoFromRemote(url) {
  const m = String(url || '').trim().replace(/\.git$/, '').match(/[/:]([^/:]+)\/([^/]+)$/);
  return m ? `${m[1]}/${m[2]}` : '';
}

function gitRepo() {
  try { return repoFromRemote(execSync('git config --get remote.origin.url', { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch { return ''; }
}

function readConfig() {
  try { return JSON.parse(readFileSync(new URL('./guida.config.json', import.meta.url), 'utf8')); } catch { return {}; }
}

/** Identificativo valido: lettere minuscole, cifre e trattini (es. «martani», «gran-sasso») */
export function storageIdFrom(config, repo) {
  const given = slug(config.storageId);
  return given || slug(repo.split('/')[1]) || 'guida';
}

const env = process.env;
export const repository = env.GITHUB_REPOSITORY || env.PUBLIC_GITHUB_REPOSITORY || gitRepo();
const [owner = '', name = ''] = repository.split('/');
const userSite = name.toLowerCase() === `${owner.toLowerCase()}.github.io`;   // sito «utente.github.io»: senza percorso
export const site = env.SITE_URL || (owner ? `https://${owner.toLowerCase()}.github.io` : 'http://localhost');
export const base = env.BASE_PATH || (name && !userSite ? `/${name}/` : '/');
export const storageId = storageIdFrom(readConfig(), repository);
