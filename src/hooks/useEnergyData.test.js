import { describe, expect, it, vi } from 'vitest';
import { readFallback, recordFreshness } from './useEnergyData';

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
