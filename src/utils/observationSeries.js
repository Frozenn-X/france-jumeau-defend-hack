export const ANALYSIS_WINDOW_MS = 24 * 3600000;
const timestamp = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseObservationInstant(date) {
  const match = typeof date === 'string' && timestamp.exec(date);
  if (!match) return NaN;
  const day = new Date(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) return NaN;
  return Date.parse(date);
}

export function observationTime(record) {
  if (!Number.isFinite(record?.consommation) || record.isForecast || record.forecastScope ||
      record.isSimulation || (record.dataKind != null && record.dataKind !== 'MEASURED') ||
      /prévision|forecast|simul/i.test(record.nature)) return NaN;
  return parseObservationInstant(record.date_heure);
}

export function observationSeries(base, history, at) {
  const anchor = parseObservationInstant(at);
  if (!Number.isFinite(anchor) || observationTime(base) !== anchor) return [];
  const past = new Map();
  for (const record of history) {
    const time = observationTime(record);
    if (time >= anchor - ANALYSIS_WINDOW_MS && time < anchor && !past.has(time)) {
      past.set(time, record);
    }
  }
  const times = [...past.keys()].sort((a, b) => b - a);
  return [base, ...times.map(time => past.get(time))];
}
