import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Use the build tool already pinned by Wrangler. Exercise the real email entry,
// storage query and stop condition while isolating external notification services.
const require = createRequire(realpathSync(fileURLToPath(new URL('../worker/node_modules/wrangler/package.json', import.meta.url))));
const { build } = require('esbuild');
const mocks = {
  'mimetext': 'export const createMimeMessage = () => { throw Error("not used by inbound mail"); };',
  '../utils': 'export const getBooleanValue = v => v === true || v === "true"; export const normalizeAddressDomain = v => v; export const getJsonSetting = async () => null;',
  '../gzip': 'export const compressText = async () => { throw Error("not enabled"); };',
  '../inbox/projection': 'export const indexMessages = async () => { throw Error("not enabled"); };',
  '../telegram_api': 'export const sendMailToTelegram = async () => globalThis.mailEffects.push("telegram");',
  './auto_reply': 'export const auto_reply = async () => globalThis.mailEffects.push("reply");',
  './black_list': 'export const isBlocked = async () => false;',
  '../common': 'export const triggerWebhook = async () => globalThis.mailEffects.push("webhook"); export const triggerAnotherWorker = async () => globalThis.mailEffects.push("worker");',
  '../utils/mail_parser': 'export const commonParseMail = async () => ({ text: "test" });',
  './check_junk': 'export const check_if_junk_mail = async () => false;',
  './check_attachment': 'export const remove_attachment_if_need = async () => {};',
  '../mail_ai_processing/ai_extract': 'export const extractEmailInfo = async () => { globalThis.mailEffects.push("ai"); return null; };',
  './forward': 'export const forwardEmail = async () => { globalThis.mailEffects.push("forward"); return { deleteOriginal: false }; };',
};
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../worker/src/email/index.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{ name: 'isolated-email-services', setup(builder) {
    builder.onResolve({ filter: /.*/ }, args => {
      if (Object.hasOwn(mocks, args.path)) return { path: args.path, namespace: 'email-test' };
    });
    builder.onLoad({ filter: /.*/, namespace: 'email-test' }, args => ({ contents: mocks[args.path], loader: 'js' }));
  } }],
});
let email;
try {
  ({ email } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`));
} catch (error) {
  throw new Error(`Email test bundle could not load: ${error.message}`);
}

for (const outcome of ['stored', 'failed', 'exception']) {
  test(`email entry: ${outcome} storage result`, async () => {
    globalThis.mailEffects = [];
    const rejects = [];
    const raw = 'From: test@example.invalid\r\nTo: inbox@example.invalid\r\nSubject: Unit test\r\n\r\nVerification: 123456';
    const message = { from: 'test@example.invalid', to: 'inbox@example.invalid',
      raw: new Response(raw).body, rawSize: raw.length,
      headers: new Headers({ 'Message-ID': '<unit@example.invalid>' }),
      setReject: reason => rejects.push(reason) };
    const writes = [];
    const env = { DB: { prepare(sql) {
      assert.match(sql, /^INSERT INTO raw_mails/);
      return { bind(...args) { writes.push(args); return { async run() {
        if (outcome === 'exception') throw new Error('D1 unavailable');
        return { success: outcome === 'stored', meta: { last_row_id: 42 } };
      } }; } };
    } } };
    await email(message, env, {});
    assert.equal(writes.length, 1);
    assert.equal(writes[0][1], 'inbox@example.invalid');
    assert.equal(writes[0][2], raw);
    if (outcome === 'stored') {
      assert.deepEqual(rejects, []);
      assert.deepEqual(globalThis.mailEffects, ['forward', 'ai', 'telegram', 'webhook', 'worker', 'reply']);
    } else {
      assert.equal(rejects.length, 1);
      assert.deepEqual(globalThis.mailEffects, []);
    }
    delete globalThis.mailEffects;
  });
}
