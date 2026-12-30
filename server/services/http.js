const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function fetchJson(url, { retries = 2, timeoutMs = 8000, wait = sleep } = {}) {
  if (process.env.UPSTREAM_ENABLED === '0') throw new Error('External data sources disabled');
  let error;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'application/json' } });
      if (!response.ok) {
        const failure = new Error('Upstream HTTP ' + response.status);
        failure.retryable = response.status === 429 || response.status >= 500;
        const retryAfter = Number(response.headers?.get('retry-after'));
        failure.delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(30000, retryAfter * 1000) : undefined;
        throw failure;
      }
      return await response.json();
    } catch (failure) {
      error = failure;
      if (failure.retryable === false || attempt === retries) break;
      await wait(failure.delay ?? 250 * 2 ** attempt);
    }
  }
  throw error;
}
