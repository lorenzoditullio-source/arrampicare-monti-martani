// Pioggia (e in Home anche il vento) misurati dalle stazioni meteo vicine (src/lib/stations.js):
// il telefono chiede a MeteoHub gli ultimi 3 giorni in una sola richiesta, al massimo ogni 20 minuti. L'ultima
// lettura resta sul telefono: senza rete si mostra quella, con la sua ora (fino a 3 giorni).
// Riquadri: Home (data-stations-rain), pagina della via (data-stations-near), pagina /stazioni/.
import { loadStored, storeJSON } from './app.js';
import { storeKey } from '../lib/store.js';
import { liveUrl, parseLive, liveHours, liveSummary, distanceKm, whenText, clockText, mmText } from '../lib/stations.js';
import { windFromName } from '../lib/weather.js';

const FRESH = 20 * 60 * 1000;
const MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const KEY = storeKey('stazioni_live');
let pending = null;

/** { at (ms della lettura), list, hours (ore complete per stazione, per il calcolo della roccia:
 *  vedi liveHours), stale? } oppure null */
export function getLiveStations(network, center) {
  if (!pending) pending = load(network, center).finally(() => { pending = null; });
  return pending;
}

async function load(network, center) {
  const cached = loadStored(KEY, null);
  const ok = c => c && c.network === network && Array.isArray(c.list);
  if (ok(cached) && Date.now() - cached.at < FRESH) return cached;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    const res = await fetch(liveUrl(network, center), { signal: ctrl.signal, headers: { accept: 'application/json' } });
    clearTimeout(timer);
    if (!res.ok) throw new Error(String(res.status));
    const json = await res.json();
    const list = parseLive(json, center);
    if (!list.length) throw new Error('nessuna stazione');
    const data = { network, at: Date.now(), list, hours: liveHours(json) };
    storeJSON(KEY, data);
    return data;
  } catch {
    return ok(cached) && Date.now() - cached.at < MAX_AGE ? { ...cached, stale: true } : null;
  }
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const kmText = km => `${String(Math.round(km)).replace('.', ',')} km`;
/** Ora delle misure più recenti */
const measuredAt = list => Math.max(0, ...list.map(s => s.at || 0));
export const stampText = data => {
  const at = measuredAt(data.list);
  const t = at ? `misure delle ${clockText(at)}` : '';
  return data.stale ? `senza rete: ${t || 'ultima lettura'}${at ? ` (${whenText(at)})` : ''}` : t;
};
const CREDIT = 'Dati: <a href="https://meteohub.agenziaitaliameteo.it" target="_blank" rel="noopener noreferrer">MeteoHub – Agenzia ItaliaMeteo</a> (CC BY)';

function centerOf(el) {
  return { lat: Number(el.dataset.lat), lng: Number(el.dataset.lng) };
}

// --- Home: «Pioggia misurata» -------------------------------------------------------------------
function renderHome(el, data, period) {
  const list = data.list.filter(s => s.r72 !== null);
  const sum = liveSummary(list);
  const max = Math.max(3, ...list.map(s => s[period] || 0));
  el.querySelector('[data-st-headline]').textContent = sum?.headline || '';
  el.querySelector('[data-st-sub]').textContent = sum?.sub || '';
  // La Home ne fa un bottone sulla mappa (src/scripts/home.js)
  el.dispatchEvent(new CustomEvent('stations-ready', { bubbles: true, detail: sum }));
  el.querySelector('[data-st-stamp]').textContent = stampText(data);
  el.querySelectorAll('[data-st-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.stPeriod === period)));
  const windy = data.list.filter(s => s.w24 !== null && s.w24 !== undefined);
  el.querySelector('[data-st-period="wind"]').hidden = !windy.length;
  const note = el.querySelector('[data-st-windnote]');
  note.hidden = period !== 'wind';
  if (period === 'wind' && windy.length) {
    const n = windy.length;
    note.textContent = `Il vento aiuta la roccia ad asciugare. ${n === 1 ? 'Lo misura solo 1 stazione' : `Lo misurano solo ${n} stazioni`}: in valle può essere molto più debole che sulle creste.`;
    el.querySelector('[data-st-rows]').innerHTML = windRows(windy);
    return;
  }
  el.querySelector('[data-st-rows]').innerHTML = list.map(s => {
    const v = s[period] || 0;
    return `<li class="st-row" data-st-row="${esc(s.name)}">
      <span class="st-name"><strong>${esc(s.name)}</strong><span>${kmText(s.km)}</span></span>
      <span class="st-bar" aria-hidden="true"><span style="width:${Math.round((100 * v) / max)}%"></span></span>
      <span class="st-val${v ? '' : ' st-zero'}">${mmText(v)}</span>
    </li>`;
  }).join('');
}

// Vento delle ultime 24 ore: media, da dove e raffica più forte
function windRows(list) {
  const max = Math.max(30, ...list.map(s => s.w24));
  return list.map(s => {
    const from = windFromName(s.wd);
    const gust = s.g24 && s.g24 > s.w24 ? `raffiche fino a ${s.g24} km/h` : '';
    return `<li class="st-row st-wind" data-st-row="${esc(s.name)}">
      <span class="st-name"><strong>${esc(s.name)}</strong><span>${kmText(s.km)} · ${s.w24 < 3 ? 'calmo' : from ? `da ${from}` : 'direzione variabile'}</span></span>
      <span class="st-bar" aria-hidden="true"><span style="width:${Math.round((100 * s.w24) / max)}%"></span></span>
      <span class="st-val${s.w24 ? '' : ' st-zero'}">${s.w24} km/h</span>
      ${gust ? `<span class="st-gust">${gust}</span>` : ''}
    </li>`;
  }).join('');
}

// --- Pagina della via: le due stazioni più vicine -----------------------------------------------
function renderNear(el, data) {
  const here = centerOf(el);
  const list = data.list
    .filter(s => s.r72 !== null)
    .map(s => ({ ...s, km: distanceKm(here, s) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, 2);
  if (!list.length) return false;
  const sum = liveSummary(list);
  el.querySelector('[data-st-headline]').textContent = sum ? `${sum.headline}.` : '';
  el.querySelector('[data-st-stamp]').textContent = stampText(data);
  el.querySelector('[data-st-rows]').innerHTML = list.map(s => `<li class="st-near-row" data-st-row="${esc(s.name)}">
      <span>${esc(s.name)} <span class="st-km">· ${kmText(s.km)}</span></span>
      <strong>${mmText(s.r72)}</strong>
    </li>`).join('');
  return true;
}

/** Riquadri della Home e della pagina della via */
export async function initStationsLive() {
  const boxes = [...document.querySelectorAll('[data-stations-rain], [data-stations-near]')];
  if (!boxes.length) return;
  const net = boxes[0].dataset.network;
  const center = { lat: Number(boxes[0].dataset.clat), lng: Number(boxes[0].dataset.clng) };
  const data = await getLiveStations(net, center);
  for (const el of boxes) {
    if (!data) { el.hidden = true; continue; }
    if (el.matches('[data-stations-rain]')) {
      // In Home si apre sulle ultime 24 ore: è quella che conta per oggi
      let period = 'r24';
      renderHome(el, data, period);
      el.querySelectorAll('[data-st-period]').forEach(b => b.addEventListener('click', () => {
        period = b.dataset.stPeriod;
        renderHome(el, data, period);
      }));
      el.hidden = false;
    } else {
      el.hidden = !renderNear(el, data);
    }
  }
}

// --- Pagina /stazioni/: mappa e misure della stazione scelta ------------------------------------
export async function initStationsPage() {
  const root = document.querySelector('[data-stations-page]');
  if (!root) return;
  const center = centerOf(root);
  const status = document.querySelector('[data-st-status]') || {};
  const data = await getLiveStations(root.dataset.network, center);
  if (!data) {
    status.textContent = 'Misure non disponibili in questo momento: serve la rete la prima volta.';
    return;
  }
  status.textContent = stampText(data);
  const [{ default: L }, { LAYERS }] = await Promise.all([import('leaflet'), import('./tiles.js'), import('leaflet/dist/leaflet.css')]);
  const mapEl = root.querySelector('[data-st-map]');
  const map = L.map(mapEl, { scrollWheelZoom: false, zoomSnap: 0.25 });
  L.tileLayer(LAYERS.topo.url, LAYERS.topo.options).addTo(map);
  L.marker([center.lat, center.lng], {
    keyboard: false,
    icon: L.divIcon({ className: '', html: '<div class="st-crag"><span></span>Falesie</div>', iconSize: [60, 40], iconAnchor: [30, 10] }),
  }).addTo(map);

  let period = 'r72';
  let sel = 0;
  let radarOn = false;
  const list = data.list;
  const markers = [];
  const value = s => (period === 't' ? (s.t === null ? '–' : `${String(s.t).replace('.', ',')} °C`) : mmText(s[period]));
  const drop = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2.5c3.4 4.4 6.5 8.2 6.5 11.9a6.5 6.5 0 0 1-13 0c0-3.7 3.1-7.5 6.5-11.9z"/></svg>';
  const thermo = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 13.5V5a2 2 0 0 1 4 0v8.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/></svg>';
  const draw = () => {
    markers.forEach(m => m.remove());
    markers.length = 0;
    list.forEach((s, i) => {
      const html = `<button type="button" class="st-pin${i === sel ? ' st-pin-on' : ''}${radarOn && i !== sel ? ' st-pin-dot' : ''}" aria-label="${esc(s.name)}: ${esc(value(s))}" aria-pressed="${i === sel}">${period === 't' ? thermo : drop}${esc(value(s))}</button>`;
      const m = L.marker([s.lat, s.lng], { icon: L.divIcon({ className: '', html, iconSize: [84, 34], iconAnchor: [42, 17] }), keyboard: false })
        .on('click', () => { sel = i; draw(); panel(); })
        .addTo(map);
      markers.push(m);
    });
    root.querySelectorAll('[data-st-period]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.stPeriod === period)));
  };
  const panel = () => {
    const s = list[sel];
    const p = root.querySelector('[data-st-panel]');
    p.querySelector('[data-st-name]').textContent = s.name;
    p.querySelector('[data-st-dist]').textContent = `${kmText(s.km)} dalle falesie`;
    p.querySelector('[data-st-r24]').textContent = mmText(s.r24);
    p.querySelector('[data-st-r72]').textContent = mmText(s.r72);
    p.querySelector('[data-st-t]').textContent = s.t === null ? '–' : `${String(s.t).replace('.', ',')} °C`;
    p.querySelector('[data-st-u]').textContent = s.u === null ? 'non misurata' : `${s.u}%`;
    p.querySelector('[data-st-last]').textContent = s.r72 === null ? 'questa stazione non misura la pioggia'
      : s.lastRain ? whenText(s.lastRain) : 'nessuna negli ultimi 3 giorni';
    p.querySelector('[data-st-at]').textContent = s.at ? `misurato alle ${clockText(s.at)}` : '';
    p.hidden = false;
  };
  root.querySelectorAll('[data-st-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.stPeriod; draw(); }));
  map.fitBounds(L.latLngBounds([...list.map(s => [s.lat, s.lng]), [center.lat, center.lng]]).pad(0.08), { paddingTopLeft: [50, 56], paddingBottomRight: [30, 20] });
  draw();
  panel();
  root.querySelector('[data-st-credit]').innerHTML = CREDIT;
  // Radar della pioggia: con il radar acceso le stazioni diventano pallini, per non coprirlo
  const { initRadar } = await import('./radar.js');
  initRadar({
    map, L, center,
    wrap: root.querySelector('.st-map-wrap'),
    group: root.querySelector('.st-switch'),
    onToggle: v => { radarOn = v; draw(); },
  });
}
