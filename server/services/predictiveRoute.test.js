/** @vitest-environment node */
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { predictiveHandler } from './predictiveRoute.js';
import { STEP } from './predictiveTwin.js';
const at = Date.parse('2026-12-31T12:00:00Z');
const create = (read, getOfficial = vi.fn().mockRejectedValue(new Error('offline'))) => {
  const app = express();
  app.get('/api/energy/predictive', predictiveHandler({ read, getOfficial, readStatus: async () => null, clock: () => at }));
  return app;
};
describe('Predictive Twin API', () => {
  it('returns a forecast-only payload despite unavailable optional RTE comparison', async () => {
    const read = vi.fn().mockResolvedValue([{ date_heure: new Date(at).toISOString(), consommation: 100, eolien: 0, solaire: 0 }]);
    const response = await request(create(read)).get('/api/energy/predictive');
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.status).toBe('available');
    expect(response.body.points).toHaveLength(96);
    expect(response.body.points[0]).toMatchObject({ at: new Date(at + STEP).toISOString(), demand: { predictedMw: 100, p10Mw: null }, solar: { predictedMw: null }, officialDemandMw: null });
    expect(response.body.official.status).toBe('unavailable');
    expect(read.mock.calls[0][1]).toBe(at);
  });
  it('does not contact upstream when local anchor is absent', async () => {
    const getOfficial = vi.fn();
    const response = await request(create(vi.fn().mockResolvedValue([]), getOfficial)).get('/api/energy/predictive');
    expect(response.body.reason).toBe('no_native_observations');
    expect(getOfficial).not.toHaveBeenCalled();
  });
  it('distinguishes infrastructure failure from absent history', async () => {
    const response = await request(create(vi.fn().mockRejectedValue(new Error('DB offline')))).get('/api/energy/predictive');
    expect(response.status).toBe(503);
    expect(response.body.points).toEqual([]);
  });
});
