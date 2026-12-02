import test from 'node:test';
import assert from 'node:assert/strict';
import { selectCode, readCode } from './read-verification-code.mjs';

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

test('auto supports Chinese and English mixed codes and preserves case and zeroes', () => {
  for (const text of ['您的验证码为: a01Bc2，10 分钟内有效', '验证码：\na01Bc2',
    'Your verification code is a01Bc2.', 'Your code: a01Bc2', 'Code: a01Bc2',
    'a01Bc2 is your security code.']) {
    assert.equal(selectCode([{ ...mail, text }], options).code, 'a01Bc2', text);
  }
  assert.equal(selectCode([{ ...mail, text: '验证码：001234' }], options).code, '001234');
});

test('supports explicit formats and configured character lengths', () => {
  const mixed = { ...mail, text: 'Verification code: Ab12' };
  assert.equal(selectCode([mixed], { ...options, digits: 4 }).code, 'Ab12');
  assert.equal(selectCode([mixed], { ...options, digits: 4, format: 'mixed' }).code, 'Ab12');
  assert.equal(selectCode([mixed], { ...options, digits: 4, format: 'numeric' }).status, 'not_found');
  assert.equal(selectCode([mail], { ...options, format: 'mixed' }).status, 'not_found');
  assert.throws(() => selectCode([mail], { ...options, format: 'anything' }));
});

test('mixed codes need a nearby cue and complete token, not a word, link or identifier', () => {
  for (const text of ['Order a01Bc2', 'Verification code: abcdef', 'Verification code: xxa01Bc2yy',
    'Verification code: _a01Bc2', 'Verification code: a01Bc2_suffix',
    'Verification code: https://example.com/a01Bc2', 'Your code: a01Bc2@example.com',
    'Order A123456B', 'Order 123456789']) {
    assert.equal(selectCode([{ ...mail, subject: 'Verification', text }], options).status, 'not_found', text);
  }
});

test('mixed codes retain all account, mailbox, sender, subject and time filters', () => {
  const selected = { ...options, account: 'me@qq.com' };
  const good = { ...mail, text: 'Verification code: a01Bc2', account_status: 'identified', forwarding_account: 'me@qq.com' };
  const rejected = [{ account_status: 'unknown' }, { account_status: 'ambiguous' },
    { forwarding_account: 'other@qq.com' }, { address: 'other@in.aisz.mom' },
    { sender: 'wrong@example.com' }, { subject: 'Receipt' }, { created_at: '2026-11-30 07:59:59' }]
    .map((override, id) => ({ ...good, ...override, id: id + 20 }));
  assert.equal(selectCode(rejected, selected).status, 'not_found');
  assert.equal(selectCode([...rejected, good], selected).code, 'a01Bc2');
});

test('does not choose between mixed and numeric candidates or differing case', () => {
  for (const text of ['Verification code: a01Bc2\nYour code: Z99xx1',
    'Verification code: a01Bc2\nYour code: A01BC2', 'Verification code: a01Bc2\n123456']) {
    assert.equal(selectCode([{ ...mail, text }], options).status, 'ambiguous');
  }
  const repeated = { ...mail, text: 'Your code: a01Bc2\nYour code: a01Bc2' };
  assert.equal(selectCode([repeated, repeated], options).code, 'a01Bc2');
});

test('normal API reader selects mixed code across pages without mixing accounts', async (t) => {
  const wrong = { ...mail, text: 'Your code: Z99xx1', account_status: 'identified', forwarding_account: 'other@qq.com' };
  const good = { ...wrong, id: 101, forwarding_account: 'me@qq.com', text: 'Your code: a01Bc2' };
  const pages = [Array.from({ length: 100 }, (_, id) => ({ ...wrong, id })), [good]];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).searchParams.get('offset'), String(calls * 100));
    assert.equal(init.headers.Authorization, 'Bearer test-jwt');
    return new Response(JSON.stringify({ results: pages[calls++], count: 101 }));
  });
  const result = await readCode({ ...options, account: 'me@qq.com' }, { MAIL_SITE_PASSWORD: 'test-site', MAIL_ADDRESS_JWT: 'test-jwt' });
  assert.equal(result.code, 'a01Bc2');
  assert.equal(calls, 2);
});

test('extracts HTML-only codes without using scripts, styles, comments or attributes', () => {
  const html = '<!-- Verification code: Z99xx1 --><script>Verification code: Z99xx1</script>'
    + '<style>Verification code: Z99xx1</style><a href="https://example.com/?code=Z99xx1">Link</a>'
    + '<div title="Verification code: Z99xx1 > ignored">您的验证码为:&nbsp;<b>a01Bc2</b></div>';
  assert.equal(selectCode([{ ...mail, text: '', html }], options).code, 'a01Bc2');
  assert.equal(selectCode([{ ...mail, text: '', html: '<p>Your code: &#97;01Bc2</p>' }], options).code, 'a01Bc2');
  assert.equal(selectCode([{ ...mail, text: '', html: '<p>Your code: <strong>001234</strong></p>' }], options).code, '001234');
  assert.equal(selectCode([{ ...mail, html }], options).code, '123456');
  assert.equal(selectCode([{ ...mail, text: '', html: '<script>Your code: Z99xx1' }], options).status, 'not_found');
});
