import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { createHmac, randomUUID } from 'node:crypto';
import { localMailWorker, seedMail, testAuth, inboxAddress, sqlTime } from './fixtures/private-inbox.mjs';
import { assertSchema, databaseVersion, inboxSchema, schemaObjects } from './aisz-deploy.mjs';
import { checkDeployment } from './aisz-health.mjs';

async function setup(t, overrides, options) {
  const instance = await localMailWorker(overrides, options);
  t.after(instance.close);
  return instance;
}
const qq = '120000@qq.com';
const gmail = 'test@gmail.com';
const qqMail = (subject = 'Message', text = 'Preview', address = inboxAddress) => ({
  source: `120000+auto_=${address.replace('@', '=')}@qq.com`, address,
  raw: `From: Team <team@example.org>\r\nTo: ${qq}\r\nX-QQ-AUTO-FWD: ${address}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}`,
});
const query = async (worker, body = { sync: true }) => {
  const res = await worker.request('/admin/inbox/query', body);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /no-store/);
  return res.json();
};
const refs = rows => rows.map(({ id, entry_key }) => ({ id, entry_key }));
const action = async (worker, name, rows) => {
  const res = await worker.request('/admin/inbox/actions', { action: name, items: refs(rows) });
  assert.equal(res.status, 200);
  return res.json();
};

test('additive private schema does not replace the core schema', () => {
  assert.equal(schemaObjects().some(row => row.name === 'aisz_inbox'), false);
  assert.match(inboxSchema().find(row => row.name === 'aisz_inbox').sql, /ON DELETE CASCADE/);
  assert.throws(() => assertSchema([], inboxSchema()), /mismatch/);
});

test('real Worker protects every private route with site and admin authorization', async t => {
  const worker = await setup(t);
  for (const [path, payload] of [['/admin/inbox/query', { sync: true }], ['/admin/inbox/actions', {}],
    ['/admin/inbox/sync', { before: 3 }], ['/admin/inbox/1', undefined]]) {
    for (const headers of [{}, { 'x-custom-auth': testAuth['x-custom-auth'] },
      { ...testAuth, 'x-admin-auth': 'incorrect' }]) {
      const res = await worker.request(path, payload, headers);
      assert.equal(res.status, 401);
    }
  }
  assert.equal((await (await worker.request('/open_api/settings')).json()).enablePrivateInbox, true);
  assert.equal((await query(worker)).count, 0);
});

test('post-deployment smoke check exercises the real routes locally without indexing mail or logging secrets', async t => {
  const secrets = { JWT_SECRET: randomUUID(), PASSWORDS: JSON.stringify([randomUUID()]),
    ADMIN_PASSWORDS: JSON.stringify([randomUUID()]) };
  const address = 'inbox@in.aisz.mom';
  const { db, mf } = await setup(t, { ...secrets, DOMAINS: ['in.aisz.mom'], ENABLE_INBOX_ON_RECEIVE: true });
  await db.batch([
    db.prepare('UPDATE address SET name = ?').bind(address),
    db.prepare("INSERT INTO settings (key,value) VALUES ('db_version',?)").bind(databaseVersion),
    seedMail(db, qqMail('Synthetic local sample', 'Not included in logs', address)),
  ]);
  let waits = 0;
  let previousConfig = true;
  const status = await checkDeployment(secrets, async (path, options) => {
    const res = await mf.dispatchFetch('http://localhost' + path, options);
    if (path !== '/admin/worker/configs' || !previousConfig) return res;
    previousConfig = false;
    const config = await res.json();
    delete config.ENABLE_INBOX_ON_RECEIVE;
    return Response.json(config);
  }, async () => { waits++; });
  assert.equal(waits, 1);
  assert.equal(status.status, 'healthy');
  assert.equal(status.mailCount, 1);
  assert.equal(status.pendingSummaries, 1);
  assert.doesNotMatch(JSON.stringify(status), /Synthetic local sample|Not included in logs/);
  for (const secret of Object.values(secrets)) assert.equal(JSON.stringify(status).includes(secret), false);
  assert.equal(await db.prepare('SELECT count(*) as n FROM aisz_inbox').first('n'), 0);
});

test('explicit opt-in and admin authentication required even if public admin mode exists', async t => {
  for (const disabled of [{ ENABLE_PRIVATE_INBOX: false }, { DISABLE_ADMIN_PASSWORD_CHECK: true }]) {
    const worker = await setup(t, disabled);
    assert.equal((await worker.request('/admin/inbox/query', {})).status, 404);
    assert.equal((await worker.request('/admin/inbox/sync', { before: 2 })).status, 404);
    assert.equal((await (await worker.request('/open_api/settings')).json()).enablePrivateInbox, false);
  }
});

test('local Email Routing event reaches D1, the existing mailbox API and the private preview without extra deliveries', async t => {
  const secret = randomUUID();
  const worker = await setup(t, { JWT_SECRET: secret, ENABLE_MAIL_GZIP: true }, { emailEvents: true });
  const { db, mf } = worker;
  await db.prepare("INSERT INTO settings(key, value) VALUES ('email_rule_settings', ?)")
    .bind(JSON.stringify({ blockReceiveUnknowAddressEmail: true })).run();
  const deliver = (to, from, raw) => {
    const params = new URLSearchParams({ from, to, format: 'json' });
    return mf.dispatchFetch('http://localhost/cdn-cgi/local/email?' + params, {
      method: 'POST', headers: { 'Content-Type': 'message/rfc822' },
      body: `Message-ID: <${randomUUID()}@example.org>\r\n${raw}`,
    });
  };
  const before = await query(worker, { sync: false });
  assert.deepEqual(before.addresses, [inboxAddress]);
  const fixture = qqMail('Forwarded note', 'Inbox smoke test');
  const response = await deliver(inboxAddress, fixture.source, fixture.raw);
  assert.equal(response.status, 200);
  const outcome = await response.json();
  assert.equal(outcome.outcome, 'ok');
  assert.deepEqual(outcome.forwards, []);
  assert.deepEqual(outcome.replies, []);
  const original = await db.prepare('SELECT raw, length(raw_blob) AS size, is_unread FROM raw_mails').first();
  assert.equal(original.raw, null);
  assert.ok(original.size > 0);
  assert.equal(original.is_unread, 1);
  const pending = await query(worker, { sync: false });
  assert.equal(pending.count, 0);
  assert.equal(pending.pending, 1);
  const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const unsigned = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({
    address: inboxAddress, address_id: 1, exp: Math.floor(Date.now() / 1000) + 60,
  });
  const jwt = unsigned + '.' + createHmac('sha256', secret).update(unsigned).digest('base64url');
  const headers = { 'x-custom-auth': testAuth['x-custom-auth'], Authorization: 'Bearer ' + jwt };
  assert.equal((await worker.request('/admin/inbox/query', {}, headers)).status, 401);
  const list = await worker.request('/api/parsed_mails?limit=20&offset=0', undefined, headers);
  assert.equal(list.status, 200);
  assert.match(list.headers.get('cache-control'), /no-store/);
  const [existing] = (await list.json()).results;
  assert.equal(existing.forwarding_account, qq);
  assert.equal(existing.subject, 'Forwarded note');
  const indexed = await query(worker);
  assert.equal(indexed.results[0].id, existing.id);
  assert.equal(indexed.results[0].forwarding_account, existing.forwarding_account);
  assert.equal(indexed.results[0].preview, 'Inbox smoke test');
  assert.equal(indexed.counts.unread, 1);
  await action(worker, 'read', indexed.results);
  const detail = await worker.request('/api/parsed_mail/' + existing.id, undefined, headers);
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).is_unread, 0);
  const rejected = await deliver('missing@in.example.com', 'test@example.org',
    'From: test@example.org\r\nTo: missing@in.example.com\r\nSubject: Not accepted\r\n\r\nTest');
  assert.equal((await rejected.json()).rejectReason, 'Unknown address');
  assert.equal((await query(worker)).count, 1);
  await worker.request('/admin/forwarding_accounts', { address: inboxAddress, source: qq, label: '示例' });
  const batch = Array.from({ length: 7 }, (_, i) => {
    const sample = qqMail('Page ' + i);
    return seedMail(db, i % 2 ? { ...sample, raw: null, blob: gzipSync(sample.raw) } : sample);
  });
  await db.batch([...batch, seedMail(db, qqMail('Other mailbox', 'Private', 'other@in.example.com'))]);
  const parsed = await (await worker.request('/api/parsed_mails?limit=6&offset=0', undefined, headers)).json();
  assert.equal(parsed.count, 8);
  assert.deepEqual(parsed.results.map(row => row.subject), [6, 5, 4, 3, 2, 1].map(n => 'Page ' + n));
  for (const row of parsed.results) {
    assert.equal(row.account_label, '示例');
    assert.equal(row.forwarding_account, qq);
    assert.ok(!('raw' in row) && !('raw_blob' in row));
  }
  const tail = await (await worker.request('/api/parsed_mails?limit=6&offset=6', undefined, headers)).json();
  assert.equal(tail.count, 0);
  assert.deepEqual(tail.results.map(row => row.subject), ['Page 0', 'Forwarded note']);
  assert.equal((await worker.request('/api/parsed_mails?limit=6&offset=bad', undefined, headers)).status, 400);
});

test('only newly created mailbox passwords use random 128-bit values; storage metrics are allowlisted', async t => {
  const w = await setup(t);
  const original = await w.db.prepare('SELECT * FROM address WHERE id=1').first();
  const created = await w.request('/admin/new_address', { name: 'example', domain: 'in.example.com' });
  assert.equal(created.status, 200);
  assert.match((await created.json()).password, /^[a-f0-9]{32}$/);
  assert.deepEqual(await w.db.prepare('SELECT * FROM address WHERE id=1').first(), original);
  for (const value of ['free', 'paid', 'unexpected']) {
    await w.request('/admin/config', { key: 'd1_storage_plan', value });
    const { storage } = await query(w, {});
    assert.equal(storage.plan, value === 'unexpected' ? null : value);
    assert.ok(Number.isSafeInteger(storage.bytes) && storage.bytes > 0);
  }
});

async function deliverLocal(worker, mail) {
  const params = new URLSearchParams({ from: mail.source, to: inboxAddress, format: 'json' });
  const response = await worker.mf.dispatchFetch('http://localhost/cdn-cgi/local/email?' + params, {
    method: 'POST', headers: { 'Content-Type': 'message/rfc822' },
    body: `Message-ID: <${randomUUID()}@example.org>\r\n${mail.raw}`,
  });
  assert.equal(response.status, 200);
  const outcome = await response.json();
  assert.equal(outcome.outcome, 'ok');
  assert.deepEqual(outcome.replies, []);
  assert.deepEqual(outcome.forwards, []);
  assert.ok(!outcome.rejectReason);
}

test('opt-in background summaries index only the delivered copy, including gzip, and survive a missing projection', async t => {
  const w = await setup(t, { ENABLE_INBOX_ON_RECEIVE: true, ENABLE_MAIL_GZIP: true }, { emailEvents: true });
  await seedMail(w.db, qqMail('Earlier')).run();
  await deliverLocal(w, qqMail('New'));
  const page = await query(w, {});
  assert.equal(page.pending, 1);
  assert.equal(page.count, 1);
  assert.equal(page.results[0].subject, 'New');
  assert.equal(page.results[0].forwarding_account, qq);
  await action(w, 'star', page.results);
  const rebuilt = await query(w);
  assert.equal(rebuilt.results[0].entry_key, page.results[0].entry_key);
  assert.equal(rebuilt.counts.starred, 1);
  await w.db.prepare('DROP TABLE aisz_inbox').run();
  await deliverLocal(w, qqMail('Still delivered'));
  const classic = await w.request('/admin/mails?limit=3&offset=0');
  const data = await classic.json();
  assert.equal(data.count, 3);
  assert.ok(data.results[0].raw.includes('Still delivered'));
});

test('large arrivals defer their previews without preventing smaller new mail from appearing', async t => {
  const w = await setup(t, { ENABLE_INBOX_ON_RECEIVE: true }, { emailEvents: true });
  await deliverLocal(w, qqMail('Large', 'a'.repeat(540000)));
  await deliverLocal(w, qqMail('Small'));
  const first = await query(w, {});
  assert.equal(first.pending, 1);
  assert.equal(first.results[0].subject, 'Small');
  const last = await query(w);
  assert.equal(last.pending, 0);
  assert.deepEqual(last.results.map(row => row.subject), ['Small', 'Large']);
});

test('stored forwarding settings still deliver internally once, preserving originals unless explicitly configured', async t => {
  const w = await setup(t, { ENABLE_INBOX_ON_RECEIVE: true }, { emailEvents: true });
  const other = 'second@in.example.com';
  await w.db.prepare('INSERT INTO address (name) VALUES (?)').bind(other).run();
  for (const remove of [false, true]) {
    const rule = { blockReceiveUnknowAddressEmail: true, emailForwardingList: [{ forward: other, deleteOriginal: remove }] };
    await w.db.prepare("INSERT OR REPLACE INTO settings(key, value) VALUES ('email_rule_settings', ?)")
      .bind(JSON.stringify(rule)).run();
    await deliverLocal(w, qqMail(remove ? 'Move' : 'Copy'));
  }
  const page = await query(w, {});
  assert.equal(page.pending, 0);
  assert.deepEqual(page.results.map(row => [row.address, row.subject]), [
    [other, 'Move'], [other, 'Copy'], [inboxAddress, 'Copy'],
  ]);
});

test('cursor batches skip indexed IDs, stay body-free and let a fresh sync catch arrivals', async t => {
  const w = await setup(t);
  const step = before => w.request('/admin/inbox/sync', { before });
  for (const before of [null, true, -1, 0, 2.5, '4', 2 ** 54]) assert.equal((await step(before)).status, 400);
  await w.db.batch(Array.from({ length: 28 }, (_, i) => seedMail(w.db, qqMail('Item ' + i))));
  const first = await query(w);
  assert.equal(first.before, 17);
  await seedMail(w.db, qqMail('Concurrent arrival')).run();
  const second = await step(first.before);
  assert.match(second.headers.get('cache-control'), /no-store/);
  assert.deepEqual(await second.json(), { before: 5, inserted: 12 });
  assert.equal((await query(w, { q: 'Concurrent' })).count, 0);
  assert.deepEqual(await (await step(5)).json(), { before: 1, inserted: 4 });
  assert.deepEqual(await (await step(17)).json(), { before: null, inserted: 0 });
  const end = await query(w);
  assert.equal(end.pending, 0);
  assert.equal(end.count, 29);
  assert.equal(end.results[0].subject, 'Concurrent arrival');
  assert.equal(end.results[1].entry_key, first.results[0].entry_key);
});

test('projection handles QQ, Gmail, compressed HTML, unknown sources, attachment and Unicode search', async t => {
  const w = await setup(t);
  const raw = `X-Forwarded-To: ${inboxAddress}\r\nX-Forwarded-For: ${gmail} ${inboxAddress}\r\nFrom: =?UTF-8?B?5Y+R5Lu25Lq6?= <hi@example.com>\r\nSubject: =?UTF-8?B?5rWL6K+V?=\r\nContent-Type: multipart/mixed; boundary="m"\r\n\r\n--m\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<style>.x{color:red}</style><b>中文 &amp; preview</b>\r\n--m\r\nContent-Type: text/plain; name="demo.txt"\r\nContent-Disposition: attachment; filename="demo.txt"\r\n\r\nprivate attachment\r\n--m--`;
  await w.db.batch([
    seedMail(w.db, { ...qqMail('Old', 'order _5%'), created: sqlTime(Date.now() - 86400000 * 9), unread: null }),
    seedMail(w.db, { blob: new Uint8Array(gzipSync(raw)).buffer }),
    seedMail(w.db, { raw: `To: ${inboxAddress}\r\nSubject: Direct\r\n\r\nhello`, unread: 0 }),
    seedMail(w.db, { raw: 'To: a@example.com, b@example.com\r\nSubject: Multiple\r\n\r\nmessage' }),
    seedMail(w.db, qqMail('Newest', 'short preview ' + 'x'.repeat(300) + ' not in excerpt')),
  ]);
  const before = await w.db.prepare('SELECT * FROM raw_mails ORDER BY id').all();
  const result = await query(w);
  assert.deepEqual(result.counts, { all: 5, unread: 3, starred: 0, attachments: 1, unknown: 2 });
  assert.equal(result.pending, 0);
  assert.equal(result.accounts.length, 2);
  assert.equal(result.results[0].forwarding_account, qq);
  assert.equal(result.results[0].preview.length, 280);
  assert.equal(result.results[1].account_status, 'ambiguous');
  assert.equal(result.results[2].account_status, 'unknown');
  assert.equal(result.results[3].account_method, 'forwarded-for');
  assert.equal(result.results[3].subject, '测试');
  assert.equal(result.results[3].sender, '发件人 <hi@example.com>');
  assert.equal(result.results[3].preview, '中文 & preview');
  assert.equal(result.results[3].attachment_count, 1);
  assert.doesNotMatch(JSON.stringify(result), /"raw"|raw_blob|private attachment|not in excerpt/);
  assert.equal((await query(w, { q: ' 测试 ' })).count, 1);
  assert.equal((await query(w, { q: '_5%' })).count, 1);
  assert.equal((await query(w, { q: "' OR 1=1 --" })).count, 0);
  assert.equal((await query(w, { q: 'TEAM@EXAMPLE.org', account: qq.toUpperCase() })).count, 2);
  assert.equal((await query(w, { folder: 'unknown' })).count, 2);
  assert.equal((await query(w, { folder: 'attachments', account: gmail })).count, 1);
  assert.equal((await query(w, { account: qq, days: 7 })).count, 1);
  assert.equal((await query(w, { address: 'other@example.com' })).count, 0);
  assert.deepEqual((await w.db.prepare('SELECT * FROM raw_mails ORDER BY id').all()).results, before.results);
  const compressed = result.results[3];
  const detail = await w.request(`/admin/inbox/${compressed.id}?key=${compressed.entry_key}`);
  assert.equal((await detail.json()).raw, raw);
  assert.match(detail.headers.get('cache-control'), /no-store/);
});

test('sync is bounded, resumable and idempotent; counts, labels and search span pages', async t => {
  const w = await setup(t);
  await w.db.batch(Array.from({ length: 27 }, (_, i) => seedMail(w.db, qqMail(`Row ${i}`))));
  const first = await query(w);
  assert.equal(first.pending, 15);
  assert.equal(first.count, 12);
  await query(w);
  const last = await query(w);
  assert.equal(last.count, 27);
  assert.equal(last.pending, 0);
  const page = await query(w, { page: 2, limit: 20 });
  assert.equal(page.count, 27);
  assert.deepEqual(page.results.map(row => row.id), [7, 6, 5, 4, 3, 2, 1]);
  assert.equal((await query(w, { q: 'Row 0' })).results[0].id, 1);
  assert.equal((await query(w)).results[0].entry_key, first.results[0].entry_key);
  const label = { address: inboxAddress, source: qq, label: '个人邮箱' };
  assert.equal((await w.request('/admin/forwarding_accounts', label)).status, 200);
  assert.equal((await query(w, { q: '个人邮箱' })).count, 27);
  assert.equal((await query(w)).accounts[0].account_label, '个人邮箱');
  await w.request('/admin/forwarding_accounts', { ...label, label: '' });
  assert.equal((await query(w, { q: '个人邮箱' })).count, 0);
  await w.db.prepare("UPDATE settings SET value = '{' WHERE key LIKE 'forwarding_source:%'").run();
  assert.equal((await query(w)).count, 27);
  assert.equal((await query(w)).accounts[0].account_label, null);
  const classic = await w.request('/admin/mails?limit=1&offset=0');
  assert.equal(classic.status, 200);
  assert.equal((await classic.json()).results[0].forwarding_account, qq);
  assert.deepEqual((await (await w.request('/admin/forwarding_accounts')).json()).results, []);
});

test('lightweight new-mail check detects arrivals and a replacement reusing the same numeric id', async t => {
  const w = await setup(t);
  const empty = await query(w);
  assert.equal(empty.head, 'empty');
  const check = if_head => query(w, { if_head, sync: true });
  assert.deepEqual(await check(empty.head), { unchanged: true, head: empty.head });
  await seedMail(w.db, qqMail('First')).run();
  const first = await check(empty.head);
  assert.equal(first.results[0].subject, 'First');
  assert.equal(first.head, first.results[0].entry_key);
  assert.deepEqual(await check(first.head), { unchanged: true, head: first.head });
  await action(w, 'delete', first.results);
  await seedMail(w.db, qqMail('Second')).run();
  const second = await check(first.head);
  assert.equal(second.results[0].id, first.results[0].id);
  assert.notEqual(second.head, first.head);
  assert.equal(second.results[0].subject, 'Second');
  await seedMail(w.db, qqMail('Third')).run();
  const filtered = await query(w, { q: 'First' });
  assert.equal(filtered.head, null);
  assert.equal(filtered.pending, 1);
  assert.equal((await check(second.head)).count, 2);
});

test('one large original makes progress, remaining messages wait for the next bounded pass', async t => {
  const w = await setup(t);
  await w.db.batch([
    seedMail(w.db, qqMail('Small')), seedMail(w.db, qqMail('Large', 'a'.repeat(540000))),
  ]);
  const first = await query(w);
  assert.equal(first.pending, 1);
  assert.equal(first.head, null);
  assert.equal(first.count, 1);
  assert.equal(first.results[0].preview.length, 280);
  assert.ok(JSON.stringify(first).length < 3000);
  const next = await query(w);
  assert.equal(next.pending, 0);
  assert.equal(next.count, 2);
  assert.equal(next.head, first.results[0].entry_key);
});

test('two simultaneous initial syncs keep stable identifiers and one row per original', async t => {
  const w = await setup(t);
  await w.db.batch(Array.from({ length: 9 }, (_, index) => seedMail(w.db, qqMail('Row ' + index))));
  const [first, second] = await Promise.all([query(w), query(w)]);
  assert.equal(first.count, 9);
  assert.deepEqual(refs(first.results), refs(second.results));
  assert.equal(new Set(first.results.map(row => row.entry_key)).size, 9);
  assert.equal(await w.db.prepare('SELECT count(*) AS n FROM raw_mails').first('n'), 9);
});

test('invalid bodies are rejected without returning raw input or database internals', async t => {
  const w = await setup(t);
  const post = (body, type = 'application/json') => w.mf.dispatchFetch('http://localhost/admin/inbox/query', {
    method: 'POST', headers: { ...testAuth, 'Content-Type': type }, body,
  });
  const bad = await post('{"private-search"');
  assert.equal(bad.status, 400);
  assert.doesNotMatch(await bad.text(), /private-search/);
  assert.match(bad.headers.get('cache-control'), /no-store/);
  assert.equal((await post('{}', 'text/plain')).status, 415);
  assert.equal((await post('{}', 'Application/JSON; charset=UTF-8')).status, 200);
  assert.equal((await post(JSON.stringify({ q: 'X'.repeat(17000) }))).status, 413);
  for (const body of [{ if_head: 'empty' }, { if_head: 'empty', sync: true, page: 2 },
    { if_head: 'empty', sync: true, days: 1 }, { sync: true, if_head: 'bad-key' }]) {
    assert.equal((await w.request('/admin/inbox/query', body)).status, 400);
  }
  await w.db.prepare('DROP TABLE aisz_inbox').run();
  const unavailable = await post('{}');
  assert.equal(unavailable.status, 500);
  assert.doesNotMatch(await unavailable.text(), /D1|aisz_inbox|SQL/);
});

test('actions guard entry identity, cascade removal, handle empty folders and avoid stale-id mutations', async t => {
  const w = await setup(t);
  await w.db.batch([seedMail(w.db, qqMail()), seedMail(w.db, qqMail('Newest'))]);
  const { results } = await query(w);
  assert.equal((await action(w, 'star', results)).changed, 2);
  assert.equal((await query(w, { folder: 'starred' })).count, 2);
  assert.equal((await action(w, 'read', results)).changed, 2);
  assert.equal((await query(w, { folder: 'unread' })).count, 0);
  await action(w, 'unread', [results[0]]);
  await action(w, 'unstar', [results[1]]);
  assert.equal((await query(w)).counts.starred, 1);
  assert.equal((await query(w)).counts.unread, 1);
  await action(w, 'delete', [results[0]]);
  await seedMail(w.db, qqMail('Replacement')).run();
  const next = await query(w);
  assert.equal(next.results[0].id, results[0].id);
  assert.notEqual(next.results[0].entry_key, results[0].entry_key);
  assert.equal((await action(w, 'delete', [results[0]])).changed, 0);
  assert.equal((await w.request(`/admin/inbox/${results[0].id}?key=${results[0].entry_key}`)).status, 404);
  assert.equal((await query(w)).counts.starred, 0);
  assert.equal((await action(w, 'delete', next.results)).changed, 2);
  assert.equal((await query(w)).count, 0);
  assert.equal(await w.db.prepare('SELECT count(*) FROM aisz_inbox').first('count(*)'), 0);
});

test('bulk updates skip already-correct flags and distinguish missing references from no-ops', async t => {
  const w = await setup(t);
  await w.db.batch([seedMail(w.db, qqMail()), seedMail(w.db, { ...qqMail('Historical'), unread: null })]);
  const { results } = await query(w);
  await w.db.prepare('CREATE TABLE edits (kind TEXT)').run();
  for (const table of ['raw_mails', 'aisz_inbox']) {
    await w.db.prepare(`CREATE TRIGGER observe_${table} AFTER UPDATE ON ${table}
      BEGIN INSERT INTO edits VALUES ('${table}'); END`).run();
  }
  for (const op of ['read', 'read', 'star', 'star']) {
    assert.deepEqual(await action(w, op, results), { changed: 2, requested: 2 });
  }
  assert.equal(await w.db.prepare('SELECT count(*) AS n FROM edits').first('n'), 3);
  assert.equal((await action(w, 'unread', results)).changed, 2);
  assert.equal((await query(w, {})).counts.unread, 2);
  await action(w, 'delete', [results[0]]);
  assert.deepEqual(await action(w, 'star', results), { changed: 1, requested: 2 });
});

test('bad query and action inputs fail before writing; mail-read switch is respected', async t => {
  const w = await setup(t, { ENABLE_MAIL_READ_STATUS: false });
  await seedMail(w.db, qqMail()).run();
  for (const body of [null, [], { limit: 0 }, { limit: 101 }, { page: 1.5 }, { page: -1 },
    { q: 'x'.repeat(129) }, { account: false }, { folder: 'constructor' }, { sync: 'true' }, { days: 365 }]) {
    assert.equal((await w.request('/admin/inbox/query', body)).status, 400);
  }
  assert.equal((await query(w, {})).pending, 1);
  const { results } = await query(w);
  const items = refs(results);
  for (const body of [null, { action: 'delete', items: [] }, { action: 'delete', items: [...items, ...items] },
    { action: 'delete', items: [{ id: 1 }] }, { action: 'constructor', items }, { action: 'delete', items: Array(101).fill(items[0]) }]) {
    assert.equal((await w.request('/admin/inbox/actions', body)).status, 400);
  }
  assert.equal((await w.request('/admin/inbox/actions', { action: 'read', items })).status, 403);
  assert.equal((await query(w)).count, 1);
});
