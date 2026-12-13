// Sole sulla parete nella scheda: barra dall'alba al tramonto con le ore al sole
// (oggi, 21 giugno, 21 dicembre) e il dato «Sole oggi» in cima alla scheda.
// Il calcolo è in src/lib/sun.js e si fa sul telefono, con la data di oggi.
import { sunOnWall, sunText, sunDays, clock } from '../lib/sun.js';

const DAY_LABEL = { oggi: 'Oggi', estate: 'Il 21 giugno', inverno: 'Il 21 dicembre' };
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

/** Contenuto della barra .sun-bar: le ore al sole e, se now è un minuto del giorno fra
 *  alba e tramonto, la riga di adesso (usata anche da «Dove vado oggi?» nella Home) */
export function sunBarHtml(info, now = null) {
  if (!info || info.sunrise === null) return '';
  const span = Math.max(1, info.sunset - info.sunrise);
  const pct = m => `${(((Math.min(Math.max(m, info.sunrise), info.sunset)) - info.sunrise) / span * 100).toFixed(2)}%`;
  const parts = info.intervals.map(([s, e]) => `<span class="sun-seg" style="left:${pct(s)};width:calc(${pct(e)} - ${pct(s)})"></span>`);
  if (Number.isFinite(now) && now > info.sunrise && now < info.sunset) parts.push(`<span class="sun-now" style="left:${pct(now)}" title="Adesso"></span>`);
  return parts.join('');
}

function drawBar(box, info, isToday) {
  const bar = box.querySelector('[data-sun-bar]');
  const ticks = box.querySelector('[data-sun-ticks]');
  const text = box.querySelector('[data-sun-text]');
  if (!bar || info.sunrise === null) return;
  bar.innerHTML = sunBarHtml(info, isToday ? nowMinutes() : null);
  const phrase = sunText(info);
  bar.setAttribute('aria-label', `Dall'alba alle ${clock(info.sunrise)} al tramonto alle ${clock(info.sunset)}: ${phrase}`);
  if (ticks) ticks.innerHTML = `<span>alba ${clock(info.sunrise)}</span><span>tramonto ${clock(info.sunset)}</span>`;
  if (text) text.textContent = `${DAY_LABEL[box.dataset.sunDay] || 'Oggi'}: ${phrase.startsWith('in ombra') ? phrase : `al sole ${phrase}`}`;
}

export function initSun() {
  const days = sunDays();
  for (const box of document.querySelectorAll('[data-sun]')) {
    const lat = Number(box.dataset.lat), lng = Number(box.dataset.lng), azimuth = Number(box.dataset.az);
    if (![lat, lng, azimuth].every(Number.isFinite)) continue;
    const cache = {};
    const infoFor = k => (cache[k] ??= sunOnWall({ lat, lng, azimuth, day: days[k] }));
    const show = k => {
      box.dataset.sunDay = k;
      box.querySelectorAll('[data-sun-day-btn]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sunDayBtn === k)));
      drawBar(box, infoFor(k), k === 'oggi');
    };
    box.querySelectorAll('[data-sun-day-btn]').forEach(b => b.addEventListener('click', () => show(b.dataset.sunDayBtn)));
    show('oggi');
    box.hidden = false;
    // «Sole oggi» nei dati in cima alla scheda
    const phrase = sunText(infoFor('oggi'));
    document.querySelectorAll('[data-sun-fact]').forEach(f => {
      const v = f.querySelector('[data-sun-fact-value]');
      if (v) v.textContent = phrase.charAt(0).toUpperCase() + phrase.slice(1);
      f.hidden = false;
    });
  }
}
