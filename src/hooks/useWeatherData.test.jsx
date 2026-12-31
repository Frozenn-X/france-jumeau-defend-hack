import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useWeatherData } from './useWeatherData.js';

let client;
afterEach(() => {
  cleanup();
  client?.clear();
  vi.unstubAllGlobals();
});

describe('weather history queries by selected instant', () => {
  it('does not request unselected history and keeps historical query keys separate', async () => {
    const fetch = vi.fn(async url => {
      const { pathname, searchParams } = new URL(url, 'http://localhost');
      const body = pathname.endsWith('/current') ? { current: {} } : {
        status: 'available', requested: { endAt: searchParams.get('at') }, hourly: { time: [] },
      };
      return { ok: true, json: async () => body };
    });
    vi.stubGlobal('fetch', fetch);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const first = '2026-12-30T12:00:00.000Z';
    const second = '2026-12-30T13:00:00.000Z';
    const { result, rerender } = renderHook(({ at }) => useWeatherData(at), { wrapper, initialProps: { at: null } });
    await waitFor(() => expect(result.current.current).not.toBeNull());
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/weather/current']);
    rerender({ at: first });
    await waitFor(() => expect(result.current.history?.requested.endAt).toBe(first));
    rerender({ at: second });
    await waitFor(() => expect(result.current.history?.requested.endAt).toBe(second));
    const requests = fetch.mock.calls.map(([url]) => new URL(url, 'http://localhost'))
      .filter(url => url.pathname.endsWith('/history'));
    expect(requests.map(url => url.searchParams.get('at'))).toEqual([first, second]);
    expect(client.getQueryData(['weather', 'history', first]).requested.endAt).toBe(first);
    expect(client.getQueryData(['weather', 'history', second]).requested.endAt).toBe(second);
  });
});
