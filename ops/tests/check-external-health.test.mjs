import assert from 'node:assert/strict';
import test from 'node:test';

const ORIGIN = 'https://francejumeau.trauchessec.fr';
const HEALTH = '/api/health';
const READY = '/api/ready';
const RELEASE = '/release-info.json';
const DATA = '/api/data/status';
const CORE = [HEALTH, READY, RELEASE];
const A = '0123456789abcdef0123456789abcdef01234567';
const B = 'b'.repeat(40);
const PRIVATE = 'NE_PAS_AFFICHER';
const fresh = {
  national: { status: 'fresh' },
  regional: { freshRegions: 12, expectedRegions: 12 },
};

test('import sans requête ni exécution du moniteur', async (t) => {
  const spy = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const probe = await import('../check-external-health.mjs');
  assert.equal(typeof probe.checkWithRetries, 'function');
  assert.equal(spy.mock.callCount(), 0);
});

function healthy(path, commit = A) {
  if (path === HEALTH) return Response.json({ status: 'ok', commit, timestamp: PRIVATE });
  if (path === READY) return Response.json({ status: 'ready', commit });
  if (path === RELEASE) return Response.json({ commit, deployed_at_utc: PRIVATE });
  if (path === DATA) return Response.json(fresh);
  assert.fail('URL imprévue');
}

// Vérifier aussi les appels après le contrôle, qui intercepte les erreurs de fetch.
async function run(reply, attempts = 1, success = true) {
  const { checkWithRetries } = await import('../check-external-health.mjs');
  const expected = [];
  for (let i = 0; i < attempts; i++) {
    if (i) expected.push([5000, 10000, 20000][i - 1]);
    expected.push(...CORE.map((path) => ORIGIN + path));
  }
  if (success) expected.push(ORIGIN + DATA);

  const events = [];
  const signals = new Set();
  const logs = [];
  let attempt = 0;
  async function fetchImpl(url, options) {
    const index = events.push(url) - 1;
    assert.equal(url, expected[index]);
    assert.deepEqual(options, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: options.signal,
    });
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.signal.aborted, false);
    signals.add(options.signal);
    const path = url.slice(ORIGIN.length);
    if (path === HEALTH) attempt++;
    return reply(path, attempt);
  }

  const result = await checkWithRetries({
    fetchImpl,
    sleep: async (ms) => { events.push(ms); },
    log: (...args) => logs.push(args.join(' ')),
  });
  assert.deepEqual(events, expected);
  assert.equal(signals.size, attempts * 3 + Number(success));
  assert.equal(result.ok, success);
  assert.ok(!JSON.stringify({ result, logs }).includes(PRIVATE));
  assert.equal(logs.filter((line) => line.startsWith('::warning::')).length, result.warning ? 1 : 0);
  return result;
}

function replace(target, makeResponse) {
  return (path) => path === target ? makeResponse() : healthy(path);
}

test('deux versions cohérentes, indépendantes du dépôt', async () => {
  for (const sha of [A, B]) {
    const result = await run((path) => healthy(path, sha));
    assert.deepEqual(result, { ok: true, commit: sha, warning: null });
  }
});

function oversized() {
  const chunk = new Uint8Array(32 * 1024).fill(32);
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(chunk);
      controller.enqueue(chunk);
      controller.enqueue(new TextEncoder().encode(JSON.stringify({ commit: A, ...fresh })));
      controller.close();
    },
  }), { headers: { 'Content-Length': '1' } });
}

test('64 Kio exactement restent acceptés', async () => {
  const body = JSON.stringify({ commit: A }).padEnd(65536);
  await run(replace(RELEASE, () => new Response(body)));
});

const failures = [
  ['état de santé', HEALTH, () => Response.json({ status: PRIVATE, commit: A })],
  ['base indisponible', READY, () => Response.json({ status: 'initializing' }, { status: 503 })],
  ['état de préparation', READY, () => Response.json({ status: 'ok', commit: A })],
  ['404', HEALTH, () => new Response(PRIVATE, { status: 404 })],
  ['500', READY, () => new Response(PRIVATE, { status: 500 })],
  ['502', RELEASE, () => new Response(PRIVATE, { status: 502 })],
  ['redirection', READY, () => Response.redirect(`${ORIGIN}/${PRIVATE}`)],
  ['JSON tronqué', HEALTH, () => new Response(`{"${PRIVATE}":`)],
  ['HTML', RELEASE, () => new Response(`<html>${PRIVATE}</html>`)],
  ['corps trop grand', RELEASE, oversized],
  ['délai dépassé', READY, () => { throw new DOMException(PRIVATE, 'TimeoutError'); }],
  ['DNS', HEALTH, () => { throw new TypeError(`ENOTFOUND ${PRIVATE}`); }],
  ['connexion', RELEASE, () => { throw new Error(`ECONNRESET ${PRIVATE}`); }],
  ['désaccord frontal', RELEASE, () => healthy(RELEASE, B)],
  ['désaccord API', READY, () => healthy(READY, B)],
];

for (const [label, path, makeResponse] of failures) {
  test(`quatre échecs sans requête de fraîcheur — ${label}`, async () => {
    const result = await run(replace(path, makeResponse), 4, false);
    assert.ok(result.errors.length);
  });
}

test('JSON non objet ou commit invalide', async () => {
  const invalid = [undefined, null, 123, [A], 'development', A.slice(0, 8), A.toUpperCase(),
    'x'.repeat(40), A + '0', ' ' + A, A + '\n'];
  for (const value of [null, [], 1, true, A, ...invalid.map((commit) => ({ commit }))]) {
    await run(replace(RELEASE, () => Response.json(value)), 4, false);
  }
});

test('déploiement en cours puis trois SHA identiques au deuxième essai', async () => {
  const result = await run((path, attempt) => {
    return healthy(path, attempt === 1 && path !== RELEASE ? A : B);
  }, 2);
  assert.equal(result.commit, B);
});

test('trois échecs distincts puis succès au quatrième essai', async () => {
  const result = await run((path, attempt) => {
    if (path === CORE[attempt - 1]) return new Response(PRIVATE, { status: 503 });
    return healthy(path);
  }, 4);
  assert.equal(result.commit, A);
  assert.equal(result.warning, null);
});

test('les champs supplémentaires et les autres fournisseurs ne déclenchent aucune alerte', async () => {
  const result = await run((path) => {
    if (path === HEALTH) return Response.json({ status: 'ok', commit: A, national: { status: 'stale' } });
    if (path === DATA) return Response.json({ ...fresh, weather: { status: 'unavailable' } });
    return healthy(path);
  });
  assert.equal(result.warning, null);
});

const warnings = [
  ['national', () => Response.json({ ...fresh, national: { status: PRIVATE } })],
  ['régions', () => Response.json({ ...fresh, regional: { freshRegions: 11, expectedRegions: 12 } })],
  ['état absent', () => Response.json({})],
  ['compteurs incorrects', () => Response.json({ ...fresh, regional: { freshRegions: '12', expectedRegions: 12 } })],
  ['zero expected regions', () => Response.json({ ...fresh, regional: { freshRegions: 0, expectedRegions: 0 } })],
  ['fresh count exceeds expected', () => Response.json({ ...fresh, regional: { freshRegions: 13, expectedRegions: 12 } })],
  ['JSON invalide', () => new Response(PRIVATE)],
  ['HTTP 503', () => new Response(PRIVATE, { status: 503, headers: { 'X-Test': PRIVATE } })],
  ['délai dépassé', () => { throw new DOMException(PRIVATE, 'TimeoutError'); }],
  ['corps trop grand', oversized],
];

for (const [label, makeResponse] of warnings) {
  test(`un seul avertissement sans nouvel essai ni panne — ${label}`, async () => {
    const result = await run(replace(DATA, makeResponse));
    assert.equal(result.commit, A);
    assert.ok(result.warning);
  });
}
