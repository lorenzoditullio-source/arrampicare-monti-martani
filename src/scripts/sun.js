// Sole sulla parete nella scheda: barra dall'alba al tramonto con le ore al sole
// (oggi, 21 giugno, 21 dicembre) e il dato «Sole oggi» in cima alla scheda.
// Il calcolo è in src/lib/sun.js e si fa sul telefono, con la data di oggi.
import { sunOnWall, sunText, sunDays, clock } from '../lib/sun.js';
import { parseProfile } from '../lib/horizon.js';

// Giorni d'esempio: il più lungo e il più corto dell'anno
const DAY_LABEL = { oggi: 'Oggi', estate: 'In estate (21 giugno)', inverno: 'In inverno (21 dicembre)' };
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };

/** Contenuto della barra .sun-bar: le ore al sole e, se now è un minuto del giorno fra
 *  alba e tramonto, la riga di adesso (usata anche da «Dove vado oggi?» nella Home) */
// Ogni quante ore scrivere l'ora sotto la barra: 3 nei giorni lunghi, 2 in quelli corti
const scaleStep = info => (info.sunset - info.sunrise >= 11 * 60 ? 3 : 2);

export function sunBarHtml(info, now = null) {
  if (!info || info.sunrise === null) return '';
  const span = Math.max(1, info.sunset - info.sunrise);
  const pct = m => `${(((Math.min(Math.max(m, info.sunrise), info.sunset)) - info.sunrise) / span * 100).toFixed(2)}%`;
  const parts = info.intervals.map(([s, e]) => `<span class="sun-seg" style="left:${pct(s)};width:calc(${pct(e)} - ${pct(s)})"></span>`);
  // una riga sottile a ogni ora intera, per leggere l'ora sulla barra
  const step = scaleStep(info);
  for (let h = Math.ceil(info.sunrise / 60); h * 60 < info.sunset; h++) parts.push(`<span class="sun-hour${h % step ? '' : ' sun-hour-3'}" style="left:${pct(h * 60)}"></span>`);
  if (Number.isFinite(now) && now > info.sunrise && now < info.sunset) parts.push(`<span class="sun-now" style="left:${pct(now)}" title="Adesso"></span>`);
  return parts.join('');
}

/** Scala delle ore sotto le barre: 9:00, 12:00, 15:00… (ogni 3 ore; ogni 2 se il giorno è
 *  corto), poi alba e tramonto agli estremi */
export function sunScaleHtml(info) {
  if (!info || info.sunrise === null) return '';
  const span = Math.max(1, info.sunset - info.sunrise);
  const step = scaleStep(info);
  const marks = [];
  for (let h = Math.ceil(info.sunrise / 60); h * 60 < info.sunset; h++) {
    if (h % step) continue;
    const x = ((h * 60 - info.sunrise) / span) * 100;
    if (x < 6 || x > 94) continue; // troppo vicino all'alba o al tramonto: si sovrapporrebbe
    marks.push(`<span class="sun-mark" style="left:${x.toFixed(2)}%">${h}:00</span>`);
  }
  return `<div class="sun-marks" aria-hidden="true">${marks.join('')}</div>
    <div class="flex justify-between"><span>alba ${clock(info.sunrise)}</span><span>tramonto ${clock(info.sunset)}</span></div>`;
}

const sameSun = (a, b) => JSON.stringify(a.intervals) === JSON.stringify(b.intervals);

/** Frase sotto i pulsanti del giorno. Con due orizzonti diversi (via lunga fra le montagne)
 *  dice le ore all'attacco e in uscita. */
export function sunPhrase(info, top = null) {
  const one = i => { const p = sunText(i); return p.startsWith('in ombra') ? p : `al sole ${p}`; };
  if (!top || sameSun(info, top)) return one(info);
  return `all'attacco ${one(info)}; in uscita ${one(top)}`;
}

// info: sole all'attacco (o l'unico); top: sole in uscita, se la scheda ha i due orizzonti
function drawBar(box, info, top, isToday) {
  const bar = box.querySelector('[data-sun-bar]');
  const ticks = box.querySelector('[data-sun-ticks]');
  const text = box.querySelector('[data-sun-text]');
  if (!bar || info.sunrise === null) return;
  const now = isToday ? nowMinutes() : null;
  const two = !!top && !sameSun(info, top);
  const label = (el, i, where) => el.setAttribute('aria-label', `${where}Dall'alba alle ${clock(i.sunrise)} al tramonto alle ${clock(i.sunset)}: ${sunText(i)}`);
  bar.innerHTML = sunBarHtml(info, now);
  label(bar, info, two ? 'Attacco. ' : '');
  const topRow = box.querySelector('[data-sun-top-row]'), topBar = box.querySelector('[data-sun-bar-top]');
  if (topRow && topBar) {
    topRow.hidden = !two;
    if (two) { topBar.innerHTML = sunBarHtml(top, now); label(topBar, top, 'Uscita. '); }
  }
  const baseLabel = box.querySelector('[data-sun-base-label]');
  if (baseLabel) baseLabel.hidden = !two;
  box.classList.toggle('sun-two', two);
  if (ticks) ticks.innerHTML = sunScaleHtml(info);
  if (text) text.textContent = `${DAY_LABEL[box.dataset.sunDay] || 'Oggi'}: ${sunPhrase(info, top)}`;
}

export function initSun() {
  const days = sunDays();
  for (const box of document.querySelectorAll('[data-sun]')) {
    const lat = Number(box.dataset.lat), lng = Number(box.dataset.lng), azimuth = Number(box.dataset.az);
    if (![lat, lng, azimuth].every(Number.isFinite)) continue;
    // montagne intorno: orizzonte all'attacco e, nelle vie lunghe, in uscita
    const hz = parseProfile(box.dataset.hz), hzTop = hz && parseProfile(box.dataset.hzTop);
    const cache = {};
    const infoFor = k => (cache[k] ??= sunOnWall({ lat, lng, azimuth, day: days[k], horizon: hz }));
    const topFor = k => (hzTop ? (cache[`${k}-top`] ??= sunOnWall({ lat, lng, azimuth, day: days[k], horizon: hzTop })) : null);
    const show = k => {
      box.dataset.sunDay = k;
      box.querySelectorAll('[data-sun-day-btn]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sunDayBtn === k)));
      drawBar(box, infoFor(k), topFor(k), k === 'oggi');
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
