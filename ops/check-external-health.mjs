import { setTimeout as sleepFor } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ORIGIN = 'https://francejumeau.trauchessec.fr';
const CORE = [
  ['/api/health', 'ok'],
  ['/api/ready', 'ready'],
  ['/release-info.json', null],
];
const SHA = /^[0-9a-f]{40}$/;
const MAX_BYTES = 64 * 1024;
const DELAYS = [5_000, 10_000, 20_000];

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function requestJson(fetchImpl, path) {
  const signal = AbortSignal.timeout(10_000);
  try {
    const response = await fetchImpl(ORIGIN + path, {
      method: 'GET',
      // Observer le code HTTP sans suivre la destination.
      redirect: 'manual',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (response.status !== 200 || response.redirected) {
      response.body?.cancel().catch(() => {});
      if (response.redirected || [301, 302, 303, 307, 308].includes(response.status)) {
        return { error: `redirection refusée (HTTP ${response.status})` };
      }
      return { error: `HTTP ${response.status} — HTTP 200 direct attendu` };
    }
    if (!response.body) return { error: 'réponse vide' };

    const bytes = new Uint8Array(MAX_BYTES);
    let size = 0;
    for await (const chunk of response.body) {
      if (chunk.byteLength > MAX_BYTES - size) {
        return { error: 'réponse supérieure à 64 Kio' };
      }
      bytes.set(chunk, size);
      size += chunk.byteLength;
    }
    signal.throwIfAborted();

    try {
      const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size));
      const value = JSON.parse(json);
      return isObject(value) ? { value } : { error: 'objet JSON attendu' };
    } catch {
      return { error: 'JSON invalide' };
    }
  } catch {
    return { error: signal.aborted ? 'délai dépassé' : 'échec réseau, TLS ou lecture' };
  }
}

export async function checkOnce({ fetchImpl }) {
  const responses = await Promise.all(CORE.map(([path]) => requestJson(fetchImpl, path)));
  const errors = [];
  for (const [index, { value, error }] of responses.entries()) {
    const [path, status] = CORE[index];
    if (error) {
      errors.push(`${path} — ${error}`);
    } else if (status !== null && value.status !== status) {
      errors.push(`${path} — état attendu « ${status} »`);
    } else if (typeof value.commit !== 'string' || !SHA.test(value.commit)) {
      errors.push(`${path} — SHA invalide`);
    }
  }
  if (errors.length) return { ok: false, errors };

  const commit = responses[0].value.commit;
  if (!responses.every(({ value }) => value.commit === commit)) {
    return { ok: false, errors: ['SHA différents entre /api/health, /api/ready et /release-info.json'] };
  }
  return { ok: true, commit };
}

async function freshnessWarning(fetchImpl) {
  const { value, error } = await requestJson(fetchImpl, '/api/data/status');
  if (error) return `fraîcheur inconnue (${error})`;

  const status = value.national?.status;
  const { freshRegions, expectedRegions } = value.regional ?? {};
  if (
    typeof status !== 'string' || !status.trim() ||
    !Number.isSafeInteger(freshRegions) || freshRegions < 0 ||
    !Number.isSafeInteger(expectedRegions) || expectedRegions <= 0 || freshRegions > expectedRegions
  ) {
    return 'fraîcheur inconnue (état des sources invalide)';
  }
  if (status !== 'fresh' || freshRegions < expectedRegions) {
    return 'fraîcheur des données nationales ou régionales non confirmée';
  }
  return null;
}

export async function checkWithRetries({ fetchImpl, sleep, log = console.log }) {
  const attempts = DELAYS.length + 1;
  for (let i = 0; i < attempts; i++) {
    log(`[INFO] Tentative ${i + 1}/${attempts}`);
    const result = await checkOnce({ fetchImpl });
    if (result.ok) {
      log(`[OK] API prête et version publique cohérente au commit ${result.commit}`);
      const warning = await freshnessWarning(fetchImpl);
      if (warning) log(`::warning::/api/data/status — ${warning}`);
      return { ...result, warning };
    }

    const last = i === DELAYS.length;
    for (const error of result.errors) log(`[${last ? 'ERROR' : 'WARN'}] ${error}`);
    if (last) {
      log(`[ERROR] Échec du contrôle public après ${attempts} tentatives`);
      return result;
    }
    log(`[INFO] Nouvelle tentative dans ${DELAYS[i] / 1000} s`);
    await sleep(DELAYS[i]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await checkWithRetries({ fetchImpl: fetch, sleep: sleepFor });
    if (!result.ok) process.exitCode = 1;
  } catch {
    console.error('[ERROR] Erreur interne du moniteur');
    process.exitCode = 1;
  }
}
