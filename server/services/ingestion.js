import { fetchJson } from './http.js';
import { getLatestTimestamp, insertNationalRecords, insertRegionalRecords, getDataMetadata, setDataMetadata } from '../db/localDb.js';

export const ODRE_BASE = 'https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets';
export const RTE_REGIONS = ['11','24','27','28','32','44','52','53','75','76','84','93'];
const HOUR = 3600000;
const DAY = 24 * HOUR;
const PAGE_SIZE = 100;
const datasets = {
  national: { dataset: 'eco2mix-national-tr', historical: 'eco2mix-national-cons-def', regional: false, insert: insertNationalRecords },
  regional: { dataset: 'eco2mix-regional-tr', historical: 'eco2mix-regional-cons-def', regional: true, insert: insertRegionalRecords },
};

export function recordsUrl(dataset, start, end, regional, offset = 0) {
  const format = instant => new Date(instant).toISOString();
  const search = new URLSearchParams({
    where: "date_heure >= date'" + format(start) + "' and date_heure < date'" + format(end) + "' and consommation is not null",
    order_by: regional ? 'date_heure ASC,code_insee_region ASC' : 'date_heure ASC',
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });
  return ODRE_BASE + '/' + dataset + '/records?' + search;
}

// A day-sized window uses fewer than 1,200 rows for the RTE regional dataset;
// avoid the ODRÉ 10,000 offset ceiling and persist only complete pages.
export async function fetchWindow(dataset, start, end, regional, { request = fetchJson } = {}) {
  const rows = [];
  for (let offset = 0; offset < 10000; offset += PAGE_SIZE) {
    const data = await request(recordsUrl(dataset, start, end, regional, offset));
    if (!Array.isArray(data?.results)) throw new Error('Invalid ODRÉ response');
    for (const record of data.results) {
      const time = Date.parse(record?.date_heure);
      if (!Number.isFinite(time) || time < start || time >= end || !Number.isFinite(record?.consommation) || (regional && !RTE_REGIONS.includes(String(record.code_insee_region)))) {
        throw new Error('Invalid ODRÉ energy record');
      }
    }
    rows.push(...data.results);
    if (data.results.length < PAGE_SIZE || (Number.isFinite(data.total_count) && rows.length >= data.total_count)) return rows;
  }
  throw new Error('Pagination limit exceeded; shorten time window');
}

let syncInFlight;
export async function syncDatabase() {
  if (process.env.INGEST_ENABLED === '0') return;
  if (syncInFlight) return syncInFlight;
  syncInFlight = Promise.allSettled(Object.entries(datasets).map(async ([name, config]) => {
    const now = Date.now();
    const previous = await getDataMetadata('sync:' + name);
    try {
      const latest = await getLatestTimestamp(config.regional);
      // Start with live data first; repair an older interruption separately via consolidated records.
      const start = latest === null ? now - DAY : Math.max(now - DAY, latest - 6 * HOUR);
      const rows = await fetchWindow(config.dataset, start, now, config.regional);
      if (rows.length === 0) throw new Error('No current records returned');
      const changed = await config.insert(rows);
      let backfill = previous?.backfill ?? null;
      if (!backfill && latest !== null && latest < start) backfill = { cursor: latest, end: start };
      await setDataMetadata('sync:' + name, { status: 'ok', lastAttempt: new Date(now).toISOString(), lastSuccess: new Date().toISOString(), changed, backfill });
      console.log('[ODRÉ]', name, 'upserts:', changed);
    } catch (error) {
      await setDataMetadata('sync:' + name, { ...previous, status: 'error', lastAttempt: new Date(now).toISOString(), error: error.message });
      console.error('[ODRÉ]', name, error.message);
    }

    // Consolidated historical backfill uses only one bounded day per run; never masks live success.
    const state = await getDataMetadata('sync:' + name);
    const gap = state?.backfill;
    if (gap && gap.cursor < gap.end && (gap.retryAfter ?? 0) <= now) {
      try {
        const end = Math.min(gap.cursor + DAY, gap.end);
        const history = await fetchWindow(config.historical, gap.cursor, end, config.regional);
        if (!history.length) throw new Error('Consolidated records not available for gap');
        await config.insert(history);
        await setDataMetadata('sync:' + name, { ...state, backfill: end < gap.end ? { cursor: end, end: gap.end } : null, backfillError: null });
      } catch (error) {
        await setDataMetadata('sync:' + name, { ...state, backfill: { ...gap, retryAfter: now + DAY }, backfillError: error.message });
      }
    }
    // Revisit the latest consolidated day once daily, even when no historical gap exists.
    const latestState = await getDataMetadata('sync:' + name);
    if (!latestState?.consolidation?.lastAttempt || now - Date.parse(latestState.consolidation.lastAttempt) >= DAY) {
      const lastAttempt = new Date(now).toISOString();
      try {
        const query = new URLSearchParams({ where: 'consommation is not null', order_by: 'date_heure DESC', limit: '1' });
        const response = await fetchJson(ODRE_BASE + '/' + config.historical + '/records?' + query);
        const latestConsolidated = Date.parse(response.results?.[0]?.date_heure);
        if (!Number.isFinite(latestConsolidated)) throw new Error('No consolidated observation available');
        const end = latestConsolidated + 1;
        const records = await fetchWindow(config.historical, end - DAY, end, config.regional);
        const changed = await config.insert(records);
        await setDataMetadata('sync:' + name, { ...latestState, consolidation: { lastAttempt, lastObservation: new Date(latestConsolidated).toISOString(), changed } });
      } catch (error) {
        await setDataMetadata('sync:' + name, { ...latestState, consolidation: { ...latestState?.consolidation, lastAttempt, error: error.message } });
      }
    }
  })).finally(() => { syncInFlight = undefined; });
  return syncInFlight;
}

export async function waitForSync() { if (syncInFlight) await syncInFlight; }
