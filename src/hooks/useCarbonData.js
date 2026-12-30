import { useQuery } from '@tanstack/react-query';

const API_URL = '/api';

export function useCarbonData() {
  return useQuery({
    queryKey: ['energy', 'carbon'],
    queryFn: async () => {
      const res = await fetch(`${API_URL}/energy/carbon`);
      if (!res.ok) throw new Error('Failed to fetch carbon data');
      const data = await res.json();
      const record = data.results?.[0];
      if (!record) return null;
      const age = (Date.now() - Date.parse(record.date_heure_utc)) / 60000;
      return { ...record, sourceStatus: data.metadata?.status === 'stale' || !Number.isFinite(age) || age < -5 || age > 480 ? 'stale' : 'fresh' };
    },
    refetchInterval: 5 * 60 * 1000,
  });
}
