import { observationTime, parseObservationInstant } from '../../src/utils/observationSeries.js';

export const STEP = 30 * 60_000;
export const DAY = 24 * 60 * 60_000;
const HORIZON = 96;
const HISTORY_DAYS = 84;
const PHASE_DAYS = 14;
const MIN_ORIGINS = 8;
const MIN_PER_BAND = Math.ceil(48 * .8);
const METRICS = { demand: 'consommation', wind: 'eolien', solar: 'solaire' };
const CANDIDATES = ['persistence', 'daily-naive', 'daily-median', 'weekly-median'];
const SOURCES = [
  { dataset: 'eco2mix-national-tr', url: 'https://odre.opendatasoft.com/explore/dataset/eco2mix-national-tr/' },
  { dataset: 'eco2mix-national-cons-def', url: 'https://odre.opendatasoft.com/explore/dataset/eco2mix-national-cons-def/' }
];
const iso = t => new Date(t).toISOString();
const valid = n => Number.isFinite(n) && n >= 0;
const rounded = n => valid(n) ? Math.round(n) : null;
const band = lead => lead <= DAY ? 0 : 1;
const quantile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * p;
  const lower = Math.floor(position);
  return sorted[lower] + (sorted[Math.ceil(position)] - sorted[lower]) * (position - lower);
};

export function predictiveObservationTime(row) {
  if ((row?.perimetre && row.perimetre !== 'France') || row?.code_insee_region != null ||
      row?.simulationStatus != null || row?.step_pumping != null) return NaN;
  return observationTime(row);
}

export function buildObservationIndex(records, asOf) {
  const index = new Map();
  for (const row of records) {
    const t = predictiveObservationTime(row);
    if (!Number.isFinite(t) || t % STEP || t > asOf || t < asOf - HISTORY_DAYS * DAY) continue;
    const value = Object.fromEntries(Object.entries(METRICS).map(([key, field]) => [key, valid(row[field]) ? row[field] : null]));
    index.set(t, value);
  }
  return index;
}

// The latest eligible measurement for this model is at or before origin;
// the complete historical index can contain future holdout targets, but they
// are never accessed as features.
export function predictAt(index, model, metric, origin, target) {
  if (target <= origin || origin % STEP || target % STEP) return null;
  if (model === 'persistence') return index.get(origin)?.[metric] ?? null;
  if (model === 'daily-naive') {
    for (let k = 1; k <= 14; k++) {
      const t = target - k * DAY;
      const n = t <= origin ? index.get(t)?.[metric] : null;
      if (valid(n)) return n;
    }
    return null;
  }
  const lag = model === 'weekly-median' ? 7 * DAY : DAY;
  const maxLags = model === 'weekly-median' ? 5 : 14;
  const maxSamples = model === 'weekly-median' ? 4 : 7;
  const minSamples = model === 'weekly-median' ? 2 : 3;
  const samples = [];
  for (let k = 1; k <= maxLags && samples.length < maxSamples; k++) {
    const t = target - k * lag;
    if (t > origin) continue;
    const n = index.get(t)?.[metric];
    if (valid(n)) samples.push(n);
  }
  return samples.length >= minSamples ? quantile(samples, .5) : null;
}

function windows(anchor) {
  const phase = end => ({ start: end - PHASE_DAYS * DAY + STEP, end, originOffset: anchor % DAY });
  const evaluation = phase(anchor);
  const calibration = phase(evaluation.start - STEP);
  const selection = phase(calibration.start - STEP);
  return { selection, calibration, evaluation };
}

const windowInfo = window => ({ start: iso(window.start), end: iso(window.end), originTimeUtc: iso(window.originOffset).slice(11, 16) });

function samplesFor(index, metric, candidates, window) {
  const groups = [];
  let expectedOrigins = 0;
  // Daily origins; the 48h horizon overlaps across consecutive origins.
  for (let origin = Math.ceil((window.start - window.originOffset) / DAY) * DAY + window.originOffset; origin + HORIZON * STEP <= window.end; origin += DAY) {
    expectedOrigins++;
    if (!valid(index.get(origin)?.[metric])) continue;
    const pairs = [];
    for (let i = 1; i <= HORIZON; i++) {
      const t = origin + i * STEP;
      const actual = index.get(t)?.[metric];
      if (!valid(actual)) continue;
      const predictions = Object.fromEntries(candidates.map(model => [model, predictAt(index, model, metric, origin, t)]));
      if (candidates.some(model => !valid(predictions[model]))) continue;
      pairs.push({ actual, predictions, band: band(i * STEP), target: t });
    }
    if ([0, 1].every(b => pairs.filter(p => p.band === b).length >= MIN_PER_BAND)) groups.push({ origin, pairs });
  }
  const pairs = groups.flatMap(group => group.pairs);
  const targetCoverage = { expectedOrigins, expectedPairs: expectedOrigins * HORIZON, distinctTargets: new Set(pairs.map(p => p.target)).size,
    lead1Pairs: pairs.filter(p => p.band === 0).length, lead2Pairs: pairs.filter(p => p.band === 1).length };
  return { origins: groups.length, pairs, targetCoverage };
}

function mae(pairs, model, offsets = null) {
  if (pairs.length === 0) return null;
  return pairs.reduce((sum, pair) => sum + Math.abs(pair.actual - Math.max(0, pair.predictions[model] + (offsets?.[pair.band]?.[1] ?? 0))), 0) / pairs.length;
}

function selectModel(index, metric, window) {
  // A candidate with inadequate support cannot shrink everyone else's
  // evaluation sample. Remaining models compete on the identical pairs.
  const eligible = CANDIDATES.filter(model => samplesFor(index, metric, ['persistence', model], window).origins >= MIN_ORIGINS);
  if (!eligible.includes('persistence')) return null;
  const samples = samplesFor(index, metric, eligible, window);
  if (samples.origins < MIN_ORIGINS) return null;
  const selectable = metric === 'solar' ? eligible.filter(m => m !== 'persistence') : eligible;
  if (!selectable.length) return null;
  const model = [...selectable].sort((a, b) => mae(samples.pairs, a) - mae(samples.pairs, b))[0];
  return { model, origins: samples.origins, sampleCount: samples.pairs.length,
    maeMw: rounded(mae(samples.pairs, model)), persistenceMaeMw: rounded(mae(samples.pairs, 'persistence')) };
}

function calibrate(index, metric, model, window) {
  const samples = samplesFor(index, metric, ['persistence', model], window);
  if (samples.origins < MIN_ORIGINS) return { offsets: null, origins: samples.origins, sampleCount: samples.pairs.length };
  const offsets = [0, 1].map(b => {
    const errors = samples.pairs.filter(p => p.band === b).map(p => p.actual - p.predictions[model]);
    return [quantile(errors, .1), quantile(errors, .5), quantile(errors, .9)];
  });
  return { offsets, origins: samples.origins, sampleCount: samples.pairs.length };
}

function evaluate(index, metric, model, window, offsets) {
  const pairedSeasonal = samplesFor(index, metric, ['persistence', 'daily-naive', model], window);
  const seasonalAvailable = pairedSeasonal.origins >= MIN_ORIGINS;
  const samples = seasonalAvailable ? pairedSeasonal : samplesFor(index, metric, ['persistence', model], window);
  if (samples.origins < MIN_ORIGINS || (metric === 'solar' && !seasonalAvailable)) return { status: 'insufficient', origins: samples.origins, sampleCount: samples.pairs.length, targetCoverage: samples.targetCoverage, maeMw: null, persistenceMaeMw: null, intervalCoverage: null };
  let coverage = null;
  if (offsets) {
    const hits = samples.pairs.filter(({ actual, predictions, band: b }) => actual >= Math.max(0, predictions[model] + offsets[b][0]) && actual <= Math.max(0, predictions[model] + offsets[b][2])).length;
    coverage = Math.round(1000 * hits / samples.pairs.length) / 10;
  }
  return { status: 'available', origins: samples.origins, sampleCount: samples.pairs.length, targetCoverage: samples.targetCoverage,
    maeMw: rounded(mae(samples.pairs, model, offsets)), persistenceMaeMw: rounded(mae(samples.pairs, 'persistence')), beatsPersistence: mae(samples.pairs, model, offsets) <= mae(samples.pairs, 'persistence'),
    seasonalNaiveMaeMw: seasonalAvailable ? rounded(mae(samples.pairs, 'daily-naive')) : null,
    beatsSeasonalNaive: seasonalAvailable ? mae(samples.pairs, model, offsets) <= mae(samples.pairs, 'daily-naive') : null, intervalCoverage: coverage };
}

function fallbackModel(index, metric, anchor) {
  if (metric === 'solar') {
    // At least three eligible day-lag values for every slot, no constant
    // extrapolation of daylight production into the following night.
    return Array.from({ length: HORIZON }, (_, i) => predictAt(index, 'daily-median', metric, anchor, anchor + (i + 1) * STEP)).every(valid) ? 'daily-median' : null;
  }
  return valid(index.get(anchor)?.[metric]) ? 'persistence' : null;
}

function metricForecast(index, metric, anchor, phases, now) {
  const selection = selectModel(index, metric, phases.selection);
  const candidate = selection?.model ?? fallbackModel(index, metric, anchor);
  const calibration = selection && candidate ? calibrate(index, metric, candidate, phases.calibration) : { offsets: null, origins: 0, sampleCount: 0 };
  const evaluation = selection && candidate ? evaluate(index, metric, candidate, phases.evaluation, calibration.offsets) : { status: 'insufficient', origins: 0, sampleCount: 0, maeMw: null, persistenceMaeMw: null, intervalCoverage: null };
  const rejected = evaluation.status === 'available' && (!evaluation.beatsPersistence || evaluation.beatsSeasonalNaive === false);
    // Predetermined domain references, not a second model choice optimized on
  // the holdout: daily profile for diurnal demand/solar, persistence for wind.
  const completeDaily = metric !== 'wind' && Array.from({ length: HORIZON }, (_, i) => predictAt(index, 'daily-naive', metric, anchor, anchor + (i + 1) * STEP)).every(valid);
  const reference = completeDaily ? 'daily-naive' : metric === 'solar' ? null : valid(index.get(anchor)?.[metric]) ? 'persistence' : null;
  const model = rejected ? reference : candidate;
  // Do not display a calibrated uncertainty band without independent
  // holdout evidence and a complete validation pipeline.
  const medianOffsets = !rejected && evaluation.status === 'available' ? calibration.offsets : null;
  const offsets = medianOffsets && evaluation.intervalCoverage >= 70 ? medianOffsets : null;
  const displayedMae = evaluation.status === 'available' ? rejected
    ? model === 'persistence' ? evaluation.persistenceMaeMw : model === 'daily-naive' ? evaluation.seasonalNaiveMaeMw : null
    : evaluation.maeMw : null;
  const historyCoverage = { availableSlots: [...index.values()].filter(row => valid(row[metric])).length, expectedSlots: Math.floor(now / STEP) - Math.ceil((now - HISTORY_DAYS * DAY) / STEP) + 1 };
  const metadata = {
    model,
    display: { kind: model ? rejected || !selection ? 'reference' : evaluation.status === 'available' ? 'evaluated' : 'unvalidated' : 'unavailable', model, maeMw: displayedMae, intervalShown: Boolean(offsets) },
    historyCoverage,
    validation: selection ? { status: rejected ? 'rejected' : offsets ? 'calibrated' : evaluation.status === 'available' ? 'evaluated' : 'selection_only', ...selection } : { status: 'insufficient', model },
    selection: windowInfo(phases.selection),
    calibration: { ...windowInfo(phases.calibration), origins: calibration.origins, sampleCount: calibration.sampleCount, status: offsets ? 'available' : rejected && calibration.offsets ? 'rejected' : medianOffsets ? 'withheld' : 'insufficient' },
    evaluation: { ...windowInfo(phases.evaluation), model: selection?.model ?? null, ...evaluation },
    qualityGate: rejected ? !evaluation.beatsPersistence ? 'candidate_worse_than_persistence' : 'candidate_worse_than_daily_naive' : medianOffsets && !offsets ? 'interval_coverage_below_70' : null,
  };
  return { metadata, point: t => {
    const base = model ? predictAt(index, model, metric, anchor, t) : null;
    if (!valid(base)) return { predictedMw: null, p10Mw: null, p50Mw: null, p90Mw: null };
    const q = offsets?.[band(t - anchor)];
    const median = medianOffsets?.[band(t - anchor)]?.[1] ?? 0;
    const point = rounded(Math.max(0, base + median));
    return { predictedMw: point, p10Mw: q ? rounded(Math.max(0, base + q[0])) : null,
      p50Mw: q ? point : null, p90Mw: q ? rounded(Math.max(0, base + q[2])) : null };
  } };
}

function officialDemand(official, now) {
  const fetchedAt = parseObservationInstant(official?.metadata?.fetchedAt);
  const usable = official?.metadata?.status === 'available' && Number.isFinite(fetchedAt)
    && fetchedAt <= now && now - fetchedAt <= 60 * 60_000 && Array.isArray(official.results);
  const points = new Map();
  if (usable) for (const row of official.results) {
    const t = parseObservationInstant(row?.date_heure);
    if (row?.isForecast && !row.isSimulation && row.simulationStatus == null && row.step_pumping == null &&
      (row.dataKind == null || row.dataKind === 'FORECAST') &&
      (!row.forecastScope || row.forecastScope === 'consumption') && valid(row.consommation) && Number.isFinite(t) && t > now && t % STEP === 0) points.set(t, row.consommation);
  }
  return { points, metadata: { status: points.size ? 'available' : 'unavailable', source: SOURCES[0], scope: 'demand_only', fetchedAt: usable ? iso(fetchedAt) : null, issuedAt: null, vintageBacktested: false } };
}

export function buildPredictiveTwin(records, { now = Date.now(), official = null } = {}) {
  const index = buildObservationIndex(records, now);
  const eligible = [...index.keys()].filter(t => valid(index.get(t)?.demand));
  const anchor = eligible.length ? Math.max(...eligible) : null;
  const base = { generatedAt: iso(now), anchorAt: anchor === null ? null : iso(anchor), scope: 'France continentale', horizonHours: 48, cadenceMinutes: 30,
    provenance: { sources: SOURCES, retrospectiveOnly: true, weatherUsed: false, calendar: 'UTC', revisedObservations: true, vintageBacktested: false },
    points: [], metrics: {} };
  if (anchor === null) return { ...base, status: 'unavailable', reason: 'no_native_observations' };
  if (now - anchor > 90 * 60_000) return { ...base, status: 'unavailable', reason: 'stale_observations' };
  const phases = windows(anchor);
  const forecasts = Object.fromEntries(Object.keys(METRICS).map(metric => [metric, metricForecast(index, metric, anchor, phases, now)]));
  const currentOfficial = officialDemand(official, now);
  const points = Array.from({ length: HORIZON }, (_, i) => {
    const t = anchor + (i + 1) * STEP;
    return { at: iso(t), period: t > now ? 'future' : 'unobserved-past', officialDemandMw: currentOfficial.points.get(t) ?? null,
      ...Object.fromEntries(Object.entries(forecasts).map(([key, forecast]) => [key, forecast.point(t)])) };
  });
  return { ...base, status: 'available', points, official: currentOfficial.metadata,
    metrics: Object.fromEntries(Object.entries(forecasts).map(([key, forecast]) => [key, forecast.metadata])) };
}
