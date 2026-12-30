import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { getCarbonIntensity, getNationalRealTime, getNationalForecasts, getLatestRegional, getEcowattSignal } from './services/rteService.js';
import { app } from './index.js';
vi.mock('./services/rteService.js', () => ({
  getNationalRealTime: vi.fn(), getRegionalRealTime: vi.fn(), getCarbonIntensity: vi.fn(), getEcowattSignal: vi.fn(),
  getInstallationsByRegion: vi.fn(), getMetropoles: vi.fn(), getSubstations: vi.fn(), getProductionCapacity: vi.fn(),
  getLatestNational: vi.fn(), getLatestRegional: vi.fn(), getNationalForecasts: vi.fn(), syncDatabase: vi.fn(), getDataStatus: vi.fn(),
}));
vi.mock('./services/weatherService.js', () => ({ getWeatherForAllCities: vi.fn().mockResolvedValue(null), getWeatherHistory: vi.fn() }));
const stale = { results: [], historical: [{ date_heure_utc: '2022-05-15T22:00:00Z' }], metadata: { status: 'stale', observedAt: '2022-05-15T22:00:00Z', fetchedAt: '2026-12-30T20:00:25Z' } };
beforeEach(() => {
  vi.clearAllMocks();
  getCarbonIntensity.mockResolvedValue(stale);
  getNationalRealTime.mockResolvedValue({ results: [] });
  getNationalForecasts.mockResolvedValue({ results: [] });
  getLatestRegional.mockResolvedValue({});
  getEcowattSignal.mockResolvedValue({ results: [], status: 'unavailable' });
});
describe('Carbon API contract', () => {
  it.each([['', 50], ['?limit=1', 1], ['?limit=999',100], ['?limit=1.5',50], ['?limit=2&limit=3',50]])('bounds %s', async (query, expected) => {
    const res = await request(app).get('/api/energy/carbon' + query);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(stale);
    expect(getCarbonIntensity).toHaveBeenLastCalledWith(expected);
  });
  it('does not present stale dashboard carbon as current and preserves observation metadata', async () => {
    const res = await request(app).get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.carbon).toBeNull();
    expect(res.body.carbonMetadata).toEqual(stale.metadata);
    expect(res.body.carbonHistorical).toEqual(stale.historical[0]);
    expect(getCarbonIntensity).toHaveBeenCalledWith(1);
  });
});
