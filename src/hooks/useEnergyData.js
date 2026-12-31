import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { REGION_CODES } from '../utils/energyModel.js';
import { observationSeries } from '../utils/observationSeries.js';

const API_URL = '/api';
export const EnergyContext = createContext({ national: [], regional: {}, selection: { kind: 'live' } });

export function useEnergyData() {
  return useContext(EnergyContext);
}

export function readFallback(key, shape, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return shape(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

export function utcKey(record) {
  const instant = Date.parse(record?.date_heure);
  return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
}

function useCatalog(name, interval) {
  return useQuery({
    queryKey: ['energy', name],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_URL}/energy/${name}`, { signal, cache: 'no-store' });
      if (!response.ok) throw new Error(`Données ${name} indisponibles`);
      const body = await response.json();
      if (!Array.isArray(body?.results)) throw new Error('Données invalides');
      // The national catalog is observed SQLite data: its latest observation can be old
      // without invalidating the history. A stale forecast is an upstream cache fallback.
      if (name === 'forecasts' && body.metadata?.status === 'stale') throw new Error('Source périmée');
      return { rows: body.results.filter(row => utcKey(row) && Number.isFinite(row.consommation)), latestCompleteAt: name === 'national' ? utcKey({ date_heure: body.metadata?.latestCompleteAt }) : null };
    },
    refetchInterval: interval,
    retry: 1,
  });
}

async function fetchSnapshot(at, signal) {
  const response = await fetch(`${API_URL}/energy/snapshot?at=${encodeURIComponent(at)}`, { signal, cache: 'no-store' });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Snapshot indisponible');
  const body = await response.json();
  if (body.at !== at || body.observedAt !== at || utcKey(body.data?.national) !== at ||
      !body.missing || !body.data.regional ||
      Object.entries(body.data.regional).some(([code, row]) => !REGION_CODES.includes(code) || utcKey(row) !== at)) {
    throw new Error('Snapshot incohérent');
  }
  return body;
}

export function recordFreshness(record, maxAgeMinutes, now = Date.now()) {
  const date = record?.date_heure;
  const minutes = (now - Date.parse(date)) / 60000;
  return !Number.isFinite(minutes) ? 'unavailable' : minutes < -5 || minutes > maxAgeMinutes ? 'stale' : 'fresh';
}

export function useEnergySelection() {
  const [selection, setSelection] = useState({ kind: 'live' });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const nat = useCatalog('national', 5 * 60000);
  const forecast = useCatalog('forecasts', 15 * 60000);
  const history = useMemo(() => nat.isError ? [] : nat.data?.rows ?? [], [nat.isError, nat.data]);
  const forecasts = useMemo(() => {
    if (forecast.isError) return [];
    return (forecast.data?.rows ?? []).filter(record =>
      record.forecastScope === 'consumption' && record.source === 'RTE/ODRÉ' && Date.parse(record.date_heure) > now);
  }, [forecast.data, forecast.isError, now]);
  const at = selection.kind === 'live' ? utcKey(history[0]) : selection.at;
  const candidate = nat.isError ? null : nat.data?.latestCompleteAt;
  const liveAt = utcKey(history[0]);
  const latestCompleteAt = candidate && liveAt && candidate <= liveAt && Date.parse(liveAt) - Date.parse(candidate) <= 86400000 ? candidate : null;
  const isForecast = selection.kind === 'forecast';
  const snapshot = useQuery({
    queryKey: ['energy', 'snapshot', at],
    queryFn: ({ signal }) => fetchSnapshot(at, signal),
    enabled: Boolean(at) && !isForecast,
    gcTime: 0,
    retry: false,
    refetchInterval: 5 * 60000,
  });
  const exact = isForecast || snapshot.isError || !at ? null : snapshot.data;
  // The regional catalogue can complete the currently cached national instant before
  // the snapshot poll catches up. Request that same instant once, never a nearest time.
  const completeRefreshAttempt = useRef(null);
  const partialLiveComplete = selection.kind === 'live' && latestCompleteAt === at &&
    Boolean(exact?.missing && Object.keys(exact.missing).length);
  const { isFetching: snapshotFetching, refetch: refetchSnapshot } = snapshot;
  useEffect(() => {
    if (!partialLiveComplete || snapshotFetching || completeRefreshAttempt.current === at) return;
    completeRefreshAttempt.current = at;
    void refetchSnapshot();
  }, [partialLiveComplete, snapshotFetching, at, refetchSnapshot]);
  const base = exact?.data.national;
  const nationalHistory = exact?.data.nationalHistory;
  const observations = useMemo(() => observationSeries(
    base, Array.isArray(nationalHistory) ? nationalHistory : [], at
  ), [base, nationalHistory, at]);
  const regional = exact?.data.regional ?? {};
  const prediction = isForecast && forecasts.find(row => utcKey(row) === at);
  return {
    selection, setSelection, at, history, forecasts, regional, latestCompleteAt, snapshotFetching,
    national: base ? [base] : [], observations,
    prediction: prediction ? {
      date_heure: prediction.date_heure, consommation: prediction.consommation,
      forecastHorizon: prediction.forecastHorizon, source: prediction.source, isForecast: true,
    } : null,
    missing: exact?.missing,
    nationalStatus: recordFreshness(base, 90, now),
    regionalTotal: REGION_CODES.length,
    isLoading: isForecast ? forecast.isLoading : snapshot.isLoading || (selection.kind === 'live' && nat.isLoading),
    hasError: isForecast ? forecast.isError : snapshot.isError || (selection.kind === 'live' && nat.isError),
  };
}
