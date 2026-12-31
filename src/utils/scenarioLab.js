/**
 * Educational, deterministic 24–48 h power-balance scenarios.
 * Positive imports, pumping/charging and discharge are distinct fields.
 * This is not a network-flow solver, dispatch recommendation or blackout forecast.
 */
import { productionMW } from './energyModel.js';

const MAX_POWER = 1_000_000;
const MAX_ENERGY = 10_000_000;
const MAX_ASSETS = 16;
const BASE_FIELDS = ['demandMW', 'productionMW', 'netImportsMW', 'pumpingMW', 'batteryChargeMW', 'batteryDischargeMW'];
const BASE_KEYS = ['kind', 'source', 'sourceRevision', 'retrievedAt', 'intervalRepresentation', 'stepMinutes', 'horizonHours', 'samples', 'issuedAt', 'availableAt', 'asOf'];
const SCENARIO_KEYS = ['assets', 'demandDeltaMW', 'importsDeltaMW', 'netImportLimitMW', 'netExportLimitMW', 'storage'];
const UTC_PATTERN = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/;
const OFFSET_PATTERN = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const iso = ms => new Date(ms).toISOString();
const flag = (code, requestedMW, appliedMW) => ({ code, requestedMW, appliedMW });

function object(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label}: object required`);
  if (Object.keys(value).some(key => !keys.includes(key))) throw new TypeError(`${label}: unknown parameter`);
  return value;
}
function number(value, min, max, label) {
  if (!finite(value) || value < min || value > max) throw new RangeError(`${label}: out of bounds`);
  return value;
}
function text(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 240) throw new TypeError(`${label}: invalid label`);
  return value.trim();
}
function parseTime(value, label, pattern = UTC_PATTERN) {
  const match = typeof value === 'string' && pattern.exec(value);
  if (!match) throw new TypeError(`${label}: ISO UTC required`);
  const day = Date.parse(`${match[1]}T00:00:00Z`);
  const instant = Date.parse(value);
  if (!Number.isFinite(day) || iso(day).slice(0, 10) !== match[1] || !Number.isFinite(instant)) {
    throw new RangeError(`${label}: invalid date`);
  }
  return instant;
}
// Explicit null (including a missing field in an observed sample) means unavailable, never zero.
function nullableNumber(value, min, max, label) {
  return value === null || value === undefined ? null : number(value, min, max, label);
}
function profile(value, count, min, max, label) {
  if (Array.isArray(value)) {
    if (value.length !== count) throw new RangeError(`${label}: profile length mismatch`);
    return Array.from(value, (entry, i) => nullableNumber(entry, min, max, `${label}[${i}]`));
  }
  const scalar = nullableNumber(value, min, max, label);
  return Array(count).fill(scalar);
}
function optionalNumber(value, min, max, label) {
  return value === undefined ? null : number(value, min, max, label);
}

/** Convert a raw national RTE record using the same sign convention as physicalBalanceMW. */
export function scenarioBaselineSampleFromRte(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new TypeError('RTE record required');
  // Match observationSeries provenance guards; real RTE observations may include prevision_j/J-1 alongside measured consumption.
  if (record.isForecast || record.forecastScope || record.isSimulation ||
      (record.dataKind != null && record.dataKind !== 'MEASURED') || /prévision|forecast|simul/i.test(record.nature) ||
      record.simulationStatus !== undefined || record.step_pumping !== undefined) {
    throw new TypeError('A forecast or simulation is not an observed baseline');
  }
  const positive = n => finite(n) && n >= 0 ? n : null;
  const negativeSink = n => finite(n) && n <= 0 ? Math.abs(n) : null;
  return {
    at: iso(parseTime(record.date_heure, 'RTE date', OFFSET_PATTERN)),
    demandMW: positive(record.consommation),
    productionMW: productionMW(record),
    netImportsMW: finite(record.ech_physiques) ? record.ech_physiques : null,
    pumpingMW: negativeSink(record.pompage),
    batteryChargeMW: negativeSink(record.stockage_batterie),
    batteryDischargeMW: positive(record.destockage_batterie),
  };
}

function validateBaseline(value) {
  const base = object(value, BASE_KEYS, 'baseline');
  if (!['observed', 'forecast', 'hypothetical'].includes(base.kind)) throw new TypeError('baseline.kind required');
  if (!['sampled', 'average'].includes(base.intervalRepresentation)) throw new TypeError('baseline.intervalRepresentation required');
  if (![15, 30].includes(base.stepMinutes) || ![24, 48].includes(base.horizonHours)) throw new RangeError('24/48h and 15/30min only');
  const source = text(base.source, 'baseline.source');
  const count = base.horizonHours * 60 / base.stepMinutes;
  if (!Array.isArray(base.samples) || base.samples.length !== count) throw new RangeError('baseline.samples length mismatch');
  const stepMs = base.stepMinutes * 60_000;
  const first = parseTime(base.samples[0]?.at, 'baseline start');
  if (first % (15 * 60_000) !== 0) throw new RangeError('baseline start off quarter-hour grid');
  // Refuse to create an end label outside the supported ISO year range.
  const end = iso(first + count * stepMs);
  if (!UTC_PATTERN.test(end)) throw new RangeError('baseline end out of range');
  const metadata = { kind: base.kind, source, intervalRepresentation: base.intervalRepresentation, stepMinutes: base.stepMinutes, horizonHours: base.horizonHours, startAt: iso(first), endAt: end };
  if (base.sourceRevision !== undefined) metadata.sourceRevision = text(base.sourceRevision, 'sourceRevision');
  if (base.retrievedAt !== undefined) metadata.retrievedAt = iso(parseTime(base.retrievedAt, 'retrievedAt'));
  if (base.kind === 'forecast') {
    const issued = parseTime(base.issuedAt, 'forecast issuedAt');
    const available = parseTime(base.availableAt, 'forecast availableAt');
    const asOf = parseTime(base.asOf, 'forecast asOf');
    if (issued > available || available > asOf || asOf > first) throw new RangeError('forecast not available at decision origin');
    Object.assign(metadata, { issuedAt: iso(issued), availableAt: iso(available), asOf: iso(asOf) });
  } else if (['issuedAt', 'availableAt', 'asOf'].some(k => base[k] !== undefined)) {
    throw new TypeError('Forecast provenance requires kind forecast');
  }
  const samples = Array.from(base.samples, (row, index) => {
    object(row, ['at', ...BASE_FIELDS], 'baseline sample');
    const at = first + index * stepMs;
    if (parseTime(row.at, 'sample at') !== at) throw new RangeError('baseline samples must be ordered, unique and on grid');
    const record = Object.fromEntries(BASE_FIELDS.map(name => [name, nullableNumber(row[name], name === 'netImportsMW' ? -MAX_POWER : 0, MAX_POWER, name)]));
    return { at: iso(at), endAt: iso(at + stepMs), ...record };
  });
  return { metadata, samples, count, hours: base.stepMinutes / 60 };
}

function validateAssets(value, count) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ASSETS) throw new RangeError('assets limit exceeded');
  const ids = new Set();
  return Array.from(value, asset => {
    object(asset, ['id', 'ratedMW', 'availableMW', 'maxRampMWPerHour', 'initialOutputMW'], 'asset');
    if (typeof asset.id !== 'string' || !/^[\w-]{1,64}$/.test(asset.id) || ids.has(asset.id)) throw new TypeError('unique asset id required');
    ids.add(asset.id);
    const ratedMW = number(asset.ratedMW, 0, MAX_POWER, 'asset ratedMW');
    if (!Object.hasOwn(asset, 'availableMW')) throw new TypeError('asset availableMW required (null if unavailable)');
    const available = profile(asset.availableMW, count, 0, MAX_POWER, 'asset availableMW');
    const ramp = optionalNumber(asset.maxRampMWPerHour, 0, MAX_POWER, 'asset ramp');
    const initial = ramp === null ? null : number(asset.initialOutputMW, 0, ratedMW, 'asset initialOutputMW');
    if (ramp === null && asset.initialOutputMW !== undefined) throw new TypeError('initialOutputMW requires ramp');
    return { id: asset.id, ratedMW, available, ramp, previous: initial };
  });
}
function validateStorage(value, count) {
  if (value === undefined) return null;
  object(value, ['capacityMWh', 'initialMWh', 'maxChargeMW', 'maxDischargeMW', 'chargeEfficiency', 'dischargeEfficiency', 'mode', 'dispatchMW'], 'storage');
  const capacity = number(value.capacityMWh, 0, MAX_ENERGY, 'storage capacity');
  const initial = number(value.initialMWh, 0, capacity, 'storage initial');
  const chargeEfficiency = number(value.chargeEfficiency, Number.EPSILON, 1, 'chargeEfficiency');
  const dischargeEfficiency = number(value.dischargeEfficiency, Number.EPSILON, 1, 'dischargeEfficiency');
  const mode = value.mode === undefined ? 'balance' : value.mode;
  if (!['balance', 'schedule'].includes(mode)) throw new TypeError('storage mode invalid');
  if ((mode === 'schedule') !== Object.hasOwn(value, 'dispatchMW')) throw new TypeError('dispatchMW required only for schedule mode');
  return {
    capacity, initial, energy: initial, conditional: false,
    maxCharge: number(value.maxChargeMW, 0, MAX_POWER, 'maxChargeMW'),
    maxDischarge: number(value.maxDischargeMW, 0, MAX_POWER, 'maxDischargeMW'),
    chargeEfficiency, dischargeEfficiency, mode,
    dispatch: mode === 'schedule' ? profile(value.dispatchMW, count, -MAX_POWER, MAX_POWER, 'storage dispatch') : null,
  };
}
function validateScenario(value, count) {
  const scenario = object(value === undefined ? {} : value, SCENARIO_KEYS, 'scenario');
  return {
    assets: validateAssets(scenario.assets, count),
    demandDelta: profile(scenario.demandDeltaMW === undefined ? 0 : scenario.demandDeltaMW, count, -MAX_POWER, MAX_POWER, 'demandDeltaMW'),
    importsDelta: profile(scenario.importsDeltaMW === undefined ? 0 : scenario.importsDeltaMW, count, -MAX_POWER, MAX_POWER, 'importsDeltaMW'),
    importLimit: optionalNumber(scenario.netImportLimitMW, 0, MAX_POWER, 'netImportLimitMW'),
    exportLimit: optionalNumber(scenario.netExportLimitMW, 0, MAX_POWER, 'netExportLimitMW'),
    storage: validateStorage(scenario.storage, count),
  };
}
function assetStep(asset, index, hours) {
  const availableMW = asset.available[index];
  const result = { id: asset.id, ratedMW: asset.ratedMW, availableMW, outputMW: null, flags: [] };
  if (availableMW === null) {
    result.flags.push({ code: 'asset-availability-missing' });
    asset.previous = null;
    return result;
  }
  const ceiling = Math.min(availableMW, asset.ratedMW);
  if (ceiling !== availableMW) result.flags.push(flag('nameplate-limit', availableMW, ceiling));
  if (asset.ramp === null) result.outputMW = ceiling;
  else if (asset.previous === null) {
    result.flags.push({ code: 'ramp-state-unknown' });
    // A hard zero ceiling uniquely determines output even when the previous state was unknown.
    if (ceiling === 0) {
      result.outputMW = 0;
      result.flags.push({ code: 'forced-zero' });
    }
  }
  else {
    const lower = Math.max(0, asset.previous - asset.ramp * hours);
    const upper = asset.previous + asset.ramp * hours;
    // Availability is a hard ceiling, even when the requested ramp would make a transition infeasible.
    result.outputMW = Math.min(ceiling, upper);
    if (ceiling < lower) result.flags.push(flag('availability-ramp-conflict', lower, result.outputMW));
    else if (result.outputMW < ceiling) result.flags.push(flag('ramp-limit', ceiling, result.outputMW));
  }
  asset.previous = result.outputMW;
  return result;
}
function residual(sample) {
  return BASE_FIELDS.every(key => finite(sample[key]))
    ? sample.productionMW + sample.netImportsMW + sample.batteryDischargeMW - sample.pumpingMW - sample.batteryChargeMW - sample.demandMW
    : null;
}
function nullableAdd(a, b) { return a === null || b === null ? null : a + b; }
function storageStep(storage, before, index, dt) {
  if (!storage) return null;
  const requestedMW = storage.mode === 'schedule' ? storage.dispatch[index] : before === null ? null : -before;
  const result = { energyBeforeMWh: storage.energy, energyAfterMWh: storage.energy, chargeMW: 0, dischargeMW: 0, lossMWh: 0, requestedMW,
    decision: requestedMW === null ? 'unavailable' : storage.mode === 'schedule' ? 'scheduled' : 'balance', stateConditional: storage.conditional, flags: [] };
  // No balancing on missing inputs: the illustrative state explicitly assumes no action for that interval.
  if (requestedMW === null) { storage.conditional = true; result.assumedNoAction = true; result.stateConditional = true; result.flags.push({ code: 'storage-decision-missing' }); return result; }
  if (requestedMW < 0) {
    const target = -requestedMW;
    result.chargeMW = Math.min(target, storage.maxCharge, Math.max(0, (storage.capacity - storage.energy) / (dt * storage.chargeEfficiency)));
    const gridEnergy = result.chargeMW * dt;
    const stored = gridEnergy * storage.chargeEfficiency;
    storage.energy = clamp(storage.energy + stored, 0, storage.capacity);
    result.lossMWh = gridEnergy - stored;
    if (result.chargeMW < target) result.flags.push(flag('storage-charge-limit', target, result.chargeMW));
  } else if (requestedMW > 0) {
    result.dischargeMW = Math.min(requestedMW, storage.maxDischarge, storage.energy * storage.dischargeEfficiency / dt);
    const gridEnergy = result.dischargeMW * dt;
    const removed = gridEnergy / storage.dischargeEfficiency;
    storage.energy = clamp(storage.energy - removed, 0, storage.capacity);
    result.lossMWh = removed - gridEnergy;
    if (result.dischargeMW < requestedMW) result.flags.push(flag('storage-discharge-limit', requestedMW, result.dischargeMW));
  }
  result.energyAfterMWh = storage.energy;
  return result;
}
function outputSummary(values, hours) {
  const known = values.filter(finite);
  const energy = known.reduce((sum, power) => sum + power * hours, 0);
  return { completeIntervals: known.length, totalIntervals: values.length,
    knownOutputMWh: known.length ? energy : null,
    fullOutputMWh: known.length === values.length ? energy : null };
}
function summaryFor(steps, section, hours) {
  const knownTotals = { residualMWh: 0, deficitMWh: 0, surplusMWh: 0 };
  let completeIntervals = 0;
  let conditionalIntervals = 0;
  let stateConditional = false;
  for (const step of steps) {
    const conditional = step[section].storage?.stateConditional === true;
    stateConditional ||= conditional;
    const balance = step[section].residualMW;
    if (balance === null) continue;
    completeIntervals++;
    if (conditional) conditionalIntervals++;
    knownTotals.residualMWh += balance * hours;
    knownTotals.deficitMWh += Math.max(0, -balance) * hours;
    knownTotals.surplusMWh += Math.max(0, balance) * hours;
  }
  return { completeIntervals, totalIntervals: steps.length, stateConditional, conditionalIntervals, knownTotals: completeIntervals ? knownTotals : null,
    fullTotals: completeIntervals === steps.length ? { ...knownTotals } : null };
}

/**
 * Simulate an additive hypothetical facility relative to a supplied, frozen baseline.
 * All interval inputs are MW; energy is MWh with an explicit interval representation.
 * No I/O, global state, implicit weather forecast, automatic grid redispatch or source mutation.
 */
export function simulateScenarioLab(input) {
  object(input, ['baseline', 'scenario'], 'scenario run');
  const base = validateBaseline(input.baseline);
  const options = validateScenario(input.scenario, base.count);
  const steps = base.samples.map(({ at, endAt, ...record }, index) => {
    const baseline = { ...record, residualMW: residual(record) };
    const flags = [];
    if (baseline.residualMW === null) flags.push({ code: 'baseline-data-missing' });
    const assets = options.assets.map(asset => assetStep(asset, index, base.hours));
    const assetGenerationMW = assets.some(asset => asset.outputMW === null) ? null : assets.reduce((sum, asset) => sum + asset.outputMW, 0);
    if (assetGenerationMW === null) flags.push({ code: 'asset-output-missing' });
    const demandRequested = nullableAdd(record.demandMW, options.demandDelta[index]);
    const demandMW = demandRequested === null ? null : Math.max(0, demandRequested);
    if (demandRequested !== null && demandRequested !== demandMW) flags.push(flag('demand-floor', demandRequested, demandMW));
    const importsRequested = nullableAdd(record.netImportsMW, options.importsDelta[index]);
    const netImportsMW = importsRequested === null ? null : clamp(importsRequested, options.exportLimit === null ? -Infinity : -options.exportLimit, options.importLimit === null ? Infinity : options.importLimit);
    if (importsRequested !== null && importsRequested !== netImportsMW) flags.push(flag('import-limit', importsRequested, netImportsMW));
    if (demandRequested === null || importsRequested === null) flags.push({ code: 'scenario-input-missing' });
    const scenario = { ...record, demandMW, netImportsMW, productionMW: nullableAdd(record.productionMW, assetGenerationMW), assetGenerationMW, assets, flags };
    scenario.residualBeforeStorageMW = residual(scenario);
    scenario.storage = storageStep(options.storage, scenario.residualBeforeStorageMW, index, base.hours);
    scenario.residualMW = scenario.residualBeforeStorageMW === null || scenario.storage?.decision === 'unavailable' ? null : scenario.residualBeforeStorageMW + (scenario.storage ? scenario.storage.dischargeMW - scenario.storage.chargeMW : 0);
    scenario.deltaResidualMW = baseline.residualMW === null || scenario.residualMW === null ? null : scenario.residualMW - baseline.residualMW;
    return { at, endAt, baseline, scenario };
  });
  const summary = {
    baseline: summaryFor(steps, 'baseline', base.hours), scenario: summaryFor(steps, 'scenario', base.hours),
    assets: options.assets.map((asset, index) => ({ id: asset.id, ...outputSummary(steps.map(step => step.scenario.assets[index].outputMW), base.hours) })),
    assetGeneration: outputSummary(steps.map(step => step.scenario.assetGenerationMW), base.hours),
  };
  if (options.storage) {
    const states = steps.map(step => step.scenario.storage);
    summary.storage = {
      initialMWh: options.storage.initial, finalMWh: states.at(-1).energyAfterMWh,
      chargeMWh: states.reduce((sum, state) => sum + state.chargeMW * base.hours, 0),
      dischargeMWh: states.reduce((sum, state) => sum + state.dischargeMW * base.hours, 0),
      lossMWh: states.reduce((sum, state) => sum + state.lossMWh, 0),
      unavailableIntervals: states.filter(state => state.decision === 'unavailable').length,
      stateConditional: states.at(-1).stateConditional,
    };
  }
  return { modelVersion: 'scenario-lab/1', modelType: 'illustrative-power-balance', baseline: base.metadata, steps, summary };
}
