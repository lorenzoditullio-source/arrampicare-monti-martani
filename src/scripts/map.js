// Mappa Leaflet della home: pin dei settori e dei parcheggi.
// I punti sono definiti in src/content/punti/*.yaml
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { copyToClipboard, showToast } from './app.js';

const LAYERS = {
  topo: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    options: { maxZoom: 17, attribution: '© OpenStreetMap, SRTM | OpenTopoMap' },
  },
  sat: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 18, attribution: '© Esri, Maxar, Earthstar Geographics' },
  },
};

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function markerIcon(p, calibrating) {
  const isSector = p.kind === 'settore';
  const ring = calibrating ? 'outline:3px dashed #f59e0b;outline-offset:2px;cursor:grab;' : '';
  const html = isSector
    ? `<div style="background:#ea580c;color:#fff;width:30px;height:30px;border-radius:9999px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,.35);${ring}">${esc(p.code)}</div>`
    : `<div style="background:#1d4ed8;color:#fff;width:26px;height:26px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:10px;border:2px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.3);${ring}">${esc(p.code)}</div>`;
  const size = isSector ? 30 : 26;
  return L.divIcon({ html, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}

function popupHtml(p) {
  const isSector = p.kind === 'settore';
  return `
    <div style="min-width:205px;max-width:240px;">
      <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.04em;color:${isSector ? '#c2410c' : '#1d4ed8'};margin-bottom:2px;">
        ${isSector ? 'Settore' : 'Parcheggio'} [${esc(p.code)}]
      </div>
      <div style="font-size:13px;font-weight:800;color:#1c1917;line-height:1.25;margin-bottom:4px;">${esc(p.title)}</div>
      <div style="font-size:10px;font-family:monospace;color:#78716c;margin-bottom:5px;">GPS: ${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}</div>
      <div style="font-size:11px;color:#57534e;line-height:1.35;margin-bottom:10px;">${esc(p.subtitle)}</div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        ${p.routesHref ? `<a href="${esc(p.routesHref)}" style="background:#ea580c;color:#fff;text-decoration:none;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700;text-align:center;display:block;">Vedi schede vie del settore →</a>` : ''}
        <a href="${esc(p.directionsHref)}" target="_blank" rel="noopener noreferrer" style="background:#1c1917;color:#fff;text-decoration:none;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700;text-align:center;display:block;">📍 Naviga con Google Maps</a>
      </div>
    </div>`;
}

export function initMap() {
  const el = document.getElementById('martani-map');
  if (!el) return;
  const data = JSON.parse(el.dataset.map);
  const calibrating = new URLSearchParams(location.search).has('calibra');

  const map = L.map(el, {
    center: [data.center.lat, data.center.lng],
    zoom: data.center.zoom,
    scrollWheelZoom: false,
  });

  let tileLayer = null;
  const buttons = [...document.querySelectorAll('[data-map-layer]')];
  function setLayer(key) {
    if (tileLayer) tileLayer.remove();
    tileLayer = L.tileLayer(LAYERS[key].url, LAYERS[key].options).addTo(map);
    buttons.forEach(b => {
      const on = b.dataset.mapLayer === key;
      b.setAttribute('aria-pressed', String(on));
      b.className = 'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ' +
        (on ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-100');
    });
  }
  buttons.forEach(b => b.addEventListener('click', () => setLayer(b.dataset.mapLayer)));
  setLayer('topo');

  // Inquadra tutti i pin, anche sugli schermi stretti degli smartphone
  if (data.points.length > 1) {
    map.fitBounds(L.latLngBounds(data.points.map(p => [p.lat, p.lng])), {
      padding: [28, 28],
      maxZoom: data.center.zoom,
    });
  }

  data.points.forEach(p => {
    const marker = L.marker([p.lat, p.lng], { icon: markerIcon(p, calibrating), draggable: calibrating }).addTo(map);
    if (calibrating) {
      marker.on('dragend', e => {
        const pos = e.target.getLatLng();
        p.lat = Number(pos.lat.toFixed(4));
        p.lng = Number(pos.lng.toFixed(4));
        showToast(`[${p.code}] ${p.title}: ${p.lat}, ${p.lng}`);
      });
    } else {
      marker.bindPopup(popupHtml(p));
    }
  });

  if (calibrating) {
    document.getElementById('map-calibration')?.classList.remove('hidden');
    document.getElementById('copy-calibrated')?.addEventListener('click', () => {
      const text = data.points.map(p => `# [${p.code}] ${p.title}\nlat: ${p.lat}\nlng: ${p.lng}`).join('\n\n');
      copyToClipboard(text, 'Coordinate copiate negli appunti!');
    });
  }
}
