import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORECAST_MODELS, forecastModelsUrl, forecastSnapshot, snapshotHour, snapshotName } from '../../src/lib/forecast-models.js';

test('previsioni di più modelli: indirizzo, orari di registrazione, nome del file', () => {
  const u = new URL(forecastModelsUrl({ lat: 42.6075, lng: 12.6065 }));
  assert.equal(u.hostname, 'api.open-meteo.com');
  assert.equal(u.searchParams.get('models'), FORECAST_MODELS.join(','));
  assert.equal(u.searchParams.get('latitude'), '42.608');
  assert.equal(u.searchParams.get('forecast_days'), '3');
  assert.equal(snapshotHour(new Date('2026-12-20T00:17:00Z')), 0);
  assert.equal(snapshotHour(new Date('2026-12-20T12:17:00Z')), 12);
  assert.equal(snapshotHour(new Date('2026-12-20T09:17:00Z')), null);
  assert.equal(snapshotName(new Date('2026-12-20T12:17:00Z'), 12), '2026-12-20-12.json');
});

test('previsioni di più modelli: risposta → registro, senza i modelli che non coprono il punto', () => {
  const json = {
    latitude: 42.61, longitude: 12.61, elevation: 400,
    hourly: {
      time: ['2026-12-20T00:00', '2026-12-20T01:00'],
      precipitation_icon_eu: [0, 1.2], temperature_2m_icon_eu: [5, 6],
      precipitation_italia_meteo_arpae_icon_2i: [0.1, null], temperature_2m_italia_meteo_arpae_icon_2i: [5.5, null],
      precipitation_meteofrance_arome_france: [null, null],
    },
  };
  const s = forecastSnapshot(json, new Date('2026-12-20T00:17:00Z'));
  assert.equal(s.issued, '2026-12-20T00:17:00.000Z');
  assert.deepEqual(Object.keys(s.models), ['icon_eu', 'italia_meteo_arpae_icon_2i']);
  assert.deepEqual(s.models.icon_eu.precipitation, [0, 1.2]);
  assert.deepEqual(s.models.italia_meteo_arpae_icon_2i.precipitation, [0.1, null]);
  assert.equal(forecastSnapshot({}, new Date()), null);
});
