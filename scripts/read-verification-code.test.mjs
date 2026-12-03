import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
  assert.equal(selectCode([mail, { ...mail, id: 2, text: '654321', created_at: '2026-11-30 08:02:00' }], options).status, 'ambiguous');
});
test('does not extract a substring of a longer number', () => {
  assert.equal(selectCode([{ ...mail, text: 'Order 123456789' }], options).status, 'not_found');
});
test('requires a timezone and explicit account selection', () => {
  assert.throws(() => selectCode([mail], { ...options, since: '2026-11-30T08:00:00' }));
  assert.throws(() => selectCode([mail], { ...options, address: '' }));
  assert.throws(() => selectCode([mail], { ...options, sender: undefined }));
  assert.throws(() => selectCode([mail], { ...options, subject: undefined }));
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
    assert.equal(selectCode([{ ...mail, subject: 'Verification', text }], { ...options, digits: 6 }).status, 'not_found', text);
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

// Structures observed in the user's QQ search results/read messages. All codes,
// identities and unrelated details below are synthetic, not exported mail.
const observedTemplates = [
  { name: 'Chinese digit cells', text: '您的邮箱验证码是： 5 0 7 1 8 2 验证码10分钟内有效，请勿泄露给他人', code: '507182' },
  { name: 'registrar ten uppercase letters', text: 'Hello there,\nYour account creation email verification code is:\nQZRVKJTXNP\nThank you, The Example Team\n12345 Example Road, 97140', code: 'QZRVKJTXNP' },
  { name: 'Microsoft-style security code', text: '请对 Microsoft 帐户 u***@outlook.com 使用以下安全代码。安全代码: 038642\n如果你没有请求此代码，请忽略。', code: '038642' },
  { name: 'Google-style prefixed prompt', text: 'Your Google verification code is: 072815\nIf you did not request this code, ignore this email.', code: '072815' },
  { name: 'bilingual provider-qualified login code', text: 'This is the login verification code of ExampleNet：4F27BA\n这是ExampleNet的登录验证码：4F27BA', code: '4F27BA' },
  { name: 'English provider-qualified cue without translation', text: 'This is the login verification code of ExampleNet：4F27BA', code: '4F27BA' },
  { name: '2FA subject and body agree', subject: '[048216] Your 2FA code', text: 'Your Verification Code\nPlease use the 6-digit code below to finish logging in to your Example account\n048216', code: '048216' },
  { name: 'Chinese temporary registration code', text: '请输入以下临时验证码以完成邮箱注册：\n615207\n该验证码将在 15 分钟后失效。', code: '615207' },
  { name: 'mixed site verification', text: '您好，你正在进行示例站点邮箱验证。您的验证码为: d7b3e1\n验证码 10 分钟内有效，如果不是本人操作，请忽略。', code: 'd7b3e1' },
];

test('recognizes sanitized QQ channel templates with automatic lengths', () => {
  for (const sample of observedTemplates) {
    const subject = sample.subject || 'Verification';
    assert.equal(selectCode([{ ...mail, subject, text: sample.text }], { ...options, subject }).code, sample.code, sample.name);
  }
});

test('normalizes separated numeric cells, including HTML table and inline cells', () => {
  for (const html of [
    '<p>您的邮箱验证码是：</p><table><tr><td>0</td><td>4</td><td>8</td><td>2</td><td>1</td><td>6</td></tr></table><p>验证码10分钟内有效</p>',
    '<p>验证码：</p><div><span>0</span> <span>4</span> <span>8</span> <span>2</span> <span>1</span> <span>6</span></div>',
    '<div>验证码：0&nbsp;4&#32;8\n2\t1 6</div>',
  ]) {
    assert.equal(selectCode([{ ...mail, text: '', html }], options).code, '048216');
  }
  assert.equal(selectCode([{ ...mail, text: '验证码：0 4 8 2 1 6\n再次显示：048216' }], options).code, '048216');
  assert.equal(selectCode([{ ...mail, text: '验证码：0 4 8 2 1 6\n10 minutes' }], options).code, '048216');
});

test('explicit lengths stay strict and auto length does not widen unlabelled numeric fallback', () => {
  const long = { ...mail, text: 'Verification code: a123456Bc9' };
  assert.equal(selectCode([long], options).code, 'a123456Bc9');
  assert.equal(selectCode([long], { ...options, digits: 6 }).status, 'not_found');
  assert.equal(selectCode([long], { ...options, digits: 10 }).code, 'a123456Bc9');
  assert.equal(selectCode([{ ...mail, text: '订单号 04821637' }], options).status, 'not_found');
  assert.equal(selectCode([{ ...mail, text: '安全代码：04821637' }], options).code, '04821637');
  assert.equal(selectCode([{ ...mail, text: '验证码：0 4 8 2 1 6 3' }], { ...options, digits: 6 }).status, 'not_found');
  for (const digits of [null, 0, 3, 13, NaN, '6']) assert.throws(() => selectCode([mail], { ...options, digits }));
});

test('alphabetic formats are cue-bound, case-preserving and explicitly selectable', () => {
  const alpha = { ...mail, text: 'Verification code is: QZRVKJTXNP' };
  assert.equal(selectCode([alpha], options).code, 'QZRVKJTXNP');
  assert.equal(selectCode([alpha], { ...options, digits: 10, format: 'letters' }).code, 'QZRVKJTXNP');
  assert.equal(selectCode([alpha], { ...options, digits: 6 }).status, 'not_found');
  for (const format of ['numeric', 'mixed']) assert.equal(selectCode([alpha], { ...options, format }).status, 'not_found');
  assert.equal(selectCode([{ ...mail, text: 'Verification code: qzrVkj' }], { ...options, digits: 6, format: 'letters' }).code, 'qzrVkj');
  for (const text of ['Your code: please', 'Your code: SECURITY', 'Your code: Verification',
    'Reference QZRVKJTXNP', 'Verification code: QZRVKJTXNPL', 'Verification code: qzrvkjtxnp',
    'Verification code: https://example.com/QZRVKJTXNP', 'Your code: QZRVKJTXNP@example.com']) {
    assert.equal(selectCode([{ ...mail, subject: 'Verification', text }], options).status, 'not_found', text);
  }
});

test('does not consume a real cue after a heading or splice pieces into a false code', () => {
  assert.equal(selectCode([{ ...mail, text: 'Verification code\nYour code: QZRVKJTXNP' }], options).code, 'QZRVKJTXNP');
  for (const text of ['验证码：1 2 3 4 5 6 7 8 9 0 1 2 3', 'Verification code: a123456Bc9defg',
    '账户 5 0 7 1 8 2', '验证码：50 71 82', '验证码：0 4 8 2 1 6_more',
    'Verification code: Ab12-Cd34', 'Ab12-Cd34 is your verification code']) {
    assert.equal(selectCode([{ ...mail, subject: 'Verification', text }], options).status, 'not_found', text);
  }
});

test('all observed formats keep mailbox, account, sender, subject and time isolation', () => {
  const selected = { ...options, account: 'selected@example.com' };
  const invalid = [{ account_status: 'unknown' }, { account_status: 'ambiguous' },
    { forwarding_account: 'someone-else@example.com' }, { address: 'other@in.aisz.mom' },
    { sender: 'test@example.com.evil.invalid' }, { subject: 'Receipt' },
    { created_at: '2026-11-30 07:59:59' }, { created_at: 'invalid' }];
  for (const sample of observedTemplates) {
    const good = { ...mail, text: sample.text, account_status: 'identified', forwarding_account: selected.account };
    for (const override of invalid) assert.equal(selectCode([{ ...good, ...override }], selected).status, 'not_found', sample.name);
    assert.equal(selectCode([good], selected).code, sample.code, sample.name);
  }
});

test('new formats still reject conflicting candidates and deduplicate normalized repeats', () => {
  const base = { ...mail, account_status: 'identified', forwarding_account: 'selected@example.com' };
  const selected = { ...options, account: base.forwarding_account };
  const letters = { ...base, text: 'Verification code: QZRVKJTXNP' };
  const spaced = { ...base, id: 2, text: '验证码：0 4 8 2 1 6' };
  assert.equal(selectCode([letters, spaced], selected).status, 'ambiguous');
  assert.equal(selectCode([{ ...letters, text: letters.text + '\n验证码：0 4 8 2 1 6' }], selected).status, 'ambiguous');
  assert.equal(selectCode([spaced, { ...spaced, id: 3, text: '验证码：048216' }], selected).code, '048216');
});

test('normal paginated API entry supports every sampled format without cross-account selection', async (t) => {
  let current;
  let pageCalls = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers['x-custom-auth'], 'test-site');
    const offset = Number(new URL(url).searchParams.get('offset'));
    pageCalls++;
    const wrong = { ...current, forwarding_account: 'another@example.com', text: 'Your code: Z99xx1' };
    const results = offset === 0 ? Array.from({ length: 100 }, (_, id) => ({ ...wrong, id })) : [current];
    return new Response(JSON.stringify({ results, count: 101 }));
  });
  for (const sample of observedTemplates) {
    current = { ...mail, id: 101, text: sample.text, account_status: 'identified', forwarding_account: 'selected@example.com' };
    const result = await readCode({ ...options, account: current.forwarding_account }, { MAIL_SITE_PASSWORD: 'test-site', MAIL_ADDRESS_JWT: 'test-jwt' });
    assert.equal(result.status, 'found', sample.name);
    assert.equal(result.mail_id, 101, sample.name);
    assert.equal(result.code, sample.code, sample.name);
  }
  assert.equal(pageCalls, observedTemplates.length * 2);
});

test('CLI forwards automatic length, letters mode and explicit strict length', () => {
  const fixture = { ...mail, text: observedTemplates[1].text, account_status: 'identified', forwarding_account: 'selected@example.com' };
  const mockApi = `globalThis.fetch = async () => new Response(${JSON.stringify(JSON.stringify({ results: [fixture], count: 1 }))});`;
  const args = ['--import', `data:text/javascript,${encodeURIComponent(mockApi)}`,
    fileURLToPath(new URL('./read-verification-code.mjs', import.meta.url)),
    '--address', options.address, '--sender', options.sender, '--subject', options.subject,
    '--since', options.since, '--account', fixture.forwarding_account];
  for (const [extra, status] of [[[], 'found'], [['--format', 'letters', '--digits', '10'], 'found'], [['--digits', '6'], 'not_found']]) {
    const result = spawnSync(process.execPath, [...args, ...extra], {
      encoding: 'utf8', env: { ...process.env, MAIL_ADDRESS_JWT: 'test-jwt', MAIL_SITE_PASSWORD: 'test-site' },
    });
    assert.equal(result.status, status === 'found' ? 0 : 2, result.stderr);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.status, status);
    if (status === 'found') assert.equal(parsed.code, observedTemplates[1].code);
  }
});
