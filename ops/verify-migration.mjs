// Verify that an offline candidate carries every migration key and its payload.
// Do not modify either database or source snapshots.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';

const [kind, source, target] = process.argv.slice(2);
assert(['json', 'sqlite'].includes(kind) && source && target, 'Usage: verify-migration.mjs json|sqlite source candidate.sqlite');
const candidate = new DatabaseSync(target, { readOnly: true });
const count = name => Number(candidate.prepare('SELECT count(*) AS n FROM ' + name).get().n);
const progress = candidate.prepare("SELECT value FROM metadata WHERE key='progress'").get()?.value;
assert(candidate.prepare("SELECT value FROM metadata WHERE key='legacy-import-v1'").get(), 'Import marker absent');
assert(count('national') > 0 && count('regional') > 0, 'Candidate historical dataset is empty');
if (kind === 'sqlite') {
  const prior = new DatabaseSync(source, { readOnly: true });
  for (const [table, columns] of [['national', 'instant,payload'], ['regional', 'region,instant,payload']]) {
    const rows = prior.prepare('SELECT ' + columns + ' FROM ' + table);
    const lookup = candidate.prepare('SELECT payload FROM ' + table + ' WHERE instant=?' + (table === 'regional' ? ' AND region=?' : ''));
    let n = 0;
    for (const row of rows.iterate()) {
      const current = table === 'regional' ? lookup.get(row.instant, row.region) : lookup.get(row.instant);
      assert(current?.payload === row.payload, table + ' payload mismatch at ' + row.instant);
      n++;
    }
    assert.equal(count(table), n, table + ' row count mismatch');
    console.log(table + ': ' + n + ' rows unchanged');
  }
  assert.equal(progress, prior.prepare("SELECT value FROM metadata WHERE key='progress'").get()?.value, 'Progress mismatch');
  prior.close();
} else {
  // Match the explicit maturity ordering in the transaction, independently
  // comparing actual stored payloads rather than trusting its import metadata.
  const rank = v => {
    const nature = String(v.nature ?? '').toLowerCase();
    return nature.includes('définitiv') ? 3 : nature.includes('consolid') ? 2 : nature.includes('temps réel') ? 1 : 0;
  };
  for (const [table, regional] of [['national', false], ['regional', true]]) {
    const records = JSON.parse(fs.readFileSync(path.join(source, table + '.json'), 'utf8'));
    assert(Array.isArray(records), 'Expected array ' + table);
    const expected = new Map();
    for (const row of records) {
      const instant = Date.parse(row.date_heure);
      const region = regional ? String(row.code_insee_region ?? '') : '';
      assert(Number.isFinite(instant) && Number.isFinite(row.consommation) && (!regional || region), 'Invalid source record');
      const key = region + '|' + instant;
      const previous = expected.get(key);
      if (!previous || rank(row) >= rank(previous)) expected.set(key, row);
    }
    const lookup = candidate.prepare('SELECT payload FROM ' + table + ' WHERE instant=?' + (regional ? ' AND region=?' : ''));
    for (const row of expected.values()) {
      const instant = Date.parse(row.date_heure);
      const actual = regional ? lookup.get(instant, String(row.code_insee_region)) : lookup.get(instant);
      assert(actual?.payload === JSON.stringify(row), table + ' payload mismatch at ' + instant);
    }
    assert.equal(count(table), expected.size, table + ' unique row count mismatch');
    console.log(table + ': ' + expected.size + ' unique rows from ' + records.length + ' source observations');
  }
  if (fs.existsSync(path.join(source, 'progress.json'))) {
    assert.deepEqual(JSON.parse(progress), JSON.parse(fs.readFileSync(path.join(source, 'progress.json'), 'utf8')), 'Progress mismatch');
  }
}
candidate.close();
