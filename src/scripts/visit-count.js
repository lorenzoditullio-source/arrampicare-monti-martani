// Contatore visite (GoatCounter): il numero arriva da
// https://<codice>.goatcounter.com/counter/<pagina>.json, che GoatCounter aggiorna ogni
// qualche ora. Serve la spunta «Allow adding visitor counts on your website» nelle
// impostazioni di GoatCounter: senza, senza rete o con zero visite l'icona resta nascosta.
export function initVisitCounts(root = document) {
  if (!navigator.onLine) return;
  for (const el of root.querySelectorAll('[data-visits]')) {
    fetch(el.dataset.visits, { credentials: 'omit' })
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
