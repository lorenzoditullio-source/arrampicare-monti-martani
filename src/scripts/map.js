// Mappa Leaflet della home: pin dei settori e dei parcheggi.
// I punti sono definiti in src/content/punti/*.yaml
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LAYERS } from './tiles.js';
import { spreadOffsets } from '../lib/map-spread.js';


const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function markerIcon(p) {
  const isSector = p.kind === 'settore';
  const html = isSector
    ? `<div style="background:rgb(var(--acc-600));color:#fff;width:30px;height:30px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.35);">${esc(p.code)}</div>`
    : `<div style="background:#1d4ed8;color:#fff;width:26px;height:26px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:10px;border:2px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.3);">${esc(p.code)}</div>`;
  const size = isSector ? 30 : 26;
  return L.divIcon({ html, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

function popupHtml(p) {
  const isSector = p.kind === 'settore';
  return `
    <div style="min-width:205px;max-width:240px;">
      <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:${isSector ? 'rgb(var(--acc-700))' : '#1d4ed8'};margin-bottom:2px;">
        ${isSector ? 'Settore' : 'Parcheggio'} [${esc(p.code)}]
      </div>
      <div style="font-size:13px;font-weight:800;color:#1c1917;line-height:1.25;margin-bottom:4px;">${esc(p.title)}</div>
      <div style="font-size:10px;font-family:monospace;color:#78716c;margin-bottom:5px;">GPS: ${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}</div>
      <div style="font-size:11px;color:#57534e;line-height:1.35;margin-bottom:10px;">${esc(p.subtitle)}</div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${p.routesHref ? `<a href="${esc(p.routesHref)}" style="background:rgb(var(--acc-600));color:#fff;text-decoration:none;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700;text-align:center;display:block;">Vedi schede vie del settore →</a>` : ''}
        <a href="${esc(p.directionsHref)}" target="_blank" rel="noopener noreferrer" style="background:#1c1917;color:#fff;text-decoration:none;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700;text-align:center;display:block;">📍 Naviga con Google Maps</a>
      </div>
    </div>`;
}

// onPoint: se c'è, il tocco su un pin chiama onPoint(punto, marker) invece del fumetto.
// data-map-static: sui telefoni la mappa non si trascina col dito (si scorre la pagina);
// la Home la rende trascinabile nella «Mappa grande».
export function initMap({ onPoint } = {}) {
  const el = document.getElementById('guide-map');
  if (!el) return null;
  const data = JSON.parse(el.dataset.map);
  const touch = window.matchMedia?.('(pointer: coarse)').matches;

  const map = L.map(el, {
    center: [data.center.lat, data.center.lng],
    zoom: data.center.zoom,
    scrollWheelZoom: false,
    dragging: !(touch && el.hasAttribute('data-map-static')),
    zoomControl: !el.hasAttribute('data-map-static'),
  });
  // Home: lo zoom in basso a sinistra, sotto i bottoni del meteo
  if (el.hasAttribute('data-map-static')) L.control.zoom({ position: 'bottomleft' }).addTo(map);

  let tileLayer = null;
  const buttons = [...document.querySelectorAll('[data-map-layer]')];
  function setLayer(key) {
    if (tileLayer) tileLayer.remove();
    tileLayer = L.tileLayer(LAYERS[key].url, LAYERS[key].options).addTo(map);
    buttons.forEach(b => {
      const on = b.dataset.mapLayer === key;
      b.setAttribute('aria-pressed', String(on));
      if (!b.closest('.home-map-layers')) {
        b.className = 'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ' +
          (on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100');
      }
    });
  }
  buttons.forEach(b => b.addEventListener('click', () => setLayer(b.dataset.mapLayer)));

  // Inquadra tutti i pin, anche sugli schermi stretti degli smartphone. Subito e senza
  // animazione, prima dello sfondo: non si scaricano riquadri allo zoom di partenza e la
  // rotella risponde da subito (durante un'animazione Leaflet ignora gli altri zoom)
  if (data.points.length > 1) {
    map.fitBounds(L.latLngBounds(data.points.map(p => [p.lat, p.lng])), {
      padding: [28, 28],
      maxZoom: data.center.zoom,
      animate: false,
    });
  }
  setLayer('topo');

  // I pin si spostano dall'editor (Punti della mappa). I settori stanno sempre sopra i
  // parcheggi: un parcheggio vicino non deve coprire il numero del settore
  const markers = data.points.map(p => {
    const m = L.marker([p.lat, p.lng], { icon: markerIcon(p), zIndexOffset: p.kind === 'settore' ? 1000 : 0, title: p.title, alt: p.title }).addTo(map);
    if (onPoint) m.on('click', () => onPoint(p, m));
    else m.bindPopup(popupHtml(p));
    return m;
  });
  declutter(map, L, data.points, markers);
  return { map, markers, points: data.points, L, touch };
}

// Pin coperti: un parcheggio che finisce sotto un settore (o un parcheggio sotto un altro)
// si sposta di lato e una linetta lo collega al punto vero. Si ricalcola a ogni zoom.
// Si sposta solo il disegno del pin (il div interno), così il pin resta lo stesso elemento.
function declutter(map, L, points, markers) {
  const lines = L.layerGroup().addTo(map);
  function run() {
    lines.clearLayers();
    const pts = points.map(p => ({ ...map.latLngToLayerPoint([p.lat, p.lng]), sector: p.kind === 'settore' }));
    spreadOffsets(pts).forEach(([dx, dy], i) => {
      const inner = markers[i].getElement()?.firstElementChild;
      if (inner) inner.style.transform = dx || dy ? `translate(${dx}px, ${dy}px)` : '';
      if (!dx && !dy) return;
      const at = [points[i].lat, points[i].lng];
      const to = map.layerPointToLatLng([pts[i].x + dx, pts[i].y + dy]);
      L.polyline([at, to], { color: '#1d4ed8', weight: 2, interactive: false }).addTo(lines);
      L.circleMarker(at, { radius: 3.5, color: '#fff', weight: 1.5, fillColor: '#1d4ed8', fillOpacity: 1, interactive: false }).addTo(lines);
    });
  }
  map.on('zoomend', run);
  run();
}
