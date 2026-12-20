// Sole sulla parete, meteo, ordinamento dell'elenco, novità
process.env.TZ = 'Europe/Rome';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sunPosition, exposureAzimuth, sunOnWall, sunText, clock, inSun, sunLeft, sunDays } from '../../src/lib/sun.js';
import { weatherUrl, parseWeather, weatherKind, weatherAdvice, dayLabel, windFrom, windFromName } from '../../src/lib/weather.js';
import { parseMinutes, distanceKm, distanceText, sortBy, SORTS } from '../../src/lib/sorting.js';
import { newsHtml, newsPlain } from '../../src/lib/news.js';

const SPOLETO = { lat: 42.73, lng: 12.74 };

test('sole: posizione a mezzogiorno d\'estate e di notte', () => {
  const noon = sunPosition(new Date('2026-06-21T11:10:00Z'), SPOLETO.lat, SPOLETO.lng);
  assert.ok(noon.elevation > 65 && noon.elevation < 75, `elevazione ${noon.elevation}`);
  assert.ok(Math.abs(noon.azimuth - 180) < 15, `azimut ${noon.azimuth}`);
  assert.ok(sunPosition(new Date('2026-06-21T23:00:00Z'), SPOLETO.lat, SPOLETO.lng).elevation < 0);
});

test('esposizione: dal testo alla direzione', () => {
  assert.equal(exposureAzimuth('Sud'), 180);
  assert.equal(exposureAzimuth('Sud-Est'), 135);
  assert.equal(exposureAzimuth('sudovest'), 225);
  assert.equal(exposureAzimuth('SE'), 135);
  assert.equal(exposureAzimuth('Ovest (pomeriggio)'), 270);
  assert.equal(exposureAzimuth('W'), 270);
  assert.equal(exposureAzimuth('Nord-Est / Est'), 45);
  // «questa» non è «est»
  assert.equal(exposureAzimuth('questa parete'), null);
  assert.equal(exposureAzimuth(''), null);
});

test('sole sulla parete: sud d\'inverno tutto il giorno, est solo al mattino', () => {
  const winter = new Date(2026, 11, 21);
  const south = sunOnWall({ ...SPOLETO, azimuth: 180, day: winter });
  assert.equal(sunText(south), 'tutto il giorno');
  const east = sunOnWall({ ...SPOLETO, azimuth: 90, day: new Date(2026, 5, 21) });
  assert.match(sunText(east), /^fino alle \d/);
  assert.ok(inSun(east, 8 * 60) && !inSun(east, 16 * 60));
  const west = sunOnWall({ ...SPOLETO, azimuth: 270, day: new Date(2026, 5, 21) });
  assert.match(sunText(west), /al tramonto$/);
  assert.ok(sunLeft(west, 12 * 60) > sunLeft(east, 12 * 60));
  assert.equal(sunText({ sunrise: 400, sunset: 1000, intervals: [] }), 'in ombra tutto il giorno');
  assert.equal(sunText({ sunrise: 400, sunset: 1000, intervals: [[600, 720]] }), 'dalle 10 alle 12');
});

test('sole: orari arrotondati e giorni di confronto', () => {
  assert.equal(clock(13 * 60), '13');
  assert.equal(clock(9 * 60 + 28), '9:30');
  const d = sunDays(new Date(2026, 2, 5, 15));
  assert.equal(d.oggi.getHours(), 0);
  assert.equal(d.estate.getMonth(), 5);
  assert.equal(d.inverno.getMonth(), 11);
});

test('meteo: indirizzo, lettura dei dati, tipo e consiglio', () => {
  const u = new URL(weatherUrl(42.7312, 12.7401));
  assert.equal(u.hostname, 'api.open-meteo.com');
  assert.match(u.searchParams.get('daily'), /weather_code/);
  assert.match(u.searchParams.get('daily'), /precipitation_sum/);
  assert.equal(u.searchParams.get('past_days'), '2');
  const days = parseWeather({ daily: { time: ['2026-12-07', '2026-12-08'], weather_code: [0, 95], temperature_2m_max: [12, 9], temperature_2m_min: [2, 1], precipitation_probability_max: [0, 80], wind_speed_10m_max: [10, 20] } });
  assert.equal(days.length, 2);
  assert.deepEqual(days[0], { date: '2026-12-07', code: 0, tmax: 12, tmin: 2, rain: 0, wind: 10, gust: null, windDir: null, precip: null, hours: null });
  // vento previsto: raffiche e direzione da cui soffia
  assert.match(u.searchParams.get('daily'), /wind_gusts_10m_max/);
  assert.match(u.searchParams.get('daily'), /wind_direction_10m_dominant/);
  const windy = parseWeather({ daily: { time: ['2026-12-07'], wind_speed_10m_max: [28], wind_gusts_10m_max: [45], wind_direction_10m_dominant: [150] } });
  assert.equal(windy[0].gust, 45);
  assert.equal(windy[0].windDir, 150);
  assert.deepEqual([0, 44, 155, 200, 270, 337, 359, null].map(windFrom), ['N', 'NE', 'SE', 'S', 'O', 'NO', 'N', '']);
  assert.equal(windFromName(155), 'sud-est');
  assert.equal(windFromName(225), 'sud-ovest');
  assert.deepEqual(parseWeather({}), []);
  assert.equal(weatherKind(0).icon, 'sun');
  assert.equal(weatherKind(63).icon, 'rain');
  assert.equal(weatherKind(96).icon, 'storm');
  assert.match(weatherAdvice(days[1]), /temporali/);
  assert.match(weatherAdvice({ code: 0, tmax: 30, rain: 0, wind: 5 }), /caldo/);
  assert.match(weatherAdvice({ code: 1, tmax: 18, rain: 0, wind: 5 }), /Buone condizioni/);
  assert.equal(dayLabel('2026-12-07', '2026-12-07'), 'Oggi');
  assert.equal(dayLabel('2026-12-08', '2026-12-07'), 'Domani');
  assert.equal(dayLabel('2026-12-09', '2026-12-07'), 'Mer');
});

test('elenco: minuti di avvicinamento, distanze e ordinamento', () => {
  assert.equal(parseMinutes('20 min'), 20);
  assert.equal(parseMinutes("1h 15'"), 75);
  assert.equal(parseMinutes('1:15'), 75);
  assert.equal(parseMinutes('1,5 ore'), 90);
  assert.equal(parseMinutes('15-20 min'), 15);
  assert.equal(parseMinutes(''), null);
  const km = distanceKm({ lat: 42.73, lng: 12.74 }, { lat: 42.83, lng: 12.74 });
  assert.ok(km > 11 && km < 11.3);
  assert.equal(distanceText(0.84), '800 m');
  assert.equal(distanceText(3.24), '3,2 km');
  assert.equal(distanceText(24.4), '24 km');
  const items = [{ n: 'a', v: 3 }, { n: 'b', v: null }, { n: 'c', v: 1 }, { n: 'd', v: 3 }];
  assert.deepEqual(sortBy(items, x => x.v).map(x => x.n), ['c', 'a', 'd', 'b']);
  assert.deepEqual(sortBy(items, x => x.v, { desc: true }).map(x => x.n), ['a', 'd', 'c', 'b']);
  assert.deepEqual(sortBy([{ n: 'Zeta' }, { n: 'àrco' }, { n: 'Beta' }], x => x.n.toLowerCase()).map(x => x.n), ['àrco', 'Beta', 'Zeta']);
  assert.ok(SORTS.some(([k]) => k === 'vicino'));
});

test('novità: grassetto permesso, HTML no', () => {
  assert.equal(newsHtml('**Meteo** <b>x</b> & co'), '<strong>Meteo</strong> &lt;b&gt;x&lt;/b&gt; &amp; co');
  assert.equal(newsPlain('**Meteo** nuovo'), 'Meteo nuovo');
});
