import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

const API_URL = '/api';
const regionalCodes = ['11','24','27','28','32','44','52','53','75','76','84','93'];

export function readFallback(key, shape, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return shape(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

function persistFallback(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage is optional. */ }
}

const array = value => Array.isArray(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function useEnergyQuery(name, shape, fallback, interval, extract) {
  const key = `fallback_${name}_data`;
  const cached = readFallback(key, shape, fallback);
  const query = useQuery({
    queryKey: ['energy', name],
    queryFn: async ({ signal }) => {
      const response = await fetch(`${API_URL}/energy/${name}`, { signal });
      if (!response.ok) throw new Error(`Données ${name} indisponibles`);
      const body = await response.json();
      const value = extract(body);
      if (!shape(value)) throw new Error('Données invalides');
      if (Object.keys(value).length) persistFallback(key, value);
      return value;
    },
    refetchInterval: interval,
    retry: 1,
  });
  const result = query.data ?? cached;
  const empty = !Object.keys(result).length;
  return { data: result, error: query.isError, loading: query.isLoading, fromCache: query.isError || query.data === undefined && !empty };
}

export function recordFreshness(record, maxAgeMinutes, now = Date.now()) {
  const date = record?.date_heure;
  const minutes = (now - Date.parse(date)) / 60000;
  return !Number.isFinite(minutes) ? 'unavailable' : minutes < -5 || minutes > maxAgeMinutes ? 'stale' : 'fresh';
}

export function useEnergyData() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const nat = useEnergyQuery('national', array, [], 5 * 60000, body => body?.results);
  const reg = useEnergyQuery('regional', object, {}, 5 * 60000, body => body);
  const forecast = useEnergyQuery('forecasts', array, [], 15 * 60000, body =>
    // Only keep documented official consumption forecasts; never reuse old synthetic cache as a forecast.
    body?.results?.filter(record => record.forecastScope === 'consumption' && record.source === 'RTE/ODRÉ'));
  const regionalFresh = regionalCodes.filter(code => recordFreshness(reg.data[code], 120, now) === 'fresh').length;
  const forecastRows = useMemo(() => forecast.data.filter(record => record.forecastScope === 'consumption' && record.source === 'RTE/ODRÉ' && Date.parse(record.date_heure) >= now), [forecast.data, now]);
  return {
    national: nat.data,
    regional: reg.data,
    forecasts: forecastRows,
    nationalStatus: recordFreshness(nat.data[0], 90, now),
    regionalFresh,
    regionalTotal: regionalCodes.length,
    cacheUsed: nat.fromCache || reg.fromCache,
    isLoading: nat.loading || reg.loading,
    hasError: nat.error || reg.error,
  };
}
