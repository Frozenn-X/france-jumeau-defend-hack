import { useQuery } from '@tanstack/react-query';

const API_URL = '/api';

export function useWeatherData(historyAt = null) {
  const { data: current, isLoading: isLoadingCurrent } = useQuery({
    queryKey: ['weather', 'current'],
    queryFn: async () => {
      const res = await fetch(`${API_URL}/weather/current`);
      if (!res.ok) throw new Error('Failed to fetch current weather data');
      return await res.json();
    },
    refetchInterval: 15 * 60 * 1000,
  });

  const { data: history, isLoading: isLoadingHistory, isError: historyError } = useQuery({
    queryKey: ['weather', 'history', historyAt],
    enabled: Boolean(historyAt),
    queryFn: async ({ signal }) => {
      const res = await fetch(`${API_URL}/weather/history?at=${encodeURIComponent(historyAt)}`, { signal });
      if (!res.ok) throw new Error('Failed to fetch weather history');
      const data = await res.json();
      if (data.status !== 'unavailable' && data.requested?.endAt !== historyAt) throw new Error('Weather history does not match selected instant');
      return data;
    },
    refetchInterval: 15 * 60 * 1000,
  });

  return {
    current: current || null,
    history: historyAt && !historyError ? history || null : null,
    isLoadingHistory,
    isLoading: isLoadingCurrent || isLoadingHistory,
  };
}
