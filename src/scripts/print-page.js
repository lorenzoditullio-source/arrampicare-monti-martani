// Scheda da stampare: mappa fissa dell'avvicinamento, PDF già pronto e pulsante «Stampa»
// (stampa del browser). Sul telefono il PDF si passa al menu di condivisione del sistema
// («Salva su File», «Stampa», WhatsApp, email…): funziona anche dall'app installata
// sulla Home, dove la stampa del browser e le pagine PDF non hanno comandi.
// html[data-print-ready] segnala che la mappa è pronta (o che sono passati 5 secondi):
// lo aspetta chi crea i PDF (tools/make-pdfs.mjs).
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LAYERS } from './tiles.js';
import { drawApproach, APPROACH_FIT } from './approach-map.js';

export function initPrintPage() {
  const btn = document.querySelector('[data-print-now]');
  const date = document.querySelector('[data-print-date]');
  const hint = document.querySelector('[data-print-hint]');
  if (date) date.textContent = new Date().toLocaleDateString('it-IT');
  const pdf = initPdfButton(hint);

  let ready = false;
  const setReady = () => {
    if (ready) return;
    ready = true;
    document.documentElement.dataset.printReady = 'true';
  };
  // Nell'app installata sulla Home (soprattutto iPhone) la stampa spesso non si apre:
  // se il browser non avvia la stampa, si suggerisce il PDF
  btn?.addEventListener('click', () => {
    let opened = false;
    const onPrint = () => { opened = true; };
    window.addEventListener('beforeprint', onPrint, { once: true });
    window.print();
    setTimeout(() => {
      window.removeEventListener('beforeprint', onPrint);
      if (opened) return;
      say(hint, `Non si è aperta la stampa? Dall'app installata sul telefono succede: tocca <strong>«${pdf?.label || 'Scarica il PDF'}»</strong>.`, true);
    }, 1500);
  });

  const el = document.querySelector('[data-print-map]');
  if (!el) { setReady(); return; }
  const data = JSON.parse(el.dataset.printMap);
  const map = L.map(el, {
    zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0.25,
    fadeAnimation: false, zoomAnimation: false, markerZoomAnimation: false,
  });
  const tiles = L.tileLayer(LAYERS.topo.url, LAYERS.topo.options).addTo(map);
  const bounds = drawApproach(map, data);
  const fit = { ...APPROACH_FIT, paddingTopLeft: [28, 52], paddingBottomRight: [28, 28] };
  if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), fit);
  else if (bounds.length) map.setView(bounds[0], 16);
  tiles.on('load', setReady);
  // Senza rete (o con riquadri lenti) si stampa lo stesso: sentieri e segnaposti ci sono
  setTimeout(setReady, 5000);
  // Prima di stampare la mappa si riadatta alla larghezza della pagina
  window.addEventListener('beforeprint', () => {
    map.invalidateSize();
    if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), fit);
  });
}

function say(hint, html, warn = false) {
  if (!hint) return;
  hint.innerHTML = html;
  hint.classList.toggle('print-hint-warn', warn);
}

// Pulsante del PDF. Senza JavaScript (o sul computer) è un normale link che scarica il file.
// Sul telefono, se il sistema sa condividere i file, il PDF si scarica subito in sottofondo
// e il pulsante apre il menu di condivisione: navigator.share va chiamato appena dopo il
// tocco, senza attese, altrimenti il telefono lo blocca.
function initPdfButton(hint) {
  const link = document.querySelector('[data-print-pdf]');
  if (!link) return null;
  const name = link.getAttribute('download') || 'scheda.pdf';
  const phone = matchMedia('(pointer: coarse)').matches;
  let canShareFiles = false;
  try {
    canShareFiles = !!navigator.canShare?.({ files: [new File(['%PDF'], name, { type: 'application/pdf' })] });
  } catch { /* non supportato */ }
  if (!phone || !canShareFiles) return { label: link.textContent.replace(/^\S+\s/, '') };

  const label = 'Salva, stampa o condividi';
  link.textContent = `📤 ${label}`;
  say(hint, 'Si apre il menu del telefono: da lì lo <strong>salvi</strong> (es. «Salva su File»), lo <strong>stampi</strong> o lo mandi su WhatsApp ed email. Formato A4.');
  let file = null;
  const load = () => fetch(link.href, { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob(); })
    .then(b => { file = new File([b], name, { type: 'application/pdf' }); return file; });
  let loading = load().catch(() => null);

  const share = async () => {
    try {
      await navigator.share({ files: [file], title: link.dataset.title || name });
    } catch (e) {
      if (e.name === 'AbortError') return; // menu chiuso senza scegliere
      say(hint, `Il menu non si è aperto: tocca di nuovo <strong>«${label}»</strong>.`, true);
    }
  };
  link.addEventListener('click', async e => {
    e.preventDefault();
    if (file) { share(); return; }
    link.textContent = '⏳ Preparo il PDF…';
    file = await loading;
    link.textContent = `📤 ${label}`;
    if (!file) {
      loading = load().catch(() => null);
      say(hint, navigator.onLine ? 'Il PDF non si è scaricato: riprova tra poco.' : 'Senza rete il PDF non è disponibile (si salva sul telefono dopo averlo aperto una volta).', true);
      return;
    }
    // Dopo l'attesa il telefono può non accettare più il tocco: in quel caso share()
    // chiede un secondo tocco (il PDF ormai è pronto)
    share();
  });
  return { label };
}
