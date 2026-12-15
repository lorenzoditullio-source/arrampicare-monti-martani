// Condizioni della roccia nella pagina della via (riquadro «Sole e meteo»): oggi e i due
// giorni dopo, ora per ora, con il metodo di Grip Conditions (src/lib/rock-conditions.js).
// Il meteo orario è quello del centro della guida, lo stesso di «Dove vado oggi?» (una sola
// richiesta, che resta sul telefono), portato alla quota della parete.
import { getRockWeather } from './rock-weather.js';
import { stripHtml, legendHtml, creditHtml, measuredHtml } from './rock-strip.js';
import { placeSimulation, rockDay, seepText } from '../lib/where-today.js';
import { seepWarning } from '../lib/rock-conditions.js';
import { localDay } from '../lib/alerts.js';
import { addDays } from '../lib/ascents.js';
import { WEATHER_SOURCE } from '../lib/weather.js';

const DAYS = 3;
const num = v => (v === '' || v === undefined ? NaN : Number(v));
const time = ms => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const dayName = (date, today, i) => (i === 0 ? 'Oggi' : i === 1 ? 'Domani'
  : new Date(`${date}T12:00:00`).toLocaleDateString('it-IT', { weekday: 'long' }).replace(/^./, c => c.toUpperCase()));
const WORD = { perfect: 'Perfetta', ok: 'Accettabile' };

/** Le righe dei giorni: { date, label, rd (vedi rockDay) o null, strip } */
export function rockDays(sim, today, nowHour, days = DAYS) {
  const out = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(today, i);
    const strip = sim.filter(h => h.date === date && h.daylight);
    if (!strip.length) continue;
    const rd = rockDay(sim, date, i === 0 ? nowHour : null);
    out.push({ date, label: dayName(date, today, i), i, rd, strip });
  }
  return out;
}

/** «Meglio domani, dalle 10 alle 15.» oppure «Nei prossimi giorni la roccia non è in condizione.» */
export function bestText(days) {
  const good = days.filter(d => d.rd?.window && d.rd.verdict !== 'no');
  if (!good.length) return `Nei prossimi ${days.length === 1 ? 'giorno' : `${days.length} giorni`} nessuna finestra buona per la roccia.`;
  const best = good.reduce((a, d) => (d.rd.score > a.rd.score ? d : a), good[0]);
  const w = best.rd.window;
  const what = best.rd.verdict === 'perfect' ? 'Meglio' : 'Accettabile';
  return `${what} ${best.label.toLowerCase()}, dalle ${w.from} alle ${w.to}.`;
}

function dayLine(d) {
  const rd = d.rd;
  const tail = !rd ? 'Giornata finita'
    : rd.window && rd.verdict !== 'no' ? `${WORD[rd.verdict]} dalle ${rd.window.from} alle ${rd.window.to}`
      : 'No: nessuna finestra buona';
  return `<div class="rock-day" data-rock-day="${d.date}"><span>${d.label}</span><span class="flex flex-col gap-0.5">${stripHtml(d.strip, { window: rd?.verdict !== 'no' ? rd?.window : null, nowHour: d.i === 0 ? new Date().getHours() : null })}<span class="text-[11px] font-semibold text-stone-600">${tail}</span></span></div>`;
}

export function initRockConditions() {
  document.querySelectorAll('[data-rock-cond]').forEach(box => {
    const d = box.dataset;
    const place = { lat: num(d.lat), lng: num(d.lng), az: Number.isFinite(num(d.az)) ? num(d.az) : null, altitude: Number.isFinite(num(d.alt)) ? num(d.alt) : null, rock: d.rock || 'calcare' };
    const clat = num(d.clat), clng = num(d.clng);
    if (![place.lat, place.lng, clat, clng].every(Number.isFinite)) return;
    getRockWeather(clat, clng, num(d.rain) || 1).then(res => {
      if (!res) return;
      const sim = placeSimulation(place, res.weather);
      const today = localDay();
      const days = sim ? rockDays(sim, today, new Date().getHours()) : [];
      if (!days.length) return;
      box.querySelector('[data-rock-best]').textContent = bestText(days);
      box.querySelector('[data-rock-days]').innerHTML = days.map(dayLine).join('');
      box.querySelector('[data-rock-legend]').innerHTML = legendHtml(days.flatMap(x => x.strip));
      const seep = seepWarning(res.weather.hours, today, place.rock);
      const seepEl = box.querySelector('[data-rock-seep]');
      seepEl.hidden = !seep;
      if (seep) seepEl.innerHTML = `<span><strong>${seepText(seep)}</strong> Sul calcare colate e buchi possono gocciolare per giorni anche con la parete asciutta: il calcolo non li vede.</span>`;
      box.querySelector('[data-rock-stamp]').textContent = res.stale ? `senza rete: meteo delle ${time(res.at)}` : `meteo delle ${time(res.at)}`;
      box.querySelector('[data-rock-credit]').innerHTML = `${creditHtml} Meteo ${WEATHER_SOURCE}.${measuredHtml(res.weather)} È una stima: non vede alberi, muschio e camini.`;
      box.hidden = false;
      box.dataset.rockState = res.stale ? 'stale' : 'ok';
    }, () => {});
  });
}
