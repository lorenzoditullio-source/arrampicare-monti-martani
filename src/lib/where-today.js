// «Dove vado oggi?»: le falesie (o le vie lunghe) migliori per oggi o per domani, con i
// motivi in parole semplici. Mette insieme:
//  - il sole sulla parete (src/lib/sun.js: esposizione e posizione del sole);
//  - il meteo (src/lib/weather.js): temperatura, pioggia prevista, vento e pioggia caduta
//    nei due giorni prima (la roccia all'ombra può essere ancora bagnata);
//  - quello che scrive la guida: periodo consigliato, quota, bosco, avvicinamento, chiusure.
// Se fa freddo cerca il sole, se fa caldo l'ombra (si può scegliere a mano). È una stima.
// Funzioni senza pagina né browser: le usano la Home (src/scripts/where-today.js) e i test.
import { sunOnWall, sunText, clock } from './sun.js';
import { parseMinutes } from './sorting.js';
import { rainBefore, weatherKind } from './weather.js';
import { simulateWall, dayConditions, rainSince, hoursAtAltitude, gripBand } from './rock-conditions.js';

// --- Periodo consigliato -------------------------------------------------------------
export const SEASONS = ['inverno', 'primavera', 'estate', 'autunno'];
const SEASON_MONTHS = { inverno: [11, 0, 1], primavera: [2, 3, 4], estate: [5, 6, 7], autunno: [8, 9, 10] };
const SEASON_RE = { inverno: /invern/, primavera: /primaver/, estate: /\bestat|\bestiv/, autunno: /autunn/ };
const SEASON_IN = { inverno: 'in inverno', primavera: 'in primavera', estate: 'd’estate', autunno: 'in autunno' };
const MONTH_STEMS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const MONTH = '(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*\\.?';
const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

/** Stagione di un giorno, come per i meteorologi: l'inverno è dicembre, gennaio e febbraio */
export function seasonOf(date) {
  const m = date.getMonth();
  return SEASONS.find(s => SEASON_MONTHS[s].includes(m));
}

const listText = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`);

/**
 * Periodo consigliato, dal testo della guida: «Inverno - Primavera - Autunno», «Estate»,
 * «da ottobre a maggio», «tutto l'anno», «Non praticabile».
 * → { known, closed, months: [0–11], seasons: stagioni nell'ordine del testo, label }
 *   label: «in inverno, primavera e autunno», «d’estate», «da ottobre a maggio»
 */
export function parseSeason(text) {
  const raw = String(text ?? '').replace(/\s+/g, ' ').trim();
  const t = raw.toLowerCase().replace(/[’`]/g, "'");
  const none = { known: false, closed: false, months: [], seasons: [], label: '' };
  if (!t) return none;
  if (/non (?:è |e )?pratic|chius|dismess|vietat|interdett/.test(t)) return { ...none, known: true, closed: true };
  if (/tutto l'? ?anno|tutte le stagioni|ogni stagione|sempre/.test(t)) {
    return { known: true, closed: false, months: [...Array(12).keys()], seasons: [...SEASONS], label: 'tutto l’anno' };
  }
  const seasons = SEASONS
    .map(s => ({ s, at: t.search(SEASON_RE[s]) }))
    .filter(x => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map(x => x.s);
  const months = new Set(seasons.flatMap(s => SEASON_MONTHS[s]));
  // Mesi: «da ottobre a maggio», «ottobre-maggio», oppure mesi singoli
  const monthIndex = stem => MONTH_STEMS.indexOf(stem);
  const ranges = [...t.matchAll(new RegExp(`\\b${MONTH}\\s*(?:-|–|—|\\ba\\b|\\bal\\b|fino a)\\s*\\b${MONTH}`, 'g'))];
  let rest = t;
  for (const r of ranges) {
    let m = monthIndex(r[1]);
    const end = monthIndex(r[2]);
    for (let k = 0; k < 12; k++) { months.add(m); if (m === end) break; m = (m + 1) % 12; }
    rest = rest.replace(r[0], ' ');
  }
  for (const m of rest.matchAll(new RegExp(`\\b${MONTH}(?![a-z])`, 'g'))) months.add(monthIndex(m[1]));
  if (!months.size) return none;
  const label = seasons.length && !ranges.length
    ? (seasons.length === 1 ? SEASON_IN[seasons[0]] : `in ${listText(seasons)}`)
    : t.replace(/^(consigliat[oa]|periodo)\s*:?\s*/, '');
  return { known: true, closed: false, months: [...months].sort((a, b) => a - b), seasons, label };
}

/** Il periodo consigliato comprende il giorno? true, false, oppure null se la guida non lo dice */
export function inSeason(season, date) {
  if (season.closed) return false;
  if (!season.known || !season.months.length) return null;
  return season.months.includes(date.getMonth());
}

// --- Quota, bosco, avvicinamento -------------------------------------------------------
/** Quota in metri dal testo: «700 m s.l.m.», «1.250 m», «quota 900» → numero; altrimenti null */
export function parseAltitude(text) {
  const t = String(text ?? '').toLowerCase();
  const m = t.match(/(\d{1,2}[.\s]\d{3}|\d{2,4})\s*(?:m(?![a-z])|metri)/) || t.match(/quota\s*(\d{1,2}[.\s]\d{3}|\d{2,4})/);
  if (!m) return null;
  const n = Number(m[1].replace(/[.\s]/g, ''));
  return n > 0 && n < 6000 ? n : null;
}

/** Parete nel bosco o molto ombreggiata (dal testo dell'esposizione): il sole arriva poco */
export const isWooded = text => /bosc|alberat|ombreggiat|tra gli alberi/i.test(String(text ?? ''));

/** Minuti di avvicinamento: «15–25 min» → 15, «pochi minuti» → 5; null se non si capisce */
export function approachMinutes(text) {
  const t = String(text ?? '').toLowerCase();
  if (!t.trim()) return null;
  const n = parseMinutes(t);
  if (n !== null) return n;
  return /pochi minuti|pochi passi|vicino|bordo strada|sulla strada/.test(t) ? 5 : null;
}

/** «sud-est», «sud e ovest»: l'esposizione scritta in una frase */
export function exposurePhrase(text) {
  return String(text ?? '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\/?\s*(nel\s+)?bosco\b/gi, ' ')
    .replace(/\s*[,/]\s*/g, ' e ')
    .replace(/\s+/g, ' ')
    .replace(/(^\s*e\s+|\s+e\s*$)/g, '')
    .trim()
    .toLowerCase();
}

// --- Meteo del giorno ---------------------------------------------------------------
/**
 * Meteo del giorno scelto, dalla previsione salvata sul telefono (src/scripts/weather.js):
 * { tmax, tmin, rain, code, wind, precip, wet: { mm, last } | null, elevation } oppure null
 */
export function dayWeather(forecast, date) {
  const day = forecast?.days?.find(d => d.date === date);
  if (!day) return null;
  return { ...day, wet: rainBefore(forecast.days, date), elevation: Number.isFinite(forecast.elevation) ? forecast.elevation : null };
}

const LAPSE = 0.0065; // gradi in meno per ogni metro più in alto

/** Temperatura alla quota del posto, da quella del punto della previsione */
export function tempAt(t, altitude, elevation) {
  if (!Number.isFinite(t)) return null;
  if (!Number.isFinite(altitude) || !Number.isFinite(elevation)) return t;
  return t - Math.max(-1500, Math.min(1500, altitude - elevation)) * LAPSE;
}

export const COLD = 16; // con la massima fino a 16° si cerca il sole
export const HOT = 25;  // dai 25° in su l'ombra

/** Cosa cercare: 'sole' (fa freddo), 'ombra' (fa caldo) o 'mite'. Senza meteo decide il mese. */
export function moodFor(tmax, date) {
  if (Number.isFinite(tmax)) return tmax <= COLD ? 'sole' : tmax >= HOT ? 'ombra' : 'mite';
  const m = date.getMonth();
  return m >= 10 || m <= 2 ? 'sole' : m >= 5 && m <= 7 ? 'ombra' : 'mite';
}

/** Pioggia o neve probabili nel giorno: è meglio rimandare o controllare prima di partire */
export function stormy(weather) {
  if (!weather) return false;
  const kind = weatherKind(weather.code).icon;
  return (weather.rain ?? 0) >= 60 || kind === 'storm' || kind === 'snow';
}

export const WINDY = 40; // km/h

// --- Sole nelle ore in cui si arrampica -----------------------------------------------
const WINDOW = [9 * 60, 18 * 60];
const LATE = 60; // oggi resta meno di un'ora per arrampicare: meglio guardare domani

/** Ore da considerare: dalle 9 (o da adesso) alle 18 (o al tramonto) */
export function climbWindow(info, nowMin = null) {
  let start = Math.max(WINDOW[0], info?.sunrise ?? 0);
  const end = Math.min(WINDOW[1], info?.sunset ?? 1440);
  if (Number.isFinite(nowMin)) start = Math.max(start, nowMin);
  return [start, end];
}

/** Minuti di sole sulla parete fra start ed end */
export function sunMinutes(info, [start, end]) {
  if (!info) return 0;
  return info.intervals.reduce((t, [s, e]) => t + Math.max(0, Math.min(e, end) - Math.max(s, start)), 0);
}

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Etichetta breve del sole: «Sole fino alle 15», «Ombra dalle 15» (se si cerca l'ombra) */
export function sunChip(info, mood, wooded = false) {
  if (wooded) return mood === 'sole' ? 'Nel bosco: poco sole' : 'All’ombra del bosco';
  if (!info || !info.intervals.length) return 'In ombra tutto il giorno';
  const phrase = sunText(info);
  if (mood === 'ombra' && info.intervals.length === 1) {
    if (phrase.startsWith('fino alle ')) return `Ombra dalle ${phrase.slice(10)}`;
    const m = /^dalle (\S+) al tramonto$/.exec(phrase);
    if (m) return `Ombra fino alle ${m[1]}`;
  }
  return `Sole ${phrase}`;
}

// --- Giudizio su un posto ---------------------------------------------------------------
const round = t => Math.round(t);
const weekdayOf = iso => WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const shift = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** «oggi», «ieri», «l’altro ieri», «giovedì»: quando è piovuto, rispetto a oggi */
export function whenText(iso, today) {
  if (iso === today) return 'oggi';
  if (iso === shift(today, -1)) return 'ieri';
  if (iso === shift(today, -2)) return 'l’altro ieri';
  return weekdayOf(iso);
}

/** Parte della giornata al sole (da 0 a 1), nelle ore in cui si arrampica, sull'intera
 *  giornata: oggi si giudica come domani (le ore già passate pesano a parte, nel calcolo
 *  della roccia), così le schede dei due giorni restano uguali */
function sunShare(info) {
  const win = climbWindow(info);
  return win[1] > win[0] ? sunMinutes(info, win) / (win[1] - win[0]) : 0;
}

/** «in ombra fino alle 12:30», «sole solo fino alle 11», «al sole tutto il giorno» */
function sunShort(phrase, mood) {
  if (phrase === 'in ombra tutto il giorno') return phrase;
  if (mood === 'ombra') return `al sole ${phrase}`;
  const m = /^dalle (\S+) al tramonto$/.exec(phrase);
  if (m) return `in ombra fino alle ${m[1]}`;
  return `sole solo ${phrase}`;
}

/**
 * Giudizio su un posto (falesia o via lunga) per il giorno scelto.
 * place: { id, name, type: 'falesia'|'multipitch', lat, lng, az (null se l'esposizione non si
 *   capisce), exposure, season, altitude (m o null), approach (testo), parking (testo:
 *   «parcheggio Sant'Andrea»), closedUntil ('sempre', AAAA-MM-GG o vuoto), closedText }
 * ctx: { date: 'AAAA-MM-GG', day: Date a mezzanotte, today: 'AAAA-MM-GG', nowMin: minuti di
 *   adesso se il giorno è oggi (altrimenti null), weather: dayWeather(…) o null,
 *   prefer: 'auto' | 'sole' | 'ombra' }
 * → { place, score, verdict: 'ottima'|'buona'|'no', mood, info, frac, chips, reasons }
 *   reasons: [{ kind: 'ok'|'warn'|'bad', title, text, short }] (short: i motivi contrari in breve)
 */
export function evaluate(place, ctx) {
  const { date, day, today, nowMin = null, weather = null, prefer = 'auto' } = ctx;
  const wooded = isWooded(place.exposure);
  const season = parseSeason(place.season);
  const tmax = weather ? tempAt(weather.tmax, place.altitude, weather.elevation) : null;
  const tmin = weather ? tempAt(weather.tmin, place.altitude, weather.elevation) : null;
  const forced = prefer === 'sole' || prefer === 'ombra';
  const mood = forced ? prefer : moodFor(tmax, day);
  const reasons = [];
  const chips = [];
  let score = 0;

  // Chiusa (divieto, nidificazione…): mai fra le proposte
  const closed = !!place.closedUntil && (place.closedUntil === 'sempre' || place.closedUntil >= date);
  if (closed) {
    reasons.push({ kind: 'bad', title: 'Chiusa', text: place.closedText || 'C’è un avviso di chiusura nella scheda.', short: 'chiusa: guarda l’avviso nella scheda' });
  }

  // Sole sulla parete
  let info = null;
  let frac = null;
  if (Number.isFinite(place.az) && Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
    info = sunOnWall({ lat: place.lat, lng: place.lng, azimuth: place.az, day, horizon: place.hz });
    frac = sunShare(info);
    if (wooded) frac *= 0.4;
    chips.push({ kind: 'sun', text: sunChip(info, mood, wooded) });
  }
  const expo = exposurePhrase(place.exposure);
  const phrase = info ? sunText(info) : '';
  if (frac !== null) {
    let sunScore;
    if (mood === 'sole') {
      sunScore = frac;
      const why = forced ? '' : weather ? 'fa freddo e il sole aiuta.' : 'in questa stagione il sole aiuta.';
      if (wooded) reasons.push({ kind: 'bad', title: 'Poco sole', text: 'È nel bosco: il sole arriva poco anche quando batte sulla parete.', short: 'nel bosco, poco sole' });
      else if (frac >= 0.6) reasons.push({ kind: 'ok', title: `Al sole ${phrase}`, text: cap([expo && `guarda a ${expo}`, why].filter(Boolean).join(': ')) || 'Il sole batte sulla parete.' });
      else if (frac >= 0.3) reasons.push({ kind: 'warn', title: cap(`sole ${phrase}`), text: 'Una parte della giornata è all’ombra: con il freddo si sente.' });
      else reasons.push({ kind: 'bad', title: 'Poco sole', text: `${cap(sunShort(phrase, mood))}: con il freddo all’ombra si gela.`, short: sunShort(phrase, mood) });
    } else if (mood === 'ombra') {
      sunScore = 1 - frac;
      if (wooded) reasons.push({ kind: 'ok', title: 'All’ombra del bosco', text: 'Nel bosco si sta più freschi.' });
      else if (frac <= 0.35) reasons.push({ kind: 'ok', title: 'All’ombra nelle ore calde', text: `${cap(phrase === 'in ombra tutto il giorno' ? phrase : `sole ${phrase}`)}.` });
      else if (frac < 0.65) reasons.push({ kind: 'warn', title: 'Mezza giornata al sole', text: `Sole ${phrase}: scegli le ore all’ombra.` });
      else reasons.push({ kind: 'bad', title: 'Al sole nelle ore calde', text: `Sole ${phrase}: con il caldo si soffre.`, short: sunShort(phrase, mood) });
    } else {
      sunScore = 0.6 + 0.4 * (1 - Math.abs(frac - 0.5) * 2);
      reasons.push({ kind: 'ok', title: wooded ? 'Nel bosco' : cap(`sole ${phrase}`), text: wooded ? 'Poco sole e ombra fresca: con queste temperature va bene.' : 'Temperature miti: vanno bene sole e ombra.' });
    }
    score = 0.35 + 0.65 * sunScore;
  } else {
    score = 0.35 + 0.65 * 0.5;
  }

  // Temperatura alla quota del posto (com'è davvero, anche se si è scelto sole o ombra a mano)
  if (tmax !== null) {
    const where = Number.isFinite(place.altitude) ? ` a ${place.altitude} m` : '';
    const sunny = frac !== null && frac >= 0.5;
    const feel = moodFor(tmax, day);
    let kind = 'ok', text;
    if (feel === 'sole') {
      text = sunny ? `Minima ${round(tmin ?? tmax)}°: al sole si sta bene.` : `Minima ${round(tmin ?? tmax)}°: all’ombra fa freddo.`;
      if (!sunny) kind = 'warn';
    } else if (feel === 'ombra') {
      text = sunny ? 'Al sole farà caldo: meglio le prime ore.' : 'All’ombra si sta meglio.';
      if (sunny) kind = 'warn';
    } else {
      text = 'Temperature buone per arrampicare.';
    }
    reasons.push({ kind, title: `${round(tmax)}° di massima${where}`, text });
  }

  // Pioggia dei giorni prima: all'ombra la roccia asciuga piano, al sole in poche ore
  const wet = weather?.wet;
  const shaded = wooded || (frac !== null && frac < 0.4);
  const sunny = !shaded && frac !== null;
  const rd = place.rockDay;
  if (rd) {
    // Calcolo ora per ora (metodo di Grip Conditions): sostituisce la stima con la pioggia
    const r = rockReasons(rd, { today, day: date === today ? 'oggi' : 'domani', seep: place.seep });
    score += r.delta;
    reasons.push(...r.reasons);
    chips.push(...r.chips);
    // Oggi, a ore migliori già passate: la scheda resta uguale, ma prima le falesie ancora buone
    if (date === today && Number.isFinite(nowMin) && rd.window && nowMin >= rd.window.to * 60) {
      score -= 0.25;
      reasons.push({ kind: 'warn', title: 'Ore migliori già passate', text: `Oggi le ore migliori per la roccia erano dalle ${rd.window.from} alle ${rd.window.to}.` });
    }
  } else if (wet) {
    const when = wet.last ? whenText(wet.last, today) : 'nei giorni prima';
    const mm = String(wet.mm).replace('.', ',');
    const since = `${mm} mm di pioggia nei due giorni prima${wet.last ? `, l’ultima ${when}` : ''}`;
    const dry = text => { reasons.push({ kind: 'ok', title: 'Roccia asciutta', text }); chips.push({ kind: 'dry', text: 'Asciutta' }); };
    if (wet.mm < 1) {
      dry('Niente pioggia nei due giorni prima.');
    } else if (wet.mm < 4) {
      if (shaded) { score -= 0.12; reasons.push({ kind: 'warn', title: 'Forse umida', text: `Un po’ di pioggia ${when}: all’ombra la roccia asciuga piano.` }); chips.push({ kind: 'wet', text: 'Forse umida' }); }
      else { score -= 0.03; dry(`Poca pioggia ${when}: al sole asciuga presto.`); }
    } else if (shaded) {
      score -= 0.3;
      reasons.push({ kind: 'bad', title: 'Roccia forse bagnata', text: `${since}: all’ombra asciuga piano.`, short: 'roccia forse bagnata' });
      chips.push({ kind: 'wet', text: 'Forse bagnata' });
    } else if (sunny && wet.last !== shift(date, -1)) {
      // al sole, e il giorno prima non è piovuto: ormai è asciutta
      score -= 0.03;
      dry(`${since}: al sole ormai è asciutta.`);
    } else {
      score -= 0.12;
      reasons.push({ kind: 'warn', title: 'Roccia forse umida', text: `${since}: al sole asciuga prima, ma controlla.` });
      chips.push({ kind: 'wet', text: 'Forse umida' });
    }
  }

  // Periodo consigliato dalla guida
  const fits = inSeason(season, day);
  if (fits === true && season.months.length < 12) {
    score += 0.1;
    reasons.push({ kind: 'ok', title: 'Stagione giusta', text: `La guida la consiglia ${season.label}.` });
  } else if (fits === false && !season.closed) {
    score -= 0.45;
    reasons.push({ kind: 'bad', title: 'Fuori stagione', text: `La guida la consiglia ${season.label}.`, short: `la guida la consiglia ${season.label}` });
  } else if (season.closed && !closed) {
    reasons.push({ kind: 'bad', title: 'Non praticabile', text: 'Lo dice la guida.', short: 'non praticabile' });
  }

  // Vento forte: si sente soprattutto sulle vie lunghe
  if (weather && (weather.wind ?? 0) >= WINDY && place.type === 'multipitch') {
    score -= 0.1;
    reasons.push({ kind: 'warn', title: 'Vento forte', text: `${round(weather.wind)} km/h di vento: in parete e in cresta si sente.` });
  }

  // Avvicinamento
  const walk = approachMinutes(place.approach);
  if (place.approach) {
    const text = /^\d/.test(place.approach.trim()) ? `${place.approach.trim()} a piedi` : cap(place.approach.trim());
    chips.push({ kind: 'walk', text });
    if (walk !== null && walk > 20) score -= Math.min(0.12, ((walk - 20) / 10) * 0.03);
    const from = place.parking ? `Dal ${place.parking}` : 'Dal parcheggio';
    reasons.push({ kind: walk !== null && walk > 45 ? 'warn' : 'ok', title: text, text: walk !== null && walk > 45 ? `${from}: avvicinamento lungo, parti presto.` : `${from}.` });
  }

  // Le vie adatte a chi guarda (vedi fitPlaces): più stelle, più in alto
  const fit = place.fit;
  if (fit) {
    score += fit.bonus;
    if (fit.easy) reasons.push({ kind: 'warn', title: 'Solo vie più facili del tuo grado', text: 'Quelle del tuo grado le hai già fatte, o qui non ci sono.' });
    else if (place.type === 'falesia' && fit.count) reasons.push({ kind: 'ok', title: fit.count === 1 ? '1 via da provare' : `${fit.count} vie da provare`, text: fit.level ? 'Del tuo grado o poco più, prima le più belle.' : 'Prima le più belle.' });
  }

  if (stormy(weather)) score -= 0.15;
  if (closed || season.closed) score = Math.min(score, 0);
  const verdict = closed || season.closed ? 'no' : score >= 0.85 ? 'ottima' : score >= 0.65 ? 'buona' : 'no';
  // Prima i motivi contrari, poi quelli a favore
  const order = { bad: 0, warn: 1, ok: 2 };
  if (verdict === 'no') reasons.sort((a, b) => order[a.kind] - order[b.kind]);
  return { place, score, verdict, mood, info, frac, chips, reasons };
}

// --- Condizioni della roccia (metodo di Grip Conditions, src/lib/rock-conditions.js) ----

/** Il calcolo ora per ora per un posto, con il meteo orario della zona portato alla sua quota */
export function placeSimulation(place, weather, now = Date.now()) {
  if (!weather?.hours?.length) return null;
  const dz = Number.isFinite(place.altitude) && Number.isFinite(weather.elevation) ? place.altitude - weather.elevation : 0;
  const hours = hoursAtAltitude(weather.hours, dz);
  const elevation = Number.isFinite(place.altitude) ? place.altitude : weather.elevation;
  return simulateWall({ ...weather, hours }, { lat: place.lat, lng: place.lng, az: place.az, tilt: place.tilt, elevation, rock: place.rock, hz: place.hz }, now);
}

/**
 * Le condizioni di un giorno per il giudizio e la finestra del perché: dayConditions con
 * le ore da fromHour in poi (oggi: da adesso), la pioggia dei tre giorni prima e fino a che
 * ora c'è condensa al mattino. null se quel giorno non c'è o non restano ore di luce.
 */
export function rockDay(sim, date, fromHour = null) {
  if (!sim) return null;
  const list = Number.isFinite(fromHour) ? sim.filter(h => h.date !== date || h.hour >= fromHour) : sim;
  const day = dayConditions(list, date);
  if (!day) return null;
  let condUntil = null;
  for (const h of day.hours) { if (h.factors.cond < 0.6) condUntil = h.hour + 1; else break; }
  // la striscia colorata: tutte le ore di luce del giorno (anche quelle già passate)
  const strip = sim.filter(h => h.date === date && h.daylight);
  return { ...day, before: rainSince(sim, date), condUntil, strip };
}

/**
 * La frase sul giorno migliore per la roccia (pagina della falesia), partendo da oggi.
 * days: [{ i (0 = oggi), label («Oggi», «Domani», «Venerdì»), rd: { verdict, score, window } }]
 *  «Oggi perfetta dalle 9 alle 12; domani ancora meglio, dalle 11 alle 14.»
 *  «Oggi accettabile dalle 9 alle 12; meglio domani, dalle 11 alle 14.»
 *  «Meglio domani, dalle 10 alle 15.» (oggi niente)
 * Un altro giorno si nomina solo se è davvero meglio: giudizio migliore o almeno 5 punti in più.
 */
export function bestRockText(days) {
  const good = days.filter(d => d.rd?.window && d.rd.verdict !== 'no');
  if (!good.length) return `${days.length === 1 ? days[0].label : `Nei prossimi ${days.length} giorni`} nessuna finestra buona per la roccia.`;
  const when = d => `dalle ${d.rd.window.from} alle ${d.rd.window.to}`;
  const name = d => d.label.toLowerCase();
  const best = good.reduce((a, d) => (d.rd.score > a.rd.score ? d : a), good[0]);
  const today = good.find(d => d.i === 0);
  if (!today) return `${best.rd.verdict === 'perfect' ? 'Meglio' : 'Accettabile'} ${name(best)}, ${when(best)}.`;
  const first = `Oggi ${today.rd.verdict === 'perfect' ? 'perfetta' : 'accettabile'} ${when(today)}`;
  const better = best !== today && (best.rd.score >= today.rd.score + 5 || (best.rd.verdict === 'perfect' && today.rd.verdict !== 'perfect'));
  if (!better) return `${first}.`;
  return today.rd.verdict === 'perfect'
    ? `${first}; ${name(best)} ancora meglio, ${when(best)}.`
    : `${first}; meglio ${name(best)}, ${when(best)}.`;
}

const LIMITS = {
  wet: 'roccia umida o bagnata', cond: 'condensa e umidità', wind: 'vento', frost: 'gelo', snow: 'neve',
  rain: 'pioggia', rainp: 'pioggia probabile',
};
/** Il fattore che limita, in parole (per la temperatura: troppo freddo o troppo caldo) */
export function limitText(day) {
  if (!day?.limiting) return '';
  if (day.limiting === 'wet' && day.wetState) return `roccia ${day.wetState}`;
  if (day.limiting !== 'temp') return LIMITS[day.limiting] || '';
  const hours = day.window ? day.hours.filter(h => h.hour >= day.window.from && h.hour < day.window.to) : day.hours;
  const t = hours.reduce((a, h) => a + h.rockT, 0) / hours.length;
  return t < 10 ? 'roccia fredda' : 'roccia troppo calda';
}
const hh = h => `${h}`;
/** Quando è finita l'ultima pioggia: la riga dell'ora che inizia alle h va fino alle h+1.
 *  «ieri alle 17», «oggi all’una», «sabato a mezzanotte» */
export function rainEndText(last, today) {
  const end = last.hour + 1;
  const at = end >= 24 ? 'a mezzanotte' : end === 1 ? 'all’una' : `alle ${end}`;
  return `${whenText(last.date, today)} ${at}`;
}
/** Aderenza in una parola (Grip index di Grip Conditions): «ottima», «buona», «discreta»… */
export const gripWord = v => ({ ottimo: 'ottima', buono: 'buona', discreto: 'discreta', scarso: 'scarsa', nullo: 'nulla' }[gripBand(v)]);
const range = w => `dalle ${hh(w.from)} alle ${hh(w.to)}`;

/** Motivi ed etichette delle condizioni della roccia → { reasons, chips, delta (sul punteggio) } */
export function rockReasons(rd, { today, day: dayWord = 'oggi', seep = null } = {}) {
  const reasons = [], chips = [];
  let delta = 0;
  const b = rd.before;
  const mm = b && b.mm >= 0.2 ? `${String(b.mm).replace('.', ',')} mm di pioggia nei tre giorni prima${b.last ? `, l’ultima ${rainEndText(b.last, today)}` : ''}` : '';
  // Roccia asciutta o bagnata
  if (rd.allDry) {
    chips.push({ kind: 'dry', text: 'Asciutta' });
    reasons.push({ kind: 'ok', title: 'Roccia asciutta', text: mm ? `${mm}: ormai è asciutta.` : 'Niente pioggia nei giorni prima.' });
  } else if (rd.dryFrom !== null) {
    chips.push({ kind: 'dry', text: `Asciutta dalle ${hh(rd.dryFrom)}` });
    reasons.push({ kind: 'warn', title: `Asciutta dalle ${hh(rd.dryFrom)}`, text: mm ? `${mm}: prima non è ancora asciutta.` : 'Prima è umida (condensa o rugiada della notte).' });
  } else if (rd.dryUntil !== null) {
    chips.push({ kind: 'dry', text: `Asciutta fino alle ${hh(rd.dryUntil)}` });
    reasons.push({ kind: 'warn', title: `Asciutta fino alle ${hh(rd.dryUntil)}`, text: 'Poi torna umida (pioggia o umidità della sera).' });
  } else {
    const word = rd.wetState === 'bagnata' ? 'bagnata' : 'umida';
    chips.push({ kind: 'wet', text: word === 'bagnata' ? 'Bagnata' : 'Umida' });
    reasons.push({ kind: 'bad', title: `Roccia ${word}`, text: `${mm ? `${mm}: ` : ''}secondo il calcolo ${dayWord} non asciuga.`, short: `roccia ${word}` });
  }
  if (rd.condUntil !== null && rd.dryFrom === null) {
    reasons.push({ kind: 'warn', title: `Condensa fino alle ${hh(rd.condUntil)}`, text: 'L’aria è vicina al punto di rugiada: la roccia fredda può «sudare».' });
  }
  // Verdetto del giorno: le 3 ore migliori
  const why = limitText(rd);
  const window = hours => hours.filter(h => h.hour >= rd.window.from && h.hour < rd.window.to);
  if (rd.verdict === 'perfect') {
    delta = 0.1;
    const w = window(rd.hours);
    const t = w.map(h => Math.round(h.rockT));
    reasons.push({ kind: 'ok', title: `Condizioni perfette ${range(rd.window)}`, text: `Roccia a ${Math.min(...t)}–${Math.max(...t)}°, aderenza ${gripWord(rd.grip.value)} (la migliore alle ${hh(rd.grip.hour)}).` });
  } else if (rd.verdict === 'ok') {
    delta = -0.05;
    reasons.push({ kind: 'warn', title: `Condizioni accettabili ${range(rd.window)}`, text: why ? `Il limite: ${why}. Aderenza ${gripWord(rd.grip.value)}.` : `Aderenza ${gripWord(rd.grip.value)}.` });
  } else {
    delta = -0.45;
    reasons.push({ kind: 'bad', title: 'Condizioni: no', text: `Non ci sono 3 ore di fila buone${why ? `: ${why}` : ''}.`, short: why || 'condizioni della roccia' });
  }
  // Calcare dopo tanta pioggia: colate e buchi gocciolano anche con la parete asciutta
  if (seep) {
    chips.push({ kind: 'drip', text: 'Controlla le colate' });
    reasons.push({ kind: 'warn', title: 'Controlla le colate', text: `${seepText(seep)} Colate e buchi possono gocciolare per giorni anche con la parete asciutta: il calcolo non li vede.` });
  }
  // nella finestra del perché i motivi della roccia stanno nel loro riquadro
  for (const r of reasons) r.rock = true;
  return { reasons, chips, delta };
}

/** «Negli ultimi 3 giorni sono caduti 38 mm.» */
export const seepText = seep => `Negli ultimi ${seep.days} giorni sono caduti ${String(Math.round(seep.mm))} mm.`;

// --- Le vie adatte a chi guarda ---------------------------------------------------------
/** Mezzi gradi sotto e sopra la via più difficile spuntata: con un 6b+, dal 6a al 6c */
export const BELOW = 3;
export const ABOVE = 2;

/**
 * Livello di chi guarda fra questi posti (falesie e vie lunghe si contano a parte):
 * la via più difficile spuntata → { max, from, to } (indici della scala dei gradi), o null
 */
export function climberLevel(places, done) {
  let max = null;
  for (const p of places) {
    for (const c of p.climbs || []) if (done.has(c.id) && Number.isFinite(c.g)) max = max === null ? c.g : Math.max(max, c.g);
  }
  return max === null ? null : { max, from: Math.max(0, max - BELOW), to: max + ABOVE };
}

const byStars = (a, b) => b.stars - a.stars || (b.g ?? -1) - (a.g ?? -1) || String(a.name).localeCompare(String(b.name), 'it');

/**
 * Le vie adatte di ogni posto: niente vie già fatte (se non includeDone), quelle del livello
 * (se c'è) e, se un posto non ne ha, quelle più facili; prima le più belle.
 * → { places: i posti rimasti, ognuno con fit: { climbs (le prime 3), count, easy, bonus, level },
 *     done: posti tolti perché già fatti, hard: posti tolti perché più difficili }
 */
export function fitPlaces(places, { done = new Set(), includeDone = false, level = null, show = 3 } = {}) {
  const out = [];
  let doneOut = 0, hardOut = 0;
  for (const p of places) {
    const climbs = p.climbs || [];
    if (!climbs.length) { out.push(p); continue; }
    const graded = climbs.filter(c => (level ? Number.isFinite(c.g) : c.g !== null || p.type !== 'falesia'));
    const inRange = level ? graded.filter(c => c.g >= level.from && c.g <= level.to) : graded;
    const open = list => (includeDone ? list : list.filter(c => !done.has(c.id)));
    let picked = open(inRange);
    let easy = false;
    if (!picked.length && level) {
      picked = open(graded.filter(c => c.g < level.from));
      easy = picked.length > 0;
    }
    if (!picked.length) {
      // ci sarebbero vie adatte, ma sono già fatte? altrimenti sono tutte più difficili
      const suitable = inRange.length > 0 || (!!level && graded.some(c => c.g < level.from));
      if (suitable && !includeDone) doneOut++;
      else hardOut++;
      continue;
    }
    picked = [...picked].sort(byStars);
    const top = picked.slice(0, show);
    const stars = top.reduce((n, c) => n + c.stars, 0) / top.length;
    const bonus = 0.15 * (stars / 5) - (easy ? 0.15 : 0);
    out.push({ ...p, fit: { climbs: top, count: picked.length, easy, bonus, level: !!level } });
  }
  return { places: out, done: doneOut, hard: hardOut };
}

/** I motivi per rimandare, in una riga: «nel bosco, poco sole; la guida la consiglia d’estate» */
export const laterText = ev => [...new Set(ev.reasons.filter(r => r.kind === 'bad' && r.short).map(r => r.short))].slice(0, 2).join('; ');

/**
 * Proposte per il giorno scelto.
 * → { mood, picks: le migliori (al massimo 3), later: quelle da rimandare, con un motivo
 *     chiaro (al massimo 3), late: oggi resta meno di un'ora per arrampicare, dark: oggi la
 *     luce utile è finita, storm, windy }
 */
export function suggest(places, ctx, { picks = 3, later = 3 } = {}) {
  const evals = places.map(p => evaluate(p, ctx));
  const ranked = evals
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.score - a.e.score || a.i - b.i)
    .map(x => x.e);
  const top = ranked.filter(e => e.verdict !== 'no').slice(0, picks);
  const rest = ranked
    .filter(e => e.verdict === 'no' && e.reasons.some(r => r.kind === 'bad'))
    .sort((a, b) => a.score - b.score)
    .slice(0, later);
  const weather = ctx.weather;
  const tmax = weather?.tmax ?? null;
  const mood = ctx.prefer === 'sole' || ctx.prefer === 'ombra' ? ctx.prefer : moodFor(tmax, ctx.day);
  // Oggi è quasi sera: meno di un'ora di luce utile
  // Oggi è già buio (o comunque finita la luce utile): per oggi non c'è più niente da proporre
  let late = false, dark = false;
  if (Number.isFinite(ctx.nowMin)) {
    const ref = evals.find(e => e.info)?.info;
    const end = Math.min(WINDOW[1], ref?.sunset ?? WINDOW[1]);
    late = end - ctx.nowMin < LATE;
    dark = ctx.nowMin >= end;
  }
  return { mood, picks: top, later: rest, late, dark, storm: stormy(weather), windy: !!weather && (weather.wind ?? 0) >= WINDY };
}

/** Frase in cima, in poche parole: «Freddo: pareti al sole». Sta in una riga con il bottone
 *  per cambiarlo (le temperature sono già nel bottone del meteo sopra la mappa). */
export function moodText({ mood, prefer = 'auto', weather = null, day }) {
  if (prefer === 'sole') return 'Cerchi il sole';
  if (prefer === 'ombra') return 'Cerchi l’ombra';
  if (!weather) {
    const s = seasonOf(day);
    return mood === 'sole' ? `Senza meteo: pareti al sole, come si fa ${SEASON_IN[s]}`
      : mood === 'ombra' ? `Senza meteo: pareti all’ombra, come si fa ${SEASON_IN[s]}`
        : 'Senza meteo: le pareti migliori per la stagione';
  }
  if (mood === 'sole') return 'Freddo: pareti al sole';
  if (mood === 'ombra') return 'Caldo: pareti all’ombra';
  return 'Temperature miti: sole e ombra vanno bene';
}

export { clock };
