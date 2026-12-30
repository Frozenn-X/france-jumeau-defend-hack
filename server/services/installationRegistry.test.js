// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { fetchInstallationRegistry } from './rteService.js';

describe('RTE installation registry', () => {
  it('uses deterministic pagination despite page-local total_count and converts every kW value', async () => {
    const rows = Array.from({ length: 126 }, (_, i) => ({
      coderegion: i < 100 ? '28' : '93', region: i < 100 ? 'Normandie' : 'PACA',
      filiere: String(i), puissance_totale: i === 0 ? 12260000 : i === 1 ? 500 : i === 2 ? 0 : null,
      nb_installations: i,
    }));
    const request = vi.fn(async url => {
      const params = new URL(url).searchParams;
      expect(params.get('order_by')).toBe('coderegion ASC,region ASC,filiere ASC');
      const i = Number(params.get('offset'));
      const results = rows.slice(i, i + 100);
      return { results, total_count: results.length };
    });
    const data = await fetchInstallationRegistry(request);
    expect(data.total_count).toBe(126);
    expect(data.results[0]).toMatchObject({ puissance_totale: 12260000, capacityMW: 12260, capacityUnit: 'MW' });
    expect(data.results[1].capacityMW).toBe(0.5);
    expect(data.results[2].capacityMW).toBe(0);
    expect(data.results[3].capacityMW).toBeNull();
    expect(data.results[125].coderegion).toBe('93');
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('rejects repeated pages instead of returning a truncated duplicate inventory', async () => {
    const results = Array.from({ length: 100 }, (_, i) => ({ coderegion: '28', region: 'Normandie', filiere: String(i) }));
    await expect(fetchInstallationRegistry(async () => ({ results }))).rejects.toThrow('Duplicate');
  });
});
