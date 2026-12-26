import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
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
test('upgrade is repeatable on a populated previous inbox and keeps original rows, flags, credentials and labels', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const schema = name => readFileSync(new URL('../db/' + name + '.sql', import.meta.url), 'utf8');
  db.exec(schema('schema'));
  const previous = inboxSchema().filter(row => row.name !== 'idx_aisz_mail_overview');
  for (const type of ['table', 'index']) {
    for (const object of previous.filter(item => item.type === type)) db.exec(object.sql);
  }
  db.exec(`
    INSERT INTO address(name,password) VALUES ('inbox@example.org','synthetic-test-only');
    INSERT INTO settings(key,value) VALUES ('forwarding_source:inbox@example.org:source@example.org','{"label":"Demo"}');
    INSERT INTO raw_mails(id,source,address,raw,is_unread) VALUES (8,'s','inbox@example.org','test mail',1);
    INSERT INTO aisz_inbox(mail_id,entry_key,sender,subject,preview,attachment_count,account_status,starred)
      VALUES (8,'test-key','s','demo','snippet',1,'unknown',1);
  `);
  const snapshot = () => ['raw_mails', 'address', 'aisz_inbox', 'settings'].map(name =>
    db.prepare('SELECT * FROM ' + name).all());
  const actual = () => db.prepare('SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL').all();
  const before = snapshot();
  assert.equal(needsInboxSchema(actual()), true);
  for (let n = 0; n < 2; n++) {
    db.exec(schema('aisz-inbox'));
    assert.equal(needsInboxSchema(actual()), false);
    assertSchema(actual());
    assert.deepEqual(snapshot(), before);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  }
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
