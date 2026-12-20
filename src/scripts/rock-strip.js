// Striscia colorata delle condizioni della roccia ora per ora (Home e pagina della via):
// un quadratino per ogni ora di luce, colorato come dice hourKind (src/lib/rock-conditions.js),
// con le 3 ore migliori riquadrate e le ore già passate più chiare.
import { hourKind, HOUR_KINDS, GRIP_CREDIT, GRIP_URL } from '../lib/rock-conditions.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Le ore raggruppate in tratti dello stesso tipo: «dalle 8 alle 10 bagnata, dalle 10 alle 11 umida» */
export function stripSummary(hours) {
  const runs = [];
  for (const h of hours) {
    const k = hourKind(h);
    const last = runs[runs.length - 1];
    if (last && last.k === k && last.to === h.hour) last.to = h.hour + 1;
    else runs.push({ k, from: h.hour, to: h.hour + 1 });
  }
  return runs.map(r => `dalle ${r.from} alle ${r.to} ${HOUR_KINDS[r.k]}`).join(', ');
}

/** HTML della striscia: hours (ore di luce del giorno), window { from, to } (le ore migliori),
 *  nowHour (oggi: le ore prima sono passate) */
export function stripHtml(hours, { window = null, nowHour = null } = {}) {
  if (!hours?.length) return '';
  const n = hours.length;
  const cells = hours.map(h => {
    const k = hourKind(h);
    const win = window && h.hour >= window.from && h.hour < window.to;
    const past = Number.isFinite(nowHour) && h.hour < nowHour;
    return `<i class="rock-h ${k}${win ? ' win' : ''}${past ? ' past' : ''}" title="${h.hour}–${h.hour + 1}: ${HOUR_KINDS[k]}"></i>`;
  }).join('');
  const ticks = hours.map(h => `<span>${h.hour % 2 === 0 ? h.hour : ''}</span>`).join('');
  return `<span class="rock-strip" style="--n:${n}" role="img" aria-label="${esc(`Condizioni ora per ora: ${stripSummary(hours)}`)}" data-rock-strip>${cells}</span><span class="rock-ticks" style="--n:${n}" aria-hidden="true">${ticks}</span>`;
}

/** Legenda dei colori (solo quelli presenti, se si passano le ore) */
export function legendHtml(hours = null) {
  const used = hours ? new Set(hours.map(hourKind)) : null;
  return `<span class="rock-legend" aria-hidden="true">${Object.entries(HOUR_KINDS).filter(([k]) => !used || used.has(k)).map(([k, label]) => `<span><i class="rock-h ${k}"></i>${label}</span>`).join('')}</span>`;
}

/** La citazione concordata con l'autore del metodo */
export const creditHtml = `${GRIP_CREDIT.replace('Grip Conditions', `<a href="${GRIP_URL}" target="_blank" rel="noopener" class="underline underline-offset-2">Grip Conditions</a>`)}.`;

const factorText = v => `×${String(Math.round(v * 100) / 100).replace('.', ',')}`;
/** Da dove vengono i dati del calcolo: le misure delle stazioni per le ore passate (con il
 *  credito di MeteoHub), il vento corretto e la correzione automatica della pioggia prevista.
 *  '' se non ci sono. */
export function measuredHtml(weather) {
  const m = weather?.measured;
  const parts = [];
  if (m?.stations) {
    parts.push(`<span data-rock-measured>Ore passate con le misure di ${m.stations === 1 ? 'una stazione vicina' : `${m.stations} stazioni vicine`} (dati: <a href="https://meteohub.agenziaitaliameteo.it" target="_blank" rel="noopener noreferrer" class="underline underline-offset-2">MeteoHub – Agenzia ItaliaMeteo</a>, CC BY).</span>`);
  }
  if (m?.wind) parts.push(`<span data-rock-wind>Vento delle ore passate corretto con ${m.wind === 1 ? 'la stazione che lo misura' : `le ${m.wind} stazioni che lo misurano`}.</span>`);
  if (weather?.rainAuto && Number.isFinite(weather.rainFactor)) parts.push(`<span data-rock-factor>Pioggia prevista corretta ${factorText(weather.rainFactor)} in base alle stazioni.</span>`);
  return parts.length ? ` ${parts.join(' ')}` : '';
}
