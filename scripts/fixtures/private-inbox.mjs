import { builtinModules, createRequire } from 'node:module';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

// Use Wrangler's locked tools, not a remote account or a database on disk.
const require = createRequire(realpathSync(fileURLToPath(new URL('../../worker/node_modules/wrangler/package.json', import.meta.url))));
const { build } = require('esbuild');
const { Miniflare, convertV4MiniflareOptions } = require('miniflare');
const sql = ['schema', 'aisz-inbox'].map(name =>
  readFileSync(new URL(`../../db/${name}.sql`, import.meta.url), 'utf8')
    .replace(/^--.*$/gm, '').replace(/\s+/g, ' ').trim()
).join(' ').split(';').map(s => s.trim()).filter(Boolean);

export const inboxAddress = 'inbox@in.example.com';
export const testAuth = { 'x-custom-auth': 'local-site', 'x-admin-auth': 'local-admin' };
export const sqlTime = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

let script;
async function bundle() {
  if (script) return script;
  const built = await build({
    entryPoints: [fileURLToPath(new URL('../../worker/src/worker.ts', import.meta.url))],
    bundle: true, write: false, platform: 'browser', format: 'esm',
    mainFields: ['browser', 'module', 'main'], conditions: ['workerd', 'worker', 'browser'],
    external: ['node:*', 'cloudflare:*'],
    plugins: [{ name: 'node-compat', setup(builder) {
      builder.onResolve({ filter: /.*/ }, arg =>
        builtinModules.includes(arg.path) ? { path: 'node:' + arg.path, external: true } : undefined);
    } }],
    banner: { js: "import {createRequire as __createRequire} from 'node:module'; const require = __createRequire('/worker.mjs');" },
  });
  script = built.outputFiles[0].text;
  return script;
}

export async function localMailWorker(overrides = {}, { emailEvents = false } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, modules: true, script: await bundle(),
    unsafeTriggerHandlers: emailEvents,
    compatibilityDate: '2026-11-10', compatibilityFlags: ['nodejs_compat'],
    d1Databases: ['DB'], d1Persist: false, cf: false,
    outboundService: () => new Response('No external services in local tests', { status: 403 }),
    bindings: {
      TITLE: 'Aisz Mail', DEFAULT_LANG: 'zh', DOMAINS: ['in.example.com'],
      ENABLE_PRIVATE_INBOX: true, DISABLE_USER_SYSTEM: true, ENABLE_MAIL_READ_STATUS: true,
      DISABLE_ANONYMOUS_USER_CREATE_EMAIL: true, ENABLE_ADDRESS_PASSWORD: true,
      JWT_SECRET: randomUUID(), PASSWORDS: [testAuth['x-custom-auth']], ADMIN_PASSWORDS: [testAuth['x-admin-auth']],
      ...overrides,
    },
  }));
  try {
    const db = await mf.getD1Database('DB');
    await db.batch(sql.map(statement => db.prepare(statement)));
    await db.prepare('INSERT INTO address (name) VALUES (?)').bind(inboxAddress).run();
    const request = (path, body, headers = testAuth) => mf.dispatchFetch('http://localhost' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { mf, db, request, close: () => mf.dispose() };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

export function seedMail(db, {
  address = inboxAddress, source = 'sender@example.org', raw, blob = null,
  created = sqlTime(), unread = 1, messageId = `<${randomUUID()}@example.org>`,
}) {
  return db.prepare(`INSERT INTO raw_mails (source,address,raw,raw_blob,created_at,is_unread,message_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(source, address, raw ?? null, blob, created, unread, messageId);
}
