// Stazioni meteo vere a confronto con il modello delle condizioni della roccia.
//
// Ogni 3 ore il workflow «Stazioni meteo» (tools/stazioni-meteo.mjs) scarica da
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
/** giorni scaricati al primo giro del giorno (MeteoHub tiene aperti circa gli ultimi 10) */
export const FETCH_DAYS = 9;
/** giorni scaricati negli altri giri (ogni 3 ore) */
export const QUICK_FETCH_DAYS = 2;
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
    hourly: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m',
    timezone: 'GMT',
  });
  return `${MODEL_API}?${p}`;
}

/** Un buco nelle misure di pioggia fino a tanti minuti (compreso il valore che lo chiude) si
 *  considera coperto: le stazioni mandano le misure a pacchetti di 10 minuti e, quando un
 *  pacchetto arriva a metà, l'ultimo valore porta anche la pioggia dei minuti mancanti. A San
 *  Gemini l'11/12/2026 mancavano i minuti dalle 06:51 alle 06:59 UTC e quello delle 07:00
 *  segnava 0,6 mm: il valore più alto di tutto il mese, nel momento di pioggia più forte. */
export const RAIN_GAP_MIN = 10;
/** Vento dell'ora: servono almeno tante misure ogni 10 minuti su 6 */
export const WIND_MIN_SAMPLES = 4;

/** Le stazioni con lo stesso nome a meno di tanti km sono la stessa stazione registrata due
 *  volte (a San Gemini due righe a 200 m, con le stesse misure): se ne tiene una */
export const TWIN_KM = 1;

/** Durata in minuti di una misura di pioggia dal trange di MeteoHub («1,0,60» = 1 minuto) */
function rainMinutes(trange) {
  const [kind, , secs] = String(trange).split(',').map(Number);
  return kind === 1 && secs > 0 ? secs / 60 : 0;
}

/**
 * Risposte MeteoHub → Map «nome|lat|lon» → { s, la, lo, hours: Map(ora → { po, to, uo, vo, go }) }.
 * Pioggia solo per le ore complete (almeno 55 minuti di misure; un buco fino a RAIN_GAP_MIN
 * minuti è coperto dal valore che lo chiude), temperatura (°C) e umidità all'ora esatta.
 * Vento (solo alcune stazioni, km/h): vo media delle misure ogni 10 minuti dell'ora che finisce
 * (almeno WIND_MIN_SAMPLES), go raffica più forte dell'ora.
 * Le stazioni senza pioggia né temperatura (es. solo livello del fiume) restano fuori.
 */
export function parseMeteoHub(responses) {
  const stations = new Map();
  const rainAt = new Map(); // «nome|lat|lon» → Map(istante ms → minuti della misura)
  for (const json of responses) {
    for (const st of json?.data || []) {
      const name = (st.stat?.details || []).find(d => d.var === 'B01019')?.val;
      const la = Number(st.stat?.lat);
      const lo = Number(st.stat?.lon);
      if (!name || !Number.isFinite(la) || !Number.isFinite(lo)) continue;
      const id = `${name}|${la}|${lo}`;
      for (const prod of st.prod || []) {
        const rainStep = prod.var === 'B13011' ? rainMinutes(prod.trange) : 0;
        const gust = prod.var === 'B11041' && prod.trange === '2,0,3600';
        if (!rainStep && !gust && !['B12101', 'B13003', 'B11002'].includes(prod.var)) continue;
        if (!rainStep && !gust && prod.trange !== '254,0,0') continue;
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
            if (!rainAt.has(id)) rainAt.set(id, new Map());
            rainAt.get(id).set(t.getTime(), rainStep);
          } else if (gust || prod.var === 'B11002') {
            // come la pioggia: (08:00, 09:00] → ora delle 09
            const end = new Date(t.getTime() - 1);
            end.setUTCMinutes(0, 0, 0);
            end.setUTCHours(end.getUTCHours() + 1);
            const k = hourKey(end);
            const row = hours.get(k) || {};
            if (gust) row.gust = Math.max(row.gust ?? 0, v.val);
            else { row.wsum = (row.wsum || 0) + v.val; row.wn = (row.wn || 0) + 1; }
            hours.set(k, row);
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
  // minuti coperti in ogni ora: ogni misura copre i suoi minuti e, dopo un buco breve, anche
  // quelli mancanti (ma non oltre l'inizio della sua ora)
  const minutes = new Map();
  for (const [id, times] of rainAt) {
    let prev = null;
    for (const t of [...times.keys()].sort((a, b) => a - b)) {
      const step = times.get(t);
      const since = prev === null ? step : (t - prev) / 60000;
      const end = new Date(t - 1);
      end.setUTCMinutes(0, 0, 0);
      const inHour = (t - end.getTime()) / 60000;
      const covered = Math.min(since > step && since <= RAIN_GAP_MIN ? since : step, inHour);
      end.setUTCHours(end.getUTCHours() + 1);
      const k = `${id}|${hourKey(end)}`;
      minutes.set(k, (minutes.get(k) || 0) + covered);
      prev = t;
    }
  }
  for (const [id, st] of stations) {
    for (const [k, row] of st.hours) {
      if (row.rain !== undefined) {
        if ((minutes.get(`${id}|${k}`) || 0) >= 55 - 1e-9) row.po = round(row.rain, 2);
        delete row.rain;
      }
      if (row.wn !== undefined) {
        if (row.wn >= WIND_MIN_SAMPLES) row.vo = round((row.wsum / row.wn) * 3.6, 1);
        delete row.wsum;
        delete row.wn;
      }
      if (row.gust !== undefined) {
        if (row.vo !== undefined) row.go = round(row.gust * 3.6, 1);
        delete row.gust;
      }
      if (row.po === undefined && row.to === undefined && row.uo === undefined) st.hours.delete(k);
    }
    if (!st.hours.size) stations.delete(id);
  }
  return stations;
}

/** Risposta Open-Meteo (uno o più punti, nell'ordine di `points`) → Map «nome|lat|lon» → Map(ora → { pm, tm, um, wm, z }).
 *  wm: vento a 10 m in km/h
 *  z: quota del terreno nel punto della stazione (m), serve a portare la temperatura alla quota delle pareti */
export function parseModel(json, points) {
  const list = Array.isArray(json) ? json : [json];
  const out = new Map();
  points.forEach((st, i) => {
    const h = list[i]?.hourly;
    if (!h?.time) return;
    const z = Number.isFinite(list[i]?.elevation) ? Math.round(list[i].elevation) : null;
    const hours = new Map();
    h.time.forEach((t, j) => {
      hours.set(t.slice(0, 13), {
        pm: round(h.precipitation?.[j], 2),
        tm: round(h.temperature_2m?.[j]),
        um: round(h.relative_humidity_2m?.[j], 0),
        wm: round(h.wind_speed_10m?.[j], 1),
        z,
      });
    });
    out.set(`${st.s}|${st.la}|${st.lo}`, hours);
  });
  return out;
}

/** Misure + modello → righe { h, s, la, lo, z, po, pm, to, tm, uo, um } (null dove manca il dato);
 *  per le stazioni che misurano il vento anche vo, go (misurati) e wm (modello), in km/h */
export function joinRows(stations, model) {
  const rows = [];
  for (const [id, st] of stations) {
    const m = model.get(id) || new Map();
    for (const [h, o] of st.hours) {
      const p = m.get(h) || {};
      rows.push({
        h, s: st.s, la: st.la, lo: st.lo, z: p.z ?? null,
        po: o.po ?? null, pm: p.pm ?? null,
        to: o.to ?? null, tm: p.tm ?? null,
        uo: o.uo ?? null, um: p.um ?? null,
        ...(o.vo !== undefined ? { vo: o.vo, go: o.go ?? null, wm: p.wm ?? null } : {}),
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

const stationKey = r => `${r.s}|${r.la}|${r.lo}`;

/**
 * Righe dell'archivio con le stazioni gemelle (stesso nome a meno di TWIN_KM) unite in una:
 * tiene la posizione della prima nell'ordine (nome, lat, lon) e, per ogni ora, i suoi dati;
 * dove mancano, quelli della gemella. L'archivio resta com'è: si unisce solo nei calcoli.
 */
export function mergeTwins(rows) {
  const list = [];
  const seen = new Set();
  for (const r of rows) {
    const k = stationKey(r);
    if (!seen.has(k)) { seen.add(k); list.push({ s: r.s, la: r.la, lo: r.lo }); }
  }
  list.sort((a, b) => a.s.localeCompare(b.s) || a.la - b.la || a.lo - b.lo);
  const main = new Map();
  const kept = [];
  for (const st of list) {
    const twin = kept.find(k => k.s === st.s && distanceKm({ lat: k.la, lng: k.lo }, { lat: st.la, lng: st.lo }) < TWIN_KM);
    main.set(stationKey(st), twin || st);
    if (!twin) kept.push(st);
  }
  if (kept.length === list.length) return rows;
  const own = r => main.get(stationKey(r)).la === r.la && main.get(stationKey(r)).lo === r.lo;
  const byKey = new Map();
  for (const r of [...rows.filter(own), ...rows.filter(r => !own(r))]) {
    const m = main.get(stationKey(r));
    const k = `${r.h}|${stationKey(m)}`;
    const old = byKey.get(k);
    if (!old) { byKey.set(k, { ...r, la: m.la, lo: m.lo }); continue; }
    for (const [f, v] of Object.entries(r)) if ((old[f] === null || old[f] === undefined) && v !== null && v !== undefined) old[f] = v;
  }
  return [...byKey.values()];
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
  const recent = mergeTwins(rows.filter(r => r.h >= from));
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
// ultimi 3 giorni di pioggia, temperatura, umidità e vento delle stazioni vicine, in una sola
// richiesta. Il vento lo misurano poche stazioni: velocità media ogni 10 minuti (B11002),
// direzione (B11001) e raffica più forte di ogni ora (B11041).

/** ore di misure chieste: 3 giorni più un margine per la pioggia delle ultime 72 ore */
export const LIVE_HOURS = 74;
/** stazioni oltre questa distanza dal centro della mappa non si mostrano */
export const LIVE_MAX_KM = 16;
const LIVE_PRODUCTS = 'B13011 or B12101 or B13003 or B11002 or B11001 or B11041';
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

/** Risposta MeteoHub in diretta → le ore complete per stazione, da salvare sul telefono:
 *  [{ s, la, lo, h: [[ora, po, to, uo]] }] (vedi parseMeteoHub) */
export function liveHours(json) {
  return [...parseMeteoHub([json]).values()].map(st => ({
    s: st.s, la: st.la, lo: st.lo, h: [...st.hours].map(([k, v]) => [k, v.po ?? null, v.to ?? null, v.uo ?? null]),
  }));
}

/** Le ore salvate da liveHours → Map come quella di parseMeteoHub (per addLive) */
export function liveHoursMap(list) {
  const out = new Map();
  for (const st of Array.isArray(list) ? list : []) {
    const hours = new Map((st.h || []).map(([k, po, to, uo]) => [k, { po, to, uo }]));
    out.set(`${st.s}|${st.la}|${st.lo}`, { s: st.s, la: st.la, lo: st.lo, hours });
  }
  return out;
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
 * [{ id, name, lat, lng, km, r24, r72, lastRain, t, u, w24, g24, wd, at }]. Pioggia in mm (null se
 * la stazione non la misura), lastRain = fine dell'ultima ora con almeno 0,2 mm (ms, null se non è
 * piovuto), t in °C e u in % le ultime misurate, at = ora dell'ultima misura (ms).
 * Vento delle ultime 24 ore (null se la stazione non lo misura): w24 = velocità media e g24 =
 * raffica più forte in km/h, wd = direzione da cui è soffiato di più (gradi, media dei vettori).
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
    const speed = new Map(); // ora della misura → m/s
    const dir = new Map(); // ora della misura → gradi
    let gust = null;
    for (const prod of st.prod || []) {
      const isRain = prod.var === 'B13011' && rainMinutes(prod.trange) > 0;
      if (prod.var === 'B11041' || (['B11002', 'B11001'].includes(prod.var) && prod.trange === '254,0,0')) {
        for (const v of prod.val || []) {
          if (!Number.isFinite(v?.val) || !v.ref) continue;
          const t = parseUtc(v.ref).getTime();
          if (!Number.isFinite(t) || t > t0 + 600_000 || t <= t0 - 24 * 3600_000) continue;
          if (prod.var === 'B11041') gust = Math.max(gust ?? 0, v.val);
          else (prod.var === 'B11002' ? speed : dir).set(t, v.val);
        }
        continue;
      }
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
    const wind = windOf(speed, dir, gust);
    if (s.r72 === null && s.t === null && !wind) continue;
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
      w24: wind ? wind.w24 : null,
      g24: wind ? wind.g24 : null,
      wd: wind ? wind.wd : null,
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
      for (const f of ['r24', 'r72', 'lastRain', 't', 'u', 'w24', 'g24', 'wd', 'at']) if (twin[f] === null) twin[f] = s[f];
      continue;
    }
    const n = (seen.get(s.name) || 0) + 1;
    seen.set(s.name, n);
    kept.push({ ...s, base: s.name, name: n > 1 ? `${s.name} ${n}` : s.name });
  }
  return kept.map(({ base, ...s }) => s);
}

/** Vento delle ultime 24 ore da misure ogni 10 minuti (m/s e gradi): { w24, g24, wd } in km/h,
 *  oppure null con meno di 6 misure (un'ora). La direzione è la media dei vettori del vento:
 *  con calma quasi piatta (sotto 1 km/h) non si indica. */
function windOf(speed, dir, gust) {
  if (speed.size < 6) return null;
  let sum = 0, x = 0, y = 0;
  for (const [t, v] of speed) {
    sum += v;
    const d = dir.get(t);
    if (Number.isFinite(d)) { x += v * Math.sin((d * Math.PI) / 180); y += v * Math.cos((d * Math.PI) / 180); }
  }
  const w24 = round((sum / speed.size) * 3.6, 0);
  const wd = w24 >= 1 && (x || y) ? Math.round(((Math.atan2(x, y) * 180) / Math.PI + 360) % 360) : null;
  const maxSpeed = Math.max(...speed.values());
  return { w24, g24: round(Math.max(gust ?? 0, maxSpeed) * 3.6, 0), wd };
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

// ---------------------------------------------------------------------------------------------
// Misure nel calcolo della roccia. Ogni 3 ore il workflow scrive nel ramo «stazioni-meteo» il
// file recenti.json: le ultime 3 settimane di ogni stazione, ora per ora, e la correzione della
// pioggia ricalcolata. Il telefono lo scarica, ci aggiunge le ultime ore in diretta da MeteoHub
// e porta le misure sul punto del meteo della guida (mixStations): per il passato pioggia,
// temperatura e umidità misurate, per il futuro e dove mancano le stazioni il modello.

export const RECENT_FILE = 'recenti.json';
/** giorni nel file: quelli del calcolo della roccia (ROCK_PAST_DAYS) */
export const RECENT_DAYS = 21;
/** stazioni più lontane di così dal punto non contano */
export const IDW_MAX_KM = 15;
/** sotto questa distanza la stazione si usa da sola */
export const IDW_ALONE_KM = 1;
/** il modello entra nella media come una stazione a questa distanza */
export const MODEL_AS_KM = 8;
/** temperatura: -0,65 °C ogni 100 m; punto di rugiada: -0,2 °C ogni 100 m */
export const LAPSE = 0.0065;
/** Vento: rapporto misurato ÷ modello nelle stazioni, sulle ore da i-WIND_SPAN a i+WIND_SPAN */
export const WIND_SPAN = 3;
/** servono almeno tante ore con misura e modello nella finestra */
export const WIND_MIN_HOURS = 3;
/** e un vento medio del modello di almeno tanti km/h (con la calma il rapporto non dice niente) */
export const WIND_MIN_KMH = 4;
/** limiti del rapporto */
export const WIND_RATIO_MIN = 0.4, WIND_RATIO_MAX = 2.5;
export const DEW_LAPSE = 0.002;
/** Temperatura e umidità solo dalle stazioni con quota nota e a non più di tanti metri di
 *  differenza dal punto del meteo: d'inverno le stazioni di fondovalle stanno spesso sotto
 *  l'inversione (più fredde e umide della montagna) e la correzione con la quota non basta.
 *  Dicembre 2026: con le stazioni di valle l'aria alla quota delle pareti risultava di notte
 *  3 °C più fredda di Castagnacupa (769 m) e con l'umidità al 88% invece del 71% del modello. */
export const TEMP_MAX_DZ = 300;
/** correzione automatica: peso del valore di partenza (mm), passo al giorno, limiti */
export const FACTOR_PRIOR_MM = 20;
export const FACTOR_STEP = 0.1;
export const FACTOR_MIN = 1;
export const FACTOR_MAX = 2.5;
/** giorni di storia della correzione tenuti nel file */
export const FACTOR_HISTORY = 70;
/** una stazione è sospetta se segna 0 mm per almeno tante ore mentre le vicine segnano pioggia */
export const SUSPECT_HOURS = 6;

const okRain = v => Number.isFinite(v) && v >= 0 && v <= 120;
const okTemp = v => Number.isFinite(v) && v >= -35 && v <= 48;
const okHum = v => Number.isFinite(v) && v >= 1 && v <= 100;
const okWind = v => Number.isFinite(v) && v >= 0 && v <= 250;

/** Punto di rugiada (°C) da temperatura e umidità (formula di Magnus) */
export function dewPoint(T, RH) {
  const a = 17.62, b = 243.12;
  const g = Math.log(Math.max(1, Math.min(100, RH)) / 100) + (a * T) / (b + T);
  return (b * g) / (a - g);
}
/** Umidità relativa (%) da temperatura e punto di rugiada */
export function humidityFrom(T, Td) {
  const a = 17.62, b = 243.12;
  return Math.max(1, Math.min(100, 100 * Math.exp((a * Td) / (b + Td) - (a * T) / (b + T))));
}

const hourMs = h => Date.parse(`${h}:00:00Z`);

/** Nomi delle stazioni come nel riepilogo: con la latitudine se due hanno lo stesso nome */
function stationNames(groups) {
  const names = groups.map(l => l[0].s);
  return groups.map(l => (names.filter(n => n === l[0].s).length > 1 ? `${l[0].s} (${l[0].la.toFixed(3)})` : l[0].s));
}

/**
 * Righe dell'archivio → le ultime `days` giorni fino a `now`, una serie oraria per stazione:
 * { from: «AAAA-MM-GGTHH», hours, stations: [{ name, la, lo, z, po: [], to: [], uo: [], suspect }] }
 * (null dove manca la misura). Le stazioni in `exclude` restano fuori; i valori impossibili
 * sono scartati; un buco di un'ora in temperatura e umidità si riempie fra l'ora prima e quella dopo.
 */
export function buildRecent(rows, now = new Date(), days = RECENT_DAYS, exclude = []) {
  const end = new Date(now.getTime());
  end.setUTCMinutes(0, 0, 0);
  const n = days * 24;
  const start = end.getTime() - (n - 1) * 3600_000;
  const from = hourKey(new Date(start));
  const byStation = new Map();
  for (const r of mergeTwins(rows)) {
    if (r.h < from || r.h > hourKey(end)) continue;
    const k = `${r.s}|${r.la}|${r.lo}`;
    if (!byStation.has(k)) byStation.set(k, []);
    byStation.get(k).push(r);
  }
  const groups = [...byStation.values()];
  const names = stationNames(groups);
  const stations = [];
  groups.forEach((list, gi) => {
    if (exclude.includes(names[gi])) return;
    const po = Array(n).fill(null), to = Array(n).fill(null), uo = Array(n).fill(null);
    const vo = Array(n).fill(null), go = Array(n).fill(null), wm = Array(n).fill(null);
    let z = null;
    for (const r of list) {
      const i = Math.round((hourMs(r.h) - start) / 3600_000);
      if (i < 0 || i >= n) continue;
      if (okRain(r.po)) po[i] = r.po;
      if (okTemp(r.to)) to[i] = r.to;
      if (okHum(r.uo)) uo[i] = r.uo;
      if (okWind(r.vo)) vo[i] = r.vo;
      if (okWind(r.go)) go[i] = r.go;
      if (okWind(r.wm)) wm[i] = r.wm;
      if (Number.isFinite(r.z)) z = r.z;
    }
    for (const a of [to, uo]) {
      for (let i = 1; i < n - 1; i++) {
        if (a[i] === null && a[i - 1] !== null && a[i + 1] !== null) a[i] = round((a[i - 1] + a[i + 1]) / 2, a === uo ? 0 : 1);
      }
    }
    if (!po.some(v => v !== null) && !to.some(v => v !== null)) return;
    const wind = vo.some(v => v !== null) ? { vo, go, wm } : {};
    stations.push({ name: names[gi], la: list[0].la, lo: list[0].lo, z, po, to, uo, ...wind, suspect: false });
  });
  // Pluviometro forse guasto: 0 mm mentre tutte le altre (almeno 2) segnano pioggia
  const last = Math.max(0, n - 72);
  for (const s of stations) {
    let bad = 0;
    for (let i = last; i < n; i++) {
      if (s.po[i] !== 0) continue;
      const others = stations.filter(o => o !== s && o.po[i] !== null).map(o => o.po[i]);
      if (others.length >= 2 && others.every(v => v >= RAINY_MM)) bad += 1;
    }
    s.suspect = bad >= SUSPECT_HOURS;
  }
  stations.sort((a, b) => a.name.localeCompare(b.name));
  return { from, hours: n, stations };
}

/**
 * Correzione automatica della pioggia. totals: { obs, mod, rainyObs } degli ultimi giorni (vedi
 * combineStations), base: la correzione scelta nella guida (valore di partenza), prev: la
 * correzione del giro prima (o null). Stima = (misurata + base × 20 mm) ÷ (modello + 20 mm): con
 * poca pioggia resta vicina alla base. Si muove una volta al giorno, al massimo di 0,1, e solo
 * con abbastanza pioggia e se la stima è fra ×1 e ×2,5.
 * → { value, base, est, obs, mod, rainy, updated, note ('poca' | 'fuori' | null), history: [[giorno, valore, cambiata]] }
 */
export function updateFactor(prev, totals, base = 1, now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const b = Number.isFinite(base) && base > 0 ? base : 1;
  const old = Number.isFinite(prev?.value) ? prev.value : b;
  const obs = totals?.obs || 0, mod = totals?.mod || 0, rainy = totals?.rainyObs || 0;
  const est = round((obs + b * FACTOR_PRIOR_MM) / (mod + FACTOR_PRIOR_MM), 2);
  const enough = obs >= MIN_RAIN_MM && rainy >= MIN_RAINY_HOURS && mod > 0;
  const history = Array.isArray(prev?.history) ? prev.history.filter(e => Array.isArray(e) && e[0] < day) : [];
  const movedToday = Array.isArray(prev?.history) && prev.history.some(e => e[0] === day && e[2]);
  let value = old, note = null;
  if (!enough) note = 'poca';
  else if (est < FACTOR_MIN || est > FACTOR_MAX) note = 'fuori';
  else if (!movedToday) value = round(old + Math.max(-FACTOR_STEP, Math.min(FACTOR_STEP, est - old)), 2);
  const changed = movedToday || value !== old;
  if (movedToday) value = old;
  history.push([day, value, changed]);
  return {
    value, base: b, est, obs: round(obs), mod: round(mod), rainy, updated: now.toISOString(), note,
    history: history.slice(-FACTOR_HISTORY),
  };
}

/** La correzione automatica si usa solo se aggiornata negli ultimi 3 giorni */
export const factorFresh = (f, now = Date.now()) => Number.isFinite(f?.value) && f.value > 0 && now - Date.parse(f.updated) < 3 * 86400_000;

/**
 * Le ore in diretta di MeteoHub (parseMeteoHub) aggiunte alle serie di recenti.json: le
 * stazioni si riconoscono dalla posizione; quelle nuove si aggiungono, il file vince sulle ore
 * che ha già. → stesso formato, allungato fino all'ultima ora in diretta.
 */
export function addLive(recent, live) {
  if (!recent?.stations || !live?.size) return recent;
  const start = hourMs(recent.from);
  let n = recent.hours;
  for (const st of live.values()) for (const h of st.hours.keys()) n = Math.max(n, Math.round((hourMs(h) - start) / 3600_000) + 1);
  n = Math.min(n, recent.hours + 4 * 24);
  const pad = a => [...a, ...Array(Math.max(0, n - a.length)).fill(null)];
  const stations = recent.stations.map(s => ({ ...s, po: pad(s.po), to: pad(s.to), uo: pad(s.uo) }));
  const near = (a, b) => Math.abs(a.la - b.la) < 0.002 && Math.abs(a.lo - b.lo) < 0.002;
  // la stessa stazione: stessa posizione, o stesso nome a meno di TWIN_KM (le gemelle)
  const same = (x, st) => near(x, st)
    || (x.name.replace(/ \(-?\d+\.\d+\)$/, '') === st.s && distanceKm({ lat: x.la, lng: x.lo }, { lat: st.la, lng: st.lo }) < TWIN_KM);
  for (const st of live.values()) {
    let s = stations.find(x => same(x, st));
    if (!s) {
      if (recent.exclude?.includes(st.s)) continue;
      s = { name: st.s, la: st.la, lo: st.lo, z: null, po: Array(n).fill(null), to: Array(n).fill(null), uo: Array(n).fill(null), live: true };
      stations.push(s);
    }
    for (const [h, v] of st.hours) {
      const i = Math.round((hourMs(h) - start) / 3600_000);
      if (i < 0 || i >= n) continue;
      if (s.po[i] === null && okRain(v.po)) s.po[i] = v.po;
      if (s.to[i] === null && okTemp(v.to)) s.to[i] = v.to;
      if (s.uo[i] === null && okHum(v.uo)) s.uo[i] = v.uo;
    }
  }
  return { ...recent, hours: n, stations };
}

/**
 * Le misure delle stazioni portate sul punto del meteo (weather: vedi parseRockWeather, con la
 * pioggia del modello già corretta). Per ogni ora passata con almeno una misura entro 15 km:
 * media pesata con 1 ÷ distanza², il modello come una stazione a 8 km. Pioggia da tutte le
 * stazioni; temperatura e umidità solo da quelle a quota simile al punto (TEMP_MAX_DZ),
 * temperatura portata alla quota del punto (-0,65 °C ogni 100 m), umidità dal punto di rugiada
 * medio; senza stazioni a quota simile restano quelle del modello. Vento: le poche
 * stazioni che lo misurano sono in valle e non dicono quanto soffia sulla parete, ma dicono se il
 * modello sbaglia: il vento (e la raffica) del modello sul punto si moltiplica per il rapporto
 * misurato ÷ modello delle stazioni nelle ore intorno (windRatio), con la stessa media pesata.
 * Sole e nuvole restano del modello. → weather con le ore aggiornate e measured: { stations,
 * hours, last (unix), wind (stazioni del vento) } oppure weather com'era.
 */
export function mixStations(weather, recent, { lat, lng, now = Date.now() } = {}) {
  if (!weather?.hours?.length || !recent?.stations?.length) return weather;
  const here = { lat: Number.isFinite(lat) ? lat : weather.lat, lng: Number.isFinite(lng) ? lng : weather.lng };
  if (!Number.isFinite(here.lat) || !Number.isFinite(here.lng)) return weather;
  const zHere = Number.isFinite(weather.elevation) ? weather.elevation : null;
  let near = recent.stations
    .map(s => ({ ...s, km: distanceKm(here, { lat: s.la, lng: s.lo }) }))
    .filter(s => s.km <= IDW_MAX_KM);
  if (!near.length) return weather;
  const alone = near.filter(s => s.km < IDW_ALONE_KM);
  if (alone.length) near = alone;
  for (const s of near) s.w = 1 / Math.max(s.km, 0.1) ** 2;
  const wModel = alone.length ? 0 : 1 / MODEL_AS_KM ** 2;
  const start = hourMs(recent.from);
  const used = new Set(), usedWind = new Set();
  let count = 0, last = null;
  const windNear = near.filter(s => Array.isArray(s.vo) && Array.isArray(s.wm));
  const sameLevel = s => zHere !== null && Number.isFinite(s.z) && Math.abs(s.z - zHere) <= TEMP_MAX_DZ;
  const hours = weather.hours.map(h => {
    if (h.unix * 1000 > now) return h;
    const i = Math.round((h.unix * 1000 - start) / 3600_000);
    if (i < 0 || i >= recent.hours) return h;
    const dz = s => (Number.isFinite(s.z) && zHere !== null ? s.z - zHere : 0);
    const rain = near.filter(s => okRain(s.po[i]));
    const temp = near.filter(s => sameLevel(s) && okTemp(s.to[i]));
    const hum = temp.filter(s => okHum(s.uo[i]));
    const wind = windNear.map(s => ({ s, r: windRatio(s, i) })).filter(x => x.r !== null);
    if (!rain.length && !temp.length && !wind.length) return h;
    const out = { ...h };
    const avg = (list, f, model) => (list.reduce((a, s) => a + s.w * f(s), 0) + wModel * model) / (list.reduce((a, s) => a + s.w, 0) + wModel);
    if (wind.length) {
      const k = (wind.reduce((a, x) => a + x.s.w * x.r, 0) + wModel) / (wind.reduce((a, x) => a + x.s.w, 0) + wModel);
      out.wind = h.wind * k;
      out.gust = h.gust * k;
      out.windK = k;
      for (const x of wind) usedWind.add(x.s.name);
    }
    if (rain.length) out.precip = avg(rain, s => s.po[i], h.precip);
    if (temp.length) out.T = avg(temp, s => s.to[i] + LAPSE * dz(s), h.T);
    if (hum.length) {
      const Td = avg(hum, s => dewPoint(s.to[i], s.uo[i]) + DEW_LAPSE * dz(s), h.Td);
      out.Td = Math.min(Td, out.T);
      out.RH = humidityFrom(out.T, out.Td);
    } else if (temp.length) {
      out.Td = Math.min(h.Td, out.T);
      out.RH = humidityFrom(out.T, out.Td);
    }
    out.measured = rain.length + temp.length + wind.length > 0;
    for (const s of [...rain, ...temp, ...wind.map(x => x.s)]) used.add(s.name);
    count += 1;
    last = h.unix;
    return out;
  });
  if (!count) return weather;
  return { ...weather, hours, measured: { stations: used.size, hours: count, last, wind: usedWind.size } };
}

/** Rapporto vento misurato ÷ modello di una stazione intorno all'ora i (vedi WIND_SPAN), fra
 *  WIND_RATIO_MIN e WIND_RATIO_MAX; null se mancano i dati o il modello dà quasi calma */
export function windRatio(s, i) {
  let obs = 0, mod = 0, n = 0;
  for (let j = Math.max(0, i - WIND_SPAN); j <= Math.min(s.vo.length - 1, i + WIND_SPAN); j++) {
    if (!okWind(s.vo[j]) || !okWind(s.wm?.[j])) continue;
    obs += s.vo[j];
    mod += s.wm[j];
    n += 1;
  }
  if (n < WIND_MIN_HOURS || mod / n < WIND_MIN_KMH) return null;
  return Math.min(WIND_RATIO_MAX, Math.max(WIND_RATIO_MIN, obs / mod));
}

/**
 * Testi dell'editor per la correzione automatica (factor di recenti.json):
 * { value ('×1,72'), sub, note, stale, bars: [{ day, value, changed }] (una per settimana, le
 * ultime 10), suspect: [nomi] } oppure null se non c'è ancora.
 */
export function factorInfo(recent, now = new Date()) {
  const f = recent?.factor;
  if (!f || !Number.isFinite(f.value)) return null;
  const x = v => `×${num(round(v, 2))}`;
  const n = recent.stations?.length || 0;
  const days = Math.floor((now.getTime() - Date.parse(f.updated)) / 86400_000);
  const when = Number.isFinite(days) ? whenText(Date.parse(f.updated), now) : '';
  const sub = [
    when && `aggiornata ${when}`,
    `ultimi ${SUMMARY_DAYS} giorni`,
    `${num(f.obs)} mm misurati in ${f.rainy} ${f.rainy === 1 ? 'ora' : 'ore'} di pioggia`,
    `${n} ${n === 1 ? 'stazione' : 'stazioni'}`,
  ].filter(Boolean).join(' · ');
  let note = '';
  if (f.note === 'poca') note = `È piovuto ancora poco per ricalcolarla (servono almeno ${MIN_RAIN_MM} mm e ${MIN_RAINY_HOURS} ore di pioggia): resta ${x(f.value)}.`;
  else if (f.note === 'fuori') note = `La stima (${x(f.est)}) è fuori dai limiti fra ×${FACTOR_MIN} e ×${num(FACTOR_MAX)}: controlla le stazioni. Resta ${x(f.value)}.`;
  const history = Array.isArray(f.history) ? f.history : [];
  const bars = [];
  for (let i = history.length - 1; i >= 0 && bars.length < 10; i -= 7) {
    const week = history.slice(Math.max(0, i - 6), i + 1);
    bars.unshift({ day: history[i][0], value: history[i][1], changed: week.some(e => e[2]) });
  }
  return {
    value: x(f.value),
    raw: f.value,
    sub,
    note,
    stale: !factorFresh(f, now.getTime()),
    bars,
    suspect: (recent.stations || []).filter(s => s.suspect).map(s => s.name),
  };
}
