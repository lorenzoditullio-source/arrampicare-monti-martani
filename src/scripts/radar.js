// Livello radar della pioggia sulla mappa delle stazioni (pagina /stazioni/).
// Tasto «Radar» accanto a 24 ore / 3 giorni / Temp.; sotto la mappa una barra con due linguette:
// «Radar» (un'immagine ogni 10 minuti, cursore sulle 24 ore, ▶, giorni indietro fino a ~10)
// e «Pioggia caduta» (totale di 1, 3, 6, 12 o 24 ore). Dati: Radar-DPC (src/lib/radar.js).
import {
  radarUrl, dayFrames, playFrames, frameLabel, dayChip, rangeEnds, sumLabel,
  RADAR_DAYS, RAIN_SUMS, RADAR_CREDIT, RADAR_LINK,
} from '../lib/radar.js';
import { radarBoost } from './radar-boost.js';

// Le immagini della Protezione Civile sono già trasparenti: si mostrano piene
const OPACITY = 1;
const ICON = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 12L19 5"/><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/></svg>';
const LEGEND = {
  sri: ['debole', 'moderata', 'forte', 'molto forte'],
  sum: ['poca', '20 mm', '40', '60', '100 mm'],
};

/** Aggiunge il radar alla mappa. onToggle(acceso) serve a rimpicciolire le etichette delle stazioni. */
export function initRadar({ map, L, wrap, group, center, onToggle = () => {} }) {
  if (!group || navigator.onLine === false) return;
  radarBoost();
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.radarToggle = '';
  btn.setAttribute('aria-pressed', 'false');
  btn.title = 'Radar della pioggia (Protezione Civile)';
  btn.innerHTML = `${ICON}Radar`;
  group.appendChild(btn);

  const bar = document.createElement('div');
  bar.className = 'rb';
  bar.dataset.radarBar = '';
  bar.hidden = true;
  wrap.after(bar);

  const attribution = `<a href="${RADAR_LINK}" target="_blank" rel="noopener">Radar-DPC</a> (CC BY-SA)`;
  const layerOf = url => L.tileLayer(url, { opacity: 0, zIndex: 5, maxZoom: 18, attribution, className: 'rb-layer' });

  let on = false, mode = 'sri', day = 0, sum = 24, idx = 0, frames = [], main = null, prevView = null;
  let play = null; // { layers, i, timer }
  let urlTimer = 0;

  const currentUrl = () => (mode === 'sri' ? radarUrl('sri', frames[idx]) : radarUrl(sum));
  // Nuova immagine: un livello nuovo sopra il vecchio, che si toglie quando il nuovo è pronto.
  // (setUrl di Leaflet 1.9 con lo zoom a quarti chiede tessere sbagliate: redraw non arrotonda)
  const showMain = () => {
    const old = main;
    main = layerOf(currentUrl()).addTo(map);
    main.setOpacity(OPACITY);
    if (old) {
      const drop = () => old.remove();
      main.once('load', drop);
      setTimeout(drop, 4000);
    }
  };
  const stop = () => {
    if (!play) return;
    clearInterval(play.timer);
    play.layers.forEach(l => l.remove());
    play = null;
    showMain();
    draw();
  };
  const start = () => {
    const end = frames[idx];
    const list = playFrames(end, frames);
    if (list.length < 2) return;
    const layers = list.map(t => layerOf(radarUrl('sri', t)).addTo(map));
    if (main) main.setOpacity(0);
    let i = 0;
    const first = frames.indexOf(list[0]);
    const step = () => {
      layers.forEach((l, j) => l.setOpacity(j === i ? OPACITY : 0));
      idx = first + i;
      label();
      i = (i + 1) % layers.length;
    };
    play = { layers, timer: setInterval(step, 700) };
    step();
    draw();
  };

  const label = () => {
    const l = bar.querySelector('[data-radar-label]');
    const r = bar.querySelector('[data-radar-range]');
    if (l) l.textContent = frameLabel(frames[idx]);
    if (r) r.value = String(idx);
  };

  const chip = (attr, val, text, onNow) =>
    `<button type="button" class="rb-chip" ${attr}="${val}" aria-pressed="${onNow}">${text}</button>`;
  const legend = kind => `<div class="rb-legend rb-legend-${kind}" aria-hidden="true"><span class="rb-grad"></span><span class="rb-legend-txt">${LEGEND[kind].map(t => `<span>${t}</span>`).join('')}</span></div>`;

  function draw() {
    const [a, b] = rangeEnds(day);
    const tabs = `<div class="rb-tabs" role="group" aria-label="Cosa mostrare">
      ${chip('data-radar-mode', 'sri', 'Radar', mode === 'sri')}${chip('data-radar-mode', 'sum', 'Pioggia caduta', mode === 'sum')}</div>`;
    const body = mode === 'sri'
      ? `<div class="rb-row">
          <button type="button" class="rb-play" data-radar-play aria-label="${play ? 'Ferma' : 'Fai scorrere le 2 ore prima'}">${play ? '❚❚' : '▶'}</button>
          <div class="rb-slide">
            <p class="rb-label" data-radar-label aria-live="polite"></p>
            <input type="range" data-radar-range min="0" max="${frames.length - 1}" step="1" value="${idx}" aria-label="Ora del radar">
            <div class="rb-ends"><span>${a}</span><span>${b}</span></div>
          </div>
        </div>
        <div class="rb-days" role="group" aria-label="Giorno">${Array.from({ length: RADAR_DAYS + 1 }, (_, k) => chip('data-radar-day', k, dayChip(k), k === day)).join('')}</div>
        ${legend('sri')}`
      : `<p class="rb-label">${sumLabel(sum)}</p>
        <div class="rb-sums" role="group" aria-label="Ore">${RAIN_SUMS.map(h => chip('data-radar-sum', h, `${h} h`, h === sum)).join('')}</div>
        ${legend('sum')}`;
    bar.innerHTML = `${tabs}${body}<p class="rb-credit">${RADAR_CREDIT}. Dettaglio di circa 1 km; i millimetri delle stazioni restano il riferimento.</p>`;
    label();
  }

  const setDay = k => {
    stop();
    day = k;
    frames = dayFrames(day).frames;
    idx = frames.length - 1;
    showMain();
    draw();
  };

  bar.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.radarMode) { stop(); mode = t.dataset.radarMode; showMain(); draw(); }
    else if (t.dataset.radarDay !== undefined) setDay(Number(t.dataset.radarDay));
    else if (t.dataset.radarSum) { sum = Number(t.dataset.radarSum); showMain(); draw(); }
    else if (t.hasAttribute('data-radar-play')) (play ? stop() : start());
  });
  bar.addEventListener('input', e => {
    if (!e.target.matches('[data-radar-range]')) return;
    if (play) stop();
    idx = Number(e.target.value);
    label();
    clearTimeout(urlTimer);
    urlTimer = setTimeout(showMain, 200);
  });

  btn.addEventListener('click', () => {
    on = !on;
    btn.setAttribute('aria-pressed', String(on));
    bar.hidden = !on;
    // Mappa sotto in grigio chiaro, perché i colori della pioggia si leggano
    wrap.classList.toggle('rb-on', on);
    if (on) {
      prevView = { c: map.getCenter(), z: map.getZoom() };
      // Un po' più largo: si vede la pioggia che arriva
      map.setView([center.lat, center.lng], Math.min(prevView.z, 8.75), { animate: false });
      setDay(day);
    } else {
      stop();
      if (main) { main.remove(); main = null; }
      if (prevView) map.setView(prevView.c, prevView.z, { animate: false });
    }
    onToggle(on);
  });
  // Dalla Home («Ultime 24 ore →»): la pagina si apre con il radar già acceso
  if (location.hash === '#radar') btn.click();
}
