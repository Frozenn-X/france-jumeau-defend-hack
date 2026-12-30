import { useQuery } from '@tanstack/react-query';

const API_URL = '/api';

export function useEcowatt() {
  return useQuery({
    queryKey: ['energy', 'ecowatt'],
    queryFn: async () => {
      const res = await fetch(`${API_URL}/energy/ecowatt`);
      if (!res.ok) throw new Error('Failed to fetch ecowatt data');
      const data = await res.json();
      // Fail closed even against an older API returning archived regional records.
      return {
        results: data.status === 'current' && Array.isArray(data.results)
          ? data.results.filter(record => record.isCurrent === true) : [],
        status: data.status === 'current' ? 'current' : 'unavailable',
        historical: data.historical || null,
      };
    },
    refetchInterval: 30 * 60 * 1000,
  });
}
