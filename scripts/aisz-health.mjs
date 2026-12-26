import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { databaseVersion, validateRuntimeSecrets } from './aisz-deploy.mjs';

export async function checkDeployment(input, dispatch, wait = delay) {
  const secrets = validateRuntimeSecrets(input);
  const site = { 'x-custom-auth': JSON.parse(secrets.PASSWORDS)[0] };
  const admin = { ...site, 'x-admin-auth': JSON.parse(secrets.ADMIN_PASSWORDS)[0] };
  async function request(path, headers = {}, status = 200, body) {
    const response = await dispatch(path, {
      headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    assert.equal(response.status, status, `Unexpected HTTP status for ${path}`);
    if (status === 200 && path === '/admin/inbox/query') {
      assert.match(response.headers.get('cache-control') || '', /no-store/);
    }
    return status === 200 ? response.json() : undefined;
  }
  await request('/admin/address?limit=1&offset=0', {}, 401);
  await request('/admin/address?limit=1&offset=0', { ...site, 'x-admin-auth': 'invalid-health-check' }, 401);
  await request('/api/parsed_mails?limit=1&offset=0', site, 401);
  const summaryQuery = { limit: 1, sync: false };
  await request('/admin/inbox/query', site, 401, summaryQuery);
  await request('/admin/inbox/sync', site, 401, { before: 1 });
  // During rollout separate requests may still hit the previous Worker.
  // Retry only absent release fields, not HTTP failures or disabled settings.
  async function rolloutRead(read, field) {
    let result = await read();
    for (let attempt = 0; result[field] === undefined && attempt < 10; attempt++) {
      await wait(3000);
      result = await read();
    }
    return result;
  }
  const summary = await rolloutRead(() => request('/admin/inbox/query', admin, 200, summaryQuery), 'storage');
  assert.ok(Array.isArray(summary.results) && summary.results.length <= 1
    && summary.results.every(row => !('raw' in row) && !('raw_blob' in row) && !('metadata' in row)),
    'Expected lightweight inbox entries only');
  assert.ok(Number.isInteger(summary.pending) && summary.pending >= 0 && summary.count === summary.counts?.all,
    'Incorrect inbox counters');
  assert.ok(Number.isSafeInteger(summary.storage?.bytes) && summary.storage.bytes > 0,
    'Missing D1 storage metadata');
  const config = await rolloutRead(() => request('/admin/worker/configs', admin), 'ENABLE_INBOX_ON_RECEIVE');
  assert.equal(config.DISABLE_ADMIN_PASSWORD_CHECK, false);
  assert.equal(config.ENABLE_PRIVATE_INBOX, true);
  assert.equal(config.ENABLE_INBOX_ON_RECEIVE, true);
  assert.equal(config.ENABLE_MAIL_READ_STATUS, true);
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
  return { status: 'healthy', schema: databaseVersion,
    receivingMailbox: inbox.name, forwardingAccounts: accounts.results.length, mailCount: inbox.mail_count,
    unauthorizedAccess: 'rejected', mailboxApi: 'ok', privateInbox: 'ok', pendingSummaries: summary.pending };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let input;
  try { input = JSON.parse(process.env.MAIL_RUNTIME_SECRETS || ''); }
  catch { throw new Error('Missing runtime credentials for deployment health check'); }
  const status = await checkDeployment(input, (path, options) => fetch('https://mail.aisz.mom' + path, options));
  console.log(JSON.stringify(status));
}
