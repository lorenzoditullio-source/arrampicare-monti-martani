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
  };
}

/**
 * Riepilogo degli ultimi `days` giorni (fino a `now`): totali di tutte le stazioni, una voce per
 * stazione e la correzione suggerita (null se è piovuto troppo poco per dirlo).
 */
export function summarizeStations(rows, now = new Date(), days = SUMMARY_DAYS) {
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
    .map(l => ({ name: names.filter(n => n === l[0].s).length > 1 ? `${l[0].s} (${l[0].la.toFixed(3)})` : l[0].s, ...tally(l) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const total = tally(recent);
  const hoursSeen = recent.map(r => r.h).sort();
  const enough = total.obs >= MIN_RAIN_MM && total.rainyObs >= MIN_RAINY_HOURS && total.mod > 0;
  return {
    updated: now.toISOString(),
    days,
    from: hoursSeen[0] || null,
    to: hoursSeen[hoursSeen.length - 1] || null,
    total,
    stations,
    suggested: enough ? nearestFactor(total.obs / total.mod) : null,
  };
}

const factorLabel = f => RAIN_FACTORS.find(x => x.value === f)?.label || `×${f}`;
const dayIt = h => { const [y, m, d] = h.slice(0, 10).split('-'); return `${Number(d)}/${Number(m)}/${y}`; };
const num = v => String(v).replace('.', ',');

/**
 * Testi per l'editor dal riepilogo: { period, rain, hours, temp, advice, suggested } oppure null
 * se non c'è ancora niente. `current`: correzione scelta ora nella guida.
 */
export function stationsText(sum, current = 1) {
  if (!sum?.total || !sum.from) return null;
  const t = sum.total;
  const n = sum.stations?.length || 0;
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
