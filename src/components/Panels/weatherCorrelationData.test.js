import { describe, expect, it } from 'vitest';
import { alignWeatherEnergy, correlationR2 } from './weatherCorrelationData.js';

describe('correlation alignment', () => {
  it('limits both sides of the nearest match to the selected 24 hours, including the edges', () => {
    const anchor = Date.parse('2026-10-25T12:15:00Z');
    const time = ['2026-10-24T12:00:00Z', '2026-10-24T12:15:00Z', '2026-10-25T10:00:00Z',
      '2026-10-25T11:00:00Z', '2026-10-25T12:00:00Z', '2026-10-25T12:30:00Z'];
    const history = { timezone: 'UTC', hourly: { time, temperature_2m: [999, 999, 1, 2, 3, 999] } };
    const national = [
      { date_heure: '2026-10-25T12:15:00Z', consommation: 30 },
      { date_heure: '2026-10-25T12:16:00Z', consommation: 999 },
      { date_heure: '2026-10-25T11:00:00Z', consommation: 20 },
      { date_heure: '2026-10-25T10:00:00Z', consommation: 10 },
      { date_heure: '2026-10-24T12:14:00Z', consommation: 999 },
    ];
    const points = alignWeatherEnergy(national, history, anchor);
    expect(points.map(point => point.time)).toEqual(time.slice(2, 5));
    expect(correlationR2(points.map(p => p.conso), points.map(p => p.temp))).toEqual({ value: 1, n: 3 });
    expect(alignWeatherEnergy(national, history)).toEqual([]);
    expect(alignWeatherEnergy([], history, anchor)).toEqual([]);
  });

  it('finds closest measured record, preserves missing and real zero, rejects ambiguous local time', () => {
    const now = Date.parse('2026-10-25T02:00:00Z');
    const history = { timezone: 'UTC', hourly: { time: ['2026-10-25T01:00:00Z', '2026-10-25T02:00:00'], temperature_2m: [-2, 0], wind_speed_10m: [null, 8], shortwave_radiation_instant: [0, 100] } };
    const data = [{ date_heure: '2026-10-25T01:15:00Z', consommation: 800 }, { date_heure: '2026-10-25T02:00:00+01:00', consommation: 700, eolien: null, solaire: 0 }];
    expect(alignWeatherEnergy(data, history, now)).toMatchObject([{ matchOffsetMinutes: 0, conso: 700, windProd: null, wind: null, rad: 0, temp: -2, solarProd: 0 }]);
  });
  it('returns undefined R² for constant or insufficient data, no substitution of null by zero', () => {
    expect(correlationR2([1, 2, 3], [2, 4, 6])).toEqual({ value: 1, n: 3 });
    expect(correlationR2([1, null, 3], [2, 4, 6])).toEqual({ value: null, n: 2 });
    expect(correlationR2([1, 1, 1], [1, 2, 3])).toEqual({ value: null, n: 3 });
  });
});
