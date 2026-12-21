// «Dove vado oggi?»: periodo consigliato, quota, pioggia dei giorni prima, giudizio e proposte
process.env.TZ = 'Europe/Rome';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rainBefore } from '../../src/lib/weather.js';
import { exposureAzimuth } from '../../src/lib/sun.js';
import {
  parseSeason, inSeason, seasonOf, parseAltitude, isWooded, approachMinutes, exposurePhrase,
  dayWeather, tempAt, moodFor, stormy, sunChip, whenText, evaluate, laterText, suggest, moodText, bestRockText,
  climberLevel, fitPlaces,
} from '../../src/lib/where-today.js';
import { wherePlaces, parkingName, cragStars, routeAltitude } from '../../src/lib/where-places.js';

const SPOLETO = { lat: 42.73, lng: 12.74 };
const DEC = new Date(2026, 11, 12);
const JUL = new Date(2026, 6, 15);

test('periodo consigliato: stagioni, mesi, tutto l’anno, non praticabile', () => {
  const winter = parseSeason('Inverno - Primavera - Autunno');
  assert.equal(winter.known, true);
  assert.deepEqual(winter.seasons, ['inverno', 'primavera', 'autunno']);
  assert.equal(winter.label, 'in inverno, primavera e autunno');
  assert.deepEqual(winter.months, [0, 1, 2, 3, 4, 8, 9, 10, 11]);
  // le stagioni restano nell'ordine scritto dalla guida
  assert.equal(parseSeason('Primavera-Inverno-Autunno').label, 'in primavera, inverno e autunno');
  const summer = parseSeason('Estate');
  assert.equal(summer.label, 'd’estate');
  assert.deepEqual(summer.months, [5, 6, 7]);
  const range = parseSeason('da ottobre a maggio');
  assert.deepEqual(range.months, [0, 1, 2, 3, 4, 9, 10, 11]);
  assert.equal(range.label, 'da ottobre a maggio');
  assert.deepEqual(parseSeason('ott-mag').months, range.months);
  assert.equal(parseSeason("Tutto l'anno").months.length, 12);
  assert.equal(parseSeason('tutto l’anno').label, 'tutto l’anno');
  assert.equal(parseSeason('Non praticabile').closed, true);
  assert.equal(parseSeason('').known, false);
  assert.equal(parseSeason('quando vuoi').known, false);
});

test('periodo consigliato: il giorno è nel periodo?', () => {
  assert.equal(inSeason(parseSeason('Inverno - Primavera - Autunno'), DEC), true);
  assert.equal(inSeason(parseSeason('Estate'), DEC), false);
  assert.equal(inSeason(parseSeason('Estate'), JUL), true);
  assert.equal(inSeason(parseSeason(''), DEC), null);
  assert.equal(inSeason(parseSeason('Non praticabile'), JUL), false);
  assert.equal(seasonOf(DEC), 'inverno');
  assert.equal(seasonOf(new Date(2026, 2, 1)), 'primavera');
  assert.equal(seasonOf(JUL), 'estate');
  assert.equal(seasonOf(new Date(2026, 10, 30)), 'autunno');
});

test('quota, bosco, avvicinamento ed esposizione scritti dalla guida', () => {
  assert.equal(parseAltitude('700 m s.l.m.'), 700);
  assert.equal(parseAltitude('580 m'), 580);
  assert.equal(parseAltitude('1.250 m'), 1250);
  assert.equal(parseAltitude('quota 900'), 900);
  assert.equal(parseAltitude('10 min avv.'), null);
  assert.equal(parseAltitude(''), null);
  assert.equal(isWooded('Ovest / Bosco'), true);
  assert.equal(isWooded('Sud-Est (molto ombreggiata nel bosco)'), true);
  assert.equal(isWooded('Sud'), false);
  assert.equal(approachMinutes('15–25 min'), 15);
  assert.equal(approachMinutes('1 h'), 60);
  assert.equal(approachMinutes('Pochi minuti'), 5);
  assert.equal(approachMinutes(''), null);
  assert.equal(exposurePhrase('Sud, Ovest'), 'sud e ovest');
  assert.equal(exposurePhrase('Ovest / Bosco'), 'ovest');
  assert.equal(exposurePhrase('Sud-Est (molto ombreggiata nel bosco)'), 'sud-est');
});

test('pioggia dei giorni prima e meteo del giorno scelto', () => {
  const days = [
    { date: '2026-12-10', precip: 6.2, tmax: 9, tmin: 3 },
    { date: '2026-12-11', precip: 0.4, tmax: 10, tmin: 2 },
    { date: '2026-12-12', precip: 0, tmax: 11, tmin: 1, rain: 0, code: 0, wind: 8 },
    { date: '2026-12-13', precip: null, tmax: 12, tmin: 2 },
  ];
  assert.deepEqual(rainBefore(days, '2026-12-12'), { mm: 6.6, last: '2026-12-10' });
  assert.deepEqual(rainBefore(days, '2026-12-13'), { mm: 0.4, last: null });
  // la previsione salvata non ha i giorni prima: non si sa
  assert.equal(rainBefore(days, '2026-12-10'), null);
  const w = dayWeather({ days, elevation: 420 }, '2026-12-12');
  assert.equal(w.tmax, 11);
  assert.equal(w.elevation, 420);
  assert.deepEqual(w.wet, { mm: 6.6, last: '2026-12-10' });
  assert.equal(dayWeather({ days }, '2026-12-20'), null);
  assert.equal(dayWeather(null, '2026-12-12'), null);
  assert.equal(dayWeather({ days }, '2026-12-12').elevation, null);
});

test('temperatura alla quota, cosa cercare, maltempo', () => {
  assert.equal(tempAt(10, 700, 300), 10 - 400 * 0.0065);
  assert.equal(tempAt(10, null, 300), 10);
  assert.equal(tempAt(null, 700, 300), null);
  // differenze di quota esagerate (dati sbagliati) non danno temperature assurde
  assert.equal(tempAt(10, 9000, 0), 10 - 1500 * 0.0065);
  assert.equal(moodFor(10, JUL), 'sole');
  assert.equal(moodFor(28, DEC), 'ombra');
  assert.equal(moodFor(20, DEC), 'mite');
  assert.equal(moodFor(null, DEC), 'sole');
  assert.equal(moodFor(null, JUL), 'ombra');
  assert.equal(moodFor(null, new Date(2026, 3, 20)), 'mite');
  assert.equal(stormy({ code: 95, rain: 20 }), true);
  assert.equal(stormy({ code: 3, rain: 70 }), true);
  assert.equal(stormy({ code: 1, rain: 10 }), false);
  assert.equal(stormy(null), false);
});

test('etichetta del sole e giorno della pioggia', () => {
  const info = { sunrise: 450, sunset: 1000, intervals: [[450, 900]] };
  assert.equal(sunChip(info, 'sole'), 'Sole fino alle 15');
  assert.equal(sunChip(info, 'ombra'), 'Ombra dalle 15');
  assert.equal(sunChip({ sunrise: 450, sunset: 1000, intervals: [[780, 990]] }, 'ombra'), 'Ombra fino alle 13');
  assert.equal(sunChip({ sunrise: 450, sunset: 1000, intervals: [] }, 'sole'), 'In ombra tutto il giorno');
  assert.equal(sunChip(info, 'sole', true), 'Nel bosco: poco sole');
  assert.equal(sunChip(info, 'ombra', true), 'All’ombra del bosco');
  assert.equal(whenText('2026-12-12', '2026-12-12'), 'oggi');
  assert.equal(whenText('2026-12-11', '2026-12-12'), 'ieri');
  assert.equal(whenText('2026-12-10', '2026-12-12'), 'l’altro ieri');
  assert.equal(whenText('2026-12-08', '2026-12-12'), 'martedì');
});

// Posti di prova vicino a Spoleto (non sono vie vere)
const place = (id, exposure, extra = {}) => ({
  id, name: id, type: 'falesia', ...SPOLETO, az: exposureAzimuth(exposure), exposure,
  season: '', altitude: 500, approach: '10 min', parking: 'parcheggio della prova', closedUntil: '', closedText: '', ...extra,
});
const SOUTH = place('sud', 'Sud', { season: 'Inverno - Primavera - Autunno' });
const NORTH = place('nord', 'Nord');
const WOOD = place('bosco', 'Ovest / Bosco', { season: 'Estate', altitude: 700 });
const cold = { tmax: 9, tmin: 1, rain: 0, code: 0, wind: 10, elevation: 500, wet: { mm: 0, last: null } };
const hot = { tmax: 31, tmin: 19, rain: 0, code: 0, wind: 10, elevation: 500, wet: { mm: 0, last: null } };
const ctxDec = (extra = {}) => ({ date: '2026-12-12', day: DEC, today: '2026-12-12', nowMin: null, weather: cold, prefer: 'auto', ...extra });
const ctxJul = (extra = {}) => ({ date: '2026-07-15', day: JUL, today: '2026-07-15', nowMin: null, weather: hot, prefer: 'auto', ...extra });

test('giudizio: d’inverno vince la parete a sud, d’estate quella nel bosco', () => {
  const south = evaluate(SOUTH, ctxDec());
  assert.equal(south.verdict, 'ottima');
  assert.equal(south.mood, 'sole');
  assert.ok(south.reasons.some(r => r.kind === 'ok' && /^Al sole tutto il giorno/.test(r.title)));
  assert.ok(south.reasons.some(r => r.title === 'Stagione giusta' && /in inverno, primavera e autunno/.test(r.text)));
  assert.ok(south.reasons.some(r => r.title === 'Roccia asciutta'));
  assert.deepEqual(south.chips.map(c => c.kind), ['sun', 'dry', 'walk']);
  assert.equal(south.chips[2].text, '10 min a piedi');
  const north = evaluate(NORTH, ctxDec());
  assert.equal(north.verdict, 'no');
  assert.equal(north.reasons[0].kind, 'bad');
  const wood = evaluate(WOOD, ctxDec());
  assert.equal(wood.verdict, 'no');
  assert.equal(laterText(wood), 'nel bosco, poco sole; la guida la consiglia d’estate');
  // d'estate con il caldo si cerca l'ombra
  const summerWood = evaluate(WOOD, ctxJul());
  assert.equal(summerWood.mood, 'ombra');
  assert.notEqual(summerWood.verdict, 'no');
  assert.ok(summerWood.score > evaluate(SOUTH, ctxJul()).score);
});

test('giudizio: la temperatura si corregge con la quota del posto', () => {
  const high = evaluate({ ...SOUTH, altitude: 1500 }, ctxDec());
  const temp = high.reasons.find(r => /di massima/.test(r.title));
  assert.equal(temp.title, `${Math.round(9 - 1000 * 0.0065)}° di massima a 1500 m`);
});

test('giudizio: pioggia dei giorni prima, chiusure, preferenza scelta a mano', () => {
  const wet = { ...cold, wet: { mm: 9, last: '2026-12-11' } };
  const shade = evaluate(NORTH, ctxDec({ weather: wet }));
  const bad = shade.reasons.find(r => r.title === 'Roccia forse bagnata');
  assert.ok(bad);
  assert.match(bad.text, /9 mm di pioggia nei due giorni prima, l’ultima ieri/);
  const sunny = evaluate(SOUTH, ctxDec({ weather: wet }));
  assert.ok(sunny.reasons.some(r => r.kind === 'warn' && r.title === 'Roccia forse umida'));
  assert.ok(sunny.score < evaluate(SOUTH, ctxDec()).score);
  // è piovuto l'altro ieri: al sole ormai è asciutta, all'ombra no
  const before = { ...cold, wet: { mm: 9, last: '2026-12-10' } };
  const dried = evaluate(SOUTH, ctxDec({ weather: before }));
  assert.ok(dried.reasons.some(r => r.kind === 'ok' && r.title === 'Roccia asciutta' && /l’ultima l’altro ieri: al sole ormai è asciutta/.test(r.text)));
  assert.ok(dried.chips.some(c => c.kind === 'dry'));
  assert.ok(evaluate(NORTH, ctxDec({ weather: before })).reasons.some(r => r.title === 'Roccia forse bagnata'));
  // pioggia sparsa, nessun giorno con almeno 1 mm
  const spread = evaluate(NORTH, ctxDec({ weather: { ...cold, wet: { mm: 1.4, last: null } } }));
  assert.ok(spread.reasons.some(r => r.title === 'Forse umida' && /Un po’ di pioggia nei giorni prima/.test(r.text)));
  // chiusa per un avviso: mai fra le proposte, anche se tutto il resto va bene
  const closed = evaluate({ ...SOUTH, closedUntil: '2027-01-31', closedText: 'Nidificazione del falco' }, ctxDec());
  assert.equal(closed.verdict, 'no');
  assert.equal(closed.reasons[0].title, 'Chiusa');
  assert.match(laterText(closed), /^chiusa/);
  // chiusura già finita: non conta
  assert.notEqual(evaluate({ ...SOUTH, closedUntil: '2026-11-30' }, ctxDec()).verdict, 'no');
  assert.equal(evaluate({ ...SOUTH, season: 'Non praticabile' }, ctxDec()).verdict, 'no');
  // chi cerca l'ombra anche d'inverno la trova
  const north = evaluate(NORTH, ctxDec({ prefer: 'ombra' }));
  assert.equal(north.mood, 'ombra');
  assert.ok(north.score > evaluate(SOUTH, ctxDec({ prefer: 'ombra' })).score);
});

test('giudizio senza meteo e senza esposizione', () => {
  const noWeather = evaluate(SOUTH, ctxDec({ weather: null }));
  assert.equal(noWeather.mood, 'sole');
  assert.ok(!noWeather.reasons.some(r => /di massima|Roccia/.test(r.title)));
  const noExpo = evaluate({ ...SOUTH, az: null, exposure: '' }, ctxDec());
  assert.equal(noExpo.frac, null);
  assert.ok(!noExpo.chips.some(c => c.kind === 'sun'));
});

test('proposte: le migliori, quelle da rimandare, sera e maltempo', () => {
  const places = [WOOD, NORTH, SOUTH, place('ovest', 'Ovest')];
  const s = suggest(places, ctxDec());
  assert.equal(s.mood, 'sole');
  assert.equal(s.picks[0].place.id, 'sud');
  assert.ok(s.picks.every(e => e.verdict !== 'no'));
  assert.ok(s.later.some(e => e.place.id === 'bosco'));
  assert.ok(s.later.every(e => laterText(e)));
  assert.equal(s.late, false);
  assert.equal(s.storm, false);
  // alle 16:10 di dicembre resta meno di un'ora di luce
  assert.equal(suggest(places, ctxDec({ nowMin: 16 * 60 + 10 })).late, true);
  assert.equal(suggest(places, ctxDec({ nowMin: 10 * 60 + 30 })).late, false);
  // Dopo il tramonto: buio, oggi non c'è più niente da proporre
  assert.equal(suggest(places, ctxDec({ nowMin: 16 * 60 + 10 })).dark, false);
  assert.equal(suggest(places, ctxDec({ nowMin: 20 * 60 })).dark, true);
  assert.equal(suggest(places, ctxDec({ nowMin: 10 * 60 + 30 })).dark, false);
  const storm = suggest(places, ctxDec({ weather: { ...cold, code: 95, rain: 80 } }));
  assert.equal(storm.storm, true);
  assert.equal(suggest(places, ctxDec({ weather: { ...cold, wind: 55 } })).windy, true);
  assert.equal(suggest([], ctxDec()).picks.length, 0);
});

test('proposte: la sera la frase del sole e il giudizio dicono la stessa cosa', () => {
  const late = evaluate(SOUTH, ctxDec({ nowMin: 16 * 60 + 10 }));
  const sun = late.reasons.find(r => /sole/i.test(r.title));
  assert.equal(sun.kind, 'ok');
  assert.match(sun.title, /tutto il giorno/);
});

test('giorno migliore per la roccia: si parte da oggi, poi l’eventuale giorno migliore', () => {
  const day = (i, label, verdict, score, from, to) => ({ i, label, rd: verdict ? { verdict, score, window: verdict === 'no' ? null : { from, to } } : null });
  // Oggi va bene ed è il giorno migliore
  assert.equal(bestRockText([day(0, 'Oggi', 'perfect', 90, 9, 12), day(1, 'Domani', 'ok', 70, 10, 13)]), 'Oggi perfetta dalle 9 alle 12.');
  // Oggi va bene, domani ancora meglio
  assert.equal(bestRockText([day(0, 'Oggi', 'perfect', 84, 9, 12), day(1, 'Domani', 'perfect', 93, 11, 14)]), 'Oggi perfetta dalle 9 alle 12; domani ancora meglio, dalle 11 alle 14.');
  assert.equal(bestRockText([day(0, 'Oggi', 'ok', 66, 9, 12), day(1, 'Domani', 'ok', 60, 11, 14), day(2, 'Venerdì', 'perfect', 88, 10, 13)]), 'Oggi accettabile dalle 9 alle 12; meglio venerdì, dalle 10 alle 13.');
  // Pochi punti in più non bastano per nominare un altro giorno; un giudizio migliore sì
  assert.equal(bestRockText([day(0, 'Oggi', 'perfect', 86, 9, 12), day(1, 'Domani', 'perfect', 89, 11, 14)]), 'Oggi perfetta dalle 9 alle 12.');
  assert.equal(bestRockText([day(0, 'Oggi', 'ok', 80, 9, 12), day(1, 'Domani', 'perfect', 82, 11, 14)]), 'Oggi accettabile dalle 9 alle 12; meglio domani, dalle 11 alle 14.');
  // Oggi niente (o giornata finita): il giorno migliore dei prossimi
  assert.equal(bestRockText([day(0, 'Oggi', 'no', 40), day(1, 'Domani', 'perfect', 85, 10, 15)]), 'Meglio domani, dalle 10 alle 15.');
  assert.equal(bestRockText([day(1, 'Domani', 'ok', 62, 10, 13), day(2, 'Sabato', 'ok', 60, 11, 14)]), 'Accettabile domani, dalle 10 alle 13.');
  assert.equal(bestRockText([day(0, 'Oggi', 'no', 30), day(1, 'Domani', 'no', 20), day(2, 'Sabato', 'no', 10)]), 'Nei prossimi 3 giorni nessuna finestra buona per la roccia.');
  assert.equal(bestRockText([day(1, 'Domani', 'no', 20)]), 'Domani nessuna finestra buona per la roccia.');
});

test('frase in cima: freddo, caldo, mite, senza meteo, scelta a mano', () => {
  assert.equal(moodText({ mood: 'sole', weather: { tmin: 3.6, tmax: 11.2 }, day: DEC }), 'Freddo: pareti al sole');
  assert.equal(moodText({ mood: 'ombra', weather: { tmin: 19, tmax: 31 }, day: JUL }), 'Caldo: pareti all’ombra');
  assert.equal(moodText({ mood: 'mite', weather: { tmin: 10, tmax: 20 }, day: DEC }), 'Temperature miti: sole e ombra vanno bene');
  assert.equal(moodText({ mood: 'sole', weather: null, day: DEC }), 'Senza meteo: pareti al sole, come si fa in inverno');
  assert.equal(moodText({ mood: 'ombra', weather: null, day: JUL }), 'Senza meteo: pareti all’ombra, come si fa d’estate');
  assert.equal(moodText({ mood: 'ombra', prefer: 'ombra', weather: { tmin: 1, tmax: 9 }, day: DEC }), 'Cerchi l’ombra');
  assert.equal(moodText({ mood: 'mite', weather: null, day: DEC }), 'Senza meteo: le pareti migliori per la stagione');
});

test('posti fra cui scegliere: falesie con le vie e vie lunghe con una posizione', () => {
  assert.equal(parkingName({ title: "Parcheggio Sant'Andrea", code: 'P5' }), "parcheggio Sant'Andrea");
  assert.equal(parkingName({ title: 'Piazzale della chiesa', code: 'P1' }), 'parcheggio P1');
  assert.equal(parkingName(null), '');
  const points = [
    { id: 'p1', data: { kind: 'parcheggio', code: 'P1', title: 'Parcheggio del bosco', lat: 42.7, lng: 12.7 } },
    { id: 's1-pin', data: { kind: 'settore', code: '1', title: 'Valle', lat: 42.8, lng: 12.8 } },
  ];
  const sectors = [{ id: 's1', data: { shortName: 'Valle', approachTime: '10–20 min' } }];
  const base = { sector: { id: 's1' }, exposure: 'Sud', season: 'Estate', altitude: '650 m s.l.m.', alerts: [], gps: {}, approachTime: '' };
  const routes = [
    { id: 'falesia-a', data: { ...base, type: 'falesia', name: 'Falesia A', gps: { lat: 42.71, lng: 12.71 }, parking: 'p1', cragRoutes: [{ name: 'Uno', grade: '5c' }, { name: 'Due', grade: '6b' }] } },
    { id: 'falesia-vuota', data: { ...base, type: 'falesia', name: 'Vuota', gps: { lat: 42.7, lng: 12.7 }, cragRoutes: [] } },
    { id: 'via-b', data: { ...base, type: 'multipitch', name: 'Via B', parking: 'p1', altitude: '', gradeMax: '6a', length: '200 m', pitches: [{}, {}, {}], approachTime: '40 min',
      alerts: [{ date: new Date(2026, 0, 1), level: 'chiusa', text: 'Nidificazione', until: new Date(2027, 5, 30, 12) }] } },
    { id: 'via-senza-posto', data: { ...base, type: 'multipitch', name: 'Via C', gradeMax: '5c', length: '', pitches: [{}] } },
  ];
  const places = wherePlaces(routes, { sectors, points, now: new Date(2026, 11, 12) });
  assert.deepEqual(places.map(p => p.id), ['falesia-a', 'via-b']);
  const [a, b] = places;
  assert.equal(a.meta, 'Falesia · 2 vie · 5c – 6b · 650 m');
  assert.equal(a.altitude, 650);
  assert.equal(a.approach, '10–20 min'); // quello del settore
  assert.equal(a.area, 'Valle');
  assert.equal(a.az, 180);
  assert.equal(a.tilt, null); // inclinazione non indicata: il calcolo usa la parete verticale
  assert.equal(wherePlaces([{ ...routes[0], data: { ...routes[0].data, inclination: 'strapiombo' } }], { sectors, points })[0].tilt, 110);
  assert.equal(a.parking, 'parcheggio del bosco');
  assert.deepEqual(a.nav, [42.7, 12.7]); // si naviga fino al parcheggio
  assert.equal(a.closedUntil, '');
  // senza attacco: la posizione del parcheggio
  assert.equal(b.lat, 42.7);
  assert.equal(b.meta, 'Via lunga · 6a · 200 m · 3 tiri');
  // via lunga senza quota: quella della falesia più vicina dello stesso settore (entro 1,5 km)
  assert.equal(b.altitude, 650);
  const withQuota = { ...routes[2], data: { ...routes[2].data, horizon: { base: '0', quota: 512.4 } } };
  assert.equal(routeAltitude(withQuota, routes, { lat: 42.7, lng: 12.7 }), 512);
  assert.equal(routeAltitude(routes[2], routes, { lat: 42.9, lng: 12.9 }), null); // falesia troppo lontana
  assert.equal(b.approach, '40 min');
  assert.equal(b.closedUntil, '2027-06-30');
  assert.equal(b.closedText, 'Nidificazione');
  // falesia senza gradi leggibili: niente «N.D.» nella riga
  const nd = wherePlaces([{ id: 'x', data: { ...base, type: 'falesia', name: 'X', gps: { lat: 1, lng: 1 }, gradeMax: '', cragRoutes: [{ name: 'Una', grade: '?' }] } }], { sectors, points });
  assert.equal(nd[0].meta, 'Falesia · 1 via · 650 m');
});

// --- Vie adatte a chi guarda ---------------------------------------------------------

const climb = (id, grade, g, stars = 0) => ({ id, name: id, grade, g, stars });
const CRAG = {
  id: 'f', type: 'falesia', climbs: [
    climb('f/a', '5c', 6, 2), climb('f/b', '6a', 7, 4), climb('f/c', '6b', 9, 5),
    climb('f/d', '7a', 12, 5), climb('f/e', '4b', 1, 1), climb('f/p', 'progetto', null, 0),
  ],
};
const HARD = { id: 'h', type: 'falesia', climbs: [climb('h/a', '7c', 16, 3)] };
const EASY = { id: 'e', type: 'falesia', climbs: [climb('e/a', '4a', 0, 2)] };

test('stelle delle vie di falesia e vie nei posti fra cui scegliere', () => {
  assert.equal(cragStars('+++'), 3);
  assert.equal(cragStars('★★'), 2);
  assert.equal(cragStars('++++++++'), 5);
  assert.equal(cragStars(''), 0);
  assert.equal(cragStars(undefined), 0);
});

test('livello: la via più difficile spuntata, 3 mezzi gradi sotto e 2 sopra', () => {
  assert.equal(climberLevel([CRAG], new Set()), null);
  assert.deepEqual(climberLevel([CRAG], new Set(['f/b'])), { max: 7, from: 4, to: 9 });
  assert.deepEqual(climberLevel([CRAG], new Set(['f/b', 'f/a', 'x'])), { max: 7, from: 4, to: 9 });
  assert.deepEqual(climberLevel([EASY], new Set(['e/a'])), { max: 0, from: 0, to: 2 });
  assert.equal(climberLevel([CRAG], new Set(['f/p'])), null); // i progetti non contano
});

test('vie adatte: niente spunte, prima le più belle (senza progetti)', () => {
  const r = fitPlaces([CRAG, HARD], {});
  assert.equal(r.places.length, 2);
  const fit = r.places[0].fit;
  assert.deepEqual(fit.climbs.map(c => c.id), ['f/d', 'f/c', 'f/b']);
  assert.equal(fit.count, 5);
  assert.equal(fit.level, false);
  assert.ok(fit.bonus > 0);
});

test('vie adatte: il proprio grado o poco più, senza le vie già fatte', () => {
  const done = new Set(['f/b']);
  const level = climberLevel([CRAG], done);
  const r = fitPlaces([CRAG, HARD, { id: 'n', type: 'multipitch' }], { done, level });
  const crag = r.places.find(p => p.id === 'f');
  assert.deepEqual(crag.fit.climbs.map(c => c.id), ['f/c', 'f/a']);
  assert.equal(crag.fit.easy, false);
  assert.ok(r.places.some(p => p.id === 'n')); // senza vie: resta com'è
  assert.ok(!r.places.some(p => p.id === 'h'));
  assert.equal(r.hard, 1);
  // con la spunta tornano anche quelle fatte
  const all = fitPlaces([CRAG], { done, level, includeDone: true });
  assert.deepEqual(all.places[0].fit.climbs.map(c => c.id), ['f/c', 'f/b', 'f/a']);
});

test('vie adatte: tutte fatte, oppure solo vie più facili', () => {
  const done = new Set(['f/a', 'f/b', 'f/c']);
  const level = climberLevel([CRAG], done);
  const r = fitPlaces([CRAG, EASY], { done, level });
  // nella falesia restano solo vie più facili (4b) e il 7a fuori grado
  const crag = r.places.find(p => p.id === 'f');
  assert.equal(crag.fit.easy, true);
  assert.deepEqual(crag.fit.climbs.map(c => c.id), ['f/e']);
  assert.ok(crag.fit.bonus < 0.15 * (1 / 5));
  // senza vie più facili non fatte: «già fatte tutte»
  const r2 = fitPlaces([{ id: 'g', type: 'falesia', climbs: [climb('g/a', '6a', 7, 3)] }], { done: new Set(['g/a']), level });
  assert.equal(r2.places.length, 0);
  assert.equal(r2.done, 1);
  // via lunga già fatta
  const mp = { id: 'm', type: 'multipitch', climbs: [climb('m', 'V', 3, 0)] };
  const r3 = fitPlaces([mp], { done: new Set(['m']) });
  assert.equal(r3.done, 1);
  assert.equal(fitPlaces([mp], { done: new Set(['m']), includeDone: true }).places.length, 1);
});

test('giudizio: bonus delle vie belle e avviso delle vie più facili', () => {
  const base = { ...SOUTH, climbs: CRAG.climbs };
  const [fit] = fitPlaces([base], {}).places;
  const say = r => `${r.title} ${r.text}`;
  const a = evaluate(base, ctxDec()), b = evaluate(fit, ctxDec());
  assert.ok(b.score > a.score);
  assert.ok(b.reasons.some(r => r.kind === 'ok' && /5 vie da provare/.test(say(r))));
  const easy = { ...fit, fit: { ...fit.fit, easy: true, bonus: -0.1 } };
  assert.ok(evaluate(easy, ctxDec()).reasons.some(r => r.kind === 'warn' && /più facili del tuo grado/.test(say(r))));
});
