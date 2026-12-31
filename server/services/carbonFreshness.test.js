import { beforeEach, describe, it, vi } from 'vitest';
import assert from 'node:assert/strict';
import { getCarbonIntensity, resetCarbonCache } from './rteService.js';
import { CARBON_MAX_AGE_MINUTES, boundedCarbonLimit, isCurrentCarbon, normalizeCarbonRow } from '../../src/utils/carbonData.js';

const NOW_20Z = Date.UTC(2026, 11, 30, 20, 0, 0);

const row = (iso, intensity = 42, renewable = 35) => ({
  date_heure_utc: iso,
  intensite_emissions_conso: intensity,
  part_enr_conso: renewable,
});

describe('carbon intensity freshness & caching', () => {
  beforeEach(() => resetCarbonCache());

  it('marks 2022 upstream row stale with empty results and recovers immediately on 16Z row', async () => {
    const staleRes = await getCarbonIntensity(50, {
      now: NOW_20Z,
      request: async () => ({ results: [row('2022-05-10T12:00:00Z', 55, 25)] }),
    });
    assert.equal(staleRes.metadata.status, 'stale');
    assert.equal(staleRes.metadata.isCurrent, false);
    assert.equal(staleRes.metadata.reason, 'observation_too_old');
    assert.equal(staleRes.metadata.observedAt, '2022-05-10T12:00:00.000Z');
    assert.equal(staleRes.metadata.fetchedAt, '2026-12-30T20:00:00.000Z');
    assert.deepEqual(staleRes.results, []);
    assert.equal(staleRes.historical.length, 1);

    const freshRes = await getCarbonIntensity(50, {
      now: NOW_20Z,
      request: async () => ({ results: [row('2026-12-30T16:00:00Z', 40, 48)] }),
    });
    assert.equal(freshRes.metadata.status, 'fresh');
    assert.equal(freshRes.metadata.isCurrent, true);
    assert.equal(freshRes.metadata.reason, null);
    assert.equal(freshRes.metadata.observedAt, '2026-12-30T16:00:00.000Z');
    assert.equal(freshRes.metadata.ageMinutes, 240);
    assert.equal(freshRes.results.length, 1);
    assert.deepEqual(freshRes.historical, []);
  });

  it('shares a single 100-row upstream request across limits 1 and 50 (sequential and concurrent)', async () => {
    let calls = 0;
    const requestedUrls = [];
    const payload = {
      results: [
        row('2026-12-30T16:00:00Z', 30, 50),
        row('2026-12-30T15:30:00Z', 32, 48),
        row('2026-12-30T15:00:00Z', 35, 45),
      ],
    };
    const request = async (url) => {
      calls += 1;
      requestedUrls.push(url);
      return payload;
    };

    const [r1, r50] = await Promise.all([
      getCarbonIntensity(1, { now: NOW_20Z, request }),
      getCarbonIntensity(50, { now: NOW_20Z, request }),
    ]);
    const r50Cached = await getCarbonIntensity(50, { now: NOW_20Z, request });

    assert.equal(calls, 1);
    assert.match(requestedUrls[0], /limit=100/);
    assert.equal(r1.results.length, 1);
    assert.equal(r50.results.length, 3);
    assert.equal(r50Cached.results.length, 3);

    await getCarbonIntensity(1, { now: NOW_20Z, bypassCache: true, request });
    assert.equal(calls, 2);
  });

  it('enforces strict scalar limit clamping [1, 100] with default 50', async () => {
    assert.equal(boundedCarbonLimit(0), 1);
    assert.equal(boundedCarbonLimit(-5), 1);
    assert.equal(boundedCarbonLimit('0'), 1);
    assert.equal(boundedCarbonLimit(101), 100);
    assert.equal(boundedCarbonLimit('500'), 100);
    assert.equal(boundedCarbonLimit('25'), 25);
    for (const invalid of ['10px', '1.5', 1.5, NaN, Infinity, '', ' 10 ', null, undefined, ['1'], {}]) {
      assert.equal(boundedCarbonLimit(invalid), 50);
    }

    const rows105 = Array.from({ length: 105 }, (_, i) =>
      row(new Date(NOW_20Z - (240 + i) * 60_000).toISOString(), 40, 30)
    );
    const request = async () => ({ results: rows105 });
    assert.equal((await getCarbonIntensity(0, { now: NOW_20Z, request })).results.length, 1);
    assert.equal((await getCarbonIntensity(200, { now: NOW_20Z, request })).results.length, 100);
  });

  it('preserves fetchedAt and prior observation when stale on observation age expiry or upstream failure', async () => {
    await getCarbonIntensity(50, {
      now: NOW_20Z,
      request: async () => ({ results: [row('2026-12-30T14:02:00Z', 44, 38)] }),
    });

    const afterAgeExpiry = NOW_20Z + 3 * 60_000;
    let calls = 0;
    const ageExpiredRes = await getCarbonIntensity(50, {
      now: afterAgeExpiry,
      request: async () => {
        calls += 1;
        return { results: [row('2026-12-30T14:02:00Z', 44, 38)] };
      },
    });
    assert.equal(calls, 1);
    assert.equal(ageExpiredRes.metadata.status, 'stale');
    assert.equal(ageExpiredRes.metadata.isCurrent, false);
    assert.equal(ageExpiredRes.metadata.reason, 'observation_too_old');
    assert.equal(ageExpiredRes.metadata.observedAt, '2026-12-30T14:02:00.000Z');
    assert.equal(ageExpiredRes.metadata.fetchedAt, '2026-12-30T20:00:00.000Z');
    assert.equal(ageExpiredRes.metadata.ageMinutes, 361);
    assert.deepEqual(ageExpiredRes.results, []);
    assert.equal(ageExpiredRes.historical.length, 1);

    resetCarbonCache();
    await getCarbonIntensity(50, {
      now: NOW_20Z,
      request: async () => ({ results: [row('2026-12-30T16:00:00Z', 41, 42)] }),
    });

    const afterTtl = NOW_20Z + 5 * 60_000;
    const failedRes = await getCarbonIntensity(50, {
      now: afterTtl,
      request: async () => {
        throw new Error('ODRE 503');
      },
    });
    assert.equal(failedRes.metadata.status, 'stale');
    assert.equal(failedRes.metadata.isCurrent, false);
    assert.equal(failedRes.metadata.reason, 'upstream_error');
    assert.equal(failedRes.metadata.observedAt, '2026-12-30T16:00:00.000Z');
    assert.equal(failedRes.metadata.fetchedAt, '2026-12-30T20:00:00.000Z');
    assert.equal(failedRes.metadata.ageMinutes, 245);
    assert.deepEqual(failedRes.results, []);
    assert.equal(failedRes.historical[0].date_heure_utc, '2026-12-30T16:00:00.000Z');
  });

  it('handles 0 valid, invalid/future, unsorted/duplicate rows and enforces <=6h no-future policy', async () => {
    assert.equal(CARBON_MAX_AGE_MINUTES, 360);
    assert.equal(isCurrentCarbon({ date_heure_utc: '2026-12-30T14:00:00Z' }, NOW_20Z), true);
    assert.equal(isCurrentCarbon({ date_heure_utc: '2026-12-30T13:59:59Z' }, NOW_20Z), false);
    assert.equal(isCurrentCarbon({ date_heure_utc: '2026-12-30T20:00:01Z' }, NOW_20Z), false);
    assert.equal(normalizeCarbonRow(row('2026-12-30T20:00:01Z', 30, 40), NOW_20Z), null);

    const emptyRes = await getCarbonIntensity(50, {
      now: NOW_20Z,
      request: async () => ({
        results: [
          row('2026-12-30T20:30:00Z', 30, 40),
          row('2026-02-30T16:00:00Z', 30, 40),
          row('2026-12-30T16:00:00Z', -1, 105),
        ],
      }),
    });
    assert.equal(emptyRes.metadata.status, 'unavailable');
    assert.equal(emptyRes.metadata.reason, 'no_valid_observation');
    assert.deepEqual(emptyRes.results, []);
    assert.deepEqual(emptyRes.historical, []);
    assert.equal(emptyRes.metadata.observedAt, null);
    assert.equal(emptyRes.metadata.fetchedAt, null);

    const mixedRes = await getCarbonIntensity(50, {
      now: NOW_20Z,
      request: async () => ({
        results: [
          row('2026-12-30T21:00:00Z', 20, 50),
          row('2026-12-30T15:00:00Z', 45, 35),
          row('2026-12-30T13:00:00Z', 60, 20),
          row('2026-12-30T17:00:00+01:00', 38, 46),
          row('2026-12-30T16:00:00Z', 38, 46),
          row('invalid-date', 10, 10),
        ],
      }),
    });
    assert.equal(mixedRes.metadata.status, 'fresh');
    assert.deepEqual(
      mixedRes.results.map(r => r.date_heure_utc),
      ['2026-12-30T16:00:00.000Z', '2026-12-30T15:00:00.000Z']
    );
    assert.deepEqual(
      mixedRes.historical.map(r => r.date_heure_utc),
      ['2026-12-30T13:00:00.000Z']
    );
    assert.equal(mixedRes.total_count, 3);
  });

  it('advances history without caching stale pages and preserves it on regression or outage', async () => {
    let now = NOW_20Z - 4 * 3600000;
    const read = record => getCarbonIntensity(1, {
      now,
      request: async () => {
        if (!record) throw new Error('offline');
        return { results: [record] };
      },
    });
    assert.equal((await read(row('2026-12-30T12:00:00Z'))).metadata.status, 'fresh');
    now = NOW_20Z;
    const newer = await read(row('2026-12-30T13:00:00Z', 0, null));
    assert.equal(newer.metadata.observedAt, '2026-12-30T13:00:00.000Z');
    assert.equal(newer.metadata.fetchedAt, new Date(now).toISOString());
    assert.equal(newer.metadata.status, 'stale');
    assert.deepEqual(newer.results, []);
    assert.equal(newer.historical[0].intensite_emissions_conso, 0);
    assert.equal(newer.historical[0].part_enr_conso, null);

    now += 1000;
    const latest = await read(row('2026-12-30T13:30:00Z', null, 0));
    assert.equal(latest.metadata.observedAt, '2026-12-30T13:30:00.000Z');
    assert.equal(latest.historical[0].part_enr_conso, 0);
    assert.equal(latest.historical[0].intensite_emissions_conso, null);
    now += 1000;
    const regression = await read(row('2026-12-30T12:00:00Z'));
    assert.equal(regression.metadata.reason, 'observation_regression');
    assert.deepEqual(regression.historical, latest.historical);
    const outage = await read();
    assert.equal(outage.metadata.reason, 'upstream_error');
    assert.equal(outage.metadata.fetchedAt, latest.metadata.fetchedAt);
    assert.deepEqual(outage.historical, latest.historical);
    assert.equal((await read(row('2026-12-30T16:00:00Z'))).metadata.status, 'fresh');
  });

  it('timestamps receipt and rejects a row expiring during the request', async () => {
    let time = NOW_20Z - 1000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => time);
    const response = await getCarbonIntensity(1, {
      request: async () => {
        time += 2000;
        return { results: [row('2026-12-30T14:00:00Z')] };
      },
    }).finally(() => clock.mockRestore());
    assert.equal(response.metadata.status, 'stale');
    assert.equal(response.metadata.fetchedAt, '2026-12-30T20:00:01.000Z');
    assert.equal(response.metadata.reason, 'observation_too_old');
    assert.deepEqual(response.results, []);
    assert.equal(response.historical.length, 1);
  });

  it('shares receipt time but evaluates the inclusive six-hour limit per caller', async () => {
    let calls = 0;
    let time = NOW_20Z - 1000;
    const request = async () => {
      calls++;
      await Promise.resolve();
      time = NOW_20Z;
      return { results: [row('2026-12-30T14:00:00Z', 0, 0)] };
    };
    const [atLimit, expired] = await Promise.all([
      getCarbonIntensity(1, { request, clock: () => time }),
      getCarbonIntensity(50, { request, clock: () => time + 1 }),
    ]);
    assert.equal(calls, 1);
    assert.equal(atLimit.metadata.fetchedAt, new Date(NOW_20Z).toISOString());
    assert.equal(expired.metadata.fetchedAt, atLimit.metadata.fetchedAt);
    assert.equal(atLimit.metadata.status, 'fresh');
    assert.equal(atLimit.results[0].intensite_emissions_conso, 0);
    assert.equal(expired.metadata.status, 'stale');
    assert.deepEqual(expired.results, []);
    assert.deepEqual(expired.historical, atLimit.results);
  });

  it('includes canonical source metadata', async () => {
    const res = await getCarbonIntensity(1, {
      now: NOW_20Z,
      request: async () => ({ results: [row('2026-12-30T16:00:00Z', 35, 50)] }),
    });
    assert.equal(res.metadata.source, 'RTE/ODRÉ');
    assert.equal(res.metadata.dataset, 'part-enr-intensite-ges-conso-tr');
    assert.equal(res.metadata.license, 'Licence Ouverte v2.0 (Etalab)');
    assert.equal(
      res.metadata.sourceUrl,
      'https://odre.opendatasoft.com/explore/dataset/part-enr-intensite-ges-conso-tr/'
    );
    assert.equal(res.metadata.scope, 'consumption');
    assert.equal(res.metadata.expectedDelayMinutes, 240);
    assert.equal(res.metadata.maxAgeMinutes, 360);
  });
});
