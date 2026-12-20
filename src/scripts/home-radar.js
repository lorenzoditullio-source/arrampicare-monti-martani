// Home: il radar della pioggia della Protezione Civile sulla mappa in alto si accende con il
// pulsante «Radar» (in alto a destra, sotto il meteo): mappa sotto in grigio, radar sopra e, sotto
// la mappa, una barra con ▶ (le 2 ore prima), ora dell'immagine, colori della pioggia,
// «Ultime 24 ore» (la mappa delle stazioni con il radar acceso) e ✕ per spegnerlo.
// Quando piove sulle pareti compare la scritta «Piove su N pareti su M»: toccandola si accende
// il radar. Chi lo sa: il servizio della guida (worker/segnalazioni, /radar) legge il radar
// sopra le pareti; senza servizio la scritta non c'è, ma il pulsante funziona lo stesso.
// Senza rete non compare niente. Dati: Radar-DPC (src/lib/radar.js).
import {
  radarUrl, latestFrame, dayFrames, playFrames, frameLabel, radarServiceUrl, radarRainCount,
  rainPillText, RADAR_CREDIT, RADAR_LINK,
} from '../lib/radar.js';
import { radarBoost } from './radar-boost.js';

const CHECK_EVERY = 5 * 60 * 1000;
const DROP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/></svg>';

export function initHomeRadar({ map, L, box, root, points }) {
  if (!box || navigator.onLine === false) return;
  const service = box.dataset.radarService || '';
  const more = box.dataset.radarMore || '';
  const crags = points.filter(p => p.kind === 'settore');
  const url = radarServiceUrl(service, crags);
  radarBoost();

  const attribution = `<a href="${RADAR_LINK}" target="_blank" rel="noopener">Radar-DPC</a> (CC BY-SA)`;
  const layerOf = t => L.tileLayer(radarUrl('sri', t), { opacity: 1, zIndex: 5, maxZoom: 18, attribution, className: 'rb-layer' });

  let on = false, frame = 0, main = null, play = null, lastCheck = 0;
  const ICON = '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 12L19 5"/><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/></svg>';

  // Pulsante «Radar» nella colonna dei bottoni in alto a destra
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'home-pill home-radar-btn';
  btn.dataset.homeRadarToggle = '';
  btn.setAttribute('aria-pressed', 'false');
  btn.title = 'Radar della pioggia (Protezione Civile)';
  btn.innerHTML = `${ICON}<span>Radar</span>`;
  (box.querySelector('[data-home-chips]') || box).appendChild(btn);

  // «Piove su N pareti su M»: avviso; toccandolo si accende il radar
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'home-pill home-radar-pill';
  pill.dataset.homeRadarPill = '';
  pill.hidden = true;
  box.appendChild(pill);

  const bar = document.createElement('div');
  bar.className = 'home-radar-bar';
  bar.dataset.homeRadarBar = '';
  bar.hidden = true;
  // Sul telefono sta sotto la mappa; sul computer in cima al pannello di destra
  (root.querySelector('.home-side') || box.parentElement).prepend(bar);

  const showMain = () => {
    const old = main;
    main = layerOf(frame).addTo(map);
    if (old) { const drop = () => old.remove(); main.once('load', drop); setTimeout(drop, 4000); }
  };
  const label = t => { const l = bar.querySelector('[data-home-radar-label]'); if (l) l.textContent = frameLabel(t); };
  const playBtn = () => bar.querySelector('[data-home-radar-play]');

  function stop() {
    if (!play) return;
    clearInterval(play.timer);
    play.layers.forEach(l => l.remove());
    play = null;
    if (main) main.setOpacity(1);
    label(frame);
    const b = playBtn();
    if (b) { b.textContent = '▶'; b.setAttribute('aria-label', 'Fai scorrere le 2 ore prima'); }
  }
  function start() {
    const list = playFrames(frame, [...dayFrames(0).frames.filter(t => t < frame), frame]);
    if (list.length < 2) return;
    const layers = list.map(t => layerOf(t).setOpacity(0).addTo(map));
    if (main) main.setOpacity(0);
    let i = 0;
    const step = () => {
      layers.forEach((l, j) => l.setOpacity(j === i ? 1 : 0));
      label(list[i]);
      i = (i + 1) % layers.length;
    };
    play = { layers, timer: setInterval(step, 700) };
    step();
    const b = playBtn();
    b.textContent = '❚❚';
    b.setAttribute('aria-label', 'Ferma');
  }

  function drawBar() {
    bar.innerHTML = `
      <button type="button" class="home-radar-play" data-home-radar-play aria-label="Fai scorrere le 2 ore prima">▶</button>
      <p class="home-radar-label" data-home-radar-label aria-live="polite"></p>
      <div class="home-radar-leg"><span class="rb-grad" aria-hidden="true"></span><span aria-hidden="true">debole</span><span aria-hidden="true">forte</span>
        ${more ? `<a class="home-radar-more" href="${more}#radar">Ultime 24 ore →</a>` : ''}</div>
      <button type="button" class="home-radar-close" data-home-radar-close aria-label="Spegni il radar">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>
      </button>
      <p class="home-radar-credit">${RADAR_CREDIT}</p>`;
    label(frame);
  }

  function drawPill(count) {
    if (count && count.wet > 0) {
      pill.innerHTML = `${DROP}<span>${rainPillText(count.wet, count.total)}</span>`;
      pill.setAttribute('aria-label', `${rainPillText(count.wet, count.total)}: tocca per vedere il radar`);
      pill.hidden = false;
      box.classList.add('radar-pill-on');
    } else {
      pill.hidden = true;
      box.classList.remove('radar-pill-on');
    }
  }

  function radarOn() {
    if (on) return;
    on = true;
    if (!frame || frame < latestFrame() - 15 * 60 * 1000) frame = latestFrame();
    btn.setAttribute('aria-pressed', 'true');
    box.classList.add('rb-on');
    drawBar();
    bar.hidden = false;
    showMain();
    setTimeout(() => map.invalidateSize(), 0);
  }
  function radarOff() {
    if (!on) return;
    on = false;
    stop();
    main?.remove();
    main = null;
    btn.setAttribute('aria-pressed', 'false');
    box.classList.remove('rb-on');
    bar.hidden = true;
    setTimeout(() => map.invalidateSize(), 0);
  }

  btn.addEventListener('click', () => (on ? radarOff() : radarOn()));
  pill.addEventListener('click', radarOn);
  bar.addEventListener('click', e => {
    if (e.target.closest('[data-home-radar-play]')) (play ? stop() : start());
    else if (e.target.closest('[data-home-radar-close]')) { radarOff(); btn.focus({ preventScroll: true }); }
  });

  async function check() {
    lastCheck = Date.now();
    if (!url || navigator.onLine === false) return;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return;
      const count = radarRainCount(await res.json());
      if (!count) return;
      drawPill(count);
      // Immagine più nuova: se il radar è acceso si aggiorna
      if (count.t > frame) {
        frame = count.t;
        if (on) { stop(); showMain(); label(frame); }
      }
    } catch { /* il servizio non risponde: niente scritta, il pulsante funziona lo stesso */ }
  }

  check();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastCheck > CHECK_EVERY) check();
  });
}
