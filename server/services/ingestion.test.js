// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { fetchWindow } from './ingestion.js';
import { fetchJson } from './http.js';

describe('bounded data ingestion', () => {
  it('paginates without losing regions', async () => {
    const start = Date.parse('2026-12-29T00:00:00Z');
    const end = start + 3600000;
    const rows = Array.from({ length: 101 }, (_, i) => ({ date_heure: new Date(start + i * 1000).toISOString(), code_insee_region: '11', consommation: 100 }));
    const request = vi.fn(async url => {
      const offset = Number(new URL(url).searchParams.get('offset'));
      return { results: rows.slice(offset, offset + 100), total_count: 101 };
    });
    expect(await fetchWindow('eco2mix-regional-tr', start, end, true, { request })).toEqual(rows);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid records rather than silently accepting a new schema', async () => {
    const start = Date.parse('2026-12-29T00:00:00Z');
    const request = async () => ({ results: [{ date_heure: new Date(start).toISOString(), code_insee_region: '94', consommation: 0 }] });
    await expect(fetchWindow('eco2mix-regional-tr', start, start + 3600000, true, { request })).rejects.toThrow('Invalid ODRÉ energy record');
  });

  it('retries transient errors, but not HTTP 400', async () => {
    const fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 503 }).mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) });
    vi.stubGlobal('fetch', fetch);
    try {
      expect(await fetchJson('https://example.test', { wait: async () => {} })).toEqual({ results: [] });
      expect(fetch).toHaveBeenCalledTimes(2);
      fetch.mockResolvedValue({ ok: false, status: 400 });
      await expect(fetchJson('https://example.test', { wait: async () => {} })).rejects.toThrow('HTTP 400');
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally { vi.unstubAllGlobals(); }
  });
});
