import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { isCurrentCarbon, normalizeCarbonRow } from '../utils/carbonData';
import { useEnergyData } from './useEnergyData';

const API_URL = '/api';

export function normalizeCarbonResponse(data, now = Date.now(), refreshFailed = false) {
  if (!data || typeof data !== 'object') return null;
  const status = data.metadata?.status;
  const record = normalizeCarbonRow(Array.isArray(data.results) ? data.results[0] : null, now);
  if (!refreshFailed && ['fresh', 'available'].includes(status) && record && isCurrentCarbon(record, now)) {
    return { ...record, sourceStatus: 'fresh' };
  }
  const history = normalizeCarbonRow(Array.isArray(data.historical) ? data.historical[0] : data.historical, now) ?? record;
  if (!history) return null;
  return { intensite_emissions_conso: null, part_enr_conso: null, date_heure_utc: null, sourceStatus: 'stale', historical: history };
}

export function useCarbonData() {
  const { selection, national } = useEnergyData();
  const enabled = selection.kind === 'live' && Boolean(national[0]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refreshTime = () => setNow(Date.now());
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshTime();
    };
    const timer = setInterval(refreshTime, 60000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
  const query = useQuery({
    queryKey: ['energy', 'carbon'],
    enabled,
    queryFn: async () => {
      const res = await fetch(`${API_URL}/energy/carbon?limit=1`);
      if (!res.ok) throw new Error('Failed to fetch carbon data');
      return res.json();
    },
    refetchInterval: 5 * 60 * 1000,
  });
  const evaluatedAt = Math.max(now, query.dataUpdatedAt || 0);
  return { ...query, evaluatedAt, data: enabled ? normalizeCarbonResponse(query.data, evaluatedAt, query.isError) : null };
}
