import test from 'node:test';
import assert from 'node:assert/strict';
import { selectCode } from './read-verification-code.mjs';

const options = { address: 'inbox@in.aisz.mom', sender: 'test@example.com', subject: 'verification', since: '2026-11-30T08:00:00Z' };
const mail = { id: 1, address: options.address, sender: 'Test <test@example.com>', subject: 'Verification code', text: 'Your code is 123456.', created_at: '2026-11-30 08:01:00' };

test('shared inbox account selection rejects unknown, ambiguous and other accounts', () => {
  const selected = { ...options, account: 'me@qq.com' };
  const good = { ...mail, account_status: 'identified', forwarding_account: 'me@qq.com' };
  assert.equal(selectCode([good], selected).code, '123456');
  assert.equal(selectCode([mail, { ...good, id: 2, forwarding_account: 'other@qq.com' },
    { ...good, id: 3, account_status: 'ambiguous' }], selected).status, 'not_found');
});
test('extracts a fresh code and deduplicates the same message', () => {
  assert.deepEqual(selectCode([mail, mail], options), { status: 'found', code: '123456', mail_id: 1, received_at: mail.created_at });
});
test('ignores old messages and other accounts, senders and subjects', () => {
  const rows = [{ ...mail, id: 2, created_at: '2026-11-30 07:59:59' },
    { ...mail, id: 3, address: 'other@in.aisz.mom' },
    { ...mail, id: 4, sender: 'test@example.com.evil.invalid' },
    { ...mail, id: 5, subject: 'Receipt' }, { ...mail, id: 6, created_at: 'invalid' }];
  assert.equal(selectCode(rows, options).status, 'not_found');
});
test('never silently chooses between conflicting codes', () => {
  assert.equal(selectCode([mail, { ...mail, id: 2, text: '654321' }], options).status, 'ambiguous');
  assert.equal(selectCode([{ ...mail, text: '123456 or 654321' }], options).status, 'ambiguous');
});
test('does not extract a substring of a longer number', () => {
  assert.equal(selectCode([{ ...mail, text: 'Order 123456789' }], options).status, 'not_found');
});
test('requires a timezone and explicit account selection', () => {
  assert.throws(() => selectCode([mail], { ...options, since: '2026-11-30T08:00:00' }));
  assert.throws(() => selectCode([mail], { ...options, address: '' }));
});
