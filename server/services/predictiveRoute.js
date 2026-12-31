import { getNationalPredictiveWindow, getDataMetadata } from '../db/localDb.js';
import { getNationalForecasts } from './rteService.js';
import { buildPredictiveTwin, DAY } from './predictiveTwin.js';

async function fetchOfficialWithinBudget(getOfficial) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => getOfficial(96)).catch(() => null),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 3000); }),
    ]);
  } finally { clearTimeout(timer); }
}

export function predictiveHandler({ read = getNationalPredictiveWindow, getOfficial = getNationalForecasts, readStatus = () => getDataMetadata('sync:predictive-history'), clock = Date.now } = {}) {
  return async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const now = clock();
      const records = await read(now - 84 * DAY, now);
      const trainingHistory = await readStatus();
      const forecast = { ...buildPredictiveTwin(records, { now }), trainingHistory };
      if (forecast.status !== 'available') return res.json(forecast);
      const official = await fetchOfficialWithinBudget(getOfficial);
      // The exact same immutable local records are used on both sides.
      return res.json(official ? { ...buildPredictiveTwin(records, { now: Math.max(now, clock()), official }), trainingHistory } : forecast);
    } catch (error) {
      console.error('Predictive Twin:', error.message);
      return res.status(503).json({ status: 'unavailable', reason: 'source_unavailable', points: [], metrics: {} });
    }
  };
}
