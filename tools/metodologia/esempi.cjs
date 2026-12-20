// Numeri degli esempi del documento, calcolati con il codice vero dell'app, e confronto con la
// riscrittura da zero (replica.cjs) fatta seguendo solo le formule del documento.
// Uscita: dati/esempi.json
'use strict';
const fs = require('fs');
const path = require('path');
const R = require('./replica.cjs');

const REPO = path.resolve(__dirname, '..', '..'); // la cartella del repository
const DIR = __dirname;
const NOW = Date.parse('2026-12-16T10:00:00Z'); // ora della lettura di recenti.json
const CENTER = { lat: 42.6075, lng: 12.6065 };
const ALT = 600; // quota della parete di prova
const K = 1.7; // correzione automatica in uso il 16/12/2026

const it = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d).replace('-', '−').replace('.', ',') : '–');

(async () => {
  const rc = await import(`${REPO}/src/lib/rock-conditions.js`);
  const st = await import(`${REPO}/src/lib/stations.js`);
  const wt = await import(`${REPO}/src/lib/where-today.js`);
  const storico = JSON.parse(fs.readFileSync(path.join(DIR, 'dati/storico.json'), 'utf8'));
  const recent = JSON.parse(fs.readFileSync(path.join(DIR, 'dati/recenti.json'), 'utf8'));
  const out = { checks: {} };

  // --- 1. Meteo: modello corretto ×K e misure delle stazioni (app e replica) -------------
  const raw1 = rc.parseRockWeather(storico, 'Europe/Rome', { rainFactor: 1 });
  const appModel = rc.parseRockWeather(storico, 'Europe/Rome', { rainFactor: K });
  const appW = st.mixStations(appModel, recent, { ...CENTER, now: NOW });
  const repW = R.mix(R.readWeather(storico, K), recent, CENTER, NOW);
  let dW = 0;
  appW.hours.forEach((h, i) => {
    const r = repW.hours[i];
    for (const k of ['T', 'RH', 'Td', 'precip']) dW = Math.max(dW, Math.abs(h[k] - r[k]));
  });
  out.checks.meteo = { hours: appW.hours.length, maxDiff: dW, measured: appW.measured };

  // --- 2. Due pareti di prova: sud e nord, calcare, 600 m --------------------------------
  const walls = { sud: 180, nord: 0 };
  const sims = {}, reps = {};
  let dSim = 0, verdictDiff = 0, n = 0;
  for (const [name, az] of Object.entries(walls)) {
    const place = { ...CENTER, az, altitude: ALT, rock: 'calcare' };
    sims[name] = wt.placeSimulation(place, appW, NOW);
    const hours = R.atAltitude(repW.hours, ALT - repW.elevation);
    const target = (i) => name === 'sud' && sims.sud[i].date === '2026-12-12' && sims.sud[i].hour === 9;
    reps[name] = R.simulate({ ...repW, hours }, { ...CENTER, az, elevation: ALT, rock: 'calcare' }, NOW, name === 'sud' ? target : null);
    sims[name].forEach((h, i) => {
      const r = reps[name][i];
      n++;
      for (const k of ['rockT', 'wet', 'score', 'grip', 'evap', 'cond', 'T', 'RH', 'Td', 'precip']) dSim = Math.max(dSim, Math.abs(h[k] - r[k]));
      if (h.verdict !== r.verdict || h.daylight !== r.daylight || h.limiting !== r.limiting || h.wetState !== r.wetState) verdictDiff++;
    });
  }
  out.checks.simulazione = { ore: n, maxDiff: dSim, giudiziDiversi: verdictDiff };

  // --- 3. Giorni: app (rockDay) e replica ----------------------------------------------------
  const dates = ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'];
  out.giorni = {};
  let dayDiff = 0;
  for (const name of Object.keys(walls)) {
    out.giorni[name] = dates.map(date => {
      const a = wt.rockDay(sims[name], date);
      const b = R.day(reps[name], date);
      const same = JSON.stringify([a.verdict, a.score, a.window, a.limiting, a.dryFrom, a.dryUntil, a.grip]) === JSON.stringify([b.verdict, b.score, b.window, b.limiting, b.dryFrom, b.dryUntil, b.grip]);
      if (!same) dayDiff++;
      return { date, verdict: a.verdict, score: a.score, window: a.window, limiting: a.limiting, limitText: wt.limitText(a), dryFrom: a.dryFrom, dryUntil: a.dryUntil, allDry: a.allDry, grip: a.grip, rainBefore: a.before, condUntil: a.condUntil, seep: rc.seepWarning(appW.hours, date, 'calcare') };
    });
  }
  out.checks.giorni = { giorni: dates.length * 2, diversi: dayDiff };

  // --- 4. Ora d'esempio: 12/12/2026, quadretto 10–11 (riga delle 11:00), parete sud -------
  const i11 = reps.sud.findIndex(h => h.trace);
  const tr = reps.sud[i11].trace;
  const app11 = sims.sud[i11];
  out.ora = {
    date: app11.date, hour: app11.hour, unix: app11.unix,
    utc: new Date(app11.unix * 1000).toISOString(),
    input: { T: tr.h.T, RH: tr.h.RH, Td: tr.h.Td, precip: tr.h.precip, wind: tr.h.wind, gust: tr.h.gust, windDir: tr.h.windDir, cloud: tr.h.cloud, ghi: tr.h.ghi, dni: tr.h.dni, dhi: tr.h.dhi, fl: tr.h.fl, pp: tr.h.pp, snowDepth: tr.h.snowDepth },
    centre: (() => { const c = appW.hours[i11]; return { T: c.T, RH: c.RH, Td: c.Td, precip: c.precip, measured: !!c.measured }; })(),
    model: (() => { const c = appModel.hours[i11]; return { T: c.T, RH: c.RH, Td: c.Td, precip: c.precip }; })(),
    sun: { doy: tr.irr.sun.doy, hr: tr.irr.sun.hr, g: tr.irr.sun.g, eq: tr.irr.sun.eq, decl: tr.irr.sun.dec / (Math.PI / 180), ha: tr.irr.sun.ha / (Math.PI / 180), cosZ: tr.irr.sun.cosZ, elev: 90 - Math.acos(tr.irr.sun.cosZ) / (Math.PI / 180), az: tr.irr.sun.az / (Math.PI / 180) },
    trace: { ...tr, h: undefined, irr: { beam: tr.irr.beam, diffuse: tr.irr.diffuse, reflected: tr.irr.reflected, total: tr.irr.total } },
    app: { rockT: app11.rockT, wet: app11.wet, score: app11.score, raw: app11.raw, verdict: app11.verdict, grip: app11.grip, limiting: app11.limiting, factors: app11.factors, wetState: app11.wetState, kind: rc.hourKind(app11) },
    prev: (() => { const p = sims.sud[i11 - 1]; return { rockT: p.rockT, wet: p.wet }; })(),
  };

  // --- 5. Media pesata delle stazioni: un'ora di pioggia dell'11/12 ----------------------
  const near = recent.stations.map(s => ({ name: s.name, la: s.la, lo: s.lo, z: s.z, km: st.distanceKm(CENTER, { lat: s.la, lng: s.lo }) }))
    .map(s => ({ ...s, w: 1 / Math.max(s.km, 0.1) ** 2 }));
  const wModel = 1 / 64;
  const wSum = near.reduce((a, s) => a + s.w, 0) + wModel;
  out.stazioni = near.map(s => ({ ...s, share: s.w / wSum })).sort((a, b) => a.km - b.km);
  out.modello = { w: wModel, share: wModel / wSum, z: appW.elevation, lat: storico.latitude, lng: storico.longitude };
  // l'ora dell'11/12 con più pioggia usata nel calcolo
  let best = -1, bi = -1;
  appW.hours.forEach((h, i) => { if (h.date === '2026-12-11' && h.precip > best) { best = h.precip; bi = i; } });
  const hb = appW.hours[bi];
  const ri = Math.round((hb.unix * 1000 - Date.parse(`${recent.from}:00:00Z`)) / 3600000);
  const z0 = appW.elevation;
  out.idw = {
    date: hb.date, hour: hb.hour, utcKey: new Date(hb.unix * 1000).toISOString().slice(0, 13),
    modelRaw: raw1.hours[bi].precip, modelK: appModel.hours[bi].precip, used: hb.precip,
    modelT: appModel.hours[bi].T, modelTd: appModel.hours[bi].Td, modelRH: appModel.hours[bi].RH,
    usedT: hb.T, usedTd: hb.Td, usedRH: hb.RH,
    rows: out.stazioni.map(s => {
      const r = recent.stations.find(x => x.name === s.name);
      const to = r.to[ri], uo = r.uo[ri], dz = Number.isFinite(r.z) ? r.z - z0 : 0;
      return { name: s.name, km: s.km, w: s.w, z: r.z, dz, po: r.po[ri], to, uo, tz: Number.isFinite(to) ? to + 0.0065 * dz : null, td: Number.isFinite(to) && Number.isFinite(uo) ? st.dewPoint(to, uo) + 0.002 * dz : null };
    }),
  };
  // totali del giorno 11/12 (ora italiana)
  const dayTot = (w, date) => w.hours.filter(h => h.date === date).reduce((a, h) => a + h.precip, 0);
  out.pioggia11 = { modelRaw: dayTot(raw1, '2026-12-11'), modelK: dayTot(appModel, '2026-12-11'), used: dayTot(appW, '2026-12-11') };
  out.pioggia11.stazioni = recent.stations.map(s => {
    let mm = 0;
    appW.hours.forEach(h => { if (h.date !== '2026-12-11') return; const i = Math.round((h.unix * 1000 - Date.parse(`${recent.from}:00:00Z`)) / 3600000); if (Number.isFinite(s.po[i])) mm += s.po[i]; });
    return { name: s.name, mm };
  });

  // --- 6. Correzione automatica (recenti.json del 16/12/2026) ----------------------------
  const f = recent.factor;
  const rep = R.factorStep({ value: 1.6, history: [['2026-12-15', 1.6, false]] }, f.obs, f.mod, f.rainy, f.base, '2026-12-16');
  out.fattore = { ...f, history: f.history, replica: rep };
  out.checks.fattore = { app: f.value, replica: rep.value, est: [f.est, rep.est] };
  // esempio inventato con poca pioggia e con stima fuori dai limiti
  out.fattoreEsempi = [
    { obs: 8, mod: 4, rainy: 5, base: 1.6 },
    { obs: 60, mod: 20, rainy: 30, base: 1.6 },
    { obs: 30, mod: 30, rainy: 20, base: 1.6 },
  ].map(x => ({ ...x, r: st.updateFactor({ value: x.base, history: [] }, { obs: x.obs, mod: x.mod, rainyObs: x.rainy }, x.base, new Date(NOW)) }));

  // --- 7. Valori di controllo delle formule ----------------------------------------------
  const unixNoon = Date.parse('2026-12-21T11:00:00Z') / 1000; // 12:00 ora italiana
  const sp = rc.sunPosition(unixNoon, CENTER.lat, CENTER.lng);
  const hTest = { unix: unixNoon + 1800, dni: 600, dhi: 80, ghi: 350, precip: 2, wind: 20, windDir: 200 };
  out.controllo = {
    es0: rc.satVapour(0), es10: rc.satVapour(10), es20: rc.satVapour(20),
    evap: rc.evaporation(10, 0.5),
    td: st.dewPoint(10, 70), rh: st.humidityFrom(10, st.dewPoint(10, 70)),
    sun: { cosZ: sp.cosZ, elev: 90 - Math.acos(sp.cosZ) * 180 / Math.PI, az: sp.az * 180 / Math.PI },
    irrSud: rc.wallIrradiance(hTest, CENTER.lat, CENTER.lng, 180, 90),
    irrNord: rc.wallIrradiance(hTest, CENTER.lat, CENTER.lng, 0, 90),
    irrPlacca: rc.wallIrradiance(hTest, CENTER.lat, CENTER.lng, 180, 65),
    rainStrap: rc.rainOnWall(hTest, 180, 110),
    rainStrapCtrovento: rc.rainOnWall({ ...hTest, windDir: 20 }, 180, 110),
    gamma600: 0.000665 * 101.3 * ((293 - 0.0065 * 600) / 293) ** 5.26,
    c1: 2 * Math.sqrt(Math.PI) / (2290 * Math.sqrt(86400)), c2: 2 * Math.PI / 86400,
    curveTemp: [-2, 10, 18, 26].map(x => [x, rc.curve(x, [[-4, 0.1], [0, 0.4], [4, 0.9], [6, 1], [14, 1], [22, 0.75], [30, 0.35], [38, 0.1]])]),
    alt: (() => { const h = rc.hoursAtAltitude([{ T: 8, Td: 4, RH: 76 }], -118)[0]; return h; })(),
    idwTest: (() => {
      // due stazioni a 2 e 5 km con 3 e 1 mm, modello 0,5 mm (già corretto)
      const w1 = 1 / 4, w2 = 1 / 25, wm = 1 / 64;
      return { w1, w2, wm, p: (w1 * 3 + w2 * 1 + wm * 0.5) / (w1 + w2 + wm) };
    })(),
    factor: st.updateFactor(null, { obs: 34.6, mod: 16, rainyObs: 66 }, 1.6, new Date(NOW)),
    seep: [rc.seepWarning([{ date: '2026-12-01', precip: 30 }, { date: '2026-12-02', precip: 0 }], '2026-12-03', 'calcare'), rc.seepWarning([{ date: '2026-12-01', precip: 30 }], '2026-12-03', 'granito')],
  };

  // --- 8. Dati del grafico (10–15 dicembre, ora italiana) ---------------------------------
  out.grafico = sims.sud.map((h, i) => {
    if (h.date < '2026-12-10' || h.date > '2026-12-15') return null;
    const n = sims.nord[i];
    return {
      unix: h.unix, date: h.date, hour: h.hour, daylight: h.daylight,
      pModel: raw1.hours[i].precip, pModelK: appModel.hours[i].precip, pUsed: appW.hours[i].precip, measured: !!appW.hours[i].measured,
      T: h.T, RH: h.RH,
      sud: { rockT: h.rockT, wet: h.wet, kind: rc.hourKind(h), verdict: h.verdict, score: h.score, grip: h.grip },
      nord: { rockT: n.rockT, wet: n.wet, kind: rc.hourKind(n), verdict: n.verdict, score: n.score, grip: n.grip },
    };
  }).filter(Boolean);

  // --- 9. Come appare nell'app: pagina della falesia «vista» il 12/12 alle 7, parete sud ----
  const WEEK = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
  const label = (date, i) => (i === 0 ? 'Oggi' : i === 1 ? 'Domani' : WEEK[new Date(`${date}T12:00:00Z`).getUTCDay()]);
  const cardDays = ['2026-12-12', '2026-12-13', '2026-12-14'].map((date, i) => {
    const rd = wt.rockDay(sims.sud, date, i === 0 ? 7 : null);
    return { date, i, label: label(date, i), rd: { verdict: rd.verdict, score: rd.score, window: rd.window }, strip: sims.sud.filter(h => h.date === date && h.daylight).map(h => ({ hour: h.hour, kind: rc.hourKind(h) })) };
  });
  out.card = { days: cardDays, best: wt.bestRockText(cardDays) };
  const rd12 = wt.rockDay(sims.sud, '2026-12-12', 7);
  out.reasons12 = wt.rockReasons(rd12, { today: '2026-12-12', day: 'oggi', seep: rc.seepWarning(appW.hours, '2026-12-12', 'calcare') });
  const rd14n = wt.rockDay(sims.nord, '2026-12-14', 7);
  out.reasons14n = wt.rockReasons(rd14n, { today: '2026-12-14', day: 'oggi', seep: null });
  out.weekday = Object.fromEntries(dates.map(d => [d, WEEK[new Date(`${d}T12:00:00Z`).getUTCDay()]]));

  // --- Orizzonte (§8.4): La Terza Via con e senza il profilo delle montagne ----------------------
  {
    const hzMod = await import(`${REPO}/src/lib/horizon.js`);
    const yaml = fs.readFileSync(path.join(REPO, 'src/content/vie/terza-via.yaml'), 'utf8');
    const base = yaml.match(/^\s+base: (.+)$/m)[1];
    const hz = hzMod.horizonOf({ base }).base;
    const tv = { lat: 42.61266, lng: 12.5852, az: 180, altitude: 531, rock: 'calcare' };
    const day = '2026-12-12';
    const run = h => wt.placeSimulation({ ...tv, hz: h }, appW, NOW);
    const withHz = run(hz), noHz = run(null);
    const hours = (sim) => sim.filter(h => h.date === day && h.daylight).map(h => {
      const beam = rc.wallIrradiance(h, tv.lat, tv.lng, tv.az, 90, sim === withHz ? hz : null) - rc.wallIrradiance({ ...h, dni: 0 }, tv.lat, tv.lng, tv.az, 90, null);
      return { hour: h.hour, beam: Math.round(beam), rockT: h.rockT, T: h.T, verdict: h.verdict, wet: h.wetState };
    });
    const sunOn = list => list.filter(h => h.beam > 0).map(h => h.hour);
    const a = hours(withHz), b = hours(noHz);
    const dA = rc.dayConditions(withHz, day), dB = rc.dayConditions(noHz, day);
    // la replica con lo stesso profilo
    const repH = R.atAltitude(repW.hours, tv.altitude - repW.elevation);
    const rep = R.simulate({ ...repW, hours: repH }, { lat: tv.lat, lng: tv.lng, az: tv.az, elevation: tv.altitude, rock: 'calcare', hz }, NOW);
    let dHz = 0;
    withHz.forEach((h, i) => { dHz = Math.max(dHz, Math.abs(h.rockT - rep[i].rockT), Math.abs(h.wet - rep[i].wet)); });
    out.checks.orizzonte = { maxDiff: dHz };
    out.orizzonte = {
      day, hz, ore: { con: a, senza: b }, sole: { con: sunOn(a), senza: sunOn(b) },
      maxT: { con: Math.max(...a.map(h => h.rockT)), senza: Math.max(...b.map(h => h.rockT)) },
      giorno: { con: { verdict: dA.verdict, score: dA.score, window: dA.window }, senza: { verdict: dB.verdict, score: dB.score, window: dB.window } },
    };
    console.log('orizzonte', JSON.stringify({ sole: out.orizzonte.sole, maxT: out.orizzonte.maxT, giorno: out.orizzonte.giorno, check: out.checks.orizzonte }));
  }

  fs.writeFileSync(path.join(DIR, 'dati/esempi.json'), JSON.stringify(out, null, 1));
  console.log('card', JSON.stringify(out.card.best), JSON.stringify(out.card.days.map(d => d.rd)));
  console.log('reasons12', JSON.stringify(out.reasons12));
  console.log('reasons14n', JSON.stringify(out.reasons14n));
  console.log(JSON.stringify(out.checks, null, 1));
  console.log('giorni sud', out.giorni.sud.map(d => `${d.date} ${d.verdict} ${d.score} ${d.window ? d.window.from + '-' + d.window.to : '-'} ${d.limiting} dryFrom ${d.dryFrom} grip ${d.grip.value}@${d.grip.hour}`).join('\n'));
  console.log('giorni nord', out.giorni.nord.map(d => `${d.date} ${d.verdict} ${d.score} ${d.window ? d.window.from + '-' + d.window.to : '-'} ${d.limiting} dryFrom ${d.dryFrom} grip ${d.grip.value}@${d.grip.hour}`).join('\n'));
  console.log('ora', out.ora.date, out.ora.hour, out.ora.utc, 'app', JSON.stringify(out.ora.app));
  console.log('idw', JSON.stringify({ ...out.idw, rows: undefined }));
  console.log('pioggia11', JSON.stringify(out.pioggia11));
  console.log('fattore', JSON.stringify(out.checks.fattore), JSON.stringify(out.fattoreEsempi.map(x => ({ ...x, r: { value: x.r.value, est: x.r.est, note: x.r.note } }))));
  console.log('controllo', JSON.stringify(out.controllo));
})().catch(e => { console.error(e); process.exit(1); });
