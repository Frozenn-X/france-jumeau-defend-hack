// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REGION_CODES } from '../../src/utils/energyModel.js';
import { getNationalRealTime } from '../services/rteService.js';
import { initDb, closeDb, getNationalRecords, getNationalPredictiveWindow, getLatestRegionalRecords, getUserProgress, insertNationalRecords, insertRegionalRecords, getLatestCompleteSnapshotInstant } from './localDb.js';

let directory;
afterEach(async () => {
  try { await closeDb(); } catch { /* expected on failed migration */ }
  vi.unstubAllEnvs();
  if (directory) await fs.rm(directory, { recursive: true, force: true });
});

describe('SQLite migration', () => {
  it('imports old history and progress, upserts a correction idempotently and keeps files', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'energy-db-'));
    const record = { date_heure: '2022-01-01T00:00:00Z', consommation: 35000 };
    const regional = { ...record, code_insee_region: '11' };
    const progress = { completedQuests: ['a'], highScores: {}, lastActiveQuest: 'a' };
    await fs.writeFile(path.join(directory, 'national.json'), JSON.stringify([record]));
    await fs.writeFile(path.join(directory, 'regional.json'), JSON.stringify([regional]));
    await fs.writeFile(path.join(directory, 'progress.json'), JSON.stringify(progress));
    vi.stubEnv('ENERGY_DB_PATH', path.join(directory, 'energy.sqlite'));
    vi.stubEnv('ENERGY_LEGACY_DIR', directory);
    await initDb();
    expect(await getNationalRecords()).toEqual([record]);
    expect(await getLatestRegionalRecords()).toEqual({ '11': regional });
    expect(await getUserProgress()).toEqual(progress);
    const correction = { ...record, date_heure: '2022-01-01T01:00:00+01:00', consommation: 36000 };
    expect(await insertNationalRecords([correction])).toBe(1);
    expect(await insertNationalRecords([correction])).toBe(0);
    await closeDb();
    await initDb();
    expect(await getNationalRecords()).toEqual([correction]);
    expect(JSON.parse(await fs.readFile(path.join(directory, 'national.json'), 'utf8'))).toEqual([record]);
  });

  it('preserves consolidated data against a late live record at the same timestamp', async () => {
    vi.stubEnv('ENERGY_DB_PATH', ':memory:');
    const record = { date_heure: '2026-09-01T00:00:00Z', consommation: 35000, nature: 'Données temps réel' };
    await insertNationalRecords([record]);
    const consolidated = { ...record, consommation: 35100, nature: 'Données consolidées' };
    expect(await insertNationalRecords([consolidated])).toBe(1);
    expect(await insertNationalRecords([{ ...record, consommation: 34000 }])).toBe(0);
    expect(await getNationalRecords()).toEqual([consolidated]);
  });

  it('reads only exact half-hour native observations inside bounded UTC window for prediction', async () => {
    vi.stubEnv('ENERGY_DB_PATH', ':memory:');
    const start = Date.parse('2026-12-31T00:00:00Z');
    const half = 30 * 60000;
    const rows = [-1, 0, .5, 1, 2].map(n => ({ date_heure: new Date(start + n * half).toISOString(), consommation: 100 + n }));
    await insertNationalRecords(rows);
    expect(await getNationalPredictiveWindow(start, start + half)).toEqual([rows[1], rows[3]]);
  });
  it('does not silently migrate a malformed file', async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'energy-db-'));
    await fs.writeFile(path.join(directory, 'national.json'), '{invalid');
    await fs.writeFile(path.join(directory, 'regional.json'), '[]');
    vi.stubEnv('ENERGY_DB_PATH', path.join(directory, 'energy.sqlite'));
    vi.stubEnv('ENERGY_LEGACY_DIR', directory);
    await expect(initDb()).rejects.toThrow('Cannot read legacy file national.json');
  });
});

describe('latest exact complete observation', () => {
  it('requires all 12 RTE regions and a national record at the same instant, within the 24h window', async () => {
    vi.stubEnv('ENERGY_DB_PATH', ':memory:');
    const latest = Date.parse('2026-12-31T17:30:00Z');
    const hour = 3600000;
    const row = value => ({ date_heure: new Date(latest - value * hour).toISOString(), consommation: 35000 });
    const regions = (value, codes = REGION_CODES) => codes.map(code => ({ ...row(value), code_insee_region: code }));
    expect(await getLatestCompleteSnapshotInstant()).toBeNull();
    await insertNationalRecords([row(0), row(.25), row(.5), row(25)]);
    await insertRegionalRecords([...regions(25), ...regions(.125), ...regions(.25, [...REGION_CODES.slice(1), '94']), ...regions(0, ['11'])]);
    expect(await getLatestCompleteSnapshotInstant()).toBeNull();
    await insertRegionalRecords(regions(.5));
    expect(await getLatestCompleteSnapshotInstant()).toBe(row(.5).date_heure);
    expect(await getNationalRealTime(1)).toMatchObject({ results: [row(0)], metadata: { latestCompleteAt: row(.5).date_heure } });
    await insertRegionalRecords(regions(.25, ['11']));
    expect(await getLatestCompleteSnapshotInstant()).toBe(row(.25).date_heure);
    await insertRegionalRecords(regions(0));
    expect(await getLatestCompleteSnapshotInstant()).toBe(row(0).date_heure);
  });
});