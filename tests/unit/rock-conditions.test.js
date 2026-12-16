// Condizioni della roccia (metodo di Grip Conditions): formule, sole sulla parete,
// asciugatura confrontata con i tempi pubblicati, verdetto e giornata
process.env.TZ = 'Europe/Rome';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  curve, satVapour, evaporation, rockTypeOf, rockWeatherUrl, parseRockWeather, hoursAtAltitude, sunPosition,
  wallIrradiance, rainOnWall, simulateWall, dayConditions, rainSince, gripBand, ROCKS, PERFECT, OK,
  hourKind, HOUR_KINDS, seepWarning, RAIN_FACTORS, GRIP_CREDIT, GRIP_URL,
} from '../../src/lib/rock-conditions.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≠ ${b} (±${eps})`);

test('formule di base: spezzate, vapore saturo, evaporazione', () => {
  const pts = [[0, 1], [10, 0.5], [20, 0]];
  assert.equal(curve(-5, pts), 1);
  assert.equal(curve(5, pts), 0.75);
  assert.equal(curve(30, pts), 0);
  near(satVapour(20), 2.338, 0.002, 'e sat 20°');
  near(satVapour(0), 0.6108, 1e-6);
  // vento 0: 2,626 × deficit / 24
  near(evaporation(0, 1), 2.626 / 24, 1e-9);
  near(evaporation(36, 1), (2.626 + 1.381 * 10 * 0.748) / 24, 1e-9);
});

test('tipo di roccia dalla scheda', () => {
  assert.equal(rockTypeOf('Calcare compatto, ottimo'), 'calcare');
  assert.equal(rockTypeOf('calcarea'), 'calcare');
  assert.equal(rockTypeOf('Granito'), 'granito');
  assert.equal(rockTypeOf('Ottima'), null);
  assert.equal(rockTypeOf(undefined), null);
});

test('richiesta a Open-Meteo: ore, tre settimane prima, quattro giorni', () => {
  const u = new URL(rockWeatherUrl(42.60751, 12.6, 480.4));
  assert.equal(u.searchParams.get('latitude'), '42.608');
  assert.equal(u.searchParams.get('past_days'), '21');
  assert.equal(u.searchParams.get('forecast_days'), '4');
  assert.equal(u.searchParams.get('elevation'), '480');
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.match(u.searchParams.get('hourly'), /dew_point_2m.*direct_normal_irradiance/);
  assert.equal(new URL(rockWeatherUrl(1, 2)).searchParams.has('elevation'), false);
});

test('sole: a mezzogiorno d’estate alto a sud, la parete a sud lo prende, quella a nord no', () => {
  const noon = Date.UTC(2026, 5, 21, 11, 30) / 1000; // 13:30 a Roma, ora legale
  const s = sunPosition(noon, 42.6, 12.6);
  assert.ok(s.cosZ > 0.9);
  near(s.az / (Math.PI / 180), 180, 25, 'azimut');
  const h = { unix: noon + 1800, dni: 800, dhi: 100, ghi: 900 };
  const south = wallIrradiance(h, 42.6, 12.6, 180, 90);
  const north = wallIrradiance(h, 42.6, 12.6, 0, 90);
  assert.ok(south > 2 * north, `${south} ${north}`);
  near(north, 100 / 2 + 900 * 0.2 / 2, 1e-9, "a nord niente sole diretto");
  // senza esposizione: solo diffuso e riflesso
  near(wallIrradiance(h, 42.6, 12.6, null, 90), 100 / 2 + 900 * 0.2 / 2, 1e-9);
});

test('pioggia sulla parete: tutta su placca e verticale, sullo strapiombo solo col vento contro', () => {
  const h = { precip: 2, wind: 0, windDir: 180 };
  assert.equal(rainOnWall(h, 180, 90), 2);
  assert.equal(rainOnWall(h, 180, 65), 2);
  assert.equal(rainOnWall(h, 180, 110), 0);
  assert.ok(rainOnWall({ ...h, wind: 40 }, 180, 110) > 0);
  assert.equal(rainOnWall({ ...h, wind: 40, windDir: 0 }, 180, 110), 0);
});

// Ore sintetiche, tutte uguali, dalla mezzanotte del 1° novembre 2026
const T0 = Date.UTC(2026, 9, 31, 23) / 1000;
function hours(n, at = () => ({})) {
  return Array.from({ length: n }, (_, i) => {
    const unix = T0 + i * 3600;
    const hour = i % 24;
    const date = new Date((unix + 3600) * 1000).toISOString().slice(0, 10);
    return { unix, date, hour, T: 10, RH: 65, Td: 3.7, precip: 0, pp: 0, snowDepth: 0, wind: 10, gust: 15, windDir: 0, cloud: 100, ghi: 0, dni: 0, dhi: 0, fl: 3000, ...at(i, hour) };
  });
}
const weather = list => ({ lat: 42.6, lng: 12.6, elevation: 500, hours: list, sun: {} });

// Ore per asciugare dopo la pioggia (fine della pioggia → roccia «asciutta»)
function dryingHours(rock, mm, cond) {
  const list = hours(24 * 25, (i) => (i < 48 ? { precip: mm / 48 * 0 } : i >= 48 && i < 50 ? { precip: mm / 2, RH: 99 } : cond));
  // prima due giorni asciutti con le stesse condizioni, per partire dallo stesso stato
  const sim = simulateWall(weather(list.map((h, i) => (i < 48 ? { ...h, ...cond } : h))), { az: 180, tilt: 90, elevation: 500, rock }, 0);
  const end = 50;
  const k = sim.slice(end).findIndex(h => h.wetState === 'asciutta');
  return k < 0 ? Infinity : k + 1;
}

test('asciugatura dopo la pioggia: nell’ordine dei tempi pubblicati da Grip Conditions', () => {
  const overcast = { T: 10, RH: 65, Td: 3.7, wind: 10, cloud: 100 };
  // coperto asciutto, 10°, 65%, vento 10: granito 5 mm ≈ 12 ore, arenaria 5 mm ≈ 2,4 giorni
  const g = dryingHours('granito', 5, overcast);
  const a = dryingHours('arenaria', 5, overcast);
  assert.ok(g >= 6 && g <= 24, `granito ${g} h`);
  assert.ok(a >= 30 && a <= 90, `arenaria ${a} h`);
  // il calcare sta in mezzo; con 30 mm ci vuole di più
  const c = dryingHours('calcare', 5, overcast);
  assert.ok(c > g && c < a, `calcare ${c} h`);
  assert.ok(dryingHours('granito', 30, overcast) > g);
  // estate secca, 26°, 35%: in poche ore
  assert.ok(dryingHours('granito', 5, { T: 26, RH: 35, Td: 9.4, wind: 10, cloud: 0 }) <= 4);
});

test('punteggio: il fattore peggiore pesa quasi il doppio della media', () => {
  // aria satura e pioggia leggera: condensa e pioggia bassi, verdetto No (bloccato dalla pioggia)
  const sim = simulateWall(weather(hours(72, (i) => (i >= 60 ? { precip: 0.3, RH: 100, Td: 10 } : {}))), { az: 180, tilt: 90, rock: 'calcare' }, 0);
  const h = sim[65];
  assert.equal(h.verdict, 'no');
  const f = h.factors;
  const vals = Object.values(f);
  const expect = Math.round(100 * (0.65 * Math.min(...vals) + 0.35 * (vals.reduce((a, b) => a + b, 0) / 7)));
  assert.equal(h.raw, expect);
  // l'esempio della pagina: due fattori al 15% e cinque al 100% → 36
  assert.equal(Math.round(100 * (0.65 * 0.15 + 0.35 * ((0.15 * 2 + 5) / 7))), 36);
});

test('giorno buono: roccia asciutta, fresca, aria secca → Perfetto con finestra e Grip index', () => {
  const sun = {};
  const list = hours(24 * 5, (i, hour) => ({ T: 9 + (hour > 9 && hour < 16 ? 4 : 0), RH: 45, Td: -2, cloud: 0, wind: 8 }));
  for (const h of list) sun[h.date] = { rise: 7, set: 17 };
  const w = { ...weather(list), sun };
  const sim = simulateWall(w, { az: 180, tilt: 90, rock: 'calcare' }, 0);
  const day = dayConditions(sim, list[24 * 4].date);
  assert.equal(day.verdict, 'perfect');
  assert.ok(day.score >= PERFECT);
  assert.equal(day.window.to - day.window.from, 3);
  assert.ok(day.allDry);
  assert.ok(day.grip.value >= 60, `grip ${day.grip.value}`);
  assert.equal(gripBand(85), 'ottimo');
  assert.equal(gripBand(61), 'buono');
  assert.equal(gripBand(5), 'nullo');
});

test('giorno dopo la pioggia: asciutta da una certa ora, prima No', () => {
  const sun = {};
  const list = hours(24 * 4, (i, hour) => {
    const day = Math.floor(i / 24);
    const rain = day === 2 && hour >= 18 && hour <= 23 ? 2 : 0;
    return { precip: rain, RH: rain ? 98 : hour < 10 ? 85 : 55, T: hour > 9 && hour < 17 ? 14 : 8, Td: 5, cloud: rain ? 100 : 0, dni: hour >= 9 && hour <= 15 && !rain ? 600 : 0, dhi: hour >= 8 && hour <= 16 && !rain ? 80 : 0, ghi: hour >= 8 && hour <= 16 && !rain ? 400 : 0, wind: 12 };
  });
  for (const h of list) sun[h.date] = { rise: 7.5, set: 16.8 };
  const sim = simulateWall({ ...weather(list), sun }, { az: 180, tilt: 90, rock: 'calcare' }, 0);
  const date = list[24 * 3].date;
  const day = dayConditions(sim, date);
  assert.ok(day.dryFrom !== null || day.allWet, JSON.stringify({ dryFrom: day.dryFrom, allDry: day.allDry }));
  assert.equal(day.hours[0].verdict, 'no');
  const r = rainSince(sim, date);
  assert.equal(r.mm, 12);
  assert.equal(r.last.hour, 23);
  // a nord asciuga più tardi che a sud
  const north = dayConditions(simulateWall({ ...weather(list), sun }, { az: 0, tilt: 90, rock: 'calcare' }, 0), date);
  const southFirst = day.hours.findIndex(h => h.wetState === 'asciutta');
  const northFirst = north.hours.findIndex(h => h.wetState === 'asciutta');
  assert.ok(northFirst === -1 || northFirst >= southFirst, `${northFirst} ${southFirst}`);
});

test('pioggia probabile: le ore future non vanno oltre Accettabile', () => {
  const list = hours(48, () => ({ RH: 45, Td: -2, T: 10, pp: 60 }));
  const sim = simulateWall(weather(list), { az: 180, tilt: 90, rock: 'granito' }, T0 * 1000);
  const late = sim[40];
  assert.ok(late.score <= PERFECT - 1);
  assert.ok(late.rainRisk);
  const past = simulateWall(weather(list), { az: 180, tilt: 90, rock: 'granito' }, (T0 + 48 * 3600) * 1000)[40];
  assert.equal(past.rainRisk, false);
});

test('lettura della risposta e quota del posto', () => {
  const json = {
    latitude: 42.6, longitude: 12.6, elevation: 400,
    hourly: { time: [T0, T0 + 3600], temperature_2m: [10, 11], relative_humidity_2m: [50, 60], dew_point_2m: [0, 3], precipitation: [0, null] },
    daily: { sunrise: [T0 + 7.5 * 3600], sunset: [T0 + 17 * 3600] },
  };
  const w = parseRockWeather(json);
  assert.equal(w.hours.length, 2);
  // la riga di mezzanotte (fine dell'ora) è l'ora fra le 23 e le 24 del giorno prima
  assert.equal(w.hours[0].date, '2026-10-31');
  assert.equal(w.hours[0].hour, 23);
  assert.equal(w.hours[1].date, '2026-11-01');
  assert.equal(w.hours[1].hour, 0);
  assert.equal(w.hours[1].precip, 0);
  assert.deepEqual(w.sun['2026-11-01'], { rise: 7.5, set: 17 });
  assert.equal(parseRockWeather({}), null);
  // 400 m più in alto: 2,6° in meno, stesso punto di rugiada, umidità più alta
  const up = hoursAtAltitude(w.hours, 400);
  near(up[0].T, 7.4, 1e-9);
  assert.equal(up[0].Td, 0);
  assert.ok(up[0].RH > 50);
  assert.equal(hoursAtAltitude(w.hours, 0), w.hours);
  assert.ok(ROCKS.arenaria.wetAt > ROCKS.granito.wetAt && OK < PERFECT);
});

// --- Aggiunte della guida: correzione della pioggia, colori delle ore, colate ----------

test('correzione della pioggia: moltiplica solo la pioggia del modello', () => {
  const json = { latitude: 42.6, longitude: 12.6, hourly: { time: [Date.UTC(2026, 11, 10, 12) / 1000], precipitation: [1.5], temperature_2m: [8] } };
  assert.equal(parseRockWeather(json).hours[0].precip, 1.5);
  near(parseRockWeather(json, 'Europe/Rome', { rainFactor: 1.6 }).hours[0].precip, 2.4, 1e-9);
  assert.equal(parseRockWeather(json, 'Europe/Rome', { rainFactor: 0 }).hours[0].precip, 1.5, 'valore assurdo: nessuna correzione');
  assert.equal(parseRockWeather(json, 'Europe/Rome', { rainFactor: 2 }).hours[0].T, 8);
  assert.deepEqual(RAIN_FACTORS.map(f => f.value), [1, 1.3, 1.6, 2]);
});

test('colore delle ore: perfetta, accettabile, bagnata, umida, calda, fredda, vento', () => {
  assert.equal(hourKind({ verdict: 'perfect' }), 'top');
  assert.equal(hourKind({ verdict: 'ok' }), 'ok');
  assert.equal(hourKind({ verdict: 'no', precip: 1, wetState: 'asciutta', snowDepth: 0 }), 'wet');
  assert.equal(hourKind({ verdict: 'no', precip: 0, wetState: 'bagnata', snowDepth: 0 }), 'wet');
  assert.equal(hourKind({ verdict: 'no', precip: 0, wetState: 'umida', snowDepth: 0 }), 'hum');
  assert.equal(hourKind({ verdict: 'no', precip: 0, wetState: 'asciutta', snowDepth: 0, limiting: 'cond' }), 'hum');
  assert.equal(hourKind({ verdict: 'no', precip: 0, wetState: 'asciutta', snowDepth: 0, limiting: 'temp', rockT: 38 }), 'hot');
  assert.equal(hourKind({ verdict: 'no', precip: 0, wetState: 'asciutta', snowDepth: 0, limiting: 'temp', rockT: -2 }), 'cold');
  assert.equal(hourKind({ verdict: 'no', precip: 0, wetState: 'asciutta', snowDepth: 0, limiting: 'wind' }), 'wind');
  for (const k of ['top', 'ok', 'hum', 'wet', 'hot', 'cold', 'wind']) assert.ok(HOUR_KINDS[k]);
});

test('colate: sul calcare dopo tanta pioggia, non sul granito né con poca pioggia', () => {
  const list = hours(24 * 6, (i) => ({ precip: i >= 24 * 3 && i < 24 * 3 + 10 ? 3 : 0 })); // 30 mm il quarto giorno
  const date = list[24 * 5].date;
  const seep = seepWarning(list, date, 'calcare');
  assert.deepEqual(seep, { mm: 30, days: 3 });
  assert.equal(seepWarning(list, date, 'granito'), null);
  assert.equal(seepWarning(hours(24 * 6, () => ({ precip: 0.1 })), date, 'calcare'), null);
  // tanta pioggia in una settimana, poca negli ultimi 3 giorni
  const week = hours(24 * 9, (i) => ({ precip: i >= 24 && i < 24 + 20 ? 3 : 0 })); // 60 mm il secondo giorno
  assert.deepEqual(seepWarning(week, week[24 * 8].date, 'calcare'), { mm: 60, days: 7 });
  assert.ok(GRIP_CREDIT.includes('Grip Conditions'));
  assert.match(GRIP_URL, /^https:\/\/www\.gripconditions\.com\//);
});

test('motivi della roccia: etichetta delle colate, aderenza in parole, tutti nel riquadro', async () => {
  const { rockReasons, gripWord, seepText } = await import('../../src/lib/where-today.js');
  const rd = { allDry: true, dryFrom: null, dryUntil: null, condUntil: null, before: { mm: 0, last: null }, verdict: 'perfect', window: { from: 12, to: 15 }, hours: [12, 13, 14].map(hour => ({ hour, rockT: 15 })), grip: { value: 75, hour: 13 } };
  const plain = rockReasons(rd, { today: '2026-12-14' });
  assert.ok(plain.chips.every(c => c.kind !== 'drip'));
  assert.ok(plain.reasons.every(r => r.rock));
  assert.match(plain.reasons.find(r => r.title.startsWith('Condizioni perfette')).text, /aderenza buona/);
  assert.doesNotMatch(JSON.stringify(plain), /Grip index/);
  const wet = rockReasons(rd, { today: '2026-12-14', seep: { mm: 38.4, days: 3 } });
  assert.ok(wet.chips.some(c => c.kind === 'drip' && c.text === 'Controlla le colate'));
  assert.match(wet.reasons.at(-1).text, /Negli ultimi 3 giorni sono caduti 38 mm\./);
  assert.equal(seepText({ mm: 51.2, days: 7 }), 'Negli ultimi 7 giorni sono caduti 51 mm.');
  assert.equal(gripWord(85), 'ottima');
  assert.equal(gripWord(30), 'scarsa');
});

// --- Correzioni di dicembre 2026: ora della pioggia, roccia umida -------------------------

test('ore: la riga delle 8 porta la pioggia fra le 7 e le 8 e va nel quadretto 7–8', () => {
  // 11/12/2026: righe alle 07 e alle 08 UTC = 8 e 9 ora italiana
  const t7 = Date.UTC(2026, 11, 11, 7) / 1000;
  const json = { latitude: 42.6, longitude: 12.6, hourly: { time: [t7, t7 + 3600], precipitation: [4.6, 0.2] } };
  const [a, b] = parseRockWeather(json).hours;
  assert.deepEqual([a.date, a.hour, a.precip], ['2026-12-11', 7, 4.6]);
  assert.deepEqual([b.date, b.hour], ['2026-12-11', 8]);
});

test('pioggia dei giorni prima: l\'ora fra le 23 e le 24 conta nel suo giorno, la frase dice quando è finita', async () => {
  const { rainEndText } = await import('../../src/lib/where-today.js');
  const list = hours(24 * 4, (i, hour) => ({ precip: i === 24 * 2 + 23 ? 1.2 : 0 }));
  const date = list[24 * 3].date;
  const r = rainSince(list, date);
  assert.equal(r.mm, 1.2);
  assert.equal(r.last.hour, 23);
  assert.equal(rainEndText(r.last, date), 'ieri a mezzanotte');
  assert.equal(rainEndText({ date: '2026-12-13', hour: 16 }, '2026-12-14'), 'ieri alle 17');
  assert.equal(rainEndText({ date: '2026-12-14', hour: 0 }, '2026-12-14'), 'oggi all’una');
});

test('roccia umida: il calcolo non dà mai Perfetto o Accettabile, la striscia la colora di giallo', () => {
  // pioviggine al mattino del secondo giorno, poi sole tiepido e aria secca: la roccia asciuga piano
  const sun = {};
  const list = hours(24 * 4, (i, hour) => {
    const day = Math.floor(i / 24);
    const rain = day === 2 && hour >= 6 && hour <= 7 ? 0.5 : 0;
    return { precip: rain, RH: rain ? 95 : 60, T: hour > 9 && hour < 16 ? 12 : 8, Td: 2, cloud: rain ? 100 : 40, wind: 6, dni: hour >= 9 && hour <= 14 && !rain ? 300 : 0, dhi: hour >= 8 && hour <= 15 && !rain ? 60 : 0, ghi: hour >= 8 && hour <= 15 && !rain ? 200 : 0 };
  });
  for (const h of list) sun[h.date] = { rise: 7.5, set: 16.8 };
  const sim = simulateWall({ ...weather(list), sun }, { az: 0, tilt: 90, rock: 'calcare' }, 0);
  const damp = sim.filter(h => h.wetState === 'umida');
  assert.ok(damp.length > 0, 'ci sono ore umide');
  assert.ok(damp.some(h => h.score >= OK), 'con il solo punteggio qualcuna sarebbe andata bene');
  assert.ok(damp.every(h => h.verdict === 'no'));
  assert.ok(damp.every(h => hourKind(h) === 'hum'));
  // la finestra del giorno contiene solo ore asciutte
  const day = dayConditions(sim, list[24 * 2].date);
  if (day.window) assert.ok(day.hours.filter(h => h.hour >= day.window.from && h.hour < day.window.to).every(h => h.wetState === 'asciutta'));
});

test('inclinazione della scheda: gradi per il calcolo, sotto lo strapiombo la pioggia senza vento non arriva', async () => {
  const { tiltOf, TILT_LABELS } = await import('../../src/lib/rock-conditions.js');
  const { placeSimulation } = await import('../../src/lib/where-today.js');
  assert.equal(tiltOf('placca'), 65);
  assert.equal(tiltOf('strapiombo'), 110);
  assert.equal(tiltOf(''), null);
  assert.equal(tiltOf('obliqua'), null);
  assert.equal(TILT_LABELS.verticale, 'Verticale');
  const list = hours(24 * 3, (i) => ({ precip: i >= 40 && i < 44 ? 2 : 0, wind: 0, RH: 90 }));
  const w = weather(list);
  const place = { lat: 42.6, lng: 12.6, az: 180, altitude: null, rock: 'calcare' };
  const vertical = placeSimulation(place, w);
  const over = placeSimulation({ ...place, tilt: 110 }, w);
  assert.equal(vertical[43].wetState, 'bagnata');
  assert.notEqual(over[43].wetState, 'bagnata');
});
