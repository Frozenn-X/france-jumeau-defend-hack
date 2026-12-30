import { describe, expect, it } from 'vitest';
import { completeMean, getCities, summarizeCurrent, summarizeHistory } from './weatherService.js';

const stamp = '2026-12-30T07:15:00Z';
const midnight = '2026-12-30T00:00:00Z';
const aligned = '2026-12-30T07:00:00Z';
describe('weather data coverage, date and missingness', () => {
  it('uses 12 distinct continental points plus Corsica without letting Corsica enter the RTE model', () => {
    const cities = getCities();
    expect(new Set(cities.map(city => city.region)).size).toBe(13);
    const input = cities.map(city => ({ ...city,
      current: { time: stamp, temperature_2m: city.region === '94' ? 100 : 6, wind_speed_10m: 0, cloud_cover: 0 },
      hourly: { time: [midnight, aligned], shortwave_radiation_instant: [10, 227] } }));
    const result = summarizeCurrent(input);
    expect(result.aggregated).toMatchObject({ temperature: 6, windSpeed: 0, complete: true, expectedPoints: 12, timestamp: stamp });
    expect(result.byRegion['94'].temperature).toBe(100);
    expect(result.byRegion['11']).toMatchObject({ solarRadiation: 227, solarRadiationTimestamp: aligned });
    input[0].current.temperature_2m = null;
    const partial = summarizeCurrent(input);
    expect(partial.aggregated.temperature).toBeNull();
    expect(partial.aggregated.complete).toBe(false);
    expect(partial.byRegion['11']).toBeUndefined();
  });
  it('keeps history missing rather than zero and respects explicit time', () => {
    const cities = getCities().filter(c => c.region !== '94').map(c => ({ ...c, hourly: { time: [aligned], temperature_2m: [-2], wind_speed_10m: [0] } }));
    const result = summarizeHistory(cities);
    expect(result.timezone).toBe('UTC');
    expect(result.hourly.temperature_2m).toEqual([-2]);
    expect(result.hourly.wind_speed_10m).toEqual([0]);
    expect(result.hourly.shortwave_radiation_instant).toEqual([null]);
    expect(completeMean([null], 1)).toBeNull();
  });
});
