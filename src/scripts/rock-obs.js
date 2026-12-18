// «Com'era la roccia?» (src/components/RockObsForm.astro e RockAsk.astro): chi è stato in
// falesia sceglie com'era la roccia, il giorno e l'ora. Il telefono calcola le condizioni per
// quell'ora (lo stesso meteo orario di «Dove vado oggi?», che copre le ultime 3 settimane) e
// manda tutto al servizio delle segnalazioni, che lo aggiunge all'archivio del confronto
// (src/lib/rock-observations.js). Il testo serve anche al servizio di prima, che ne fa una
// segnalazione «Condizioni». Senza rete parte dopo, dalla coda delle segnalazioni.
import { parseProfile } from '../lib/horizon.js';
import { getRockWeather } from './rock-weather.js';
import { sendReport } from './report.js';
import { backCloses } from './back-close.js';
import { loadStored, storeJSON } from './app.js';
import { storeKey } from '../lib/store.js';
import { localDay } from '../lib/alerts.js';
import { addDays } from '../lib/ascents.js';
import { placeSimulation } from '../lib/where-today.js';
import { predictedAt, predictedText, obsText, OBS_STATES, OBS_MAX_DAYS } from '../lib/rock-observations.js';

const LAST = storeKey('rock_obs_last');
const num = v => (v === '' || v === undefined || v === null ? NaN : Number(v));
const pad = n => String(n).padStart(2, '0');
const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const dayText = day => { const [, m, d] = day.split('-'); return `${Number(d)}/${Number(m)}`; };

/** L'ultima risposta data per ogni posto: { [route]: { day, time, state } } */
const lastAnswers = () => { const v = loadStored(LAST, {}); return v && typeof v === 'object' ? v : {}; };

/** Aggiorna la riga «Hai risposto…» sotto i pulsanti */
export function showLastAnswer(box) {
  const el = box?.querySelector('[data-rock-ask-last]');
  if (!el) return;
  const a = lastAnswers()[box.dataset.route];
  el.hidden = !a;
  if (a) el.textContent = `✓ Hai risposto: ${OBS_STATES[a.state]?.label.toLowerCase() || a.state}, il ${dayText(a.day)} alle ${a.time}. Puoi rispondere ancora.`;
}

/** Il posto di un riquadro [data-rock-ask] */
function contextOf(box) {
  const d = box.dataset;
  let places = [];
  try { places = JSON.parse(d.places || '[]'); } catch { /* niente elenco */ }
  return {
    route: d.route, name: d.name, places: Array.isArray(places) ? places : [],
    place: { lat: num(d.lat), lng: num(d.lng), hz: parseProfile(d.hz), az: Number.isFinite(num(d.az)) ? num(d.az) : null, tilt: Number.isFinite(num(d.tilt)) ? num(d.tilt) : null, altitude: Number.isFinite(num(d.alt)) ? num(d.alt) : null, rock: d.rock || 'calcare' },
  };
}

export function initRockObs() {
  const dialog = document.getElementById('rock-obs-dialog');
  document.querySelectorAll('[data-rock-ask]').forEach(showLastAnswer);
  if (!dialog) return;
  const url = dialog.dataset.obsUrl;
  const center = { lat: num(dialog.dataset.clat), lng: num(dialog.dataset.clng) };
  const rainFactor = num(dialog.dataset.rain) || 1;
  let usedFactor = rainFactor; // con la correzione automatica: quella usata dal calcolo
  const $ = sel => dialog.querySelector(sel);
  const form = $('[data-obs-form]');
  const done = $('[data-obs-done]');
  const error = $('[data-obs-error]');
  const submit = $('[data-obs-submit]');
  const dayInput = $('[data-obs-day]');
  const timeInput = $('[data-obs-time]');
  const calcEl = $('[data-obs-calc]');
  let ctx = null;
  let sim = null;

  const back = backCloses(() => dialog.close());
  dialog.addEventListener('close', back.closed);
  dialog.querySelectorAll('[data-obs-close]').forEach(b => b.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

  const current = () => {
    const day = dayInput.value, time = timeInput.value;
    return { day, time, pred: sim && day && time ? predictedAt(sim, day, time, { rock: ctx.place.rock, rainFactor: usedFactor }) : null };
  };
  const showCalc = () => {
    const { day, time, pred } = current();
    calcEl.textContent = !day || !time ? ''
      : pred ? `La guida calcolava, per quell'ora: ${predictedText(pred)} (roccia ${Math.round(pred.rockT)}°, umidità ${pred.RH}%). Se hai trovato altro, è proprio quello che ci serve sapere.`
        : sim ? 'Per quell\'ora il telefono non ha il meteo: la risposta arriva lo stesso, senza il calcolo.'
          : 'Carico il calcolo della guida…';
  };
  dayInput.addEventListener('change', showCalc);
  timeInput.addEventListener('change', showCalc);
  timeInput.addEventListener('input', showCalc);

  function open(askBox, state) {
    ctx = contextOf(askBox);
    sim = null;
    const today = localDay();
    form.reset();
    form.hidden = false; done.hidden = true; error.hidden = true;
    $('[data-obs-name]').textContent = ctx.name;
    form.querySelector(`input[name="state"][value="${state}"]`)?.click();
    dayInput.value = today;
    dayInput.min = addDays(today, -OBS_MAX_DAYS);
    dayInput.max = today;
    timeInput.value = nowTime();
    const where = $('[data-obs-where]');
    $('[data-obs-where-wrap]').hidden = !ctx.places.length;
    where.replaceChildren(new Option(ctx.places.length ? 'Tutta la parete / non so' : '', ''), ...ctx.places.map(p => new Option(p, p)));
    showCalc();
    dialog.showModal();
    back.opened();
    // Il calcolo della guida: stesso meteo orario della pagina (resta sul telefono un'ora)
    const forCtx = ctx;
    if ([center.lat, center.lng, ctx.place.lat, ctx.place.lng].every(Number.isFinite)) {
      getRockWeather(center.lat, center.lng, rainFactor).then(res => {
        if (ctx !== forCtx) return;
        sim = res ? placeSimulation(ctx.place, res.weather) || [] : [];
        usedFactor = res?.weather?.rainFactor ?? rainFactor;
        showCalc();
      }, () => { if (ctx === forCtx) { sim = []; showCalc(); } });
    } else { sim = []; showCalc(); }
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-rock-ask] [data-obs-state]');
    if (!b) return;
    const askBox = b.closest('[data-rock-ask]');
    if (askBox.dataset.route) open(askBox, b.dataset.obsState);
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const data = new FormData(form);
    const state = String(data.get('state') || '');
    const { day, time, pred } = current();
    const today = localDay();
    const fail = msg => { error.textContent = msg; error.hidden = false; };
    if (!OBS_STATES[state]) return fail('Scegli com\'era la roccia.');
    if (!day || !time) return fail('Scrivi il giorno e l\'ora.');
    if (day > today || (day === today && time > nowTime())) return fail('Il giorno e l\'ora non possono essere nel futuro.');
    if (day < addDays(today, -OBS_MAX_DAYS)) return fail(`Si può rispondere fino a ${OBS_MAX_DAYS} giorni prima.`);
    error.hidden = true;
    const p = ctx.place;
    const obs = {
      day, time, state, note: String(data.get('note') || '').trim(),
      rock: p.rock, alt: p.altitude, az: p.az, tilt: p.tilt, pred,
    };
    const payload = {
      v: 1, kind: 'roccia', route: ctx.route, routeName: ctx.name,
      page: location.origin + location.pathname, type: 'condizioni', where: String(data.get('where') || ''),
      text: obsText(obs, ctx.name), name: '', sito: data.get('sito') || '', photos: [], photoOk: false, obs,
    };
    submit.disabled = true;
    submit.textContent = 'Invio…';
    const r = await sendReport(url, payload);
    submit.disabled = false;
    submit.textContent = 'Invia';
    if (r === 'rejected') return fail('La risposta non è stata accettata. Controlla giorno e ora e riprova.');
    storeJSON(LAST, { ...lastAnswers(), [ctx.route]: { day, time, state } });
    document.querySelectorAll('[data-rock-ask]').forEach(b => { if (b.dataset.route === ctx.route) showLastAnswer(b); });
    $('[data-obs-done-title]').textContent = r === 'ok' ? 'Grazie! La risposta è arrivata.' : 'Salvata sul telefono';
    $('[data-obs-done-text]').textContent = r === 'ok'
      ? 'Serve a capire se il calcolo delle condizioni dice il vero su queste pareti.'
      : 'Adesso non c\'è connessione: la risposta partirà da sola appena torna il campo.';
    form.hidden = true;
    done.hidden = false;
  });
}
