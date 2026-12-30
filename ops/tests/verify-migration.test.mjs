import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { initDb, closeDb } from '../../server/db/localDb.js';

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'fj-verify-migration-'));
try {
  const national = [
    { date_heure: '2026-01-01T00:00:00Z', consommation: 1, nature: 'Données temps réel' },
    { date_heure: '2026-01-01T00:00:00Z', consommation: 2, nature: 'Données consolidées' },
    { date_heure: '2026-01-01T00:00:00Z', consommation: 3, nature: 'Données temps réel' },
  ];
  const regional = [{ ...national[1], code_insee_region: '11' }];
  const progress = { completedQuests: ['test'], highScores: {}, lastActiveQuest: null };
  for (const [file, value] of Object.entries({ national, regional, progress })) {
    await fs.writeFile(path.join(tmp, file + '.json'), JSON.stringify(value));
  }
  const database = path.join(tmp, 'candidate.sqlite');
  process.env.ENERGY_DB_PATH = database;
  process.env.ENERGY_LEGACY_DIR = tmp;
  process.env.ENERGY_SKIP_LEGACY = '0';
  await initDb();
  await closeDb();
  const verify = (kind, source) => spawnSync(process.execPath, ['ops/verify-migration.mjs', kind, source, database], { encoding: 'utf8' });
  assert.equal(verify('json', tmp).status, 0, 'JSON preservation verification failed');
  const backup = path.join(tmp, 'backup.sqlite');
  await fs.copyFile(database, backup);
  assert.equal(verify('sqlite', backup).status, 0, 'SQLite preservation verification failed');
  const candidate = new DatabaseSync(database);
  candidate.exec("UPDATE national SET payload='{}'");
  candidate.close();
  assert.notEqual(verify('json', tmp).status, 0, 'JSON corruption not detected');
  assert.notEqual(verify('sqlite', backup).status, 0, 'SQLite corruption not detected');
  console.log('Exact migration payload validation and corruption detection passed');
} finally {
  await fs.rm(tmp, { recursive: true, force: true });
}
