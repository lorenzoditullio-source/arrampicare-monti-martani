// Previsioni divise in mattina e pomeriggio e «asciutto fino alle…» (src/lib/weather.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weatherUrl, parseWeather, halfDay, rainTiming, rainTimingText } from '../../src/lib/weather.js';

// Giorno con le ore dalle 7 alle 18: mm per ora (probabilità 80% se piove, 5% se no)
const day = mm => ({ date: '2026-12-20', hours: mm.map(v => ({ mm: v, prob: v >= 0.2 ? 80 : 5, code: v >= 0.2 ? 63 : 1 })) });
const dry = Array(12).fill(0);

test('la richiesta chiede anche pioggia, probabilità e tempo ora per ora', () => {
  const u = new URL(weatherUrl(42.6, 12.5));
  assert.equal(u.searchParams.get('hourly'), 'precipitation,precipitation_probability,weather_code');
});

test('parseWeather: le ore dalle 7 alle 18 di ogni giorno', () => {
  const time = [], precipitation = [], probability = [], code = [];
  for (let h = 0; h < 24; h++) { time.push(`2026-12-20T${String(h).padStart(2, '0')}:00`); precipitation.push(h); probability.push(50); code.push(3); }
  const [d] = parseWeather({ daily: { time: ['2026-12-20'] }, hourly: { time, precipitation, precipitation_probability: probability, weather_code: code } });
  assert.equal(d.hours.length, 12);
  assert.deepEqual(d.hours[0], { mm: 7, prob: 50, code: 3 });
  assert.equal(d.hours[11].mm, 18);
  // senza ore (previsione vecchia salvata sul telefono): niente mattina e pomeriggio
  assert.equal(parseWeather({ daily: { time: ['2026-12-20'] } })[0].hours, null);
  assert.equal(halfDay({ hours: null }, 'm'), null);
});

test('mattina e pomeriggio: probabilità più alta, millimetri sommati, tempo peggiore', () => {
  const d = day([0, 0, 0, 0, 0, 0, 0, 0.5, 1.2, 1, 0.8, 0.5]);
  assert.deepEqual(halfDay(d, 'm'), { code: 1, prob: 5, mm: 0 });
  assert.deepEqual(halfDay(d, 'p'), { code: 63, prob: 80, mm: 4 });
});

test('quando piove: asciutto fino a…, pioggia fino a…, tutto il giorno, a tratti', () => {
  assert.deepEqual(rainTiming(day(dry)), { kind: 'dry' });
  assert.deepEqual(rainTiming(day([0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1])), { kind: 'from', hour: 14 });
  assert.deepEqual(rainTiming(day([1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0])), { kind: 'until', hour: 11 });
  assert.deepEqual(rainTiming(day(Array(12).fill(2))), { kind: 'all' });
  assert.deepEqual(rainTiming(day([1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0])), { kind: 'mixed', dryFrom: 12, dryTo: 17 });
  assert.deepEqual(rainTiming(day([1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0])), { kind: 'mixed' });
  // oggi alle 15: conta solo da lì in poi
  assert.deepEqual(rainTiming(day([1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0]), 15), { kind: 'dry' });
  assert.equal(rainTiming(day(dry), 19), null);
});

test('la frase per chi arrampica', () => {
  assert.equal(rainTimingText({ kind: 'from', hour: 14 }), 'Asciutto fino alle 14 circa, poi pioggia.');
  assert.equal(rainTimingText({ kind: 'until', hour: 11 }), 'Pioggia fino alle 11 circa, poi asciutto.');
  assert.equal(rainTimingText({ kind: 'dry' }), 'Asciutto tutto il giorno.');
  assert.equal(rainTimingText({ kind: 'dry' }, true), 'Asciutto fino a sera.');
  assert.equal(rainTimingText({ kind: 'mixed', dryFrom: 12, dryTo: 17 }), 'Pioggia a tratti; il momento più asciutto è tra le 12 e le 17.');
  assert.equal(rainTimingText(null), '');
});
