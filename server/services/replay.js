import { readReplay } from '../db/localDb.js';
import { ANALYSIS_WINDOW_MS, observationTime } from '../../src/utils/observationSeries.js';

const source = { name: 'RTE/ODRÉ éCO2mix national', dataset: null, publishedAt: null };
const toISO = ms => new Date(ms).toISOString();
const nature = row => typeof row.nature === 'string' && row.nature.trim() ? row.nature : null;
function cadence(row) {
  const kind = nature(row)?.toLowerCase();
  if (kind?.includes('temps réel')) return 15;
  if (kind?.includes('consolid') || kind?.includes('définitiv')) return 30;
  return null;
}
function point(row, time) {
  return { at: toISO(time), consumptionMW: row.consommation, nature: nature(row) };
}
export async function getReplay(end, hours) {
  const start = end - hours * 3600000;
  const records = new Map((await readReplay(start, end))
    .map(row => [observationTime(row), row]).filter(([time]) => Number.isFinite(time)));
  const times = [...records.keys()].filter(time => time >= start && time <= end).sort((a,b) => a-b);
  let annotation = null;
  const points = times.map((time, index) => {
    const row = records.get(time);
    const past = records.get(time - ANALYSIS_WINDOW_MS);
    const previous = times[index - 1];
    if (previous !== undefined) {
      const earlier = records.get(previous);
      const minutes = (time - previous) / 60000;
      const deltaMW = row.consommation - earlier.consommation;
      // Compare adjacent records only on their same, known native cadence. No gap bridging.
      if (cadence(row) === minutes && cadence(earlier) === minutes &&
          nature(row) === nature(earlier) && (!annotation || Math.abs(deltaMW) > Math.abs(annotation.deltaMW))) {
        annotation = { from: toISO(previous), at: toISO(time), deltaMW, minutes, nature: nature(row) };
      }
    }
    return { ...point(row, time), previousDay: past ? point(past, time - ANALYSIS_WINDOW_MS) : null };
  });
  return { at: toISO(end), from: toISO(start), hours, source, points, annotation };
}
