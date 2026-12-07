// Segnalazioni di chi arrampica: lettura delle issue aperte dal servizio
// worker/segnalazioni (etichetta «segnalazione», dati in un commento nascosto).
export const REPORT_LABEL = 'segnalazione';
export const REPORT_TYPES = {
  chiodi: 'Chiodi o soste',
  roccia: 'Roccia instabile',
  sentiero: 'Sentiero o parcheggio',
  errore: 'Errore nella scheda',
  condizioni: 'Condizioni',
  altro: 'Altro',
};
const PREFILL_KEY = 'martani_admin_prefill_alert';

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
  const photos = (Array.isArray(meta.photos) ? meta.photos : [])
    .filter(p => typeof p === 'string' && /^foto\/[\w.-]+\.jpg$/.test(p))
    .map(p => `https://raw.githubusercontent.com/${repo}/segnalazioni/${p}`);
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
    text,
  };
}

/** Avviso proposto da una segnalazione (da rileggere prima di salvare) */
export function alertFromReport(report, today) {
  const where = report.where ? ` (${report.where})` : '';
  const text = `${report.typeLabel}${where}: ${report.text.replace(/\s+/g, ' ')}`;
  return { date: today, level: 'attenzione', text: text.length > 240 ? `${text.slice(0, 237)}…` : text };
}

export function setPrefill(route, alert, number) {
  try { sessionStorage.setItem(PREFILL_KEY, JSON.stringify({ route, alert, number })); } catch { /* non disponibile */ }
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
