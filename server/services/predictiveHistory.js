import { getNationalPredictiveWindow, getDataMetadata, setDataMetadata, insertNationalRecords } from '../db/localDb.js';
import { fetchWindow } from './ingestion.js';
import { DAY, STEP, predictiveObservationTime } from './predictiveTwin.js';

const KEY = 'sync:predictive-history';
const HISTORY_DAYS = 84;
const MAX_DAYS_PER_SYNC = 2;
const isDay = value => Number.isSafeInteger(value) && value % DAY === 0;
const valid = n => Number.isFinite(n) && n >= 0;

function coverage(rows, start) {
  return new Set(rows.filter(row => {
    const t = predictiveObservationTime(row);
    return t >= start && t < start + DAY && t % STEP === 0
      && valid(row.consommation) && valid(row.eolien) && valid(row.solaire);
  }).map(predictiveObservationTime)).size;
}

function observedDay(rows, day, cadence) {
  return rows.filter(row => {
    const t = predictiveObservationTime(row);
    return t >= day && t < day + DAY && t % cadence === 0 && valid(row.consommation);
  });
}

export async function runPredictiveHistoryStep({
  clock = Date.now,
  readWindow = getNationalPredictiveWindow,
  fetchDay = (dataset, start, end) => fetchWindow(dataset, start, end, false),
  insert = insertNationalRecords,
  getState = () => getDataMetadata(KEY),
  save = value => setDataMetadata(KEY, value),
} = {}) {
  const now = clock();
  const today = Math.floor(now / DAY) * DAY;
  const cutoff = today - HISTORY_DAYS * DAY;
  const previous = await getState();
  let nextDay = isDay(previous?.nextDay) && previous.nextDay < today ? previous.nextDay : today - DAY;
  let lastDayChecked = isDay(previous?.lastDayChecked) ? previous.lastDayChecked : null;
  let rowsInserted = 0;
  let lastError = null;
  let lastDay = null;
  let nativeSlots = null;
  let daysChecked = 0;

  const state = () => ({
    status: lastError ? 'error' : nextDay >= cutoff ? 'backfilling' : 'scanned',
    nextDay, lastDayChecked, remainingDays: Math.max(0, (nextDay - cutoff) / DAY + 1),
    lastAttempt: new Date(now).toISOString(),
    lastDay: lastDay === null ? previous?.lastDay ?? null : new Date(lastDay).toISOString(),
    nativeSlots: nativeSlots ?? previous?.nativeSlots ?? null,
    checkedDaysThisRun: daysChecked, insertedRowsThisRun: rowsInserted,
    error: lastError,
  });

  // One bounded daily maintenance day plus at most one older day when
  // needed. Completed work is saved after each day so a restart resumes.
  while (daysChecked < MAX_DAYS_PER_SYNC) {
    const daily = lastDayChecked !== today;
    const day = daily ? today - DAY : nextDay;
    if (day < cutoff || day >= today) break;
    try {
      const current = await readWindow(day, day + DAY - 1);
      const collected = [...current];
      if (coverage(collected, day) < 48) {
        const live = observedDay(await fetchDay('eco2mix-national-tr', day, day + DAY), day, STEP / 2);
        if (live.length) {
          rowsInserted += await insert(live);
          collected.push(...live);
        }
        if (coverage(collected, day) < 48) {
          const consolidated = observedDay(await fetchDay('eco2mix-national-cons-def', day, day + DAY), day, STEP);
          if (consolidated.length) {
            rowsInserted += await insert(consolidated);
            collected.push(...consolidated);
          }
        }
      }
      // A partial/empty official day remains partial, never synthesised.
      nativeSlots = coverage(await readWindow(day, day + DAY - 1), day);
      lastDay = day;
      daysChecked++;
      if (daily) lastDayChecked = today;
      if (day === nextDay) nextDay -= DAY;
      await save(state());
    } catch (error) {
      // Preserve the cursor for retry, not an aggressive burst.
      lastError = error.message || 'Source unavailable';
      await save(state());
      return state();
    }
  }
  if (!daysChecked) await save(state());
  return state();
}

let inFlight;
export async function syncPredictiveHistory() {
  if (process.env.INGEST_ENABLED === '0' || process.env.UPSTREAM_ENABLED === '0') return;
  if (!inFlight) inFlight = runPredictiveHistoryStep().finally(() => { inFlight = undefined; });
  return inFlight;
}

export async function waitForPredictiveHistory() { if (inFlight) await inFlight.catch(() => {}); }
