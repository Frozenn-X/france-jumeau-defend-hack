// Explicit manual benchmark only. Two bounded public ODRÉ exports, no DB writes.
import { buildPredictiveTwin, DAY } from '../server/services/predictiveTwin.js';
const now = process.argv[2] ? Date.parse(process.argv[2]) : Date.now();
if (!Number.isFinite(now) || now > Date.now()) throw new Error('Use a valid historical ISO timestamp or omit it');
const base = 'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/';
const datasets = ['eco2mix-national-tr', 'eco2mix-national-cons-def'];
const query = new URLSearchParams({
  where: "date_heure >= date'" + new Date(now - 84 * DAY).toISOString() + "' and date_heure <= date'" + new Date(now).toISOString() + "' and consommation is not null",
  select: 'date_heure,nature,perimetre,consommation,eolien,solaire',
  order_by: 'date_heure ASC',
  limit: '9000',
});
const batches = [];
for (const dataset of datasets) {
  const response = await fetch(base + dataset + '/exports/json?' + query, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(dataset + ' HTTP ' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length >= 9000) throw new Error('Invalid or truncated export: ' + dataset);
  batches.push({ dataset, count: rows.length, rows });
}
const result = buildPredictiveTwin(batches.flatMap(b => b.rows), { now });
console.log(JSON.stringify({ asOf: result.generatedAt, retrievedAt: new Date().toISOString(), anchor: result.anchorAt, status: result.status, reason: result.reason,
  sourceCounts: batches.map(({ dataset, count }) => ({ dataset, count })), metrics: result.metrics,
  pointCounts: Object.fromEntries(['demand','wind','solar'].map(key => [key, result.points.filter(p => Number.isFinite(p[key]?.predictedMw)).length])) }, null, 2));
