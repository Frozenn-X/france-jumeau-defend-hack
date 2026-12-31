import { describe, expect, it } from 'vitest';
import { simulateScenarioLab, scenarioBaselineSampleFromRte } from './scenarioLab.js';
import { physicalBalanceMW } from './energyModel.js';

const start = Date.parse('2026-03-29T00:00:00Z');
const baseline = ({ kind = 'observed', stepMinutes = 30, horizonHours = 24, overrides = {} } = {}) => ({
  kind, source: 'RTE test fixture', intervalRepresentation: 'sampled', stepMinutes, horizonHours,
  ...(kind === 'forecast' ? { issuedAt: '2026-03-28T22:00:00Z', availableAt: '2026-03-28T23:00:00Z', asOf: '2026-03-29T00:00:00Z' } : {}),
  samples: Array.from({ length: horizonHours * 60 / stepMinutes }, (_, index) => ({
    at: new Date(start + index * stepMinutes * 60_000).toISOString(), demandMW: 100,
    productionMW: 100, netImportsMW: 8, pumpingMW: 5, batteryChargeMW: 5,
    batteryDischargeMW: 3, ...overrides,
  })),
});
const run = (scenario = {}, base = baseline()) => simulateScenarioLab({ baseline: base, scenario });
const storage = overrides => ({ capacityMWh: 20, initialMWh: 10, maxChargeMW: 10,
  maxDischargeMW: 10, chargeEfficiency: 0.8, dischargeEfficiency: 0.8, ...overrides });

describe('Scenario Lab deterministic UTC contract', () => {
  it('preserves the original sampled residual, no rebalancing of RTE data', () => {
    const base = baseline();
    const original = JSON.stringify(base);
    const output = run({}, base);
    expect(JSON.stringify(base)).toBe(original);
    expect(output.steps).toHaveLength(48);
    expect(output.steps[0].baseline.residualMW).toBe(1);
    expect(output.steps[0].scenario.residualMW).toBe(1);
    expect(output.steps[47].endAt).toBe('2026-03-30T00:00:00.000Z');
    expect(output.summary.scenario.fullTotals.residualMWh).toBe(24);
    expect(output.summary.baseline.fullTotals).toEqual(output.summary.scenario.fullTotals);
    expect(output.baseline.intervalRepresentation).toBe('sampled');
    expect(run({}, base)).toEqual(output);
  });
  it('supports 48h at 15 min and exact UTC through DST', () => {
    const output = run({}, baseline({ stepMinutes: 15, horizonHours: 48 }));
    expect(output.steps).toHaveLength(192);
    expect(output.steps[191].endAt).toBe('2026-03-31T00:00:00.000Z');
  });
  it('keeps a native 15-minute anchor for 30-minute integration without shifting time', () => {
    const base = baseline();
    base.samples = base.samples.map(row => ({ ...row, at: new Date(Date.parse(row.at) + 15 * 60_000).toISOString() }));
    const output = run({}, base);
    expect(output.steps[0].at).toBe('2026-03-29T00:15:00.000Z');
    expect(output.steps.at(-1).endAt).toBe('2026-03-30T00:15:00.000Z');
    base.samples = base.samples.map(row => ({ ...row, at: new Date(Date.parse(row.at) + 60_000).toISOString() }));
    expect(() => run({}, base)).toThrow();
  });
  it('rejects off-grid, duplicate, malformed and incomplete timestamps', () => {
    for (const invalid of ['2026-03-29T00:15:00Z', '2026-02-31T00:00:00Z', '2026-03-29T00:00:00', '2026-03-29T00:00:00+00:00']) {
      const base = baseline();
      base.samples[0].at = invalid;
      expect(() => run({}, base)).toThrow();
    }
    const duplicate = baseline(); duplicate.samples[1].at = duplicate.samples[0].at;
    expect(() => run({}, duplicate)).toThrow();
    const shortened = baseline(); shortened.samples.pop();
    expect(() => run({}, shortened)).toThrow();
  });
  it('requires explicit forecast publication and decision origin without future leakage', () => {
    const base = baseline({ kind: 'forecast' });
    expect(run({}, base).baseline.asOf).toBe('2026-03-29T00:00:00.000Z');
    expect(() => run({}, { ...base, availableAt: '2026-03-29T00:30:00Z' })).toThrow();
    expect(() => run({}, { ...base, availableAt: undefined })).toThrow();
    expect(() => run({}, { ...base, issuedAt: '2026-03-29T00:00:00Z' })).toThrow();
  });
  it('rejects unknown fields, nonfinite numbers, coercion and oversized arrays', () => {
    for (const invalid of [{ demandDeltaMW: Infinity }, { importsDeltaMW: '3' }, { demandDletaMW: 3 }, { demandDeltaMW: Array(49).fill(0) }, { assets: Array(17).fill({ id: 'x', ratedMW: 1, availableMW: 1 }) }]) {
      expect(() => run(invalid)).toThrow();
    }
    const base = baseline(); base.samples[0].demandMW = -1;
    expect(() => run({}, base)).toThrow();
  });
  it('marks omitted or null readings as missing, does not report full totals or invent zeros', () => {
    const base = baseline(); delete base.samples[0].batteryChargeMW;
    base.samples[1].netImportsMW = null;
    const output = run({ storage: storage({}) }, base);
    expect(output.steps[0].scenario.residualMW).toBeNull();
    expect(output.steps[0].baseline.residualMW).toBeNull();
    expect(output.steps[0].scenario.storage.energyAfterMWh).toBe(10);
    expect(output.steps[0].scenario.storage.decision).toBe('unavailable');
    expect(output.summary.baseline.completeIntervals).toBe(46);
    expect(output.summary.scenario.fullTotals).toBeNull();
    expect(output.summary.scenario.knownTotals.residualMWh).not.toBeNull();
  });
  it('converts real RTE signs and preserves the existing physical balance', () => {
    const raw = { date_heure: '2026-03-29T02:00:00+02:00', nucleaire: 30, eolien: 5, solaire: 6, hydraulique: 3,
      gaz: 3, fioul: 1, charbon: 1, bioenergies: 1, consommation: 44, ech_physiques: -3,
      pompage: -2, stockage_batterie: -1, destockage_batterie: 1 };
    const sample = scenarioBaselineSampleFromRte(raw);
    expect(sample.at).toBe('2026-03-29T00:00:00.000Z');
    expect(sample.pumpingMW).toBe(2);
    expect(sample.batteryChargeMW).toBe(1);
    const base = baseline(); base.samples[0] = sample;
    expect(run({}, base).steps[0].baseline.residualMW).toBe(physicalBalanceMW(raw));
    expect(scenarioBaselineSampleFromRte({ ...raw, pompage: null }).pumpingMW).toBeNull();
    for (const flags of [
      { isForecast: true }, { forecastScope: 'consumption' }, { isSimulation: true },
      { dataKind: 'SIMULATED' }, { dataKind: 'FORECAST' }, { dataKind: 'HYPOTHETICAL' },
      { simulationStatus: 'ok' }, { step_pumping: 0 },
      { nature: 'Prévision J-1' }, { nature: 'Simulation pédagogique' }, { nature: 'Forecast' },
    ]) expect(() => scenarioBaselineSampleFromRte({ ...raw, ...flags })).toThrow(/observed baseline/);
    for (const nature of ['Données temps réel', 'Données consolidées', 'Données définitives', 'Données provisoires']) {
      expect(scenarioBaselineSampleFromRte({ ...raw, nature, dataKind: 'MEASURED', isForecast: false,
        isSimulation: false, forecastScope: null, prevision_j: 45 })).toEqual(sample);
    }
  });
});

describe('additive assets and grid arithmetic', () => {
  it('supports demand/import changes, explicit zero floor and optional import limit', () => {
    const result = run({ demandDeltaMW: -150, importsDeltaMW: 20, netImportLimitMW: 10 });
    const { scenario } = result.steps[0];
    expect(scenario.demandMW).toBe(0);
    expect(scenario.netImportsMW).toBe(10);
    expect(scenario.residualMW).toBe(103);
    expect(scenario.flags.map(x => x.code)).toEqual(expect.arrayContaining(['demand-floor', 'import-limit']));
  });
  it('clamps a generic asset to nameplate; zero potential remains zero; ramp counted', () => {
    const availableMW = Array(48).fill(0); availableMW[0] = 100; availableMW[1] = 100;
    const result = run({ assets: [{ id: 'new-wind', ratedMW: 30, availableMW, initialOutputMW: 0, maxRampMWPerHour: 20 }] });
    expect(result.steps[0].scenario.assetGenerationMW).toBe(10);
    expect(result.steps[1].scenario.assetGenerationMW).toBe(20);
    expect(result.steps[2].scenario.assetGenerationMW).toBe(0);
    expect(result.steps[2].scenario.assets[0].flags.map(x => x.code)).toContain('availability-ramp-conflict');
    expect(result.steps[0].scenario.assets[0].flags.map(x => x.code)).toEqual(expect.arrayContaining(['nameplate-limit', 'ramp-limit']));
    expect(result.steps[0].scenario.residualMW).toBe(11);
  });
  it('keeps missing new asset output unknown; marks ramp restart without known prior output', () => {
    const values = Array(48).fill(10); values[1] = null;
    const result = run({ assets: [{ id: 'wind', ratedMW: 10, availableMW: values, maxRampMWPerHour: 20, initialOutputMW: 0 }] });
    expect(result.steps[1].scenario.assetGenerationMW).toBeNull();
    expect(result.steps[1].scenario.residualMW).toBeNull();
    expect(result.steps[2].scenario.assets[0].flags.map(x => x.code)).toContain('ramp-state-unknown');
  });
  it('recovers known zero after missing ramp state, then ramps from zero', () => {
    const values = [10, null, 0, ...Array(45).fill(10)];
    const result = run({ assets: [{ id: 'wind', ratedMW: 10, availableMW: values, maxRampMWPerHour: 20, initialOutputMW: 0 }] });
    expect(result.steps.slice(0, 4).map(step => step.scenario.assetGenerationMW)).toEqual([10, null, 0, 10]);
    expect(result.steps[2].scenario.assets[0].flags.map(flag => flag.code)).toContain('ramp-state-unknown');
    expect(result.steps[2].scenario.assets[0].flags.map(flag => flag.code)).toContain('forced-zero');
    expect(result.summary.assets[0].completeIntervals).toBe(47);
    expect(result.summary.scenario.completeIntervals).toBe(47);
  });
  it('publishes per-asset MWh and refuses full energy totals when output is missing', () => {
    const values = Array(48).fill(10); values[1] = null;
    const result = run({ assets: [{ id: 'sun', ratedMW: 10, availableMW: values }, { id: 'wind', ratedMW: 20, availableMW: 20 }] });
    expect(result.summary.assets[0]).toMatchObject({ id: 'sun', completeIntervals: 47, knownOutputMWh: 235, fullOutputMWh: null });
    expect(result.summary.assets[1]).toMatchObject({ id: 'wind', completeIntervals: 48, knownOutputMWh: 480, fullOutputMWh: 480 });
    expect(result.summary.assetGeneration).toMatchObject({ completeIntervals: 47, knownOutputMWh: 705, fullOutputMWh: null });
  });
  it('rejects duplicate asset ids and missing ramp initial output', () => {
    const asset = { id: 'wind', ratedMW: 5, availableMW: 5 };
    expect(() => run({ assets: [asset, asset] })).toThrow();
    expect(() => run({ assets: [{ ...asset, maxRampMWPerHour: 1 }] })).toThrow();
  });
});

describe('storage conservation and bounded residual', () => {
  it('charges only surplus and exposes storage losses and energy conservation', () => {
    const output = run({ demandDeltaMW: -20, storage: storage({}) });
    const step = output.steps[0].scenario;
    expect(step.storage.chargeMW).toBe(10);
    expect(step.storage.dischargeMW).toBe(0);
    expect(step.storage.energyAfterMWh).toBe(14);
    expect(step.storage.lossMWh).toBeCloseTo(1);
    expect(step.residualMW).toBe(11);
    expect(output.steps[4].scenario.storage.energyAfterMWh).toBe(20);
    expect(output.steps[4].scenario.storage.chargeMW).toBe(0);
  });
  it('discharges only available stored energy, no negative state and never hides a deficit', () => {
    const output = run({ demandDeltaMW: 20, storage: storage({}) });
    const first = output.steps[0].scenario;
    expect(first.storage.dischargeMW).toBe(10);
    expect(first.storage.energyAfterMWh).toBe(3.75);
    expect(first.storage.lossMWh).toBeCloseTo(1.25);
    expect(first.residualMW).toBe(-9);
    expect(output.steps[1].scenario.storage.dischargeMW).toBe(6);
    expect(output.steps[1].scenario.storage.energyAfterMWh).toBe(0);
    expect(output.steps[2].scenario.residualMW).toBe(-19);
    expect(output.summary.scenario.fullTotals.deficitMWh).toBeGreaterThan(0);
  });
  it('handles signed scheduled dispatch and prohibits simultaneous charge/discharge', () => {
    const schedule = [10, -10, ...Array(46).fill(0)];
    const output = run({ storage: storage({ mode: 'schedule', dispatchMW: schedule }) });
    expect(output.steps[0].scenario.storage.dischargeMW).toBe(10);
    expect(output.steps[1].scenario.storage.chargeMW).toBe(10);
    for (const { scenario: { storage: s } } of output.steps) {
      expect(s.chargeMW * s.dischargeMW).toBe(0);
      expect(s.energyAfterMWh - s.energyBeforeMWh).toBeCloseTo((s.chargeMW - s.dischargeMW) * 0.5 - s.lossMWh);
      expect(s.energyAfterMWh).toBeGreaterThanOrEqual(0);
      expect(s.energyAfterMWh).toBeLessThanOrEqual(20);
    }
  });
  it('does not present a missing scheduled power command as known zero', () => {
    const schedule = [null, 10, ...Array(46).fill(0)];
    const result = run({ storage: storage({ mode: 'schedule', dispatchMW: schedule }) });
    expect(result.steps[0].scenario.storage.decision).toBe('unavailable');
    expect(result.steps[0].scenario.residualMW).toBeNull();
    expect(result.summary.scenario.fullTotals).toBeNull();
    expect(result.summary.storage.unavailableIntervals).toBe(1);
  });
  it('reports the conditional storage state after a missing command', () => {
    const schedule = [null, 10, ...Array(46).fill(0)];
    const result = run({ storage: storage({ mode: 'schedule', dispatchMW: schedule }) });
    expect(result.steps[0].scenario.storage.assumedNoAction).toBe(true);
    expect(result.steps[1].scenario.storage.stateConditional).toBe(true);
    expect(result.summary.storage.stateConditional).toBe(true);
    expect(result.summary.scenario).toMatchObject({ stateConditional: true, conditionalIntervals: 47, completeIntervals: 47, fullTotals: null });
    expect(result.summary.baseline).toMatchObject({ stateConditional: false, conditionalIntervals: 0 });
    const lastMissing = run({ storage: storage({ mode: 'schedule', dispatchMW: [...Array(47).fill(0), null] }) });
    expect(lastMissing.summary.scenario).toMatchObject({ stateConditional: true, conditionalIntervals: 0, completeIntervals: 47 });
    expect(run({ storage: storage({}) }).summary.scenario).toMatchObject({ stateConditional: false, conditionalIntervals: 0 });
  });
  it('preserves energy and residual equations over diverse deterministic profiles', () => {
    let seed = 391;
    const rand = () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (let trial = 0; trial < 30; trial++) {
      const dt = trial % 2 ? 15 : 30;
      const count = 48 * 60 / dt;
      const base = baseline({ stepMinutes: dt, horizonHours: 48 });
      const demandDeltaMW = Array.from({ length: count }, () => rand() * 100 - 50);
      const availableMW = Array.from({ length: count }, () => rand() * 20);
      const capacityMWh = rand() * 50;
      const params = storage({ capacityMWh, initialMWh: rand() * capacityMWh, chargeEfficiency: 0.3 + rand() * 0.7, dischargeEfficiency: 0.3 + rand() * 0.7 });
      const output = run({ demandDeltaMW, assets: [{ id: 'solar', ratedMW: 15, availableMW }], storage: params }, base);
      for (const step of output.steps) {
        const s = step.scenario.storage;
        expect(s.energyAfterMWh).toBeGreaterThanOrEqual(0);
        expect(s.energyAfterMWh).toBeLessThanOrEqual(capacityMWh);
        expect(s.energyAfterMWh - s.energyBeforeMWh).toBeCloseTo((s.chargeMW - s.dischargeMW) * dt / 60 - s.lossMWh, 8);
        expect(step.scenario.residualMW).toBeCloseTo(step.baseline.residualMW - demandDeltaMW[output.steps.indexOf(step)] + step.scenario.assetGenerationMW + s.dischargeMW - s.chargeMW, 8);
      }
      const totals = output.summary.storage;
      expect(totals.finalMWh - totals.initialMWh).toBeCloseTo(totals.chargeMWh - totals.dischargeMWh - totals.lossMWh, 8);
    }
  });
  it('rejects invalid efficiencies and capacity bounds', () => {
    for (const bad of [{ initialMWh: 21 }, { chargeEfficiency: 0 }, { dischargeEfficiency: 1.1 }, { maxChargeMW: -1 }]) expect(() => run({ storage: storage(bad) })).toThrow();
  });
});
