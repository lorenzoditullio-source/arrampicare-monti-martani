// Avvisi sulle condizioni delle vie: stile per livello e filtro di quelli ancora validi.

export const ALERT_LEVELS = {
  info: { label: 'Informazione', icon: 'ℹ️', box: 'bg-blue-50 border-blue-200 text-blue-900', badge: 'bg-blue-50 text-blue-700' },
  attenzione: { label: 'Attenzione', icon: '⚠️', box: 'bg-amber-50 border-amber-200 text-amber-900', badge: 'bg-amber-50 text-amber-800' },
  chiusa: { label: 'Via chiusa / divieto', icon: '⛔', box: 'bg-rose-50 border-rose-200 text-rose-900', badge: 'bg-rose-50 text-rose-700' },
};

const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Avvisi non scaduti, dal più recente. "until" è l'ultimo giorno di validità. */
export function activeAlerts(alerts = [], now = new Date()) {
  const today = dayStart(now);
  return alerts
    .filter(a => !a.until || dayStart(new Date(a.until)) >= today)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

export const formatDate = d => new Date(d).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
export const isoDay = d => new Date(d).toISOString().slice(0, 10);
/** Giorno di oggi (AAAA-MM-GG) secondo l'orologio del dispositivo, non quello di Greenwich:
 *  in Italia fra mezzanotte e l'una (le due d'estate) le due date sono diverse. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Fino a quando una via è chiusa, dagli avvisi validi: 'sempre' se un divieto non ha fine,
 *  altrimenti l'ultimo giorno (AAAA-MM-GG); undefined se non è chiusa */
export function closedUntil(active = []) {
  const closing = active.filter(a => a.level === 'chiusa');
  if (!closing.length) return undefined;
  return closing.some(a => !a.until) ? 'sempre' : closing.map(a => isoDay(a.until)).sort().at(-1);
}

/** Via chiusa nel giorno «today» (AAAA-MM-GG): divieto senza fine, o che finisce quel giorno o dopo */
export const closedOn = (until, today = localDay()) => !!until && (until === 'sempre' || until >= today);
