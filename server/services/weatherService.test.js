import { afterEach, describe, expect, it, vi } from 'vitest';
import { completeMean, getCities, getWeatherHistory, summarizeCurrent, summarizeHistory } from './weatherService.js';

const stamp = '2026-12-30T07:15:00Z';
const midnight = '2026-12-30T00:00:00Z';
const aligned = '2026-12-30T07:00:00Z';
afterEach(() => vi.unstubAllGlobals());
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
  it('fetches the two UTC dates around the selected H-12 instead of today and caches by interval', async () => {
    const fetch = vi.fn(async url => {
      const p = new URL(url).searchParams;
      const start = Date.parse((p.get('start_date') ?? '2026-12-30') + 'T00:00:00Z');
      const end = Date.parse((p.get('end_date') ?? '2026-12-31') + 'T00:00:00Z') + 86400000;
      const time = Array.from({ length: (end - start) / 3600000 }, (_, i) => (start + i * 3600000) / 1000);
      const hourly = { time, temperature_2m: time.map(() => 3), wind_speed_10m: time.map(() => 5), shortwave_radiation_instant: time.map(() => 6) };
      return { ok: true, json: async () => Array.from({ length: 12 }, () => ({ hourly })) };
    });
    vi.stubGlobal('fetch', fetch);
    const at = Date.parse('2026-12-30T12:00:00Z');
    const now = Date.parse('2026-12-31T00:00:00Z');
    const result = await getWeatherHistory(at, { now });
    const url = new URL(fetch.mock.calls[0][0]);
    expect(url.searchParams.get('start_date')).toBe('2026-12-29');
    expect(url.searchParams.get('end_date')).toBe('2026-12-30');
    expect(result.hourly.time).toHaveLength(25);
    expect(result.hourly.time[0]).toBe('2026-12-29T12:00:00.000Z');
    expect(result.hourly.time.at(-1)).toBe('2026-12-30T12:00:00.000Z');
    expect(result.requested).toMatchObject({ expectedHours: 25, receivedHours: 25 });
    expect((await getWeatherHistory(at + 3600000, { now })).hourly.time[0]).toBe('2026-12-29T13:00:00.000Z');
    expect(fetch).toHaveBeenCalledTimes(1);
    await getWeatherHistory(at - 86400000, { now });
    expect(fetch).toHaveBeenCalledTimes(2);
    const unavailable = await getWeatherHistory(at - 100 * 86400000, { now });
    expect(unavailable).toMatchObject({ status: 'unavailable', reason: 'weather_history_outside_provider_window', hourly: { time: [] } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('labels incomplete upstream hourly coverage without generating missing hours', async () => {
    const at = Date.parse('2026-12-27T12:00:00Z');
    const now = Date.parse('2026-12-31T00:00:00Z');
    const time = [at / 1000];
    const request = async () => Array.from({ length: 12 }, () => ({ hourly: { time, temperature_2m: [3] } }));
    const result = await getWeatherHistory(at, { now, request });
    expect(result.status).toBe('partial');
    expect(result.requested).toMatchObject({ expectedHours: 25, receivedHours: 1 });
    expect(result.hourly.time).toEqual(['2026-12-27T12:00:00.000Z']);
  });
});
