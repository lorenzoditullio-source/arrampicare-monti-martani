// Mappa dell'avvicinamento nella scheda di una via: parcheggio, sentiero, attacco
// e "Dove sono" (posizione del telefono, funziona anche senza campo).
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LAYERS } from './tiles.js';
import { haversine, formatDistance } from '../lib/approach.js';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parkingIcon = code => L.divIcon({
  className: '',
  html: `<div style="background:#1d4ed8;color:#fff;min-width:28px;height:28px;padding:0 4px;box-sizing:border-box;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11px;border:2.5px solid #fff;box-shadow:0 3px 8px rgba(0,0,0,.35)">${esc(code)}</div>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});
const attaccoIcon = L.divIcon({
  className: '',
  html: '<div style="transform:translate(-50%,-100%);display:flex;flex-direction:column;align-items:center;width:max-content"><span style="background:#c2410c;color:#fff;font-size:11px;font-weight:800;padding:4px 8px;border-radius:8px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35);white-space:nowrap">🧗 Attacco</span><span style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid #c2410c"></span></div>',
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});
// Settore della falesia: cerchio col numero; quello scelto è arancione e ha il nome accanto
// (i settori sono vicini: con tutti i nomi la mappa diventerebbe illeggibile)
const sectorIcon = (s, on) => L.divIcon({
  className: '',
  html: `<div style="transform:translate(-14px,-14px);display:flex;align-items:center;gap:4px;width:max-content;cursor:pointer"><span style="width:28px;height:28px;border-radius:99px;background:${on ? '#ea580c' : '#1c1917'};color:#fff;font-weight:800;font-size:13px;display:flex;align-items:center;justify-content:center;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.4)">${esc(s.num)}</span>${on ? `<span style="background:rgba(255,255,255,.95);color:#1c1917;font-size:11px;font-weight:800;padding:2px 6px;border-radius:6px;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.25)">${esc(s.name)}</span>` : ''}</div>`,
  iconSize: [0, 0],
  iconAnchor: [0, 0],
});
const meIcon = L.divIcon({
  className: '',
  html: '<div style="width:16px;height:16px;border-radius:99px;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 2px rgba(37,99,235,.35),0 2px 6px rgba(0,0,0,.35)"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

/**
 * Disegna sulla mappa parcheggio, sentiero di accesso, attacco (o zona) e sentiero di discesa.
 * Restituisce i punti da inquadrare. Usata dalla scheda e dalla scheda da stampare.
 */
export function drawApproach(map, data) {
  const bounds = [];
  if (data.line.length > 1) {
    L.polyline(data.line, { color: '#ffffff', weight: 8, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(map);
    L.polyline(data.line, { color: '#ea580c', weight: 4.5, lineCap: 'round', lineJoin: 'round' }).addTo(map);
    bounds.push(...data.line);
  }
  // Sentiero di discesa (vie lunghe): azzurro tratteggiato, come la discesa sullo schizzo
  const descent = data.descent || [];
  if (descent.length > 1) {
    L.polyline(descent, { color: '#ffffff', weight: 8, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(map);
    L.polyline(descent, { color: '#2563eb', weight: 4.5, dashArray: '9 8', lineCap: 'round', lineJoin: 'round', className: 'approach-descent' }).addTo(map);
    bounds.push(...descent);
  }
  if (data.parking) {
    L.marker(data.parking.at, { icon: parkingIcon(data.parking.code), title: `Parcheggio ${data.parking.code}: ${data.parking.title}`, keyboard: false }).addTo(map);
    bounds.push(data.parking.at);
  }
  if (data.attacco) {
    if (data.precise) L.marker(data.attacco, { icon: attaccoIcon, title: 'Attacco', keyboard: false }).addTo(map);
    // Coordinate non precise: un cerchio tratteggiato che indica la zona
    else {
      // Cerchio di circa 120 m: nell'inquadratura entra tutto (≈ 0,0011° di latitudine)
      L.circle(data.attacco, { radius: 120, color: '#57534e', weight: 2, dashArray: '6 6', fillColor: '#a8a29e', fillOpacity: 0.15 }).addTo(map);
      const dLat = 0.0011, dLng = 0.0011 / Math.cos((data.attacco[0] * Math.PI) / 180);
      bounds.push([data.attacco[0] - dLat, data.attacco[1] - dLng], [data.attacco[0] + dLat, data.attacco[1] + dLng]);
    }
    bounds.push(data.attacco);
  }

  // Falesie: un segnaposto numerato per settore. Toccandolo la scheda mostra il settore
  // (evento «crag-sector-pick»); il settore scelto diventa arancione («crag-sector-shown»).
  const pins = new Map();
  for (const s of data.sectors || []) {
    const m = L.marker(s.at, { icon: sectorIcon(s, false), title: `Settore ${s.num}: ${s.name}`, keyboard: false, zIndexOffset: 500 }).addTo(map);
    m.on('click', () => document.dispatchEvent(new CustomEvent('crag-sector-pick', { detail: s.key })));
    pins.set(s.key, { m, s });
    bounds.push(s.at);
  }
  if (pins.size) {
    document.addEventListener('crag-sector-shown', e => {
      for (const [key, { m, s }] of pins) m.setIcon(sectorIcon(s, key === e.detail)).setZIndexOffset(key === e.detail ? 800 : 500);
    });
  }

  return bounds;
}

/** Inquadratura: più spazio in alto per l'etichetta "Attacco" e i pulsanti */
export const APPROACH_FIT = { paddingTopLeft: [36, 56], paddingBottomRight: [36, 36], maxZoom: 17 };

export function initApproachMap() {
  const el = document.querySelector('[data-approach-map]');
  if (!el) return;
  const data = JSON.parse(el.dataset.approachMap);
  const map = L.map(el, { scrollWheelZoom: false, zoomControl: true, attributionControl: true });

  // Mappa di base: sentieri o satellite
  let tiles = null;
  const layerBtns = [...document.querySelectorAll('[data-approach-layer]')];
  const setLayer = key => {
    if (tiles) tiles.remove();
    tiles = L.tileLayer(LAYERS[key].url, LAYERS[key].options).addTo(map);
    layerBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.approachLayer === key)));
  };
  layerBtns.forEach(b => b.addEventListener('click', () => setLayer(b.dataset.approachLayer)));
  setLayer('topo');

  const bounds = drawApproach(map, data);

  const fit = APPROACH_FIT;
  if (bounds.length > 1) map.fitBounds(L.latLngBounds(bounds), fit);
  else map.setView(bounds[0], 16);

  // --- Dove sono -----------------------------------------------------------
  const btn = document.querySelector('[data-approach-locate]');
  const label = btn?.querySelector('[data-locate-label]');
  const status = document.querySelector('[data-locate-status]');
  let watch = null, me = null, accuracy = null, centered = false;
  const target = data.precise && data.attacco ? { at: data.attacco, name: "dall'attacco" } : data.parking ? { at: data.parking.at, name: 'dal parcheggio' } : null;

  const say = text => { status.hidden = !text; status.textContent = text || ''; };
  const stop = () => {
    if (watch !== null) navigator.geolocation.clearWatch(watch);
    watch = null; centered = false;
    me?.remove(); accuracy?.remove(); me = accuracy = null;
    btn.setAttribute('aria-pressed', 'false');
    label.textContent = 'Dove sono';
    say('');
  };
  btn?.addEventListener('click', () => {
    if (watch !== null) { stop(); return; }
    if (!navigator.geolocation) { say('Questo dispositivo non fornisce la posizione.'); return; }
    btn.setAttribute('aria-pressed', 'true');
    label.textContent = 'Cerco…';
    watch = navigator.geolocation.watchPosition(pos => {
      const here = [pos.coords.latitude, pos.coords.longitude];
      if (!me) {
        accuracy = L.circle(here, { radius: pos.coords.accuracy, color: '#2563eb', weight: 1, fillOpacity: 0.12 }).addTo(map);
        me = L.marker(here, { icon: meIcon, title: 'Sei qui', keyboard: false, zIndexOffset: 1000 }).addTo(map);
      } else {
        me.setLatLng(here);
        accuracy.setLatLng(here).setRadius(pos.coords.accuracy);
      }
      if (!centered) { map.fitBounds(L.latLngBounds([here, ...bounds]), fit); centered = true; }
      label.textContent = 'Sei qui';
      if (target) {
        const d = haversine(here, target.at);
        say(d < 30 ? `📍 Sei arrivato (${formatDistance(d)} ${target.name}).` : `📍 Sei a circa ${formatDistance(d)} ${target.name}, in linea d'aria.`);
      } else say('📍 La tua posizione è sulla mappa.');
    }, err => {
      stop();
      say(err.code === 1 ? 'Permesso di posizione negato: attivalo nelle impostazioni del browser.' : 'Posizione non disponibile in questo momento.');
    }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
  });
}
