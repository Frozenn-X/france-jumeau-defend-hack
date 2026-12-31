/** @vitest-environment node */
import { describe, it, expect, vi } from 'vitest';
import { runPredictiveHistoryStep } from './predictiveHistory.js';
import { DAY, STEP } from './predictiveTwin.js';
const now = Date.parse('2026-12-31T12:15:00Z');
const today = Math.floor(now / DAY) * DAY;
const dayRows = start => Array.from({ length: 48 }, (_, i) => ({ date_heure: new Date(start + i * STEP).toISOString(), consommation: 100, eolien: 5, solaire: 0 }));
function harness(state = null, read = async () => []) {
  const fetchDay = vi.fn(async (_dataset, start) => dayRows(start));
  const insert = vi.fn(async rows => rows.length);
  const save = vi.fn();
  return { clock: () => now, readWindow: vi.fn(read), fetchDay, insert, getState: vi.fn(async () => state), save };
}
describe('bounded official predictive training backfill', () => {
  it('processes at most two complete UTC days, latest first, with current-day exclusion', async () => {
    const deps = harness();
    const result = await runPredictiveHistoryStep(deps);
    expect(deps.fetchDay.mock.calls.map(c => [c[0], c[1], c[2]])).toEqual([
      ['eco2mix-national-tr', today - DAY, today],
      ['eco2mix-national-tr', today - 2 * DAY, today - DAY]
    ]);
    expect(deps.insert).toHaveBeenCalledTimes(2);
    expect(result.nextDay).toBe(today - 3 * DAY);
    expect(result.remainingDays).toBe(82);
    expect(result.status).toBe('backfilling');
  });
  it('resumes previous cursor without redownloading a completed native day', async () => {
    const deps = harness({ nextDay: today - 3 * DAY, lastDayChecked: today }, async start => dayRows(start));
    const result = await runPredictiveHistoryStep(deps);
    expect(deps.fetchDay).not.toHaveBeenCalled();
    expect(deps.insert).not.toHaveBeenCalled();
    expect(result.nextDay).toBe(today - 5 * DAY);
  });
  it('rejects contaminated cached coverage and excludes invalid fetched rows from inserts', async () => {
    const deps = harness(null, async start => dayRows(start).map(row => ({ ...row, isSimulation: true })));
    deps.fetchDay.mockImplementation(async (_dataset, start) => [
      ...dayRows(start), { ...dayRows(start)[0], dataKind: 'FORECAST' },
      { ...dayRows(start)[0], forecastScope: 'consumption' },
      { ...dayRows(start)[0], date_heure: new Date(start).toISOString().slice(0, -1) },
      { ...dayRows(start)[0], date_heure: new Date(start - DAY).toISOString() }
    ]);
    const result = await runPredictiveHistoryStep(deps);
    expect(deps.fetchDay).toHaveBeenCalledTimes(2);
    expect(deps.insert.mock.calls.every(([rs]) => rs.length === 48)).toBe(true);
    expect(result.nativeSlots).toBe(0);
  });
  it('inserts only native observed source cadence and nonnegative demand, not partial invalid source rows', async () => {
    const deps = harness();
    deps.fetchDay.mockImplementation(async (dataset, start) => [
      ...(dataset.endsWith('-tr') ? [] : dayRows(start)),
      { ...dayRows(start)[0], date_heure: new Date(start + 15 * 60_000).toISOString() },
      { ...dayRows(start)[0], date_heure: new Date(start + 7 * 60_000).toISOString() },
      { ...dayRows(start)[0], consommation: -1 }
    ]);
    await runPredictiveHistoryStep(deps);
    expect(deps.insert.mock.calls.map(([rs]) => rs.length)).toEqual([1, 48, 1, 48]);
  });
  it('falls back to consolidated official data when realtime lacks native slots', async () => {
    const deps = harness();
    deps.fetchDay.mockImplementation(async (dataset, start) => dataset.endsWith('-tr') ? [] : dayRows(start));
    await runPredictiveHistoryStep(deps);
    expect(deps.fetchDay.mock.calls.map(c => c[0])).toEqual(['eco2mix-national-tr','eco2mix-national-cons-def','eco2mix-national-tr','eco2mix-national-cons-def']);
  });
  it('stops at a failed upstream day and retains a retry cursor', async () => {
    const deps = harness();
    deps.fetchDay.mockRejectedValue(new Error('timeout'));
    const result = await runPredictiveHistoryStep(deps);
    expect(deps.fetchDay).toHaveBeenCalledTimes(1);
    expect(deps.insert).not.toHaveBeenCalled();
    expect(result.status).toBe('error');
    expect(result.nextDay).toBe(today - DAY);
    expect(result.lastDayChecked).toBeNull();
  });
  it('does not continue scanning after coverage window and performs only daily maintenance', async () => {
    const deps = harness({ nextDay: today - 85 * DAY, lastDayChecked: today });
    const result = await runPredictiveHistoryStep(deps);
    expect(deps.fetchDay).not.toHaveBeenCalled();
    expect(result.status).toBe('scanned');
    const next = harness({ nextDay: today - 85 * DAY, lastDayChecked: today - DAY });
    await runPredictiveHistoryStep(next);
    expect(next.fetchDay).toHaveBeenCalledTimes(1);
    expect(next.fetchDay.mock.calls[0][1]).toBe(today - DAY);
  });
});
