import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { ANALYSIS_WINDOW_MS, observationTime } from '../../src/utils/observationSeries.js';
import { REGION_CODES } from '../../src/utils/energyModel.js';
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const DEFAULT_DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '../data');
const defaultProgress = () => ({ completedQuests: [], highScores: {}, lastActiveQuest: null });
let db;
let initialization;
let loaded = false;

function normalize(record, regional = false) {
  const instant = Date.parse(record?.date_heure);
  const region = regional ? String(record?.code_insee_region ?? '') : '';
  if (!Number.isFinite(instant) || (regional && !region)) throw new Error('Invalid energy record date or region');
  if (!Number.isFinite(record?.consommation)) throw new Error('Invalid energy consumption');
  return { instant, region, json: JSON.stringify(record) };
}

async function readLegacy(file, required) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && !required) return null;
    throw new Error('Cannot read legacy file ' + path.basename(file), { cause: error });
  }
}

function persistRecords(connection, records, regional = false) {
  const table = regional ? 'regional' : 'national';
  // RTE definitive > consolidated > real-time. Never replace a more mature
  // observation with a late real-time copy at the same timestamp.
  const rank = payload => `(CASE WHEN json_extract(${payload}, '$.nature') LIKE '%définitiv%' THEN 3 WHEN json_extract(${payload}, '$.nature') LIKE '%consolid%' THEN 2 WHEN json_extract(${payload}, '$.nature') LIKE '%temps réel%' THEN 1 ELSE 0 END)`;
  const update = `DO UPDATE SET payload=excluded.payload WHERE ${table}.payload != excluded.payload AND ${rank('excluded.payload')} >= ${rank(`${table}.payload`)}`;
  const sql = regional
    ? `INSERT INTO regional(instant,region,payload) VALUES(?,?,?) ON CONFLICT(region,instant) ${update}`
    : `INSERT INTO national(instant,payload) VALUES(?,?) ON CONFLICT(instant) ${update}`;
  const upsert = connection.prepare(sql);
  let changed = 0;
  for (const record of records) {
    const { instant, region, json } = normalize(record, regional);
    changed += Number(regional ? upsert.run(instant, region, json).changes : upsert.run(instant, json).changes);
  }
  return { table, changed };
}

function transaction(connection, callback, begin = 'BEGIN IMMEDIATE') {
  connection.exec(begin);
  try {
    const result = callback();
    connection.exec('COMMIT');
    return result;
  } catch (error) {
    connection.exec('ROLLBACK');
    throw error;
  }
}

// One-time, atomic and idempotent import. Never delete or overwrite legacy files.
async function openDatabase() {
  const dbPath = process.env.ENERGY_DB_PATH || path.join(DEFAULT_DATA_DIR, 'energy.sqlite');
  const explicitLegacy = process.env.ENERGY_LEGACY_DIR;
  const legacyDir = explicitLegacy || DEFAULT_DATA_DIR;
  if (dbPath !== ':memory:') await fs.mkdir(path.dirname(dbPath), { recursive: true });
  const connection = new DatabaseSync(dbPath);
  try {
    connection.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS national(instant INTEGER PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS regional(instant INTEGER NOT NULL, region TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(region,instant));
      CREATE INDEX IF NOT EXISTS regional_latest ON regional(instant DESC);
      CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    const get = connection.prepare('SELECT value FROM metadata WHERE key=?');
    const set = connection.prepare('INSERT INTO metadata(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    if (!get.get('legacy-import-v1')) {
      const disableImport = process.env.ENERGY_SKIP_LEGACY === '1' || (dbPath === ':memory:' && !explicitLegacy);
      const national = disableImport ? [] : await readLegacy(path.join(legacyDir, 'national.json'), Boolean(explicitLegacy));
      const regional = disableImport ? [] : await readLegacy(path.join(legacyDir, 'regional.json'), Boolean(explicitLegacy));
      const progress = disableImport ? null : await readLegacy(path.join(legacyDir, 'progress.json'), false);
      if ((national !== null && !Array.isArray(national)) || (regional !== null && !Array.isArray(regional))) {
        throw new Error('Legacy energy files must contain arrays');
      }
      transaction(connection, () => {
        persistRecords(connection, national || []);
        persistRecords(connection, regional || [], true);
        set.run('progress', JSON.stringify(progress && !Array.isArray(progress) && typeof progress === 'object' ? progress : defaultProgress()));
        set.run('legacy-import-v1', JSON.stringify({ importedAt: new Date().toISOString(), national: national?.length ?? 0, regional: regional?.length ?? 0 }));
      });
    }
    db = connection;
    loaded = true;
  } catch (error) {
    connection.close();
    throw error;
  }
}

export async function initDb() {
  if (!initialization) initialization = openDatabase().catch(error => {
    initialization = undefined;
    throw error;
  });
  return initialization;
}

export function isDbReady() { return loaded; }
export async function closeDb() {
  if (initialization) await initialization;
  db?.close();
  db = undefined;
  loaded = false;
  initialization = undefined;
}

const safeLimit = limit => Number.isInteger(Number(limit)) ? Math.max(1, Math.min(1000, Number(limit))) : 100;

export async function readSnapshot(instant) {
  await initDb();
  return transaction(db, () => {
    const national = db.prepare('SELECT payload FROM national WHERE instant = ?').get(instant);
    const nationalHistory = national ? db.prepare(`
      SELECT payload FROM national
      WHERE instant >= ? AND instant < ?
      ORDER BY instant DESC
    `).all(instant - ANALYSIS_WINDOW_MS, instant)
      .map(row => JSON.parse(row.payload))
      .filter(record => Number.isFinite(observationTime(record))) : [];
    const rows = db.prepare('SELECT region, payload FROM regional WHERE instant = ?').all(instant);
    return {
      national: national ? JSON.parse(national.payload) : null,
      nationalHistory,
      regional: Object.fromEntries(rows.map(row => [row.region, JSON.parse(row.payload)])),
    };
  }, 'BEGIN');
}

// A single bounded read includes the previous-day comparison window.
export async function readReplay(start, end) {
  await initDb();
  return transaction(db, () => db.prepare(`
    SELECT payload FROM national WHERE instant >= ? AND instant <= ? ORDER BY instant ASC
  `).all(start - ANALYSIS_WINDOW_MS, end).map(row => JSON.parse(row.payload)), 'BEGIN');
}
export async function getNationalRecords(limit = 100) {
  await initDb();
  return db.prepare('SELECT payload FROM national ORDER BY instant DESC LIMIT ?').all(safeLimit(limit)).map(r => JSON.parse(r.payload));
}

// The national and all twelve continental RTE regions must share one exact UTC instant.
// Bound the search to the preceding 24 hours of the latest national observation.
export async function getLatestCompleteSnapshotInstant(anchor) {
  await initDb();
  const end = anchor === undefined ? db.prepare('SELECT MAX(instant) AS instant FROM national').get().instant : anchor;
  if (!Number.isFinite(end)) return null;
  const row = db.prepare(`SELECT r.instant FROM regional AS r
    JOIN national AS n ON n.instant = r.instant
    WHERE r.instant BETWEEN ? AND ? AND r.region IN (${REGION_CODES.map(() => '?').join(',')})
    GROUP BY r.instant HAVING COUNT(*) = ? ORDER BY r.instant DESC LIMIT 1
  `).get(end - 86400000, end, ...REGION_CODES, REGION_CODES.length);
  return row ? new Date(row.instant).toISOString() : null;
}
export async function getLatestRegionalRecords() {
  await initDb();
  const rows = db.prepare('SELECT r.region,r.payload FROM regional AS r JOIN (SELECT region, MAX(instant) AS instant FROM regional GROUP BY region) AS latest ON latest.region=r.region AND latest.instant=r.instant ORDER BY r.region').all();
  return Object.fromEntries(rows.map(r => [r.region, JSON.parse(r.payload)]));
}

export async function getRegionalRecords(limit = 100) {
  await initDb();
  return db.prepare('SELECT payload FROM regional ORDER BY instant DESC,region LIMIT ?').all(safeLimit(limit)).map(r => JSON.parse(r.payload));
}

export async function getLatestTimestamp(regional = false) {
  await initDb();
  return db.prepare('SELECT MAX(instant) AS instant FROM ' + (regional ? 'regional' : 'national')).get().instant;
}

export async function insertNationalRecords(records) {
  await initDb();
  return transaction(db, () => persistRecords(db, Array.isArray(records) ? records : [records]).changed);
}

export async function insertRegionalRecords(records) {
  await initDb();
  return transaction(db, () => persistRecords(db, Array.isArray(records) ? records : [records], true).changed);
}

export async function getDataMetadata(key) {
  await initDb();
  const value = db.prepare('SELECT value FROM metadata WHERE key=?').get(key)?.value;
  return value === undefined ? null : JSON.parse(value);
}

export async function setDataMetadata(key, value) {
  await initDb();
  db.prepare('INSERT INTO metadata(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
}

export async function getUserProgress() {
  return (await getDataMetadata('progress')) || defaultProgress();
}

export async function saveUserProgress(progress) {
  const previous = await getUserProgress();
  const updated = {
    completedQuests: Array.isArray(progress?.completedQuests) ? progress.completedQuests : previous.completedQuests,
    highScores: progress?.highScores && !Array.isArray(progress.highScores) && typeof progress.highScores === 'object' ? progress.highScores : previous.highScores,
    lastActiveQuest: typeof progress?.lastActiveQuest !== 'undefined' ? progress.lastActiveQuest : previous.lastActiveQuest,
  };
  await setDataMetadata('progress', updated);
  return updated;
}

export async function resetUserProgress() {
  const progress = defaultProgress();
  await setDataMetadata('progress', progress);
  return progress;
}

export async function getNationalPredictiveWindow(start, end) {
  await initDb();
  return db.prepare('SELECT payload FROM national WHERE instant >= ? AND instant <= ? AND (instant % 1800000) = 0 ORDER BY instant').all(start, end).map(r => JSON.parse(r.payload));
}
