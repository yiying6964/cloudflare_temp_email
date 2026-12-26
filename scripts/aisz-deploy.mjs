import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schemaSql = readFileSync(resolve(root, 'db/schema.sql'), 'utf8');
const inboxSql = readFileSync(resolve(root, 'db/aisz-inbox.sql'), 'utf8');
export function inboxSchema() {
  // The optional covering index references the core raw_mails table.
  const core = new Set(schemaObjects().map(object => object.name));
  return schemaObjects(schemaSql + '\n' + inboxSql).filter(object => !core.has(object.name));
}
export const databaseVersion = readFileSync(resolve(root, 'worker/src/constants.ts'), 'utf8')
  .match(/DB_VERSION:\s*"(v[\d.]+)"/)[1];
export const schemaQuery = "SELECT type,name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND sql IS NOT NULL ORDER BY type,name";

export function schemaObjects(sql = schemaSql) {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(sql);
    return db.prepare(schemaQuery).all();
  } finally {
    db.close();
  }
}

const normalizeSql = sql => sql.replace(/\bIF NOT EXISTS\s+/gi, '').replace(/\s+/g, ' ').trim();
export function assertSchema(actual, expected = schemaObjects()) {
  const byName = new Map(actual.map(row => [`${row.type}:${row.name}`, row]));
  for (const object of expected) {
    const found = byName.get(`${object.type}:${object.name}`);
    if (!found || normalizeSql(found.sql) !== normalizeSql(object.sql)) {
      throw new Error(`Database schema mismatch: ${object.name}; review migrations before setting a version`);
    }
  }
}

export function assertVersion(version) {
  if (version != null && version !== databaseVersion) {
    throw new Error('Database version differs from this release; explicit migration review is required');
  }
}

// An interrupted additive install may leave only some indexes. Recreate missing
// objects, but never silently reuse a conflicting table or index definition.
export function needsInboxSchema(actual) {
  const expected = inboxSchema();
  const names = new Set(actual.map(row => row.name));
  const existing = expected.filter(row => names.has(row.name));
  assertSchema(actual, existing);
  return existing.length !== expected.length;
}

export function validateRuntimeSecrets(input) {
  const keys = ['JWT_SECRET', 'PASSWORDS', 'ADMIN_PASSWORDS'];
  if (!input || Object.keys(input).length !== keys.length
    || keys.some(key => typeof input[key] !== 'string' || !input[key])) {
    throw new Error('Missing or invalid mail runtime secret keys');
  }
  if (input.JWT_SECRET.length < 32) throw new Error('JWT secret must have at least 32 characters');
  for (const key of ['PASSWORDS', 'ADMIN_PASSWORDS']) {
    let passwords;
    try { passwords = JSON.parse(input[key]); } catch { throw new Error(`Invalid ${key} JSON`); }
    if (!Array.isArray(passwords) || !passwords.length
      || passwords.some(value => typeof value !== 'string' || value.length < 16)) {
      throw new Error(`Invalid ${key} password list`);
    }
  }
  return input;
}

function wrangler(args) {
  const result = spawnSync(process.execPath, [resolve(root, 'worker/node_modules/wrangler/bin/wrangler.js'), ...args], {
    cwd: resolve(root, 'worker'), encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  // Do not echo command output: Wrangler may include runtime configuration.
  if (result.status !== 0) throw new Error(`Wrangler database check failed (exit ${result.status})`);
  return result.stdout;
}
function query(sql) {
  const output = JSON.parse(wrangler(['d1', 'execute', 'aisz-mail', '--remote', '--json', '--command', sql]));
  if (!Array.isArray(output) || output.some(result => result.success !== true)) {
    throw new Error('Database query did not succeed');
  }
  return output[0].results;
}

export function ensureDatabase() {
  let actual = query(schemaQuery);
  if (!actual.some(object => object.type === 'table')) {
    wrangler(['d1', 'execute', 'aisz-mail', '--remote', '--file', '../db/schema.sql']);
    actual = query(schemaQuery);
  }
  assertSchema(actual);
  const version = query("SELECT value FROM settings WHERE key = 'db_version'")[0]?.value ?? null;
  assertVersion(version);
  // The private console is additive; never stamp or migrate an incompatible core schema.
  if (needsInboxSchema(actual)) {
    wrangler(['d1', 'execute', 'aisz-mail', '--remote', '--file', '../db/aisz-inbox.sql']);
    assertSchema(query(schemaQuery), inboxSchema());
  }
  // Never mask an incomplete migration or overwrite another deployment's version.
  query(`INSERT INTO settings (key,value) VALUES ('db_version','${databaseVersion}') ON CONFLICT(key) DO NOTHING`);
  if (query("SELECT value FROM settings WHERE key = 'db_version'")[0]?.value !== databaseVersion) {
    throw new Error('Database version stamp was not persisted');
  }
  console.log(`Database schema and version verified: ${databaseVersion}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] === 'database') {
    ensureDatabase();
  } else if (process.argv[2] === 'secrets') {
    let input;
    try { input = JSON.parse(process.env.MAIL_RUNTIME_SECRETS || ''); }
    catch { throw new Error('MAIL_RUNTIME_SECRETS is missing or invalid JSON'); }
    const destination = process.argv[3];
    if (!destination) throw new Error('Missing runtime secrets file path');
    writeFileSync(destination, JSON.stringify(validateRuntimeSecrets(input)), { mode: 0o600 });
    console.log('Prepared encrypted-binding input without logging values');
  } else {
    throw new Error('Expected database or secrets command');
  }
}
