import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { inboxAddress, localMailWorker } from './fixtures/private-inbox.mjs';
import { backfill, MAX_ROUNDS } from '../frontend/src/views/admin/inbox/backfill.js';

// Repeatable, disposable workload. No production database or user data.
const worker = await localMailWorker();
const { db, request } = worker;
const total = 1609;
const indexed = 672;
const source = '120000+auto_=' + inboxAddress.replace('@', '=') + '@qq.com';
const prefix = 'From: Sample <hello@example.org>\r\nX-QQ-AUTO-FWD: ' + inboxAddress + '\r\nSubject: Message ';
const suffix = '\r\n\r\n' + 'This is an example newsletter.\r\n'.repeat(700);
const query = '/admin/inbox/query';
let calls = 0;
let pages = 0;
let bytes = 0;
async function post(path, body) {
  const response = await request(path, body);
  assert.equal(response.status, 200);
  const text = await response.text();
  calls++;
  if (path === query) pages++;
  bytes += Buffer.byteLength(text);
  return JSON.parse(text);
}
try {
  await db.prepare(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n < ?)
    INSERT INTO raw_mails (source,address,raw,message_id,is_unread)
    SELECT ?, ?, ? || n || ?, 'id-' || n, n % 2 FROM ids`)
    .bind(total, source, inboxAddress, prefix, suffix).run();
  await db.prepare(`INSERT INTO aisz_inbox (mail_id,entry_key,sender,subject,preview,attachment_count,
    forwarding_account,account_status,account_method)
    SELECT id, lower(hex(randomblob(16))), 'hello@example.org','Message ' || id, ?, 0,
    '120000@qq.com','identified','qq-envelope' FROM raw_mails WHERE id <= ?`)
    .bind(suffix.trim().slice(0, 280), indexed).run();
  assert.equal((await post(query, {})).pending, total - indexed);
  calls = pages = bytes = 0;
  const start = performance.now();
  let page = await post(query, { sync: true });
  for (let round = 1; page.pending && round < MAX_ROUNDS; round++) {
    await backfill(page, before => post('/admin/inbox/sync', { before }), () => false, () => {});
    page = await post(query, { sync: true });
  }
  assert.equal(page.count, total);
  console.log({ total, indexed, calls, pages, bytes, backfillMs: Math.round(performance.now() - start) });
  assert.ok(pages < 10 && bytes < 160000, 'Backfill should transfer progress instead of repeatedly sending full pages');
  for (const [name, body] of Object.entries({
    refresh: { sync: true }, search: { q: 'message 123' }, filtered: { account: '120000@qq.com', folder: 'unread' },
  })) {
    const times = [];
    for (let n = 0; n < 11; n++) {
      const t = performance.now();
      const result = await post(query, body);
      times.push(performance.now() - t);
      assert.equal(result.count, { refresh: total, search: 11, filtered: 805 }[name]);
    }
    console.log(name, 'median ms', times.sort((a, b) => a - b)[5].toFixed(2));
  }
} finally {
  await worker.close();
}
