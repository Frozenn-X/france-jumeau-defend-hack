import { readSnapshot } from '../db/localDb.js';
import { REGION_CODES } from '../../src/utils/energyModel.js';

export function parseInstant(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return null;
  // Date.parse normalise certaines dates impossibles, indépendamment du décalage.
  const day = new Date(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== match[1]) return null;
  const instant = Date.parse(value);
  return Number.isFinite(instant) ? instant : null;
}

export async function getSnapshot(instant) {
  const at = new Date(instant).toISOString();
  const rows = await readSnapshot(instant);
  const missing = {};
  const regional = {};
  for (const code of REGION_CODES) {
    if (rows.regional[code]) regional[code] = rows.regional[code];
    else missing[code] = 'no_observation_at_instant';
  }
  const national = rows.national;
  return {
    at,
    observedAt: national ? at : null,
    data: { national, nationalHistory: rows.nationalHistory, regional },
    status: {
      national: national ? 'available' : 'missing',
      regional: !Object.keys(regional).length ? 'missing' : Object.keys(missing).length ? 'partial' : 'complete',
    },
    missing,
    sources: { national: 'RTE/ODRÉ éCO2mix national', regional: 'RTE/ODRÉ éCO2mix régional' },
  };
}
