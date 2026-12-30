import { afterEach, describe, expect, it, vi } from 'vitest';
import { getEcowattSignal } from './rteService.js';
import { computeCorrelations } from './correlationService.js';
import { generateStoryChain } from './narratorService.js';

afterEach(() => vi.unstubAllGlobals());

describe('truthful energy indicators', () => {
  it('does not present a historical EcoWatt signal as a current regional alert', async () => {
    const fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ results: [{ date: '2022-08-30', couleur_du_jour: 1 }] }) });
    vi.stubGlobal('fetch', fetch);
    const result = await getEcowattSignal();
    expect(fetch.mock.calls[0][0]).toContain('nouveau_signal_ecowatt');
    expect(result).toMatchObject({ results: [], status: 'unavailable', scope: 'national', historical: { date: '2022-08-30', level: 1 } });
  });

  it('keeps production carbon at zero and labels its scope', () => {
    const result = computeCorrelations({ results: [{ date_heure: '2026-12-30T00:00:00Z', taux_co2: 0 }] }, {});
    expect(result.carbon).toMatchObject({ intensity: 0, scope: 'production' });
    expect(generateStoryChain(result)).toContain('CO₂ production : 0');
  });

  it('does not invent carbon if absent or an observation if no records', () => {
    const result = computeCorrelations({ results: [{}] }, {});
    expect(result.carbon.intensity).toBeNull();
    expect(generateStoryChain(result)).not.toContain('CO₂ production');
    expect(computeCorrelations({ results: [] }, {})).toBeNull();
  });
});
