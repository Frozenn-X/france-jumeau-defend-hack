import { describe, expect, it, vi } from 'vitest';
import { readFallback, recordFreshness } from './useEnergyData';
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
