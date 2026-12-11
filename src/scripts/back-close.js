// Tasto «indietro» (del telefono, del browser o il gesto di iPhone) con un pannello aperto
// sopra la pagina (schizzo a tutto schermo, foto ingrandita, «In parete», filtri,
// segnalazione): chiude il pannello invece di lasciare la pagina.
// All'apertura si aggiunge un passo alla cronologia, con lo stesso indirizzo; «indietro» lo
// toglie e chiude il pannello. Se il pannello si chiude in un altro modo (✕, Esc, tocco
// fuori) il passo aggiunto si toglie da solo, così «indietro» porta dove portava prima.

const open = [];        // pannelli aperti, ognuno col suo passo nella cronologia
const waiting = [];     // aperti mentre si sta ancora togliendo il passo di un altro pannello
let backPending = false;
let restoreMode = null; // come il browser rimetteva lo scorrimento prima dei pannelli

const step = () => history.state?.overlay || 0;

function push(panel) {
  // Tornando indietro il browser non deve riportare la pagina dov'era all'apertura:
  // alcuni pulsanti chiudono il pannello e poi scorrono a un punto della scheda
  if (restoreMode === null) {
    try { restoreMode = history.scrollRestoration; history.scrollRestoration = 'manual'; } catch { /* non supportato */ }
  }
  panel.step = step() + 1;
  try { history.pushState({ overlay: panel.step }, ''); } catch { /* cronologia non disponibile */ }
  open.push(panel);
}

function restore() {
  if (open.length || waiting.length || backPending || restoreMode === null) return;
  try { history.scrollRestoration = restoreMode; } catch { /* non supportato */ }
  restoreMode = null;
}

// «indietro»: si chiudono i pannelli aperti dopo il passo a cui si è tornati
window.addEventListener('popstate', () => {
  backPending = false;
  const now = step();
  for (const p of open.filter(p => p.step > now).reverse()) {
    open.splice(open.indexOf(p), 1);
    p.close();
  }
  waiting.splice(0).forEach(push);
  restore();
});

// close: la funzione che chiude il pannello. Restituisce opened() e closed(), da chiamare
// quando il pannello si apre e quando si chiude (in qualunque modo).
export function backCloses(close) {
  const panel = { close, step: 0 };
  return {
    opened() {
      if (open.includes(panel) || waiting.includes(panel)) return;
      if (backPending) waiting.push(panel); else push(panel);
    },
    closed() {
      const w = waiting.indexOf(panel);
      if (w >= 0) { waiting.splice(w, 1); return; }
      const k = open.indexOf(panel);
      if (k < 0) return; // già chiuso da «indietro»
      open.splice(k, 1);
      if (step() === panel.step) { backPending = true; history.back(); } // poi arriva popstate
      else restore();
    },
  };
}
