import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { inboxAddress, localMailWorker } from './fixtures/private-inbox.mjs';

const require = createRequire(realpathSync(fileURLToPath(new URL('../worker/node_modules/wrangler/package.json', import.meta.url))));
const { build } = require('esbuild');
const bundle = await build({ entryPoints: [fileURLToPath(new URL('../worker/src/code_api/worker.ts', import.meta.url))],
  bundle: true, write: false, platform: 'browser', format: 'esm' });
let worker;
try { ({ default: worker } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)); }
catch (error) { throw new Error(`Code API bundle could not load: ${error.message}`); }

const token = 'aisz_code_' + 'a'.repeat(43);
const account = '123456@qq.com';
const destination = 'inbox@example.com';
const now = () => Date.now();
const timestamp = milliseconds => new Date(milliseconds).toISOString().slice(0,19).replace('T',' ');
const baseInput = () => ({ account, sender: 'sender@example.com', subject: 'Verification test', since: new Date(now()-300000).toISOString() });
const policy = () => ({ id:'012345abcdef', hash:createHash('sha256').update(token).digest('hex'), account, destination,
  expires_at:new Date(now()+86400000).toISOString(), enabled:true });
const qqMail = (code='048216') => ({ source:'123456+auto_=inbox=example.com@qq.com', address:destination,
  raw:`From: Sender <sender@example.com>\r\nTo: ${account}\r\nX-QQ-AUTO-FWD: ${destination}\r\nSubject: Verification test\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nYour verification code is: ${code}`, created_at:timestamp(now()-60000) });

function environment(t, rows = [qqMail()]) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE raw_mails(id INTEGER PRIMARY KEY, source TEXT, address TEXT, raw TEXT, raw_blob BLOB, created_at TEXT)');
  db.exec('CREATE INDEX idx_raw_mails_created_at ON raw_mails(created_at)');
  for (const [index,row] of rows.entries()) db.prepare('INSERT INTO raw_mails VALUES(?,?,?,?,?,?)')
    .run(index+1,row.source,row.address,row.raw??null,row.raw_blob??null,row.created_at);
  t.after(()=>db.close());
  const queries=[];
  const limiter = { async limit(){return {success:true};} };
  return { db, queries, env:{ CODE_API_POLICIES:JSON.stringify([policy()]), TOKEN_LIMITER:limiter, IP_LIMITER:limiter,
    DB:{prepare(sql){assert.match(sql,/^SELECT /);queries.push(sql);return {bind(...args){return {async all(){
      return {success:true,results:db.prepare(sql).all(...args)};
    }};}};} } } };
}
async function request(env, input=baseInput(), options={}) {
  const headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...options.headers};
  return worker.fetch(new Request('https://codes.example.com'+(options.path||'/v1/code'),{
    method:options.method||'POST', headers,
    ...((options.method||'POST')==='GET'?{}:{body:options.body??JSON.stringify(input)}) }),env);
}

function strictFixture(t) {
  let time = Math.floor(Date.now() / 1000) * 1000;
  t.mock.method(Date, 'now', () => time);
  const context = environment(t);
  const insert = (code, { sent = time, received = time, sender = 'sender@example.com', text = '', date = true } = {}) => {
    const mail = qqMail(code);
    mail.raw = mail.raw.replace('sender@example.com', sender) + '\r\n' + text;
    if (date) mail.raw = `Date: ${new Date(sent).toUTCString()}\r\n` + mail.raw;
    context.db.prepare('INSERT INTO raw_mails(source,address,raw,created_at) VALUES(?,?,?,?)').run(mail.source,mail.address,mail.raw,timestamp(received));
  };
  return { ...context, insert, advance(ms) { time += ms; }, time: () => time };
}

test('checkpoint mode returns only new site-bound mail with stable opaque identity and remains read-only', async t => {
  const f = strictFixture(t);
  const issued = await (await request(f.env, { account, site_origin: 'https://example.com' }, { path: '/v1/code/checkpoint' })).json();
  assert.equal(issued.status, 'checkpoint');
  assert.ok(Date.parse(issued.not_before) > f.time());
  assert.ok(!issued.checkpoint.includes(account));
  f.advance(10000); f.insert('A1b2C3');
  const before = f.db.prepare('SELECT * FROM raw_mails').all();
  const input = { account, site_origin: 'https://example.com', checkpoint: issued.checkpoint };
  const response = await request(f.env, input); assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.status, 'found'); assert.equal(result.code, 'A1b2C3');
  assert.equal(result.site_origin, input.site_origin); assert.match(result.message_id, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await (await request(f.env,input)).json()).message_id, result.message_id);
  assert.deepEqual(Object.keys(result).sort(), ['account','code','message_id','received_at','sent_at','site_origin','status']);
  assert.deepEqual(f.db.prepare('SELECT * FROM raw_mails').all(), before);
});

test('checkpoint avoids reading before the time gate or loading data already present at issuance', async t => {
  const f = strictFixture(t);
  f.insert('OLD001', { sent: f.time() + 10000, received: f.time() + 10000 });
  const origin = { account, site_origin: 'https://example.com' };
  const issued = await (await request(f.env, origin, { path: '/v1/code/checkpoint' })).json();
  const input = { ...origin, checkpoint: issued.checkpoint };
  const initial = f.queries.length;
  assert.equal((await (await request(f.env, input)).json()).status, 'not_found');
  assert.equal(f.queries.length, initial);
  f.advance(20000);
  assert.equal((await (await request(f.env, input)).json()).status, 'not_found');
  assert.equal(f.queries.length, initial + 1);
});

test('checkpoint rejects stored old mail, delayed old originals, missing dates and unrelated senders', async t => {
  const f = strictFixture(t);
  f.insert('OLD001', { sent: f.time()+10000, received: f.time()+10000 });
  const issued = await (await request(f.env, { account, site_origin: 'https://example.com' }, { path:'/v1/code/checkpoint' })).json();
  f.advance(20000);
  f.insert('OLD002', { sent: f.time()-60000 });
  f.insert('NO1234', { date:false });
  f.insert('OTHER1', { sender:'sender@unrelated.example' });
  const input = { account, site_origin:'https://example.com', checkpoint:issued.checkpoint };
  assert.equal((await (await request(f.env,input)).json()).status, 'not_found');
  f.insert('GOOD01', { sender:'mail@transactional.example', text:'Open https://example.com/login' });
  assert.equal((await (await request(f.env,input)).json()).code, 'GOOD01');
});

test('checkpoint never guesses parent domains or different codes across fresh matching messages', async t => {
  const f = strictFixture(t);
  const issued = await (await request(f.env, { account, site_origin:'https://api.example.com' }, { path:'/v1/code/checkpoint' })).json();
  f.advance(10000); f.insert('PAR123', { sender:'sender@example.com' });
  const input = { account, site_origin:'https://api.example.com', checkpoint:issued.checkpoint };
  assert.equal((await (await request(f.env,input)).json()).status, 'not_found');
  f.insert('FIRST1', { sender:'sender@api.example.com' }); f.insert('SECOND2', { sender:'sender@api.example.com' });
  assert.equal((await request(f.env,input)).status, 409);
});

test('checkpoint requires explicitly paired sender and subject when overriding site-link evidence', async t => {
  const f = strictFixture(t);
  const issued = await (await request(f.env,{account,site_origin:'https://api.example.com'},{path:'/v1/code/checkpoint'})).json();
  f.advance(10000); f.insert('048216');
  const input = { account,site_origin:'https://api.example.com',checkpoint:issued.checkpoint };
  assert.equal((await request(f.env,{...input,sender:'sender@example.com'})).status,400);
  assert.equal((await (await request(f.env,{...input,sender:'sender@example.com',subject:'Verification test'})).json()).code,'048216');
});

test('checkpoint cannot be forged, cross-origin, expired, or used with a different account policy', async t => {
  const f = strictFixture(t);
  const issued = await (await request(f.env,{account,site_origin:'https://example.com'},{path:'/v1/code/checkpoint'})).json();
  const input = {account,site_origin:'https://example.com',checkpoint:issued.checkpoint};
  assert.equal((await request(f.env,{...input,site_origin:'https://other.example.com'})).status,400);
  const [nonce,body] = issued.checkpoint.split('.');
  assert.equal((await request(f.env,{...input,checkpoint:nonce+'.'+(body[0]==='A'?'B':'A')+body.slice(1)})).status,400);
  const otherToken='aisz_code_'+'b'.repeat(43);
  f.env.CODE_API_POLICIES=JSON.stringify([{...policy(),id:'112345abcdef',hash:createHash('sha256').update(otherToken).digest('hex')}]);
  assert.equal((await request(f.env,input,{headers:{Authorization:'Bearer '+otherToken}})).status,400);
  f.env.CODE_API_POLICIES=JSON.stringify([policy()]); f.advance(301000);
  assert.equal((await request(f.env,input)).status,400);
});

test('real Worker entry parses MIME, returns only code metadata and never writes', async t=>{
  const {env,db,queries}=environment(t);
  const before=db.prepare('SELECT * FROM raw_mails').all();
  const response=await request(env);
  assert.equal(response.status,200);
  const body=await response.json();
  assert.deepEqual(Object.keys(body).sort(),['account','code','received_at','status']);
  assert.equal(body.code,'048216');assert.equal(body.account,account);
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'),null);
  assert.deepEqual(db.prepare('SELECT * FROM raw_mails').all(),before);
  assert.equal(queries.length,2);
});
test('account-only requests return the latest code, not insertion order or a newer ordinary email', async t => {
  const latest = { ...qqMail('a01Bc2'), created_at: timestamp(now() - 30000) };
  const older = { ...qqMail('048216'), created_at: timestamp(now() - 120000) };
  const receipt = { ...qqMail(), created_at: timestamp(now() - 10000),
    raw: 'From: orders@example.com\r\nTo: ' + account + '\r\nSubject: Receipt\r\n\r\nOrder number: 654321' };
  const { env, db } = environment(t, [latest, older, receipt]);
  const before = db.prepare('SELECT * FROM raw_mails').all();
  const response = await request(env, { account });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.code, 'a01Bc2');
  assert.equal(result.received_at, latest.created_at);
  assert.deepEqual(Object.keys(result).sort(), ['account', 'code', 'received_at', 'status']);
  assert.deepEqual(db.prepare('SELECT * FROM raw_mails').all(), before);
});
test('same-second messages select the latest stored ID deterministically', async t => {
  const time = timestamp(now() - 60000);
  const { env } = environment(t, [
    { ...qqMail('048216'), created_at: time }, { ...qqMail('a01Bc2'), created_at: time },
  ]);
  assert.equal((await (await request(env, { account })).json()).code, 'a01Bc2');
  assert.equal((await (await request(env, baseInput())).json()).code, 'a01Bc2');
});
test('optional filters work independently and full legacy requests stay compatible', async t => {
  const older = { ...qqMail('048216'), created_at: timestamp(now() - 180000) };
  const latest = { ...qqMail('a01Bc2'), created_at: timestamp(now() - 30000) };
  latest.raw = latest.raw.replace('sender@example.com', 'another@example.com')
    .replace('Subject: Verification test', 'Subject: Different login');
  const { env } = environment(t, [older, latest]);
  for (const filters of [{}, { since: new Date(now() - 120000).toISOString() }]) {
    assert.equal((await (await request(env, { account, ...filters })).json()).code, 'a01Bc2');
  }
  for (const filters of [{ sender: ' SENDER@example.com ' }, { subject: ' verification TEST ' },
    { sender: 'sender@example.com', subject: 'Verification test' }, baseInput()]) {
    assert.equal((await (await request(env, { account, ...filters })).json()).code, '048216');
  }
  assert.equal((await (await request(env, { ...baseInput(), since: new Date(now() - 120000).toISOString() })).json()).status, 'not_found');
});
test('omitted, empty and null optional filters use the default recent window', async t => {
  const { env } = environment(t);
  for (const filters of [{}, { sender: '', subject: '  ', since: '' }, { sender: null, subject: null, since: null }]) {
    assert.equal((await (await request(env, { account, ...filters })).json()).code, '048216');
  }
  const old = environment(t, [{ ...qqMail(), created_at: timestamp(now() - 700000) }]);
  assert.equal((await (await request(old.env, { account })).json()).status, 'not_found');
  assert.equal((await (await request(old.env, { account, max_age_seconds: 1200 })).json()).code, '048216');
  assert.equal((await (await request(old.env, { account, max_age_seconds: 1200,
    since: new Date(now() - 300000).toISOString() })).json()).status, 'not_found');
});
test('account-only extraction rejects unlabelled numbers but legacy explicit filters retain their fallback', async t => {
  const row = qqMail();
  row.raw = row.raw.replace('Subject: Verification test', 'Subject: Receipt').replace('Your verification code is: 048216', 'Order number: 048216');
  const { env } = environment(t, [row]);
  assert.equal((await (await request(env, { account })).json()).status, 'not_found');
  assert.equal((await (await request(env, { ...baseInput(), subject: 'Receipt' })).json()).code, '048216');
});
test('missing, forged, expired and revoked tokens fail before database access', async t=>{
  for(const authorization of ['', 'Bearer invalid', 'Bearer eyJhbGci.fake.jwt','Bearer aisz_code_'+'z'.repeat(43)]) {
    const {env,queries}=environment(t);
    assert.equal((await request(env,baseInput(),{headers:{Authorization:authorization}})).status,401);
    assert.equal(queries.length,0);
  }
  for(const changes of [{enabled:false},{expires_at:new Date(now()-1000).toISOString()}]){
    const {env,queries}=environment(t);env.CODE_API_POLICIES=JSON.stringify([{...policy(),...changes}]);
    assert.equal((await request(env)).status,401);assert.equal(queries.length,0);
  }
});
test('tokens cannot override source account or receiving destination', async t=>{
  const {env,queries}=environment(t);
  for(const value of ['other@gmail.com','123456@qq.com.evil.invalid','*',null,[account]]){
    assert.equal((await request(env,{...baseInput(),account:value})).status,403);
  }
  assert.equal((await request(env,{...baseInput(),address:'other@example.com'})).status,400);
  assert.equal((await request(env,{...baseInput(),destination:'other@example.com'})).status,400);
  assert.equal(queries.length,0);
});
test('correctly scoped token cannot retrieve another source, destination or weak attribution', async t=>{
  const row=qqMail();
  const {env}=environment(t,[{...row,source:'999999+auto_=inbox=example.com@qq.com'},
    {...row,address:'elsewhere@example.com'},
    {...row,source:'sender@example.com',raw:row.raw.replace(`X-QQ-AUTO-FWD: ${destination}\r\n`,'')},
    {...row,source:'sender@example.com',raw:row.raw.replace(`X-QQ-AUTO-FWD: ${destination}`,`X-Original-To: ${account}`)}]);
  assert.equal((await (await request(env)).json()).status,'not_found');
  assert.equal((await (await request(env, { account })).json()).status,'not_found');
});
test('local delivery, post-delivery summaries and both account-scoped readers share the same D1 without changing mail', async t => {
  const mail = await localMailWorker({ ENABLE_INBOX_ON_RECEIVE: true }, { emailEvents: true });
  t.after(mail.close);
  const gmail = 'user@gmail.com';
  const googleToken = 'aisz_code_' + 'b'.repeat(43);
  const policies = [
    { ...policy(), destination: inboxAddress },
    { ...policy(), destination: inboxAddress, account: gmail, id: 'fedcba987654',
      hash: createHash('sha256').update(googleToken).digest('hex') },
  ];
  const limiter = { async limit() { return { success: true }; } };
  const env = { DB: mail.db, CODE_API_POLICIES: JSON.stringify(policies), TOKEN_LIMITER: limiter, IP_LIMITER: limiter };
  const envelope = inboxAddress.replace('@', '=');
  const samples = [
    { from: `123456+auto_=${envelope}@qq.com`, to: account, code: '048216', auth: token,
      headers: [`X-QQ-AUTO-FWD: ${inboxAddress}`] },
    { from: `user+caf_=${envelope}@gmail.com`, to: gmail, code: 'a01Bc2', auth: googleToken,
      headers: [`Delivered-To: ${gmail}`, `X-Forwarded-To: ${inboxAddress}`, `X-Forwarded-For: ${gmail} ${inboxAddress}`] },
  ];
  for (const sample of samples) {
    const params = new URLSearchParams({ from: sample.from, to: inboxAddress, format: 'json' });
    const response = await mail.mf.dispatchFetch('http://localhost/cdn-cgi/local/email?' + params, {
      method: 'POST', headers: { 'Content-Type': 'message/rfc822' },
      body: [`Message-ID: <${sample.to}>`, 'From: sender@example.com', `To: ${sample.to}`, ...sample.headers,
        'Subject: Verification test', 'Content-Type: text/plain; charset=utf-8', '',
        'Your verification code is: ' + sample.code].join('\r\n'),
    });
    assert.equal((await response.json()).outcome, 'ok');
  }
  const page = await (await mail.request('/admin/inbox/query', { sync: false })).json();
  assert.equal(page.pending, 0);
  assert.deepEqual(page.results.map(row => [row.forwarding_account, row.account_method, row.is_unread]),
    [[gmail, 'forwarded-for', 1], [account, 'qq-envelope', 1]]);
  const originals = async () => (await mail.db.prepare('SELECT * FROM raw_mails ORDER BY id').all()).results;
  const before = await originals();
  assert.equal(before.length, 2);
  for (const sample of samples) {
    const options = { headers: { Authorization: 'Bearer ' + sample.auth } };
    const body = { account: sample.to };
    for (const filters of [body, { ...baseInput(), ...body }]) {
      const response = await request(env, filters, options);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).code, sample.code);
    }
    assert.equal((await request(env, { account: sample.to === gmail ? account : gmail }, options)).status, 403);
  }
  assert.deepEqual(await originals(), before);
});

test('Gmail forwarding pair has its own token scope', async t=>{
  const gmail='user@gmail.com';const row=qqMail('a01Bc2');
  row.source='user+caf_=inbox=example.com@gmail.com';
  row.raw=row.raw.replace(`To: ${account}\r\nX-QQ-AUTO-FWD: ${destination}`,`To: ${gmail}\r\nDelivered-To: ${gmail}\r\nX-Forwarded-To: ${destination}\r\nX-Forwarded-For: ${gmail} ${destination}`);
  const {env}=environment(t,[row]);
  assert.equal((await (await request(env)).json()).status,'not_found');
  env.CODE_API_POLICIES=JSON.stringify([{...policy(),account:gmail}]);
  assert.equal((await (await request(env,{...baseInput(),account:gmail})).json()).code,'a01Bc2');
  assert.equal((await (await request(env,{account:gmail})).json()).code,'a01Bc2');
});
test('minimal requests skip newer mail from other accounts, destinations and the future', async t => {
  const own = { ...qqMail('a01Bc2'), created_at: timestamp(now() - 90000) };
  const other = { ...qqMail('654321'), created_at: timestamp(now() - 10000),
    source: '999999+auto_=inbox=example.com@qq.com' };
  const { env } = environment(t, [own, other, { ...qqMail(), address: 'other@example.com' },
    { ...qqMail(), created_at: timestamp(now() + 60000) }]);
  assert.equal((await (await request(env, { account })).json()).code, 'a01Bc2');
  assert.equal((await request(env, { account: '999999@qq.com' })).status, 403);
});
test('old mail, future mail, wrong sender and wrong subject cannot supply a code', async t=>{
  const row=qqMail();
  const {env}=environment(t,[{...row,created_at:timestamp(now()-700000)},
    {...row,created_at:timestamp(now()+60000)},
    {...row,raw:row.raw.replace('sender@example.com','wrong@example.com')},
    {...row,raw:row.raw.replace('Subject: Verification test','Subject: unrelated')}]);
  assert.equal((await (await request(env,{...baseInput(),since:new Date(now()-1000000).toISOString()})).json()).status,'not_found');
});
test('max age and request-since independently exclude older codes', async t=>{
  const {env}=environment(t,[{...qqMail(),created_at:timestamp(now()-180000)}]);
  assert.equal((await (await request(env,{...baseInput(),max_age_seconds:60})).json()).status,'not_found');
  assert.equal((await (await request(env,{...baseInput(),since:new Date(now()-60000).toISOString()})).json()).status,'not_found');
});
test('a legacy subject reference does not compete with an explicit body code', async t => {
  const subject = 'Aisz delivery 683937 QQ1';
  for (const code of ['480291', 'P7N2Q9']) {
    const row = qqMail(code);
    row.raw = row.raw.replace('Subject: Verification test', 'Subject: ' + subject);
    const { env } = environment(t, [row]);
    for (const input of [{ account }, { ...baseInput(), subject }]) {
      const response = await request(env, input);
      assert.equal(response.status, 200);
      assert.equal((await response.json()).code, code);
    }
    if (code === 'P7N2Q9') {
      const result = await (await request(env, { ...baseInput(), subject, format: 'numeric' })).json();
      assert.equal(result.status, 'not_found');
    }
  }
});

test('legacy subject-only numbers, conflicting labelled subjects and competing body codes retain their meanings', async t => {
  for (const [subject, body, status] of [
    ['Reference 683937', 'Message without a cue', 200],
    ['Verification code 683937', 'Your verification code is 480291', 409],
    ['Reference 683937', 'Your verification code is 480291 or 394605', 409],
  ]) {
    const row = qqMail();
    row.raw = row.raw.replace('Subject: Verification test', 'Subject: ' + subject)
      .replace('Your verification code is: 048216', body);
    const { env } = environment(t, [row]);
    const response = await request(env, { ...baseInput(), subject });
    assert.equal(response.status, status);
    if (status === 200) assert.equal((await response.json()).code, '683937');
  }
});

test('different codes in the latest email fail closed without falling back to an older code', async t=>{
  const latest = { ...qqMail('a01Bc2\nYour verification code is: 654321'), created_at: timestamp(now()-10000) };
  const {env}=environment(t,[qqMail('048216'),latest]);
  for (const input of [baseInput(), {account}]) {
    const response=await request(env,input);assert.equal(response.status,409);
    assert.deepEqual(await response.json(),{status:'ambiguous'});
  }
});
test('invalid body, filters, formats and timestamps never reach the database', async t=>{
  const {env,queries}=environment(t);
  const cases=[{since:'2026-01-01T00:00:00Z'},{since:new Date(now()+60000).toISOString()},
    {since:timestamp(now())},{sender:'invalid'},{subject:'x'.repeat(201)},{max_age_seconds:0},{max_age_seconds:1801},
    ...['sender','subject','since'].flatMap(key => [false, 12, [], {}].map(value => ({[key]:value}))),
    {digits:3},{digits:13},{format:['auto']},{format:'bad'}];
  for(const value of cases) assert.equal((await request(env,{...baseInput(),...value})).status,400,JSON.stringify(value));
  assert.equal((await request(env,null,{body:'{'})).status,400);
  assert.equal((await request(env,null,{body:'x'.repeat(4097)})).status,413);
  assert.equal((await request(env,baseInput(),{headers:{'Content-Type':'text/plain'}})).status,415);
  assert.equal(queries.length,0);
});
test('PowerShell round-trip timestamps are accepted', async t=>{
  const {env}=environment(t);const since=new Date(now()-300000).toISOString().replace(/\.\d{3}Z$/,'.1234567Z');
  assert.equal((await request(env,{...baseInput(),since})).status,200);
});
test('rate limiting and missing bindings fail closed without mail queries', async t=>{
  for(const name of ['IP_LIMITER','TOKEN_LIMITER']){
    const {env,queries}=environment(t);env[name]={async limit(){return {success:false};}};
    const response=await request(env);assert.equal(response.status,429);assert.equal(response.headers.get('retry-after'),'60');assert.equal(queries.length,0);
  }
  const {env,queries}=environment(t);delete env.TOKEN_LIMITER;
  assert.equal((await request(env)).status,503);assert.equal(queries.length,0);
});
test('scan limits return no partial code and decompression is bounded', async t=>{
  const tooMany=environment(t,Array.from({length:51},()=>qqMail()));
  assert.equal((await request(tooMany.env)).status,422);
  assert.equal(tooMany.queries.length,1);
  const oversized=environment(t,[{...qqMail(),raw:'x'.repeat(1024*1024+1)}]);
  assert.equal((await request(oversized.env)).status,422);
  const compressed=environment(t,[{...qqMail(),raw:null,raw_blob:gzipSync('x'.repeat(1024*1024+1))}]);
  assert.equal((await request(compressed.env)).status,422);
});
test('compressed HTML-only and numeric-cell messages use the shared extractor', async t=>{
  for(const [body,expected] of [['Your code: QZRVKJTXNP','QZRVKJTXNP'],['验证码：0 4 8 2 1 6','048216']]){
    const row=qqMail();row.raw=row.raw.replace('text/plain','text/html').replace('Your verification code is: 048216',`<p>${body}</p>`);
    const {env}=environment(t,[{...row,raw:null,raw_blob:gzipSync(row.raw)}]);
    assert.equal((await (await request(env)).json()).code,expected);
    assert.equal((await (await request(env,{account})).json()).code,expected);
  }
});
test('route surface has no raw mail, admin, send, list or token-in-query access', async t=>{
  const {env,queries}=environment(t);
  for(const path of ['/api/parsed_mails','/admin/mails','/api/send_mail','/tokens','/']){
    assert.equal((await request(env,baseInput(),{path,method:'GET'})).status,404);
  }
  assert.equal((await request(env,baseInput(),{method:'GET'})).status,405);
  assert.equal((await request(env,baseInput(),{method:'OPTIONS'})).status,405);
  assert.equal((await request(env,baseInput(),{path:'/v1/code?token='+token,headers:{Authorization:''}})).status,401);
  assert.equal((await request(env,baseInput(),{path:'/health',method:'GET'})).status,200);
  assert.equal(queries.length,0);
});
test('unexpected errors expose neither token, SQL nor message content', async t=>{
  const {env}=environment(t);env.DB.prepare=()=>{throw new Error('SECRET SQL '+token);};
  const logs=[];t.mock.method(console,'error',(...args)=>logs.push(args));
  const response=await request(env);assert.equal(response.status,500);
  assert.deepEqual(await response.json(),{status:'internal_error'});
  assert.deepEqual(logs,[['Code API request failed']]);
});
