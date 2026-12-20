// Calcolo delle condizioni della roccia riscritto da zero seguendo SOLO le formule del
// documento «Condizioni della roccia — metodologia». Serve a verificare che il documento
// basti per rifare il calcolo: esempi.cjs confronta questi risultati con quelli dell'app.
'use strict';

const RAD = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// §A.2 Curve (spezzate): lineari fra i punti, costanti oltre gli estremi
function curve(x, pts) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return pts[pts.length - 1][1];
}

// Tabelle del documento
const ROCKS = {
  granito: { inertia: 2460, absorb: 0.7, film: 0.3, pores: 0, dryAt: 0.03, wetAt: 0.12 },
  gneiss: { inertia: 2420, absorb: 0.7, film: 0.3, pores: 0, dryAt: 0.03, wetAt: 0.12 },
  calcare: { inertia: 2290, absorb: 0.6, film: 0.3, pores: 0.2, dryAt: 0.04, wetAt: 0.15 },
  conglomerato: { inertia: 2080, absorb: 0.65, film: 0.3, pores: 0.5, dryAt: 0.06, wetAt: 0.25 },
  arenaria: { inertia: 1930, absorb: 0.65, film: 0.3, pores: 1.2, dryAt: 0.1, wetAt: 0.4 },
};
const C = {
  sigma: 5.670374e-8, eps: 0.95, lambda: 2.45e6, day: 86400, steps: 6, albedo: 0.2,
  deepHours: 72, startStore: 0.5, seepCap: 6, seepTau: 20, seepShare: 0.4,
  wdr: 0.222, wdrExp: 0.88, snowDensity: 250, snowMin: 0.03,
  rainGate: 0.2, rainProbCap: 40, gustGate: 60, rockTGate: -3, snowGate: 0.1, freezeMargin: 150,
  perfect: 82, ok: 58, window: 3,
};
const TEMP = [[-4, 0.1], [0, 0.4], [4, 0.9], [6, 1], [14, 1], [22, 0.75], [30, 0.35], [38, 0.1]];
const RH = [[75, 1], [100, 0.45]];
const WIND = [[0, 1], [30, 1], [50, 0.4]];
const GUST = [[0, 1], [40, 1], [70, 0.2]];
const GRIP_T = [[-5, 0.55], [0, 0.85], [4, 1], [12, 1], [18, 0.8], [24, 0.55], [30, 0.3], [38, 0.1]];
const GRIP_E = [[0, 0.35], [0.02, 0.5], [0.06, 0.75], [0.12, 0.95], [0.2, 1]];

// §5.1 pressione di vapore saturo (kPa)
const es = T => 0.6108 * Math.exp(17.27 * T / (T + 237.3));
// §5.6 funzione del vento di Penman (vento a 10 m in km/h → m/s a 2 m)
const fWind = w => 2.626 + 1.381 * (w / 3.6) * 0.748;

// §4.2 giorno e ora locali (Europe/Rome)
const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function local(unix) {
  const s = fmt.format(new Date(unix * 1000));
  return { date: s.slice(0, 10), hour: Number(s.slice(11, 13)) + Number(s.slice(14, 16)) / 60 };
}

// §4.2 lettura della risposta di Open-Meteo: la riga delle 8 porta la pioggia e il sole fra le
// 7 e le 8, quindi giorno e ora sono quelli dell'inizio dell'ora (unix − 3600)
function readWeather(json, k = 1) {
  const h = json.hourly;
  const v = (key, i, d) => (Array.isArray(h[key]) && Number.isFinite(h[key][i]) ? h[key][i] : d);
  const hours = h.time.map((unix, i) => {
    const l = local(unix - 3600);
    return {
      unix, date: l.date, hour: Math.floor(l.hour),
      T: v('temperature_2m', i, 5), RH: v('relative_humidity_2m', i, 80), Td: v('dew_point_2m', i, 3),
      precip: v('precipitation', i, 0) * k, pp: v('precipitation_probability', i, null),
      snowDepth: v('snow_depth', i, 0), wind: v('wind_speed_10m', i, 0), gust: v('wind_gusts_10m', i, 0),
      windDir: v('wind_direction_10m', i, 0), cloud: v('cloud_cover', i, 0),
      ghi: v('shortwave_radiation', i, 0), dni: v('direct_normal_irradiance', i, 0), dhi: v('diffuse_radiation', i, 0),
      fl: v('freezing_level_height', i, 9000),
    };
  });
  const sun = {};
  (json.daily.sunrise || []).forEach((r, i) => {
    const s = json.daily.sunset[i];
    if (Number.isFinite(r) && Number.isFinite(s)) { const a = local(r); sun[a.date] = { rise: a.hour, set: local(s).hour }; }
  });
  return { lat: json.latitude, lng: json.longitude, elevation: json.elevation, hours, sun };
}

// §3 stazioni: Magnus (a = 17,62; b = 243,12)
function dewPoint(T, RH) {
  const g = Math.log(clamp(RH, 1, 100) / 100) + 17.62 * T / (243.12 + T);
  return 243.12 * g / (17.62 - g);
}
const rhFrom = (T, Td) => clamp(100 * Math.exp(17.62 * Td / (243.12 + Td) - 17.62 * T / (243.12 + T)), 1, 100);
function km(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLng = (b.lng - a.lng) * RAD;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}
const okP = v => Number.isFinite(v) && v >= 0 && v <= 120;
const okT = v => Number.isFinite(v) && v >= -35 && v <= 48;
const okU = v => Number.isFinite(v) && v >= 1 && v <= 100;

// §3.6 le misure delle stazioni portate sul punto del meteo (media pesata 1/d²)
function mix(weather, recent, here, now) {
  const z0 = weather.elevation;
  let near = recent.stations.map(s => ({ ...s, d: km(here, { lat: s.la, lng: s.lo }) })).filter(s => s.d <= 15);
  if (!near.length) return weather;
  const alone = near.filter(s => s.d < 1);
  if (alone.length) near = alone;
  near.forEach(s => { s.w = 1 / Math.max(s.d, 0.1) ** 2; });
  const wM = alone.length ? 0 : 1 / 64;
  const t0 = Date.parse(`${recent.from}:00:00Z`);
  const hours = weather.hours.map(h => {
    if (h.unix * 1000 > now) return h;
    const i = Math.round((h.unix * 1000 - t0) / 3600000);
    if (i < 0 || i >= recent.hours) return h;
    const dz = s => (Number.isFinite(s.z) && Number.isFinite(z0) ? s.z - z0 : 0);
    const P = near.filter(s => okP(s.po[i]));
    // §6.6: temperatura e umidità solo dalle stazioni con quota nota a non più di 300 m dal punto
    const T = near.filter(s => Number.isFinite(s.z) && Number.isFinite(z0) && Math.abs(s.z - z0) <= 300 && okT(s.to[i]));
    const U = T.filter(s => okU(s.uo[i]));
    if (!P.length && !T.length) return h;
    const avg = (list, f, m) => (list.reduce((a, s) => a + s.w * f(s), 0) + wM * m) / (list.reduce((a, s) => a + s.w, 0) + wM);
    const o = { ...h };
    if (P.length) o.precip = avg(P, s => s.po[i], h.precip);
    if (T.length) o.T = avg(T, s => s.to[i] + 0.0065 * dz(s), h.T);
    if (U.length) { o.Td = Math.min(avg(U, s => dewPoint(s.to[i], s.uo[i]) + 0.002 * dz(s), h.Td), o.T); o.RH = rhFrom(o.T, o.Td); }
    else if (T.length) { o.Td = Math.min(h.Td, o.T); o.RH = rhFrom(o.T, o.Td); }
    return o;
  });
  return { ...weather, hours };
}

// §4.2 quota della parete
function atAltitude(hours, dz) {
  if (!Number.isFinite(dz) || Math.abs(dz) < 1) return hours;
  const d = clamp(dz, -1500, 1500) * 0.0065;
  return hours.map(h => { const T = h.T - d; const Td = Math.min(h.Td, T); return { ...h, T, Td, RH: clamp(100 * es(Td) / es(T), 1, 100) }; });
}

// §5.2 posizione del sole (Spencer / NOAA)
function sun(unix, lat, lng) {
  const d = new Date(unix * 1000);
  const doy = Math.floor((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
  const hr = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  const g = 2 * Math.PI / 365 * (doy - 1 + (hr - 12) / 24);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = ((hr * 60 + eq + 4 * lng) / 4 - 180) * RAD;
  const phi = lat * RAD;
  const cosZ = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha);
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi)) + Math.PI;
  return { cosZ, az, doy, hr, g, eq, dec, ha };
}
// §5.3 sole sul piano della parete
// §8.4 altezza dell'orizzonte nella direzione az (gradi): profilo di 72 valori, uno ogni 5°
function horizon(hz, az) {
  if (!Array.isArray(hz) || hz.length !== 72) return 0;
  const i = (((az % 360) + 360) % 360) / 5, k = Math.floor(i);
  const a = hz[k % 72], b = hz[(k + 1) % 72];
  return Math.min(90, a + (b - a) * (i - k));
}
function irradiance(h, lat, lng, az, tilt, hz = null) {
  const b = tilt * RAD;
  let beam = 0, s = null;
  if (Number.isFinite(az) && h.dni > 0) {
    s = sun(h.unix - 1800, lat, lng);
    if (s.cosZ > 0 && !(hz && Math.asin(Math.min(1, s.cosZ)) / RAD <= horizon(hz, s.az / RAD))) {
      const sinZ = Math.sqrt(Math.max(0, 1 - s.cosZ ** 2));
      beam = h.dni * Math.max(0, s.cosZ * Math.cos(b) + sinZ * Math.sin(b) * Math.cos(s.az - az * RAD));
    }
  }
  const diffuse = h.dhi * (1 + Math.cos(b)) / 2;
  const reflected = h.ghi * C.albedo * (1 - Math.cos(b)) / 2;
  return { beam, diffuse, reflected, total: beam + diffuse + reflected, sun: s };
}
// §5.7 pioggia sulla parete
function rainIn(h, az, tilt) {
  if (h.precip <= 0) return 0;
  if (tilt <= 90) return h.precip;
  const b = tilt * RAD;
  const toward = Number.isFinite(az) ? Math.max(0, Math.cos((h.windDir - az) * RAD)) : 0.5;
  return Math.max(0, h.precip * Math.cos(b) + C.wdr * (h.wind / 3.6) * h.precip ** C.wdrExp * toward * Math.sin(b));
}

// §5 il calcolo ora per ora. trace(i) → registra i passaggi dell'ora i (per l'esempio)
// start (solo per la prova del punto di partenza): { store: parte di W_max, dT: °C in più su T_s e T_p }
function simulate(weather, wall, now, trace = null, start = {}) {
  const r = ROCKS[wall.rock] || ROCKS.calcare;
  const tilt = Number.isFinite(wall.tilt) ? wall.tilt : 90;
  const elev = Number.isFinite(wall.elevation) ? wall.elevation : weather.elevation;
  const hrs = weather.hours;
  const cap = r.film + r.pores;
  const gamma = 0.000665 * 101.3 * ((293 - 0.0065 * elev) / 293) ** 5.26;
  const c1 = 2 * Math.sqrt(Math.PI) / (r.inertia * Math.sqrt(C.day));
  const c2 = 2 * Math.PI / C.day;
  const dt = 3600 / C.steps;
  const sky = (1 + Math.cos(tilt * RAD)) / 2;
  const sheltered = tilt > 90;
  const kSeep = 1 - Math.exp(-1 / C.seepTau);
  const dT = start.dT || 0;
  let deep = hrs.slice(0, 24).reduce((a, h) => a + h.T, 0) / Math.min(24, hrs.length) + dT;
  let Ts = hrs[0].T + dT, store = cap * (start.store ?? C.startStore), seep = 0, prevSnow = hrs[0].snowDepth;
  const out = [];
  hrs.forEach((h, idx) => {
    const t = trace && trace(idx) ? {} : null;
    const ea = es(h.T) * h.RH / 100;
    const fu = fWind(h.wind);
    const TK = h.T + 273.15;
    const hT = C.lambda * gamma * fu / C.day + 4 * C.eps * C.sigma * TK ** 3;
    const irr = irradiance(h, wall.lat, wall.lng, wall.az, tilt, wall.hz);
    const sunIn = r.absorb * irr.total;
    const skyLoss = C.eps * sky * C.sigma * TK ** 4 * Math.max(0, 0.34 - 0.14 * Math.sqrt(ea)) * (1 - h.cloud / 100);
    const Ts0 = Ts, deep0 = deep, store0 = store, seep0 = seep;
    const steps = [];
    const surf = (latent, keep) => {
      const q = c1 * (sunIn - skyLoss - latent + hT * h.T) + c2 * deep;
      const den = 1 + dt * (c1 * hT + c2);
      let x = Ts;
      for (let k = 0; k < C.steps; k++) { x = (x + dt * q) / den; if (keep) steps.push(x); }
      if (keep && t) { t.q = q; t.den = den; }
      return x;
    };
    let T1 = surf(0, true);
    const T1a = T1;
    let pot = fu * (es(T1) - ea) / 24;
    const pot1 = pot;
    let evap = 0, cond = 0, kp = 1, evap1 = null, latent = 0;
    const drip = seep * kSeep;
    seep -= drip;
    const avail = store + drip;
    if (pot > 0 && avail > 0) {
      kp = r.pores > 0 && avail <= r.pores ? avail / r.pores : 1;
      evap = Math.min(pot * kp, avail);
      evap1 = evap;
      latent = C.lambda * evap / 3600;
      T1 = surf(latent, false);
      pot = fu * (es(T1) - ea) / 24;
      evap = Math.min(Math.max(0, pot) * kp, avail);
    } else if (pot < 0) cond = -pot;
    Ts = T1;
    deep += (Ts - deep) / C.deepHours;
    const rIn = rainIn(h, wall.az, tilt);
    const melt = sheltered ? 0 : Math.max(0, prevSnow - h.snowDepth) * C.snowDensity;
    const overflow = Math.max(0, store + rIn + melt - evap - cap);
    seep = Math.min(C.seepCap, seep + C.seepShare * overflow);
    store = clamp(store + rIn + melt + drip - evap, 0, cap);
    if (cond > 0 && store < r.film) store = Math.min(r.film, store + cond);
    if (!sheltered && h.snowDepth >= C.snowMin) store = Math.max(store, (r.dryAt + r.wetAt) / 2);
    prevSnow = h.snowDepth;
    const f = {
      wet: curve(store, [[r.dryAt, 1], [r.wetAt, 0.5], [Math.max(cap, 2 * r.wetAt), 0]]),
      cond: Math.min(clamp((Ts - h.Td - 0.5) / 3.5, 0.15, 1), curve(h.RH, RH)),
      temp: curve(Ts, TEMP),
      wind: Math.min(curve(h.wind, WIND), curve(h.gust, GUST)),
      frost: Ts < 0 && store > r.dryAt ? 0.2 : (h.fl < elev + C.freezeMargin && h.T < 3 ? 0.5 : 1),
      snow: h.snowDepth >= C.snowMin ? curve(h.snowDepth, [[C.snowMin, 0.5], [0.2, 0.1]]) : 1,
      rain: curve(h.precip, [[0, 1], [C.rainGate, 0.3]]),
    };
    const order = ['wet', 'cond', 'temp', 'wind', 'frost', 'snow', 'rain'];
    let lim = 'wet', sum = 0;
    for (const k of order) { if (f[k] < f[lim]) lim = k; sum += f[k]; }
    const raw = Math.round(100 * (0.65 * f[lim] + 0.35 * sum / 7));
    let score = raw;
    const risk = h.pp !== null && h.pp >= C.rainProbCap && h.unix * 1000 > now;
    if (risk && score >= C.perfect) { score = C.perfect - 1; lim = 'rainp'; }
    const blocked = h.precip >= C.rainGate || store >= r.dryAt || h.gust >= C.gustGate || Ts < C.rockTGate || h.snowDepth >= C.snowGate;
    const verdict = blocked ? 'no' : score >= C.perfect ? 'perfect' : score >= C.ok ? 'ok' : 'no';
    const airEvap = fWind(h.wind) * (es(h.T) - ea) / 24;
    const grip = Math.round(100 * f.wet * f.rain * curve(Ts, GRIP_T) ** 0.6 * curve(airEvap, GRIP_E) ** 0.4);
    const sd = weather.sun[h.date];
    const mid = h.hour + 0.5;
    const daylight = sd ? mid >= sd.rise && mid <= sd.set : h.hour >= 7 && h.hour <= 18;
    const row = { ...h, rockT: Ts, wet: store, wetState: store < r.dryAt ? 'asciutta' : store < r.wetAt ? 'umida' : 'bagnata', factors: f, limiting: lim, score, raw, rainRisk: risk, verdict, grip, evap: airEvap, cond, daylight };
    if (t) Object.assign(t, { h, gamma, c1, c2, dt, sky, ea, fu, TK, hT, irr, sunIn, skyLoss, Ts0, deep0, store0, seep0, steps, T1a, pot1, kp, evap1, latent, T1, pot, evap, cond, drip, avail, deep, rIn, melt, overflow, seep, store, f, lim, sum, raw, score, risk, blocked, verdict, airEvap, grip, cap, elev });
    if (t) row.trace = t;
    out.push(row);
  });
  return out;
}

// §6 il giorno: 3 ore di luce di fila senza «No», media più alta
function day(sim, date) {
  const light = sim.filter(h => h.date === date && h.daylight);
  if (!light.length) return null;
  let best = null;
  for (let i = 0; i + 3 <= light.length; i++) {
    const w = light.slice(i, i + 3);
    if (w.some(h => h.verdict === 'no')) continue;
    const raw = w.reduce((a, h) => a + h.score, 0) / 3;
    const risk = w.some(h => h.rainRisk);
    const avg = risk ? Math.min(raw, 81) : raw;
    if (!best || avg > best.avg || (avg === best.avg && raw > best.raw)) best = { avg, raw, risk, w };
  }
  const low = list => {
    const s = {};
    for (const h of list) for (const k of ['wet', 'cond', 'temp', 'wind', 'frost', 'snow', 'rain']) s[k] = (s[k] || 0) + h.factors[k];
    let key = null;
    for (const k in s) if (key === null || s[k] < s[key]) key = k;
    return { key, value: s[key] / list.length };
  };
  let verdict = 'no', score = null, limiting, window = null;
  if (best) {
    score = Math.round(best.avg);
    verdict = score >= 82 ? 'perfect' : score >= 58 ? 'ok' : 'no';
    const m = low(best.w);
    limiting = m.value < 0.95 ? m.key : null;
    if (best.risk && verdict === 'ok' && !limiting) limiting = 'rainp';
    window = { from: best.w[0].hour, to: best.w[2].hour + 1 };
  } else limiting = low(light).key;
  const dry = light.map(h => h.wetState === 'asciutta');
  const dryFrom = !dry[0] && dry.some(Boolean) ? light[dry.indexOf(true)].hour : null;
  const dryUntil = dry[0] && !dry.every(Boolean) ? light[dry.indexOf(false)].hour : null;
  const top = light.reduce((a, h) => (h.grip > a.grip ? h : a), light[0]);
  return { verdict, score, window, limiting, dryFrom, dryUntil, grip: { value: top.grip, hour: top.hour } };
}

// §3.8 correzione automatica della pioggia (un giro del workflow)
function factorStep(prev, obs, mod, rainy, base, today) {
  const old = Number.isFinite(prev?.value) ? prev.value : base;
  const est = Math.round(100 * (obs + 20 * base) / (mod + 20)) / 100;
  const enough = obs >= 15 && rainy >= 8 && mod > 0;
  const movedToday = (prev?.history || []).some(e => e[0] === today && e[2]);
  let value = old, note = null;
  if (!enough) note = 'poca';
  else if (est < 1 || est > 2.5) note = 'fuori';
  else if (!movedToday) value = Math.round(100 * (old + clamp(est - old, -0.1, 0.1))) / 100;
  return { value: movedToday ? old : value, est, note };
}

module.exports = { curve, es, fWind, dewPoint, rhFrom, km, readWeather, mix, atAltitude, sun, irradiance, rainIn, simulate, day, factorStep, ROCKS, C, TEMP, RH, WIND, GUST, GRIP_T, GRIP_E };
