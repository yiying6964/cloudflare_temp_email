import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertSchema, assertVersion, databaseVersion, inboxSchema, needsInboxSchema, schemaObjects, validateRuntimeSecrets } from './aisz-deploy.mjs';

test('CLI schema matches the normal admin initialization schema', () => {
  const source = readFileSync(new URL('../worker/src/admin_api/db_api.ts', import.meta.url), 'utf8');
  const adminSchema = source.match(/const DB_INIT_QUERIES = `([\s\S]*?)`/)[1];
  assertSchema(schemaObjects(adminSchema));
  assertSchema(schemaObjects(), schemaObjects(adminSchema));
});
test('missing table, column, index or changed constraint cannot be stamped current', () => {
  const objects = schemaObjects();
  for (const name of ['raw_mails', 'idx_address_expires_at']) {
    assert.throws(() => assertSchema(objects.filter(row => row.name !== name)), /mismatch/);
  }
  assert.throws(() => assertSchema(objects.map(row => row.name === 'address'
    ? { ...row, sql: row.sql.replace('expires_at DATETIME,', '') } : row)), /mismatch/);
  assert.throws(() => assertSchema(objects.map(row => row.name === 'address'
    ? { ...row, sql: row.sql.replace('TEXT UNIQUE', 'TEXT') } : row)), /mismatch/);
  assert.doesNotThrow(() => assertSchema(objects));
});
test('only absent or matching version is accepted; old/new versions require migration', () => {
  assertVersion(null);
  assertVersion(databaseVersion);
  for (const version of ['v0.0.1', 'v999.0.0', '']) assert.throws(() => assertVersion(version));
});
test('installs only missing private objects and rejects conflicting definitions', () => {
  const core = schemaObjects();
  const expected = inboxSchema();
  assert.equal(needsInboxSchema(core), true);
  assert.equal(needsInboxSchema([...core, ...expected.filter(row => row.type === 'table')]), true);
  assert.equal(needsInboxSchema([...core, ...expected]), false);
  assert.throws(() => needsInboxSchema([...core, { ...expected[0], sql: 'incompatible' }]), /schema mismatch/);
  assert.throws(() => needsInboxSchema([...core, { ...expected[0], type: 'view' }]), /schema mismatch/);
});
test('runtime credentials stay outside committed Worker vars and use validated secret strings', () => {
  const config = readFileSync(new URL('../deploy/aisz.wrangler.toml', import.meta.url), 'utf8');
  assert.doesNotMatch(config, /^(JWT_SECRET|PASSWORDS|ADMIN_PASSWORDS)\s*=/m);
  const good = { JWT_SECRET: 'j'.repeat(32), PASSWORDS: JSON.stringify(['p'.repeat(32)]), ADMIN_PASSWORDS: JSON.stringify(['a'.repeat(32)]) };
  assert.deepEqual(validateRuntimeSecrets(good), good);
  for (const bad of [{}, { ...good, JWT_SECRET: '' }, { ...good, PASSWORDS: '[]' },
    { ...good, PASSWORDS: '[1]' }, { ...good, ADMIN_PASSWORDS: ['not-a-string-binding'] },
    { ...good, EXTRA: 'unexpected' }]) assert.throws(() => validateRuntimeSecrets(bad));
});
