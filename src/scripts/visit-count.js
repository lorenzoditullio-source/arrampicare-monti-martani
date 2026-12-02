// Contatore visite (GoatCounter): il numero arriva da
// https://<codice>.goatcounter.com/counter/<pagina>.json. Serve la spunta «Allow adding visitor
// counts on your website» nelle impostazioni di GoatCounter: senza, senza rete o con zero
// visite l'icona resta nascosta.

/**
 * Indirizzo del numero: «visite dal giorno X fino a dopodomani». GoatCounter tiene in memoria
 * ogni risposta per ore, e lo stesso indirizzo resta fermo a lungo. Il conteggio è iniziato il
 * 2 dicembre 2026, quindi qualsiasi inizio a novembre dà lo stesso totale: cambiando giorno di
 * inizio ogni ora (1–24 novembre) l'indirizzo cambia ogni ora e il numero resta indietro al
 * massimo di un'ora circa. La fine è dopodomani e non domani perché GoatCounter conta i giorni
 * con il suo fuso orario, che può essere avanti rispetto a UTC.
 */
export const COUNT_FROM = '2026-11';
export function visitsUrl(endpoint, now = Date.now()) {
  const d = new Date(now);
  const start = `${COUNT_FROM}-${String(d.getUTCHours() + 1).padStart(2, '0')}`;
  const end = new Date(now + 2 * 864e5).toISOString().slice(0, 10);
  return `${endpoint}${endpoint.includes('?') ? '&' : '?'}start=${start}&end=${end}`;
}

export function initVisitCounts(root = document) {
  if (!navigator.onLine) return;
  for (const el of root.querySelectorAll('[data-visits]')) {
    fetch(visitsUrl(el.dataset.visits), { credentials: 'omit' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        // GoatCounter scrive il numero con i separatori scelti nelle sue impostazioni
        const n = Number(String(data?.count ?? '').replace(/\D/g, ''));
        if (!n) return;
        // Punto delle migliaia anche a quattro cifre (1.234), come nel resto della guida
        el.querySelector('[data-visits-count]').textContent = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        el.hidden = false;
      })
      .catch(() => { /* niente rete o GoatCounter non raggiungibile: l'icona resta nascosta */ });
  }
}
