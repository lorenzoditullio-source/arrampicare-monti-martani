// «Dove vado oggi?» nella Home: le pareti migliori per oggi o per domani, con i motivi.
// I posti arrivano dalla build (#where-data, vedi src/lib/where-places.js); il giudizio (sole
// sulla parete, meteo, pioggia dei giorni prima, stagione, avvicinamento, chiusure) è in
// src/lib/where-today.js. Il meteo è lo stesso del riquadro «Oggi»: una sola richiesta.
// Le condizioni della roccia ora per ora (metodo di Grip Conditions) arrivano da un secondo
// meteo orario della zona (src/scripts/rock-weather.js), condiviso con le pagine delle vie.
import { profileText } from '../lib/horizon.js';
import { getForecast } from './weather.js';
import { loadStored, storeJSON, progress } from './app.js';
import { sunBarHtml } from './sun.js';
import { backCloses } from './back-close.js';
import { localDay } from '../lib/alerts.js';
import { addDays, longDay } from '../lib/ascents.js';
import { storeKey } from '../lib/store.js';
import { WEATHER_SOURCE } from '../lib/weather.js';
import { FRENCH_GRADES } from '../lib/grades.js';
import { sunText } from '../lib/sun.js';
import { suggest, dayWeather, moodText, clock, climberLevel, fitPlaces, placeSimulation, rockDay, seepText } from '../lib/where-today.js';
import { seepWarning } from '../lib/rock-conditions.js';
import { getRockWeather } from './rock-weather.js';
import { stripHtml, legendHtml, creditHtml, measuredHtml } from './rock-strip.js';
import { showLastAnswer } from './rock-obs.js';

const TYPE_KEY = storeKey('dove_tipo');
const DONE_KEY = storeKey('dove_anche_fatte');
const VERDICT = { ottima: 'Ottima', buona: 'Buona', no: 'Meglio di no' };
const KIND_SR = { ok: 'A favore:', warn: 'Attenzione:', bad: 'Contro:' };
const KIND_ICON = { ok: '✓', warn: '!', bad: '✕' };
const svg = (path, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="shrink-0">${path}</svg>`;
const ICON = {
  sole: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  ombra: svg('<path d="M12 3 5 13h4l-3 5h12l-3-5h4z"/><path d="M12 18v3"/>'),
  mite: svg('<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>'),
  storm: svg('<path d="M7 14h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.4 2A3 3 0 0 0 7 14z"/><path d="M12 14l-2 4h3l-2 4"/>'),
  wind: svg('<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>', 14),
  drip: svg('<path d="M12 2.7c3 4 6 7.3 6 11.3a6 6 0 0 1-12 0c0-4 3-7.3 6-11.3z"/>'),
  chevron: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#a8a29e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="shrink-0 mt-1"><path d="m9 18 6-6-6-6"/></svg>',
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const time = ms => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const round = v => Math.round(v);

// Etichette sotto il nome: sole (giallo) o ombra (azzurro), roccia asciutta o bagnata, cammino
function chipHtml(c) {
  const cls = c.kind === 'sun' ? (c.text.startsWith('Sole') ? 'sun' : 'shade') : c.kind === 'walk' ? '' : c.kind;
  return `<span class="where-chip ${cls}">${esc(c.text)}</span>`;
}

const starsHtml = n => (n ? `<span class="where-stars" aria-label="${n} stell${n === 1 ? 'a' : 'e'}">${'★'.repeat(n)}</span>` : '');

// Le vie da provare in una falesia (le prime 3, prima le più belle); per la via lunga le stelle
function tryHtml(p, done) {
  const fit = p.fit;
  if (!fit || p.type !== 'falesia') return '';
  const rows = fit.climbs.map(c => `<span class="where-try-row"><span class="truncate">${esc(c.name)}${done.has(c.id) ? ' <span class="text-emerald-700" aria-label="già fatta">✓</span>' : ''}</span><span class="font-extrabold whitespace-nowrap">${esc(c.grade)}</span>${starsHtml(c.stars) || '<span></span>'}</span>`).join('');
  const more = fit.count - fit.climbs.length;
  const title = fit.easy ? 'Da provare qui (più facili)' : 'Da provare qui';
  return `<span class="where-try"><span class="text-xs font-extrabold text-stone-700">${title}</span>${rows}${more > 0 ? `<span class="text-xs text-stone-500">${more === 1 ? 'e un’altra' : `e altre ${more}`}${fit.level && !fit.easy ? ' del tuo grado' : ''}</span>` : ''}</span>`;
}

// Una proposta: nome e giudizio, ore migliori per la roccia, avviso, striscia delle ore di luce
// e le vie da provare
function hoursHtml(rd, nowHour) {
  if (!rd?.strip?.length) return '';
  const past = rd.window && Number.isFinite(nowHour) && nowHour >= rd.window.to;
  return rd.window
    ? `<span class="where-hours${past ? ' past' : ''}" data-where-hours>Ore migliori: ${rd.window.from}–${rd.window.to}${past ? ' (già passate)' : ''}</span>`
    : '<span class="where-hours none" data-where-hours>Nessuna ora buona per la roccia</span>';
}

function rockHtml(rd, nowHour) {
  if (!rd?.strip?.length) return '';
  return `<span class="where-rock" data-where-rock>${stripHtml(rd.strip, { window: rd.window, nowHour })}</span>`;
}

// Avviso sulla parete (masso instabile, nidificazione…) dentro la proposta
function warnHtml(w) {
  if (!w || (w.until && w.until < localDay())) return '';
  return `<span class="where-warn" data-where-warn><span aria-hidden="true">⚠️</span><span>Avviso: ${esc(w.text)}</span></span>`;
}

function pickHtml(e, i, done, nowHour) {
  const p = e.place;
  const chips = e.chips.map(chipHtml).join('');
  const stars = p.type !== 'falesia' && p.fit ? p.fit.climbs[0]?.stars || 0 : 0;
  const badge = `<span class="where-badge ${e.verdict}">${VERDICT[e.verdict]}</span>`;
  return `<li><button type="button" class="where-pick" data-where-open="${esc(p.id)}">
    <span class="where-num ${e.verdict}" aria-hidden="true">${i + 1}</span>
    <span class="where-main flex-1 min-w-0 flex flex-col gap-1.5">
      <span class="flex items-start justify-between gap-2"><span class="text-[15px] font-extrabold text-stone-900 leading-snug">${esc(p.name)}</span><span class="where-only-phone">${badge}</span></span>
      ${hoursHtml(p.rockDay, nowHour)}
      ${p.meta || stars ? `<span class="text-xs text-stone-600">${esc(p.meta)}${stars ? ` · ${starsHtml(stars)}` : ''}</span>` : ''}
      ${chips ? `<span class="where-only-phone where-chips">${chips}</span>` : ''}
      ${warnHtml(p.warn)}
      ${rockHtml(p.rockDay, nowHour)}
      ${tryHtml(p, done)}
    </span>
    ${ICON.chevron}
  </button></li>`;
}

// «Per te: dal 6a al 6c» e la spunta per le vie già fatte
function levelHtml(level, includeDone) {
  const g = i => FRENCH_GRADES[Math.min(i, FRENCH_GRADES.length - 1)];
  const text = level
    ? `<strong>Per te: dal ${g(level.from)} al ${g(level.to)}.</strong> Hai spuntato vie fino al ${g(level.max)}: ti propongo anche qualcosa di un po’ più difficile, prima le più belle.`
    : '<strong>Prima le vie più belle.</strong> Spunta le vie che hai fatto: ti proporrò quelle del tuo grado.';
  return `<div class="where-level" data-where-level><p class="m-0">${text}</p><label class="flex items-center gap-2 font-bold"><input type="checkbox" data-where-done ${includeDone ? 'checked' : ''} class="w-5 h-5 m-0 accent-orange-600"> Anche le vie che ho già fatto</label></div>`;
}

const noteHtml = (icon, text, cls = '') => `<p class="where-note ${cls}">${icon}<span>${text}</span></p>`;

export function initWhereToday() {
  const box = document.querySelector('[data-where]');
  const dataEl = document.getElementById('where-data');
  if (!box || !dataEl) return;
  let data;
  try { data = JSON.parse(dataEl.textContent); } catch { return; }
  const places = data.places || [];
  const climbsOn = data.climbs !== false; // «Le mie salite» attiva: ci sono le vie spuntate
  const rainFactor = Number(data.rainFactor) || 1;
  const types = data.types || [];
  if (!places.length) return;
  const body = box.querySelector('[data-where-body]');
  const side = box.querySelector('[data-where-side]');
  const title = box.querySelector('[data-where-title]');
  const stamp = box.querySelector('[data-where-stamp]');
  const dayButtons = [...box.querySelectorAll('[data-where-day]')];
  const typeButtons = [...box.querySelectorAll('[data-where-type]')];

  const saved = loadStored(TYPE_KEY, null);
  const state = {
    day: 0,                 // 0 oggi, 1 domani
    type: types.includes(saved) ? saved : types[0],
    prefer: 'auto',         // 'auto', 'sole', 'ombra': si sceglie a mano, solo per questa visita
    includeDone: loadStored(DONE_KEY, false) === true, // anche le vie già spuntate
    forecast: null,
    ready: false,
    autoTomorrow: false,    // oggi è già sera: si è passati da soli a domani
    autoDark: false,        // … ed è già buio
    rock: null,             // meteo orario per le condizioni della roccia (getRockWeather)
  };
  let sims = new Map();     // calcolo ora per ora di ogni posto, rifatto quando cambia il meteo

  // Le condizioni della roccia di un posto per il giorno scelto (oggi: dall'ora attuale)
  const withRock = (list, date) => {
    const w = state.rock?.weather;
    if (!w) return list;
    // Oggi e domani si calcolano allo stesso modo, sull'intera giornata: la scheda di oggi
    // resta uguale a quella di domani (le ore già passate sono grigie nella striscia)
    return list.map(p => {
      if (!sims.has(p.id)) sims.set(p.id, placeSimulation(p, w));
      return { ...p, rockDay: rockDay(sims.get(p.id), date), seep: seepWarning(w.hours, date, p.rock) };
    });
  };
  let shown = new Map();    // giudizi mostrati, per la finestra «perché»

  const contextFor = day => {
    const today = localDay();
    const date = day ? addDays(today, 1) : today;
    return { date, day: dateOf(date), today, nowMin: day ? null : nowMinutes(), weather: dayWeather(state.forecast, date), prefer: state.prefer };
  };

  function render() {
    if (!state.ready) return;
    const ctx = contextFor(state.day);
    const all = places.filter(p => p.type === state.type);
    // Le vie adatte a chi guarda: niente vie già fatte, il suo grado o poco più, prima le più belle
    const done = new Set(climbsOn ? progress.completed : []);
    const level = climbsOn ? climberLevel(all, done) : null;
    const fitted = fitPlaces(all, { done, includeDone: state.includeDone, level });
    const list = withRock(fitted.places, ctx.date);
    const s = suggest(list, ctx);
    // Solo le proposte: i posti da rimandare non si mostrano
    shown = new Map(s.picks.map(e => [e.place.id, e]));
    const dayWord = state.day ? 'domani' : 'oggi';
    const what = state.type === 'falesia' ? 'falesia' : 'via lunga';

    title.textContent = state.day ? 'Dove vado domani?' : 'Dove vado oggi?';
    stamp.textContent = state.day ? longDay(ctx.date, ctx.today).replace(/^./, c => c.toLowerCase()) : `stima delle ${time(Date.now())}`;
    dayButtons.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.whereDay) === state.day)));
    typeButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.whereType === state.type)));

    // Oggi è già buio: niente proposte (sarebbero per ore passate), solo l'invito a guardare domani
    if (!state.day && s.dark) {
      shown = new Map();
      side.innerHTML = '';
      body.innerHTML = `<div class="where-dark" data-where-dark>${ICON.moon}<p class="m-0"><strong>Oggi è già buio.</strong> Per arrampicare ti propongo dove andare domani.</p><button type="button" data-where-day-go="1" class="where-dark-go">Guarda domani</button></div>`;
      box.dataset.whereState = 'dark';
      return;
    }
    const parts = [];  // pannello del giorno: avvisi, sole o ombra, livello
    const rows = [];   // le proposte
    // Avvisi in cima: sera, maltempo, vento
    if (state.day === 1 && state.autoTomorrow) parts.push(noteHtml(ICON.moon, state.autoDark ? 'Oggi è già buio: ti mostro le proposte per domani.' : 'Oggi è quasi sera: ti mostro le proposte per domani.'));
    else if (state.day === 0 && s.late) parts.push(noteHtml(ICON.moon, 'Oggi resta meno di un’ora di luce. <button type="button" data-where-day-go="1" class="font-bold underline underline-offset-2">Guarda domani</button>'));
    if (s.storm) {
      const rain = ctx.weather?.rain;
      parts.push(noteHtml(ICON.storm, `${state.day ? 'Domani' : 'Oggi'} pioggia o temporali probabili${Number.isFinite(rain) ? ` (${rain}%)` : ''}: controlla il meteo prima di partire.`, 'storm'));
    }
    if (s.windy && state.type === 'multipitch') parts.push(noteHtml(ICON.wind, `Vento forte (${round(ctx.weather.wind)} km/h): in parete e in cresta si sente.`));
    // Calcare dopo tanta pioggia: colate e buchi gocciolano per giorni
    const seep = list.find(p => p.seep)?.seep;
    if (seep) parts.push(noteHtml(ICON.drip, `<strong>${esc(seepText(seep))}</strong> Sul calcare colate e buchi possono gocciolare per giorni anche con la parete asciutta: il calcolo non li vede.`, 'drip'));

    // Cosa si cerca: sole, ombra o va bene tutto (si può cambiare a mano)
    const actions = state.prefer !== 'auto'
      ? '<button type="button" data-where-prefer="auto">Scegli in base alle temperature</button>'
      : s.mood === 'sole' ? '<button type="button" data-where-prefer="ombra">Preferisco l’ombra</button>'
        : s.mood === 'ombra' ? '<button type="button" data-where-prefer="sole">Preferisco il sole</button>'
          : '<button type="button" data-where-prefer="sole">Cerco il sole</button> · <button type="button" data-where-prefer="ombra">Cerco l’ombra</button>';
    parts.push(`<div class="where-mood ${s.mood}">${ICON[s.mood]}<p class="flex-1 m-0">${esc(moodText({ mood: s.mood, prefer: state.prefer, weather: ctx.weather, day: ctx.day }))} · ${actions}</p></div>`);

    if (s.picks.length) {
      const nowHour = state.day ? null : new Date().getHours();
      rows.push(`<ol class="flex flex-col gap-2 where-rows" aria-label="Proposte per ${dayWord}">${s.picks.map((e, i) => pickHtml(e, i, done, nowHour)).join('')}</ol>`);
      const strips = s.picks.map(e => e.place.rockDay?.strip || []).flat();
      if (strips.length) rows.push(legendHtml(strips));
    } else {
      rows.push(`<p class="where-none">${state.day ? 'Domani' : 'Oggi'} nessuna ${what} è davvero adatta.${state.day ? ' Riprova nei prossimi giorni.' : ' <button type="button" data-where-day-go="1" class="font-bold underline underline-offset-2">Guarda domani</button>'}</p>`);
    }
    // «Prima le vie più belle / Spunta le vie che hai fatto»: dopo le proposte, che restano in alto
    if (climbsOn) rows.push(levelHtml(level, state.includeDone));
    const left = [];
    const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
    if (fitted.done) left.push(state.type === 'falesia' ? `${plural(fitted.done, 'Una falesia', 'falesie')} dove hai già fatto tutte le vie ${level ? 'del tuo grado' : ''}` : `${plural(fitted.done, 'Una via lunga', 'vie lunghe')} che hai già fatto`);
    if (fitted.hard && level) left.push(state.type === 'falesia' ? `${plural(fitted.hard, 'Una falesia', 'falesie')} senza vie del tuo grado` : `${plural(fitted.hard, 'Una via lunga', 'vie lunghe')} più difficili del tuo grado`);
    if (left.length) rows.push(`<p class="text-xs text-stone-600 leading-relaxed" data-where-left>${esc(left.join('; ').replace(/\s+/g, ' ').trim())}: non ${fitted.done + (level ? fitted.hard : 0) === 1 ? 'è' : 'sono'} tra le proposte.</p>`);
    const f = state.forecast;
    const source = !f ? 'Senza meteo: conto il sole sulla parete e la stagione.'
      : f.stale ? `Senza rete: meteo delle ${time(f.at)}.` : `Previsioni ${WEATHER_SOURCE} delle ${time(f.at)}.`;
    const rockSource = state.rock ? ` ${creditHtml}` : '';
    rows.push(`<p class="flex gap-1.5 items-start text-xs text-stone-500 leading-relaxed"><span class="mt-0.5">${ICON.info}</span><span>È una stima: non vede alberi, nuvole basse e colature. ${source}${rockSource}</span></p>`);
    side.innerHTML = parts.join('');
    body.innerHTML = rows.join('');
    box.dataset.whereState = f ? (f.stale ? 'stale' : 'ok') : 'noweather';
  }

  // --- Finestra «perché» ------------------------------------------------------------
  const dialog = document.getElementById('where-sheet');
  let opener = null;
  const back = dialog && typeof dialog.showModal === 'function' ? backCloses(() => dialog.close()) : null;
  if (back) {
    dialog.addEventListener('close', () => {
      back.closed();
      if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true });
      opener = null;
    });
    dialog.querySelector('[data-where-sheet-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  }

  function openSheet(id, button) {
    const e = shown.get(id);
    if (!e || !back) {
      if (e) location.href = e.place.href;
      return;
    }
    const p = e.place;
    const $ = sel => dialog.querySelector(sel);
    const dayWord = state.day ? 'domani' : 'oggi';
    $('[data-where-sheet-title]').textContent = p.name;
    $('[data-where-sheet-meta]').textContent = [p.meta, p.area].filter(Boolean).join(' · ');
    const verdict = $('[data-where-sheet-verdict]');
    verdict.className = `where-badge ${e.verdict}`;
    verdict.textContent = e.verdict === 'no' ? 'Meglio un altro giorno' : `${VERDICT[e.verdict]} per ${dayWord}`;
    const info = e.info;
    const hasSun = !!info && info.sunrise !== null;
    $('[data-where-sheet-sunlabel]').textContent = hasSun ? `Sole sulla parete, ${dayWord}` : 'Esposizione non indicata';
    $('[data-where-sheet-sun]').hidden = !hasSun;
    if (hasSun) {
      const phrase = sunText(info);
      const bar = $('[data-where-sheet-bar]');
      bar.innerHTML = sunBarHtml(info, state.day ? null : nowMinutes());
      bar.setAttribute('aria-label', `Dall'alba alle ${clock(info.sunrise)} al tramonto alle ${clock(info.sunset)}: ${phrase}`);
      $('[data-where-sheet-dawn]').textContent = `alba alle ${clock(info.sunrise)}`;
      $('[data-where-sheet-phrase]').textContent = phrase.startsWith('in ombra') ? phrase : `al sole ${phrase}`;
    }
    const li = r => `<li class="where-reason ${r.kind}"><i aria-hidden="true">${KIND_ICON[r.kind]}</i><span class="sr-only">${KIND_SR[r.kind]}</span><span><strong>${esc(r.title)}</strong><br><span>${esc(r.text)}</span></span></li>`;
    // Condizioni della roccia: riquadro con la striscia delle ore e i loro motivi
    const rd = p.rockDay;
    const rockBox = $('[data-where-sheet-rock]');
    rockBox.hidden = !rd?.strip?.length;
    // La citazione del metodo sta in «Come è calcolato», che si riapre chiuso
    const credit = $('[data-where-sheet-credit]');
    credit.hidden = rockBox.hidden;
    const docLink = $('[data-where-sheet-doc]');
    if (docLink) docLink.hidden = rockBox.hidden;
    $('[data-where-sheet-how]').open = false;
    if (!rockBox.hidden) {
      $('[data-where-sheet-strip]').innerHTML = stripHtml(rd.strip, { window: rd.window, nowHour: state.day ? null : new Date().getHours() }) + legendHtml(rd.strip);
      $('[data-where-sheet-rock-reasons]').innerHTML = e.reasons.filter(r => r.rock).map(li).join('');
      credit.innerHTML = `${creditHtml} Meteo ${esc(WEATHER_SOURCE)}.${measuredHtml(state.rock?.weather)}`;
    }
    $('[data-where-sheet-reasons]').innerHTML = e.reasons.filter(r => !r.rock || rockBox.hidden).map(li).join('');
    // «Ci sei stato? Com'era la roccia?»: i dati del posto per la finestra della risposta
    const ask = $('[data-rock-ask]');
    if (ask) {
      Object.assign(ask.dataset, { route: p.id, name: p.name, lat: p.lat ?? '', lng: p.lng ?? '', az: p.az ?? '', hz: profileText(p.hz), tilt: p.tilt ?? '', alt: p.altitude ?? '', rock: p.rock || '', places: '[]' });
      showLastAnswer(ask);
    }
    const open = $('[data-where-sheet-open]');
    open.href = p.href;
    open.textContent = p.type === 'falesia' ? 'Apri la falesia' : 'Apri la via';
    const nav = $('[data-where-sheet-nav]');
    nav.href = p.navHref;
    nav.setAttribute('aria-label', p.parking ? `Naviga fino al ${p.parking}` : 'Naviga fino all’attacco');
    opener = button;
    if (!dialog.open) {
      dialog.showModal();
      back.opened();
    }
    dialog.scrollTop = 0;
  }

  // --- Comandi ------------------------------------------------------------------------
  const setDay = day => { state.day = day; state.autoTomorrow = false; render(); };
  dayButtons.forEach(b => b.addEventListener('click', () => setDay(Number(b.dataset.whereDay))));
  typeButtons.forEach(b => b.addEventListener('click', () => {
    state.type = b.dataset.whereType;
    storeJSON(TYPE_KEY, state.type);
    render();
  }));
  box.addEventListener('change', e => {
    if (!e.target.matches('[data-where-done]')) return;
    state.includeDone = e.target.checked;
    storeJSON(DONE_KEY, state.includeDone);
    render();
    box.querySelector('[data-where-done]')?.focus({ preventScroll: true });
  });
  box.addEventListener('click', e => {
    const go = e.target.closest('[data-where-day-go]');
    if (go) { setDay(Number(go.dataset.whereDayGo)); return; }
    const pref = e.target.closest('[data-where-prefer]');
    if (pref) {
      state.prefer = pref.dataset.wherePrefer;
      render();
      side.querySelector('[data-where-prefer]')?.focus({ preventScroll: true });
      return;
    }
    const item = e.target.closest('[data-where-open]');
    if (item) openSheet(item.dataset.whereOpen, item);
  });
  // Una via spuntata in un'altra scheda del browser cambia le proposte
  window.addEventListener('storage', e => { if (e.key === storeKey('completed')) render(); });
  // Tornando sulla pagina dopo un po' (telefono in tasca) l'ora e magari il giorno sono cambiati
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  const center = { lat: Number(box.dataset.lat), lng: Number(box.dataset.lng) };
  const ready = forecast => {
    state.forecast = forecast;
    state.ready = true;
    // Oggi è già sera: meglio guardare domani (si torna a oggi con il pulsante)
    const tonight = suggest(places.filter(p => p.type === state.type), contextFor(0));
    if (tonight.late) { state.day = 1; state.autoTomorrow = true; state.autoDark = tonight.dark; }
    render();
  };
  if (Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
    getForecast(center.lat, center.lng).then(ready, () => ready(null));
    // Il meteo ora per ora per la roccia arriva dopo: le proposte si ricalcolano
    getRockWeather(center.lat, center.lng, rainFactor).then(rock => {
      if (!rock) return;
      state.rock = rock;
      sims = new Map();
      render();
    }, () => {});
  } else ready(null);
}
