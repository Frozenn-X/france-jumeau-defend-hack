// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { closeDb, getDataMetadata, getNationalRecords, setDataMetadata } from '../db/localDb.js';
import { fetchWindow, measureCoverage, RTE_REGIONS, syncDatabase } from './ingestion.js';
import { getNationalForecasts } from './rteService.js';
import { fetchJson } from './http.js';

const quarter = 15 * 60000;
const day = 96 * quarter;
const start = Date.parse('2026-09-30T00:00:00Z');

function observations(from, slots, step, regional) {
  const rows = [];
  for (let i = 0; i < slots; i++) {
    const row = { date_heure: new Date(from + i * step).toISOString(), consommation: 100 };
    if (regional) {
      for (const code of RTE_REGIONS) rows.push({ ...row, code_insee_region: code });
    } else {
      rows.push(row);
    }
  }
  return rows;
}

afterEach(async () => {
  await closeDb();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('RTE/ODRÉ observation grids', () => {
  it.each([
    ['2026-09-30T00:00:00+02:00', '2026-10-01T00:00:00+02:00', 96, 48],
    ['2026-03-29T00:00:00+01:00', '2026-03-30T00:00:00+02:00', 92, 46],
    ['2026-10-25T00:00:00+02:00', '2026-10-26T00:00:00+01:00', 100, 50],
  ])('counts UTC instants for the Paris day beginning %s', (from, to, live, consolidated) => {
    for (const regional of [false, true]) {
      const regions = regional ? 12 : 1;
      for (const [slots, step] of [[live, quarter], [consolidated, 2 * quarter]]) {
        const rows = observations(Date.parse(from), slots, step, regional);
        expect(measureCoverage(rows, Date.parse(from), Date.parse(to), regional, step)).toMatchObject({
          expected: slots * regions, observed: slots * regions, missing: 0,
        });
      }
    }
  });

  it('keeps J/J-1 forecasts on the quarter-hour grid outside observation coverage', async () => {
    vi.stubEnv('UPSTREAM_ENABLED', '1');
    const rows = observations(start, 96, quarter, false).map((row, i) => ({
      ...row, consommation: null, prevision_j: i % 2 ? null : 100, prevision_j1: 90,
    }));
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ results: rows }) }));
    vi.stubGlobal('fetch', fetch);
    const { results } = await getNationalForecasts();
    const query = new URL(fetch.mock.calls[0][0]).searchParams;
    expect(query.get('where')).toContain('consommation is null');
    expect(query.get('limit')).toBe('96');
    expect(results).toHaveLength(96);
    expect(results[0]).toMatchObject({ isForecast: true, forecastHorizon: 'J', consommation: 100 });
    expect(results[1]).toMatchObject({ isForecast: true, forecastHorizon: 'J-1', consommation: 90 });
    expect(measureCoverage(rows, start, start + day, false).observed).toBe(0);
    expect(measureCoverage(results, start, start + day, false).observed).toBe(0);
  });

  it.each([
    { scenario: 'complete historical days', missing: false, liveHole: false },
    { scenario: 'missing half-hour', missing: true, liveHole: false },
    { scenario: 'missing live quarter-hour', missing: false, liveHole: true },
  ])('syncs both historical paths with $scenario', async ({ missing, liveHole }) => {
    vi.stubEnv('ENERGY_DB_PATH', ':memory:');
    vi.stubEnv('ENERGY_SKIP_LEGACY', '1');
    vi.stubEnv('INGEST_ENABLED', '1');
    vi.stubEnv('UPSTREAM_ENABLED', '1');
    const now = start + 3 * day;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const gap = { cursor: start, end: start + day };
    const liveStart = now - day;
    if (!liveHole) {
      for (const name of ['national', 'regional']) {
        await setDataMetadata('sync:' + name, { backfill: gap });
      }
    }
    vi.stubGlobal('fetch', async url => {
      const { pathname, searchParams } = new URL(url);
      const regional = pathname.includes('regional');
      const historical = pathname.includes('cons-def');
      const where = searchParams.get('where');
      expect(where).toContain('consommation is not null');
      const dates = where.match(/(?<=date')[^']+/g);
      const from = dates ? Date.parse(dates[0]) : start + day;
      const end = dates ? Date.parse(dates[1]) : start + 2 * day;
      const rows = historical
        ? observations(start, 144, 2 * quarter, regional)
        : observations(liveStart, 92, quarter, regional);
      const window = rows.filter(row => {
        const time = Date.parse(row.date_heure);
        return time >= from && time < end;
      });
      if (historical && missing) window.splice(0, 1);
      if (!historical && liveHole) window.splice(regional ? 12 : 1, 1);
      const offset = Number(searchParams.get('offset'));
      const results = dates ? window.slice(offset, offset + 100) : window.slice(-1);
      return { ok: true, json: async () => ({ results, total_count: window.length }) };
    });
    await syncDatabase();
    for (const name of ['national', 'regional']) {
      const regions = name === 'regional' ? 12 : 1;
      const state = await getDataMetadata('sync:' + name);
      expect(state.status).toBe(liveHole ? 'partial' : 'ok');
      expect(state.coverage).toMatchObject({
        dataset: 'eco2mix-' + name + '-tr',
        cadenceMinutes: 15, expected: 92 * regions, observed: 92 * regions - Number(liveHole),
        missing: Number(liveHole),
        end: new Date(now - 5 * quarter + 1).toISOString(),
      });
      const historical = {
        dataset: 'eco2mix-' + name + '-cons-def',
        cadenceMinutes: 30, expected: 48 * regions, observed: 48 * regions - Number(missing),
        missing: Number(missing),
      };
      if (liveHole) {
        expect(state.coverage.firstMissing).toBe(liveStart + quarter);
        expect(state.backfillCoverage).toMatchObject({
          dataset: historical.dataset, cadenceMinutes: 30, expected: regions, observed: regions, missing: 0,
          start: new Date(liveStart).toISOString(), end: new Date(liveStart + 2 * quarter).toISOString(),
        });
      } else {
        expect(state.backfillCoverage).toMatchObject(historical);
      }
      expect(state.consolidation.coverage).toMatchObject(historical);
      expect(state.backfill).toEqual(missing ? { ...gap, retryAfter: now + day } : null);
      if (missing) {
        expect(state.backfillCoverage.firstMissing).toBe(start);
        expect(state.backfillCoverage.missingByRegion[name === 'regional' ? '11' : 'national']).toBe(1);
      }
    }
    const stored = await getNationalRecords(200);
    if (liveHole) {
      expect(stored.some(row => Date.parse(row.date_heure) === liveStart + quarter)).toBe(false);
      return;
    }
    expect(stored.filter(row => Date.parse(row.date_heure) < start + 2 * day)).toEqual([
      ...observations(start, 48, 2 * quarter, false).slice(Number(missing)),
      ...observations(start + day, 48, 2 * quarter, false).slice(Number(missing)),
    ].reverse());
  });
});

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

  it('does not count missing regions as complete and accepts the correct historical cadence', () => {
    const start = Date.parse('2026-09-30T00:00:00Z');
    const row = { date_heure: new Date(start).toISOString(), code_insee_region: '11', consommation: 100 };
    expect(measureCoverage([row, row], start, start + 900000, true)).toMatchObject({ expected: 12, observed: 1, missing: 11 });
    const halfHourRows = RTE_REGIONS.map(code => ({ ...row, code_insee_region: code }));
    expect(measureCoverage(halfHourRows, start, start + 1800000, true, 1800000)).toMatchObject({ expected: 12, missing: 0 });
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
