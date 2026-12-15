// Stazioni meteo vere a confronto con il modello delle condizioni della roccia.
//
// Due volte a settimana il workflow «Stazioni meteo» (tools/stazioni-meteo.mjs) scarica da
// MeteoHub (Agenzia ItaliaMeteo, dati aperti CC BY) le misure delle stazioni vicine al centro
// della mappa e, per gli stessi punti e le stesse ore, il modello di Open-Meteo usato dalla
// guida. Le salva nel ramo «stazioni-meteo» (un file per mese, una riga per stazione e ora) e
// scrive il riepilogo che l'editor mostra sotto «Correzione della pioggia».
//
// Ore in UTC, «ora che finisce»: la riga delle 09 ha la pioggia caduta fra le 08 e le 09 (come
// la pioggia oraria di Open-Meteo) e temperatura e umidità misurate alle 09.
import { RAIN_FACTORS } from './rock-conditions.js';

export const STATIONS_BRANCH = 'stazioni-meteo';
export const STATIONS_SUMMARY = 'riepilogo.json';
export const METEOHUB = 'https://meteohub.agenziaitaliameteo.it/api/observations';
export const MODEL_API = 'https://historical-forecast-api.open-meteo.com/v1/forecast';
/** giorni scaricati a ogni giro (MeteoHub tiene aperti circa gli ultimi 10) */
export const FETCH_DAYS = 9;
/** giorni considerati nel riepilogo */
export const SUMMARY_DAYS = 60;
/** ora piovosa: almeno 0,2 mm (come la soglia del calcolo della roccia) */
export const RAINY_MM = 0.2;
/** distanza dal centro della mappa, in gradi (circa 13 km) */
export const BOX = { lat: 0.12, lng: 0.16 };
/** dati minimi per suggerire una correzione */
export const MIN_RAIN_MM = 15;
export const MIN_RAINY_HOURS = 8;

const round = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
const pad = n => String(n).padStart(2, '0');

/** «2026-12-14T09»: ora UTC di un Date */
export const hourKey = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}`;
const parseUtc = s => new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);

/** Rettangolo attorno al centro della mappa per la ricerca delle stazioni */
export function stationBox({ lat, lng }) {
  return {
    latmin: round(lat - BOX.lat, 3), latmax: round(lat + BOX.lat, 3),
    lonmin: round(lng - BOX.lng, 3), lonmax: round(lng + BOX.lng, 3),
  };
}

/** Indirizzo MeteoHub per 12 ore che iniziano a `start` (Date in UTC, ore 00 o 12) */
export function meteoHubUrl(network, center, start) {
  const day = start.toISOString().slice(0, 10);
  const h = pad(start.getUTCHours());
  const end = pad(start.getUTCHours() + 11);
  const p = new URLSearchParams({
    q: `license:CCBY_COMPLIANT;reftime:>=${day} ${h}:00,<=${day} ${end}:59`,
    networks: network,
  });
  const box = stationBox(center);
  for (const k of ['lonmin', 'lonmax', 'latmin', 'latmax']) p.set(k, String(box[k]));
  return `${METEOHUB}?${p}`;
}

/** Indirizzo Open-Meteo (modello della guida, già archiviato) per più punti insieme */
export function modelUrl(points, startDay, endDay) {
  const p = new URLSearchParams({
    latitude: points.map(s => s.la.toFixed(4)).join(','),
    longitude: points.map(s => s.lo.toFixed(4)).join(','),
    start_date: startDay,
    end_date: endDay,
    hourly: 'temperature_2m,relative_humidity_2m,precipitation',
    timezone: 'GMT',
  });
  return `${MODEL_API}?${p}`;
}

/** Durata in minuti di una misura di pioggia dal trange di MeteoHub («1,0,60» = 1 minuto) */
function rainMinutes(trange) {
  const [kind, , secs] = String(trange).split(',').map(Number);
  return kind === 1 && secs > 0 ? secs / 60 : 0;
}

/**
 * Risposte MeteoHub → Map «nome|lat|lon» → { s, la, lo, hours: Map(ora → { po, to, uo }) }.
 * Pioggia solo per le ore complete (almeno 55 minuti di misure), temperatura (°C) e umidità
 * all'ora esatta. Le stazioni senza pioggia né temperatura (es. solo livello del fiume) restano fuori.
 */
export function parseMeteoHub(responses) {
  const stations = new Map();
  const minutes = new Map();
  for (const json of responses) {
    for (const st of json?.data || []) {
      const name = (st.stat?.details || []).find(d => d.var === 'B01019')?.val;
      const la = Number(st.stat?.lat);
      const lo = Number(st.stat?.lon);
      if (!name || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
      const id = `${name}|${la}|${lo}`;
      for (const prod of st.prod || []) {
        const rainStep = prod.var === 'B13011' ? rainMinutes(prod.trange) : 0;
        if (!rainStep && !['B12101', 'B13003'].includes(prod.var)) continue;
        if (!rainStep && prod.trange !== '254,0,0') continue;
        for (const v of prod.val || []) {
          if (!Number.isFinite(v?.val) || !v.ref) continue;
          const t = parseUtc(v.ref);
          if (Number.isNaN(t.getTime())) continue;
          if (!stations.has(id)) stations.set(id, { s: name, la, lo, hours: new Map() });
          const hours = stations.get(id).hours;
          if (rainStep) {
            // l'orario è la fine della misura: (08:00, 09:00] → ora delle 09
            const end = new Date(t.getTime() - 1);
            end.setUTCMinutes(0, 0, 0);
            end.setUTCHours(end.getUTCHours() + 1);
            const k = hourKey(end);
            const row = hours.get(k) || {};
            row.rain = (row.rain || 0) + v.val;
            hours.set(k, row);
            minutes.set(`${id}|${k}`, (minutes.get(`${id}|${k}`) || 0) + rainStep);
          } else if (t.getUTCMinutes() === 0) {
            const k = hourKey(t);
            const row = hours.get(k) || {};
            if (prod.var === 'B12101') row.to = round(v.val - 273.15);
            else row.uo = round(v.val, 0);
            hours.set(k, row);
          }
        }
      }
    }
  }
  for (const [id, st] of stations) {
    for (const [k, row] of st.hours) {
      if (row.rain !== undefined) {
        if ((minutes.get(`${id}|${k}`) || 0) >= 55) row.po = round(row.rain, 2);
        delete row.rain;
      }
      if (row.po === undefined && row.to === undefined && row.uo === undefined) st.hours.delete(k);
    }
    if (!st.hours.size) stations.delete(id);
  }
  return stations;
}

/** Risposta Open-Meteo (uno o più punti, nell'ordine di `points`) → Map «nome|lat|lon» → Map(ora → { pm, tm, um }) */
export function parseModel(json, points) {
  const list = Array.isArray(json) ? json : [json];
  const out = new Map();
  points.forEach((st, i) => {
    const h = list[i]?.hourly;
    if (!h?.time) return;
    const hours = new Map();
    h.time.forEach((t, j) => {
      hours.set(t.slice(0, 13), {
        pm: round(h.precipitation?.[j], 2),
        tm: round(h.temperature_2m?.[j]),
        um: round(h.relative_humidity_2m?.[j], 0),
      });
    });
    out.set(`${st.s}|${st.la}|${st.lo}`, hours);
  });
  return out;
}

/** Misure + modello → righe { h, s, la, lo, po, pm, to, tm, uo, um } (null dove manca il dato) */
export function joinRows(stations, model) {
  const rows = [];
  for (const [id, st] of stations) {
    const m = model.get(id) || new Map();
    for (const [h, o] of st.hours) {
      const p = m.get(h) || {};
      rows.push({
        h, s: st.s, la: st.la, lo: st.lo,
        po: o.po ?? null, pm: p.pm ?? null,
        to: o.to ?? null, tm: p.tm ?? null,
        uo: o.uo ?? null, um: p.um ?? null,
      });
    }
  }
  return rows;
}

const rowKey = r => `${r.h}|${r.s}|${r.la}|${r.lo}`;

/** Righe JSON (una per riga) → oggetti; ignora le righe rovinate */
export function parseRows(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r.h === 'string' && typeof r.s === 'string') out.push(r);
    } catch { /* riga rovinata */ }
  }
  return out;
}

/** File del mese di un'ora: «2026-12.jsonl» */
export const monthFile = h => `${h.slice(0, 7)}.jsonl`;

/**
 * Unisce le righe nuove a quelle già salvate (per file del mese): una riga per stazione e ora,
 * la nuova vince ma non cancella un dato che c'era. → Map(file → testo)
 */
export function mergeRows(existing, fresh) {
  const byKey = new Map();
  for (const r of existing) byKey.set(rowKey(r), r);
  for (const r of fresh) {
    const old = byKey.get(rowKey(r));
    if (!old) { byKey.set(rowKey(r), r); continue; }
    const merged = { ...old };
    for (const [k, v] of Object.entries(r)) if (v !== null && v !== undefined) merged[k] = v;
    byKey.set(rowKey(r), merged);
  }
  const files = new Map();
  for (const r of [...byKey.values()].sort((a, b) => rowKey(a).localeCompare(rowKey(b)))) {
    const f = monthFile(r.h);
    files.set(f, `${files.get(f) || ''}${JSON.stringify(r)}\n`);
  }
  return files;
}

/** Correzione della pioggia più vicina a un rapporto misurata/modello (fra quelle della guida) */
export function nearestFactor(ratio) {
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  let best = RAIN_FACTORS[0].value;
  for (const { value } of RAIN_FACTORS) if (Math.abs(Math.log(value / ratio)) < Math.abs(Math.log(best / ratio))) best = value;
  return best;
}

function tally(rows) {
  const t = { hours: 0, obs: 0, mod: 0, rainyObs: 0, rainyMod: 0, hits: 0, tHours: 0, tDiff: 0, uHours: 0, uDiff: 0 };
  for (const r of rows) {
    if (Number.isFinite(r.po) && Number.isFinite(r.pm)) {
      t.hours += 1;
      t.obs += r.po;
      t.mod += r.pm;
      const wo = r.po >= RAINY_MM;
      const wm = r.pm >= RAINY_MM;
      if (wo) t.rainyObs += 1;
      if (wm) t.rainyMod += 1;
      if (wo && wm) t.hits += 1;
    }
    if (Number.isFinite(r.to) && Number.isFinite(r.tm)) { t.tHours += 1; t.tDiff += r.tm - r.to; }
    if (Number.isFinite(r.uo) && Number.isFinite(r.um)) { t.uHours += 1; t.uDiff += r.um - r.uo; }
  }
  return {
    hours: t.hours,
    obs: round(t.obs),
    mod: round(t.mod),
    ratio: t.mod > 0 ? round(t.obs / t.mod, 2) : null,
    rainyObs: t.rainyObs,
    rainyMod: t.rainyMod,
    hits: t.hits,
    tBias: t.tHours ? round(t.tDiff / t.tHours) : null,
    uBias: t.uHours ? round(t.uDiff / t.uHours, 0) : null,
    tHours: t.tHours,
    uHours: t.uHours,
  };
}

/** Totali e correzione suggerita dalle sole stazioni usate (non in `exclude`) */
export function combineStations(stations, exclude = []) {
  const skip = new Set(exclude);
  const used = (stations || []).filter(s => !skip.has(s.name));
  const sum = f => used.reduce((a, s) => a + (s[f] || 0), 0);
  const wavg = (f, w) => { const n = sum(w); return n ? used.reduce((a, s) => a + (s[f] || 0) * (s[w] || 0), 0) / n : null; };
  const obs = sum('obs');
  const mod = sum('mod');
  const tBias = wavg('tBias', 'tHours');
  const uBias = wavg('uBias', 'uHours');
  const total = {
    hours: sum('hours'),
    obs: round(obs),
    mod: round(mod),
    ratio: mod > 0 ? round(obs / mod, 2) : null,
    rainyObs: sum('rainyObs'),
    rainyMod: sum('rainyMod'),
    hits: sum('hits'),
    tBias: tBias === null ? null : round(tBias),
    uBias: uBias === null ? null : round(uBias, 0),
    tHours: sum('tHours'),
    uHours: sum('uHours'),
  };
  const enough = total.obs >= MIN_RAIN_MM && total.rainyObs >= MIN_RAINY_HOURS && total.mod > 0;
  return { total, used: used.length, suggested: enough ? nearestFactor(obs / mod) : null };
}

/**
 * Riepilogo degli ultimi `days` giorni (fino a `now`): totali di tutte le stazioni, una voce per
 * stazione e la correzione suggerita (null se è piovuto troppo poco per dirlo).
 */
export function summarizeStations(rows, now = new Date(), days = SUMMARY_DAYS, exclude = []) {
  const from = hourKey(new Date(now.getTime() - days * 86400_000));
  const recent = rows.filter(r => r.h >= from);
  const byStation = new Map();
  for (const r of recent) {
    const k = `${r.s}|${r.la}|${r.lo}`;
    if (!byStation.has(k)) byStation.set(k, []);
    byStation.get(k).push(r);
  }
  const names = [...byStation.values()].map(l => l[0].s);
  const stations = [...byStation.values()]
    .map(l => ({ name: names.filter(n => n === l[0].s).length > 1 ? `${l[0].s} (${l[0].la.toFixed(3)})` : l[0].s, la: l[0].la, lo: l[0].lo, ...tally(l) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const { total, suggested } = combineStations(stations, exclude);
  const hoursSeen = recent.map(r => r.h).sort();
  return {
    updated: now.toISOString(),
    days,
    from: hoursSeen[0] || null,
    to: hoursSeen[hoursSeen.length - 1] || null,
    total,
    stations,
    exclude: stations.filter(s => exclude.includes(s.name)).map(s => s.name),
    suggested,
  };
}

const factorLabel = f => RAIN_FACTORS.find(x => x.value === f)?.label || `×${f}`;
const dayIt = h => { const [y, m, d] = h.slice(0, 10).split('-'); return `${Number(d)}/${Number(m)}/${y}`; };
const num = v => String(v).replace('.', ',');

/**
 * Testi per l'editor dal riepilogo: { period, rain, hours, temp, advice, suggested } oppure null
 * se non c'è ancora niente. `current`: correzione scelta ora nella guida.
 */
export function stationsText(sum, current = 1, exclude = null) {
  if (!sum?.total || !sum.from) return null;
  if (exclude) sum = { ...sum, ...combineStations(sum.stations, exclude) };
  const t = sum.total;
  const n = exclude ? sum.used : sum.stations?.length || 0;
  const out = {
    period: `Dal ${dayIt(sum.from)} al ${dayIt(sum.to)}, ${n} ${n === 1 ? 'stazione' : 'stazioni'}.`,
    rain: t.hours
      ? `Pioggia misurata ${num(t.obs)} mm, il modello ne stimava ${num(t.mod)} mm${t.ratio ? ` (misurata = ${num(t.ratio)} × modello)` : ''}.`
      : 'Ancora nessuna ora di pioggia confrontabile.',
    hours: t.rainyObs
      ? `Ore di pioggia: ${t.rainyObs} misurate, il modello ne ha prese ${t.hits} e ne ha segnate ${t.rainyMod - t.hits} in più.`
      : '',
    temp: [
      Number.isFinite(t.tBias) ? `temperatura del modello ${t.tBias > 0 ? '+' : ''}${num(t.tBias)} °C` : '',
      Number.isFinite(t.uBias) ? `umidità ${t.uBias > 0 ? '+' : ''}${t.uBias} punti` : '',
    ].filter(Boolean).join(', '),
    suggested: sum.suggested,
    advice: '',
  };
  if (out.temp) out.temp = `Rispetto alle stazioni: ${out.temp}.`;
  if (!sum.suggested) out.advice = `È piovuto ancora poco per suggerire una correzione (servono almeno ${MIN_RAIN_MM} mm e ${MIN_RAINY_HOURS} ore di pioggia).`;
  else if (sum.suggested === current) out.advice = `La correzione scelta («${factorLabel(current)}») va bene.`;
  else out.advice = `Le stazioni suggeriscono «${factorLabel(sum.suggested)}» (ora è «${factorLabel(current)}»).`;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Misure in diretta sul sito: il telefono chiede a MeteoHub (che risponde anche ai browser) gli
// ultimi 3 giorni di pioggia, temperatura e umidità delle stazioni vicine, in una sola richiesta.

/** ore di misure chieste: 3 giorni più un margine per la pioggia delle ultime 72 ore */
export const LIVE_HOURS = 74;
/** stazioni oltre questa distanza dal centro della mappa non si mostrano */
export const LIVE_MAX_KM = 16;
const LIVE_PRODUCTS = 'B13011 or B12101 or B13003';
const utcText = d => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;

/** Indirizzo MeteoHub delle ultime LIVE_HOURS ore fino a `now` */
export function liveUrl(network, center, now = new Date()) {
  const from = new Date(now.getTime() - LIVE_HOURS * 3600_000);
  const p = new URLSearchParams({
    q: `license:CCBY_COMPLIANT;reftime:>=${utcText(from)},<=${utcText(now)};product:${LIVE_PRODUCTS}`,
    networks: network,
  });
  const box = stationBox(center);
  for (const k of ['lonmin', 'lonmax', 'latmin', 'latmax']) p.set(k, String(box[k]));
  return `${METEOHUB}?${p}`;
}

/** Distanza in km fra due punti { lat, lng } */
export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Nome più leggibile: «S.Gemini» → «S. Gemini» */
const tidyName = s => String(s).replace(/\b([A-Z])\.(?=\S)/g, '$1. ').replace(/\s+/g, ' ').trim();

/**
 * Risposta MeteoHub → stazioni con le misure recenti, dalla più vicina al centro:
 * [{ id, name, lat, lng, km, r24, r72, lastRain, t, u, at }]. Pioggia in mm (null se la stazione
 * non la misura), lastRain = fine dell'ultima ora con almeno 0,2 mm (ms, null se non è piovuto),
 * t in °C e u in % le ultime misurate, at = ora dell'ultima misura (ms).
 */
export function parseLive(json, center, now = new Date()) {
  const t0 = now.getTime();
  const out = [];
  const seen = new Map();
  for (const st of json?.data || []) {
    const raw = (st.stat?.details || []).find(d => d.var === 'B01019')?.val;
    const lat = Number(st.stat?.lat);
    const lng = Number(st.stat?.lon);
    if (!raw || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const s = { lat, lng, r24: null, r72: null, lastRain: null, t: null, u: null, at: null, tAt: 0, uAt: 0 };
    const hours = new Map();
    for (const prod of st.prod || []) {
      const isRain = prod.var === 'B13011' && rainMinutes(prod.trange) > 0;
      if (!isRain && !(['B12101', 'B13003'].includes(prod.var) && prod.trange === '254,0,0')) continue;
      for (const v of prod.val || []) {
        if (!Number.isFinite(v?.val) || !v.ref) continue;
        const t = parseUtc(v.ref).getTime();
        if (!Number.isFinite(t) || t > t0 + 600_000) continue;
        s.at = Math.max(s.at || 0, t);
        if (isRain) {
          if (t > t0 - 72 * 3600_000) s.r72 = (s.r72 || 0) + v.val;
          else s.r72 = s.r72 || 0;
          if (t > t0 - 24 * 3600_000) s.r24 = (s.r24 || 0) + v.val;
          else s.r24 = s.r24 || 0;
          const end = new Date(t - 1);
          end.setUTCMinutes(0, 0, 0);
          const k = end.getTime() + 3600_000;
          hours.set(k, (hours.get(k) || 0) + v.val);
        } else if (prod.var === 'B12101' && t >= s.tAt) {
          s.tAt = t;
          s.t = round(v.val - 273.15);
        } else if (prod.var === 'B13003' && t >= s.uAt) {
          s.uAt = t;
          s.u = round(v.val, 0);
        }
      }
    }
    if (s.r72 === null && s.t === null) continue;
    for (const [k, mm] of hours) if (mm >= RAINY_MM - 1e-9 && k > (s.lastRain || 0)) s.lastRain = Math.min(k, t0);
    const km = distanceKm(center, { lat, lng });
    if (km > LIVE_MAX_KM) continue;
    out.push({
      id: `${raw}|${lat}|${lng}`,
      name: tidyName(raw),
      lat, lng,
      km: round(km),
      r24: s.r24 === null ? null : round(s.r24),
      r72: s.r72 === null ? null : round(s.r72),
      lastRain: s.lastRain,
      t: s.t,
      u: s.u,
      at: s.at,
    });
  }
  out.sort((a, b) => a.km - b.km);
  // stesso nome a meno di 1 km: è la stessa stazione registrata due volte, se ne tiene una
  // (completando le misure mancanti); più lontane: «S. Gemini», «S. Gemini 2»
  const kept = [];
  for (const s of out) {
    const twin = kept.find(k => k.base === s.name && distanceKm(k, s) < 1);
    if (twin) {
      for (const f of ['r24', 'r72', 'lastRain', 't', 'u', 'at']) if (twin[f] === null) twin[f] = s[f];
      continue;
    }
    const n = (seen.get(s.name) || 0) + 1;
    seen.set(s.name, n);
    kept.push({ ...s, base: s.name, name: n > 1 ? `${s.name} ${n}` : s.name });
  }
  return kept.map(({ base, ...s }) => s);
}

const ROME = 'Europe/Rome';
const dayKey = ms => new Intl.DateTimeFormat('en-CA', { timeZone: ROME, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const clock = ms => new Intl.DateTimeFormat('it-IT', { timeZone: ROME, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));

/** «oggi alle 9:00», «ieri alle 23:00», «lunedì alle 1:00» (ora italiana) */
export function whenText(ms, now = new Date()) {
  const today = dayKey(now.getTime());
  const yesterday = dayKey(now.getTime() - 86400_000);
  const d = dayKey(ms);
  const day = d === today ? 'oggi' : d === yesterday ? 'ieri'
    : new Intl.DateTimeFormat('it-IT', { timeZone: ROME, weekday: 'long' }).format(new Date(ms));
  return `${day} alle ${clock(ms)}`;
}

/** Ora di una misura: «10:00» */
export const clockText = ms => clock(ms);

/** «1,6 mm» */
export const mmText = v => (v === null || v === undefined ? '–' : `${num(round(v))} mm`);

/**
 * Frase in alto per un gruppo di stazioni: { headline, sub }.
 * Considera la pioggia di almeno 0,2 mm in un'ora.
 */
export function liveSummary(list, now = new Date()) {
  const rain = list.filter(s => s.r72 !== null);
  if (!rain.length) return null;
  const last = Math.max(0, ...rain.map(s => s.lastRain || 0));
  const max72 = rain.reduce((a, s) => (s.r72 > a.r72 ? s : a), rain[0]);
  const max24 = rain.reduce((a, s) => (s.r24 > a.r24 ? s : a), rain[0]);
  const hoursAgo = last ? (now.getTime() - last) / 3600_000 : Infinity;
  if (!last) return { headline: 'Asciutto da almeno 3 giorni', sub: 'Nessuna stazione ha misurato pioggia negli ultimi 3 giorni.' };
  if (hoursAgo <= 1) return { headline: 'Sta piovendo', sub: `Nelle ultime 24 ore fino a ${mmText(max24.r24)} (${max24.name}).` };
  if (hoursAgo < 24) {
    return { headline: `Ha piovuto ${whenText(last, now)}`, sub: `Nelle ultime 24 ore fino a ${mmText(max24.r24)} (${max24.name}).` };
  }
  const days = Math.floor(hoursAgo / 24);
  return {
    headline: days >= 2 ? `Asciutto da ${days} giorni` : 'Asciutto da più di 24 ore',
    sub: `Ultima pioggia ${whenText(last, now)}; in 3 giorni fino a ${mmText(max72.r72)} (${max72.name}).`,
  };
}
