/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import { buildPredictiveTwin, buildObservationIndex, predictAt, STEP, DAY } from './predictiveTwin.js';

const anchor = Date.parse('2026-12-31T12:00:00Z');
const rows = (days = 84) => Array.from({ length: days * 48 + 1 }, (_, i) => {
  const t = anchor - (days * 48 - i) * STEP;
  const phase = ((t % DAY) / DAY);
  return { date_heure: new Date(t).toISOString(), nature: 'Données consolidées', consommation: 40000 + Math.round(10000 * Math.abs(Math.sin(phase * Math.PI))), eolien: 6000 + Math.round(1000 * Math.cos(phase * 2 * Math.PI)), solaire: Math.max(0, Math.round(8000 * Math.sin((phase - .25) * 2 * Math.PI))) };
});
describe('predictive twin / UTC', () => {
  it('outputs a complete 48 hour grid, independent of official forecasts and not observations', () => {
    const result = buildPredictiveTwin(rows(), { now: anchor + 5 * 60000 });
    expect(result.status).toBe('available');
    expect(result.horizonHours).toBe(48);
    expect(result.metrics.demand.historyCoverage).toEqual({availableSlots:4032,expectedSlots:4032});
    expect(buildPredictiveTwin(rows(), {now:anchor}).metrics.demand.historyCoverage).toEqual({availableSlots:4033,expectedSlots:4033});
    expect(result.points).toHaveLength(96);
    expect(result.points[0].at).toBe(new Date(anchor + STEP).toISOString());
    expect(result.points.at(-1).at).toBe(new Date(anchor + 48 * 3600000).toISOString());
    expect(result.points[0].demand.predictedMw).toBeGreaterThan(0);
    expect(result.points[0].demand.p10Mw).not.toBeNull();
    expect(result.points[0].demand.p90Mw).toBeGreaterThanOrEqual(result.points[0].demand.predictedMw);
    expect(result.metrics.solar.validation.model).not.toBe('persistence');
    expect(result.metrics.wind.evaluation.maeMw).toBeLessThan(result.metrics.wind.evaluation.persistenceMaeMw);
    expect(result.metrics.wind.evaluation.origins).toBeGreaterThanOrEqual(8);
    expect(result.metrics.wind.evaluation.originTimeUtc).toBe('12:00');
    expect(result.metrics.solar.evaluation.seasonalNaiveMaeMw).toBe(0);
    expect(Date.parse(result.metrics.wind.selection.end)).toBeLessThan(Date.parse(result.metrics.wind.calibration.start));
    expect(Date.parse(result.metrics.wind.calibration.end)).toBeLessThan(Date.parse(result.metrics.wind.evaluation.start));
    expect(Date.parse(result.metrics.wind.evaluation.end)).toBeLessThanOrEqual(Date.parse(result.anchorAt));
  });
  it('hard filters future, non-native, forecast-only, negative and missing values', () => {
    const index = buildObservationIndex([
      { date_heure: new Date(anchor).toISOString(), consommation: 10, eolien: null, solaire: 0 },
      { date_heure: new Date(anchor + STEP).toISOString(), consommation: 777, eolien: 1, solaire: 1 },
      { date_heure: new Date(anchor - 15 * 60000).toISOString(), consommation: 888 },
      { date_heure: new Date(anchor - STEP).toISOString(), isForecast: true, consommation: 999 },
      { date_heure: new Date(anchor - 2 * STEP).toISOString(), consommation: -1 }
    ], anchor);
    expect(index.size).toBe(2);
    expect(index.get(anchor)).toMatchObject({ demand: 10, wind: null, solar: 0 });
    expect(index.get(anchor - 2 * STEP).demand).toBeNull();
  });
  it('excludes simulated/forecast provenance, regional and timezone-less rows while retaining observed records containing prevision_j', () => {
    const good = { date_heure: new Date(anchor - STEP).toISOString(), consommation: 100, eolien: 5, solaire: 0, prevision_j: 120 };
    const bad = [
      { isSimulation: true }, { dataKind: 'SIMULATED' }, { dataKind: 'FORECAST' },
      { forecastScope: 'consumption' }, { nature: 'Prévision' }, { nature: 'Simulation' },
      { simulationStatus: 'ok' }, { step_pumping: 0 }, { perimetre: 'Bretagne' },
      { code_insee_region: '53' }, { date_heure: '2026-12-31T12:00:00' }
    ];
    for (const flags of bad) {
      const row = { ...good, date_heure: new Date(anchor).toISOString(), consommation: 9999, ...flags };
      expect(buildObservationIndex([good, row], anchor).size).toBe(1);
      expect(buildPredictiveTwin([good, row], { now: anchor }).anchorAt).toBe(good.date_heure);
    }
    expect(buildObservationIndex([{ ...good, date_heure: '2026-12-31T13:00:00+01:00' }], anchor).get(anchor).demand).toBe(100);
  });
  it('never accesses observations after the forecast origin even when passed a future-containing index', () => {
    const index = buildObservationIndex(rows(), anchor);
    const origin = anchor - 4 * DAY;
    const target = origin + 2 * DAY;
    const before = predictAt(index, 'daily-median', 'demand', origin, target);
    index.set(target - DAY, { demand: 123456789 });
    index.set(target, { demand: 123456789 });
    expect(predictAt(index, 'daily-median', 'demand', origin, target)).toEqual(before);
  });
  it('returns explicitly uncalibrated fallback and never extrapolates constant solar overnight', () => {
    const result = buildPredictiveTwin(rows(0), { now: anchor + 10 * 60000 });
    expect(result.status).toBe('available');
    expect(result.metrics.demand.validation.status).toBe('insufficient');
    expect(result.points[0].demand.predictedMw).toBeGreaterThan(0);
    expect(result.points[0].demand.p10Mw).toBeNull();
    expect(result.points[0].solar.predictedMw).toBeNull();
  });
  it('fails closed on absent or stale observations and does not mistake zero for missing', () => {
    expect(buildPredictiveTwin([], { now: anchor }).status).toBe('unavailable');
    expect(buildPredictiveTwin(rows(0), { now: anchor + 2 * 3600000 }).reason).toBe('stale_observations');
    const record = { date_heure: new Date(anchor).toISOString(), consommation: 100, eolien: 0, solaire: 0 };
    expect(buildPredictiveTwin([record], { now: anchor }).points[0].wind.predictedMw).toBe(0);
  });
  it('rejects a weak candidate on untouched holdout and withholds probabilistic bounds', () => {
    const data = rows().map(row => {
      const t = Date.parse(row.date_heure);
      if (t <= anchor - 14 * DAY) return row;
      return { ...row, eolien: 10000 + Math.round((t - (anchor - 14 * DAY)) / DAY * 1000) };
    });
    const result = buildPredictiveTwin(data, { now: anchor });
    expect(result.metrics.wind.validation.status).toBe('rejected');
    expect(result.metrics.wind.model).toBe('persistence');
    expect(result.metrics.wind.display).toMatchObject({kind:'reference',model:'persistence',maeMw:result.metrics.wind.evaluation.persistenceMaeMw});
    expect(result.metrics.wind.evaluation.targetCoverage.expectedOrigins).toBe(12);
    expect(result.metrics.wind.evaluation.targetCoverage.distinctTargets).toBeLessThan(result.metrics.wind.evaluation.sampleCount);
    expect(result.metrics.wind.historyCoverage.availableSlots).toBeGreaterThan(1000);
    expect(result.metrics.wind.evaluation.maeMw).toBeGreaterThan(result.metrics.wind.evaluation.persistenceMaeMw);
    expect(result.points[0].wind.p10Mw).toBeNull();
    expect(result.points[0].wind.p90Mw).toBeNull();
    expect(result.points[0].wind.predictedMw).toBe(data.at(-1).eolien);
  });
  it('shows only official demand at exact future UTC instants, without issuing timestamps', () => {
    const result = buildPredictiveTwin(rows(0), { now: anchor + 60000, official: { metadata: { fetchedAt: new Date(anchor).toISOString(), status: 'available' }, results: [
      { date_heure: new Date(anchor + STEP).toISOString(), isForecast: true, consommation: 12345, forecastHorizon: 'J' },
      { date_heure: new Date(anchor + 15 * 60000).toISOString(), isForecast: true, consommation: 22222 },
      { date_heure: new Date(anchor).toISOString(), isForecast: true, consommation: 33333 },
    ] } });
    expect(result.points[0].officialDemandMw).toBe(12345);
    expect(result.points[1].officialDemandMw).toBeNull();
    expect(result.official.issuedAt).toBeNull();
    expect(result.official.fetchedAt).toBe(new Date(anchor).toISOString());
  });
});
