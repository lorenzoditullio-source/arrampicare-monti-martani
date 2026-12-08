// Segnalazioni di chi arrampica: lettura delle issue aperte dal servizio
// worker/segnalazioni (etichetta «segnalazione», dati in un commento nascosto).
import { storeKey } from '../../lib/store.js';
export const REPORT_LABEL = 'segnalazione';
export const REPORT_TYPES = {
  chiodi: 'Chiodi o soste',
  roccia: 'Roccia instabile',
  sentiero: 'Sentiero o parcheggio',
  errore: 'Errore nella scheda',
  condizioni: 'Condizioni',
  altro: 'Altro',
};
/** Ramo dove il servizio salva le foto delle segnalazioni */
export const REPORT_BRANCH = 'segnalazioni';
const PREFILL_KEY = storeKey('admin_prefill_alert');

/** Dati di una issue di segnalazione; null se non viene dal modulo della guida */
export function parseReport(issue, repo) {
  const body = issue.body || '';
  const m = body.match(/<!-- segnalazione (\{[\s\S]*?\}) -->/);
  if (!m) return null;
  let meta;
  try { meta = JSON.parse(m[1]); } catch { return null; }
  if (!meta || typeof meta.route !== 'string') return null;
  const text = body.split('\n').filter(l => l.startsWith('> ') || l === '>').map(l => l.slice(2)).join('\n')
    .replace(/​/g, '').replace(/‹/g, '<').replace(/›/g, '>').trim();
  const photoPaths = (Array.isArray(meta.photos) ? meta.photos : [])
    .filter(p => typeof p === 'string' && /^foto\/[\w.-]+\.jpg$/.test(p));
  const photos = photoPaths.map(p => `https://raw.githubusercontent.com/${repo}/${REPORT_BRANCH}/${p}`);
  return {
    number: issue.number,
    url: issue.html_url,
    title: issue.title,
    created: meta.at || issue.created_at,
    route: meta.route,
    type: Object.hasOwn(REPORT_TYPES, meta.type) ? meta.type : 'altro',
    typeLabel: REPORT_TYPES[meta.type] || REPORT_TYPES.altro,
    where: meta.where || '',
    name: meta.name || '',
    photos,
    photoPaths,
    // Chi ha inviato le foto permette di usarle nella guida (le segnalazioni vecchie: no)
    photoOk: meta.photoOk === true && photoPaths.length > 0,
    text,
  };
}

/** Avviso proposto da una segnalazione (da rileggere prima di salvare) */
export function alertFromReport(report, today) {
  const where = report.where ? ` (${report.where})` : '';
  const text = `${report.typeLabel}${where}: ${report.text.replace(/\s+/g, ' ')}`;
  return { date: today, level: 'attenzione', text: text.length > 240 ? `${text.slice(0, 237)}…` : text };
}

/** Didascalia proposta per una foto presa da una segnalazione */
export function captionFromReport(report) {
  const base = report.where ? `${report.typeLabel} (${report.where})` : report.typeLabel;
  return report.name ? `${base} · foto di ${report.name}` : base;
}

/** Nome del file con cui salvare nella guida la foto di una segnalazione */
export function reportPhotoFileName(report, index) {
  const day = String(report.created || '').slice(0, 10).replace(/[^\d-]/g, '');
  return `segnalazione-${report.route}${day ? `-${day}` : ''}-${index + 1}.jpg`;
}

/**
 * Cosa aggiungere alla scheda quando si apre: { alert } e/o { gallery: [{ src, caption }] }.
 * Si legge una volta sola (takePrefill).
 */
export function setPrefill(route, add, number) {
  try { sessionStorage.setItem(PREFILL_KEY, JSON.stringify({ route, ...add, number })); } catch { /* non disponibile */ }
}
/** Avviso in attesa per questa scheda (si legge una volta sola) */
export function takePrefill(route) {
  try {
    const p = JSON.parse(sessionStorage.getItem(PREFILL_KEY) || 'null');
    if (!p || p.route !== route) return null;
    sessionStorage.removeItem(PREFILL_KEY);
    return p;
  } catch { return null; }
}
