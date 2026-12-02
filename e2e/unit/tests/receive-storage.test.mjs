import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { persistIncomingMail } from '../../../worker/src/email/receive_storage.ts';

test('successful inbound storage returns the mail ID without rejecting', async () => {
  const rejects = [];
  const id = await persistIncomingMail({ setReject: message => rejects.push(message) },
    async () => ({ success: true, meta: { last_row_id: 42 } }));
  assert.equal(id, 42);
  assert.deepEqual(rejects, []);
});
test('failed writes, exceptions and missing IDs reject the email without leaking errors', async () => {
  const stores = [
    async () => { throw new Error('private message content'); },
    async () => ({ success: false, meta: { last_row_id: 42 } }),
    async () => ({ success: true, meta: {} }),
    async () => ({ success: true, meta: { last_row_id: 0 } }),
  ];
  for (const store of stores) {
    const rejects = [];
    assert.equal(await persistIncomingMail({ setReject: message => rejects.push(message) }, store), undefined);
    assert.equal(rejects.length, 1);
    assert.doesNotMatch(rejects[0], /private message content/);
  }
});
test('email entry stops before forwarding and notifications when persistence failed', () => {
  const source = readFileSync(new URL('../../../worker/src/email/index.ts', import.meta.url), 'utf8');
  assert.match(source, /await persistIncomingMail\([\s\S]*?if \(!storedMailId\) return;[\s\S]*?onStored\?\.\(\);/);
  assert.ok(source.indexOf('if (!storedMailId) return;') < source.indexOf('await forwardEmail('));
});
