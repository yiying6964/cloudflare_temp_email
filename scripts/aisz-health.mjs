import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { databaseVersion, validateRuntimeSecrets } from './aisz-deploy.mjs';

let input;
try { input = JSON.parse(process.env.MAIL_RUNTIME_SECRETS || ''); }
catch { throw new Error('Missing runtime credentials for deployment health check'); }
const secrets = validateRuntimeSecrets(input);
const base = 'https://mail.aisz.mom';
const site = { 'x-custom-auth': JSON.parse(secrets.PASSWORDS)[0] };
const admin = { ...site, 'x-admin-auth': JSON.parse(secrets.ADMIN_PASSWORDS)[0] };
async function request(path, headers = {}, status = 200) {
  const response = await fetch(base + path, { headers, signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, status, `Unexpected HTTP status for ${path}`);
  return status === 200 ? response.json() : undefined;
}
await request('/admin/address?limit=1&offset=0', {}, 401);
await request('/admin/address?limit=1&offset=0', { ...site, 'x-admin-auth': 'invalid-health-check' }, 401);
await request('/api/parsed_mails?limit=1&offset=0', site, 401);
const config = await request('/admin/worker/configs', admin);
assert.equal(config.DISABLE_ADMIN_PASSWORD_CHECK, false);
assert.equal(config.DISABLE_USER_SYSTEM, true);
assert.equal(config.ENABLE_USER_CREATE_EMAIL, false);
assert.equal(config.ENABLE_AUTO_REPLY, false);
assert.equal(config.ENABLE_WEBHOOK, false);
assert.equal(config.ENABLE_ADDRESS_EXPIRY, false);
const version = await request('/admin/db_version', admin);
assert.equal(version.current_db_version, databaseVersion);
assert.equal(version.need_initialization, false);
assert.equal(Boolean(version.need_migration), false);
const accounts = await request('/admin/forwarding_accounts', admin);
const mailboxes = await request('/admin/address?limit=100&offset=0', admin);
const inbox = mailboxes.results.find(row => row.name === 'inbox@in.aisz.mom');
assert.ok(inbox, 'The formal receiving mailbox must exist');
assert.ok(accounts.results.every(row => row.address === inbox.name), 'Unexpected forwarding destination');
// Short-lived address credential, signed in memory. Never log credentials or mail content.
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ address: inbox.name, address_id: inbox.id, exp: Math.floor(Date.now() / 1000) + 60 })}`;
const jwt = `${unsigned}.${createHmac('sha256', secrets.JWT_SECRET).update(unsigned).digest('base64url')}`;
const mails = await request('/api/parsed_mails?limit=1&offset=0', { ...site, Authorization: `Bearer ${jwt}` });
assert.ok(Array.isArray(mails.results), 'Mailbox API did not return a mail list');
console.log(JSON.stringify({ status: 'healthy', schema: databaseVersion,
  receivingMailbox: inbox.name, forwardingAccounts: accounts.results.length, mailCount: inbox.mail_count,
  unauthorizedAccess: 'rejected', mailboxApi: 'ok' }));
