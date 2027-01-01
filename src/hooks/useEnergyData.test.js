import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement } from 'react';
import { REGION_CODES } from '../utils/energyModel.js';
import { useEnergySelection, readFallback, recordFreshness } from './useEnergyData';
import { observationSeries } from '../utils/observationSeries.js';
import { computeCorrelations } from '../../server/services/correlationService.js';
import { generateNarration } from '../../server/services/narratorService.js';

describe('observations anchored to the selected snapshot', () => {
  const at = '2026-10-25T01:30:00.000Z';
  const base = { date_heure: '2026-10-25T02:30:00+01:00', consommation: 120 };
  const previous = { date_heure: '2026-10-25T02:15:00+01:00', consommation: 100 };
  const boundary = { date_heure: '2026-10-24T01:30:00Z', consommation: 70 };

  it('uses the exact base and distinct older observations in UTC order across the DST change', () => {
    const history = [
      { date_heure: '2026-10-25T01:31:00Z', consommation: 999 },
      { date_heure: at, consommation: 999 },
      boundary,
      { date_heure: '2026-10-24T01:29:59Z', consommation: 999 },
      { date_heure: '2026-10-25T01:29:00', consommation: 999 },
      { date_heure: '2026-10-25T01:28:00Z', consommation: null },
      { date_heure: '2026-10-25T01:27:00Z', consommation: 999, isForecast: true },
      { date_heure: '2026-10-25T01:26:00Z', consommation: 999, dataKind: 'SIMULATED' },
      previous,
      { date_heure: '2026-10-25T01:15:00Z', consommation: 999 },
    ];
    const results = observationSeries(base, history, at);
    expect(results).toEqual([base, previous, boundary]);
    expect(results[0]).toBe(base);
    const analysis = computeCorrelations({ results });
    expect(analysis.changes).toMatchObject({ elapsedMinutes: 15, consumptionPercent: 20 });
    expect(generateNarration(analysis).map(item => item.text).join(' ')).toContain('variation mesurée +20 % sur 15 min');
  });

  it('never substitutes the catalog for an absent, mismatched or non-measured base', () => {
    for (const record of [null, previous, { ...base, isForecast: true }, { ...base, isSimulation: true }]) {
      expect(observationSeries(record, [base, previous], at)).toEqual([]);
    }
    expect(observationSeries(base, [previous], undefined)).toEqual([]);
    const results = observationSeries(base, [boundary], at);
    expect(computeCorrelations({ results }).changes.consumptionPercent).toBeNull();
  });
});

describe('UTC snapshot transitions', () => {
  const live = '2026-10-25T01:30:00.000Z';
  const complete = '2026-10-25T00:30:00.000Z';
  const client = new QueryClient();
  afterEach(() => {
    cleanup();
    client.clear();
    vi.unstubAllGlobals();
  });

  function open({ candidate = complete, badRegion = false, missingSnapshot = false } = {}) {
    const requested = [];
    const national = { date_heure: '2026-10-25T02:30:00+01:00', consommation: 49793 };
    const previous = { date_heure: '2026-10-25T02:30:00+02:00', consommation: 46000 };
    vi.stubGlobal('fetch', async input => {
      const url = new URL(input, 'https://example.test');
      if (url.pathname.endsWith('/national')) {
        return Response.json({ results: [national, previous], metadata: { latestCompleteAt: candidate } });
      }
      if (!url.pathname.endsWith('/snapshot')) return Response.json({ results: [] });
      const at = url.searchParams.get('at');
      requested.push(at);
      if (missingSnapshot) return new Response(null, { status: 404 });
      const current = at === complete ? previous : national;
      const codes = at === complete ? REGION_CODES : REGION_CODES.slice(1);
      const regional = Object.fromEntries(codes.map(code => [code, {
        code_insee_region: code, date_heure: badRegion ? previous.date_heure : current.date_heure,
        consommation: 0,
      }]));
      const missing = at === complete ? {} : { [REGION_CODES[0]]: 'no_observation_at_instant' };
      return Response.json({ at, observedAt: at, data: { national: current, regional }, missing });
    });
    const { result } = renderHook(useEnergySelection, {
      wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
    });
    return { result, requested };
  }

  it('distinguishes both 02:30 observations and restores the partial live snapshot', async () => {
    const { result, requested } = open();
    await waitFor(() => expect(result.current.national[0]?.consommation).toBe(49793));
    expect(result.current.at).toBe(live);
    expect(result.current.latestCompleteAt).toBe(complete);
    expect(result.current.regional[REGION_CODES[0]]).toBeUndefined();
    expect(result.current.missing[REGION_CODES[0]]).toBe('no_observation_at_instant');
    expect(result.current.regional[REGION_CODES[1]].consommation).toBe(0);
    act(() => result.current.setSelection({ kind: 'observation', at: complete }));
    await waitFor(() => expect(result.current.national[0]?.consommation).toBe(46000));
    expect(result.current.at).toBe(complete);
    expect(Object.keys(result.current.regional)).toHaveLength(REGION_CODES.length);
    expect(result.current.missing).toEqual({});
    act(() => result.current.setSelection({ kind: 'live' }));
    await waitFor(() => expect(result.current.national[0]?.consommation).toBe(49793));
    expect(result.current.at).toBe(live);
    expect(result.current.regional[REGION_CODES[0]]).toBeUndefined();
    expect(requested).toEqual([live, complete, live]);
  });

  it('rejects a regional row from the other UTC instant instead of mixing observations', async () => {
    const { result } = open({ badRegion: true });
    await waitFor(() => expect(result.current.hasError).toBe(true));
    expect(result.current.national).toEqual([]);
    expect(result.current.regional).toEqual({});
  });

  it('does not replace a missing snapshot with catalogue data', async () => {
    const { result } = open({ missingSnapshot: true });
    await waitFor(() => expect(result.current.at).toBe(live));
    await waitFor(() => expect(result.current.snapshotFetching).toBe(false));
    expect(result.current.national).toEqual([]);
    expect(result.current.regional).toEqual({});
    expect(result.current.hasError).toBe(false);
  });

  it.each(['2026-10-25T01:30:01Z', '2026-10-24T01:29:59Z'])('ignores a complete instant outside the lookback window: %s', async candidate => {
    const { result, requested } = open({ candidate });
    await waitFor(() => expect(result.current.national[0]?.consommation).toBe(49793));
    expect(result.current.latestCompleteAt).toBeNull();
    expect(requested).toEqual([live]);
  });
});

describe('browser energy cache', () => {
  it('does not crash on malformed JSON or forbidden storage', () => {
    localStorage.setItem('test-energy', '{broken');
    expect(readFallback('test-energy', Array.isArray, [])).toEqual([]);
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(readFallback('test-energy', Array.isArray, [])).toEqual([]);
    spy.mockRestore();
    localStorage.removeItem('test-energy');
  });

  it('distinguishes fresh, stale and missing observations', () => {
    const now = Date.parse('2026-12-30T01:00:00Z');
    expect(recordFreshness({ date_heure: '2026-12-30T00:15:00Z' }, 90, now)).toBe('fresh');
    expect(recordFreshness({ date_heure: '2026-12-29T20:00:00Z' }, 90, now)).toBe('stale');
    expect(recordFreshness(null, 90, now)).toBe('unavailable');
  });
});
