// Scheda da stampare: mappa fissa dell'avvicinamento e pulsante «Stampa o salva in PDF»,
// attivo quando la mappa è pronta (o dopo qualche secondo, anche senza rete).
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
    if (ready || !btn) return;
    ready = true;
    btn.disabled = false;
    btn.textContent = '🖨 Stampa o salva in PDF';
    document.documentElement.dataset.printReady = 'true';
  };
  btn?.addEventListener('click', () => window.print());

  const el = document.querySelector('[data-print-map]');
  if (!el) { setReady(); return; }
  const data = JSON.parse(el.dataset.printMap);
  const map = L.map(el, {
    zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false,
    doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false, zoomSnap: 0.25,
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
