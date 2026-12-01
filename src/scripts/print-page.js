// Scheda da stampare: mappa fissa dell'avvicinamento e pulsante «Stampa» (stampa del
// browser). Il PDF già pronto si apre con il link «Apri il PDF». html[data-print-ready]
// segnala che la mappa è pronta (o che sono passati 5 secondi): lo aspetta chi crea i PDF.
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LAYERS } from './tiles.js';
import { drawApproach, APPROACH_FIT } from './approach-map.js';

export function initPrintPage() {
  const btn = document.querySelector('[data-print-now]');
  const date = document.querySelector('[data-print-date]');
  if (date) date.textContent = new Date().toLocaleDateString('it-IT');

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
      const hint = document.querySelector('[data-print-hint]');
      if (opened || !hint) return;
      hint.innerHTML = 'Non si è aperta la stampa? Dall\'app installata sul telefono succede: tocca <strong>«Apri il PDF»</strong> e stampalo o salvalo da lì.';
      hint.classList.add('print-hint-warn');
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
