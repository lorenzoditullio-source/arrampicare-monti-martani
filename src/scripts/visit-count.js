// Contatore visite (GoatCounter): il numero arriva da
// https://<codice>.goatcounter.com/counter/<pagina>.json. Serve la spunta «Allow adding visitor
// counts on your website» nelle impostazioni di GoatCounter: senza, senza rete o con zero
// visite l'icona resta nascosta.

/**
 * Indirizzo del numero: «visite fino a dopodomani» (end, giorno escluso). GoatCounter tiene in
 * memoria ogni risposta per ore, e senza data la stessa copia può restare ferma a lungo; con la
 * data l'indirizzo cambia ogni giorno, così il numero è sempre di giornata. Dopodomani e non
 * domani: GoatCounter conta i giorni con il suo fuso orario, che può essere avanti rispetto a UTC.
 */
export function visitsUrl(endpoint, now = Date.now()) {
  const end = new Date(now + 2 * 864e5).toISOString().slice(0, 10);
  return `${endpoint}${endpoint.includes('?') ? '&' : '?'}end=${end}`;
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
