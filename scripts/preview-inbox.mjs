import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inboxAddress, localMailWorker, seedMail, sqlTime, testAuth } from './fixtures/private-inbox.mjs';
import { databaseVersion } from './aisz-deploy.mjs';

// Local-only preview: ephemeral D1, invented senders and documents, no account credentials.
const frontend = new URL('../frontend/', import.meta.url);
const require = createRequire(new URL('package.json', frontend));
const { createServer, preview } = await import(pathToFileURL(require.resolve('vite')).href);
const built = process.argv.includes('--built');
const accounts = ['120000@qq.com', 'notes.demo@gmail.com', '320001@qq.com', ''];
const mail = [
  ['林知夏', 'team', '春季刊校样 · 第二轮审阅', '新版校样已经整理好了，这一轮主要调整了目录和插图的位置。', 0],
  ['云端文档', 'docs', '本周协作摘要已生成', '本周团队更新了 12 份文档，新增 8 条评论。', 1],
  ['陈越', 'chen', '周五的摄影展，一起去吗？', '上次说的山海摄影展终于开幕了，周五下班后有时间吗？', 2],
  ['小岛工作室', 'island', '设计素材交付清单（含附件）', '随信附上文件清单，请确认一下最终版本和命名。', 0, 'file'],
  ['Morning Journal', 'journal', 'Notes from the coast', 'A quiet morning, a new sketchbook and a walk beside the sea.', 1],
  ['项目通知', 'updates', '三月迭代计划已更新', '有两项任务调整了截止时间，详情请查看计划。', 0],
  ['城市图书馆', 'library', '借阅到期提醒', '您借阅的《城市与河流》将在下周到期。', 3],
  ['云笺', 'letter', '每月通讯 · 路上的风景', '随这封信一起寄出的是一组新的街道影像。', 1, 'remote'],
  ['顾洋', 'gu', '工作室会议记录', '已整理会议提要，有遗漏的地方请补充。', 2, 'file'],
  ['小岛工作室', 'calendar', '周末读书会报名确认', '已为您和同行伙伴保留座位，周六见。', 1],
  ['竹间书社', 'shop', '订单确认与寄送时间', '您的订单已确认，预计两天内安排寄出。', 0],
  ['档案室', 'archive', '资料归档与检索', '首批资料已经归档，可以按时间或主题查找。', 3],
];
const rich = `<div style="font:15px/1.95 'Segoe UI','Microsoft YaHei',sans-serif;color:#2c3d3a">
  <p style="margin:0 0 16px">你好，</p>
  <p>新版校样已经整理好了，这一轮主要调整了目录和插图的位置。想请你帮忙再看一下这三处：</p>
  <ol style="padding-left:24px">
    <li>卷首语和目录的页码是否对应；</li>
    <li>「沿河而行」这组照片的顺序；</li>
    <li>最后一页的作者介绍和署名。</li>
  </ol>
  <p>有需要修改的地方，直接在校样上批注就好。希望周五下午四点前能收到反馈，方便我们安排下一轮打样。</p>
  <p style="margin-top:28px">谢谢！<br>林知夏<br><span style="color:#697575;font-size:13px">山川编辑室</span></p>
</div>`;
function example(i) {
  const [name, sender, title, preview, index, kind] = mail[i % mail.length];
  const account = accounts[index];
  const from = sender + '@example.org';
  const qq = account.endsWith('@qq.com');
  const source = qq ? account.replace('@', '+auto_=' + inboxAddress.replace('@', '=') + '@') : from;
  const suffix = i >= mail.length ? ' · ' + Math.floor(i / mail.length) : '';
  const headers = [
    `From: ${name} <${from}>`, `To: ${account || inboxAddress}`,
    `Subject: ${i === 28 ? '远山计划' : title + suffix}`, 'MIME-Version: 1.0',
  ];
  if (qq) headers.push('X-QQ-AUTO-FWD: ' + inboxAddress);
  else if (account) headers.push('X-Forwarded-For: ' + account + ' ' + inboxAddress, 'X-Forwarded-To: ' + inboxAddress);
  const text = 'Content-Type: text/plain; charset=utf-8\r\n\r\n' + preview;
  let body = text;
  if (!i) {
    body = `Content-Type: multipart/alternative; boundary="alt"\r\n\r\n--alt\r\n${text}\r\n\r\n请在周五前发来反馈。\r\n--alt\r\nContent-Type: text/html; charset=utf-8\r\n\r\n${rich}\r\n--alt--`;
  } else if (kind === 'file') {
    body = `Content-Type: multipart/mixed; boundary="demo"\r\n\r\n--demo\r\n${text}\r\n--demo\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Disposition: attachment; filename="checklist.txt"\r\n\r\nSample document\r\n--demo--`;
  } else if (kind === 'remote') {
    body = `Content-Type: text/html; charset=utf-8\r\n\r\n<p>${preview}</p><img alt="Sample" src="https://images.example.invalid/example.jpg">`;
  }
  const minutes = [4, 24, 48, 70, 98, 123, 174, 256][i] ?? (i - 7) ** 2 * 73;
  return { source, raw: headers.join('\r\n') + '\r\n' + body,
    created: sqlTime(Date.now() - minutes * 60000), unread: i < 18 && i % 3 !== 2 ? 1 : 0 };
}
async function populate(worker) {
  const { db, request } = worker;
  await db.prepare("INSERT INTO settings (key, value) VALUES ('admin-config:d1_storage_plan','free'), ('db_version',?)")
    .bind(databaseVersion).run();
  const backlog = process.argv.includes('--backlog') ? 937 : 0;
  if (backlog) {
    // Keep the newest demo items readable while exercising a long catch-up.
    const sample = example(36);
    await db.prepare(`WITH RECURSIVE ids(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM ids WHERE n < ?)
      INSERT INTO raw_mails (source,address,raw,message_id,is_unread,created_at)
      SELECT ?, ?, ? || n, 'demo-' || n, 0, ? FROM ids`)
      .bind(backlog, sample.source, inboxAddress, sample.raw, sample.created).run();
  }
  await db.batch(Array.from({ length: 36 }, (_, i) => seedMail(db, example(35 - i))));
  for (const [index, label] of ['工作邮箱', '个人邮箱', '备用邮箱'].entries()) {
    const result = await request('/admin/forwarding_accounts', { address: inboxAddress, source: accounts[index], label });
    if (!result.ok) throw new Error('Could not set up sample accounts');
  }
  for (let i = 0; i < 3; i++) {
    const response = await request('/admin/inbox/query', { sync: true });
    if (!response.ok) throw new Error('Could not index sample mail');
    await response.json();
  }
  await db.prepare('UPDATE aisz_inbox SET starred = 1 WHERE mail_id - ? IN (35,32,28,13,8)').bind(backlog).run();
}

const worker = await localMailWorker();
let server;
async function shutdown() {
  await server?.close();
  await worker.close();
}
try {
  await populate(worker);
  const url = await worker.mf.ready;
  const serverOptions = {
    host: '127.0.0.1', port: 5197, strictPort: true,
    proxy: { '^/(open_api|admin|api|user_api)/.+': { target: url.origin, changeOrigin: true } },
  };
  const config = {
    root: fileURLToPath(frontend), envFile: false,
    configFile: fileURLToPath(new URL('vite.config.js', frontend)),
    define: { 'import.meta.env.VITE_API_BASE': '""', 'import.meta.env.VITE_DEFAULT_LANG': '"zh"' },
    logLevel: 'warn',
    server: serverOptions,
    preview: {
      ...serverOptions,
      headers: {
        'Content-Security-Policy': "connect-src 'self'; img-src 'self' blob: data:; form-action 'self'; object-src 'none'",
        'Cache-Control': 'no-store',
      },
    },
  };
  server = built ? await preview(config) : await createServer(config);
  if (!built) await server.listen();
  console.log('Local example: http://127.0.0.1:5197/admin');
  console.log('Preview credentials only:', testAuth['x-custom-auth'], 'then', testAuth['x-admin-auth']);
  const stop = () => shutdown().then(() => process.exit(0));
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  if (process.stdin.isTTY) {
    console.log('Enter q to stop the local preview.');
    process.stdin.on('data', data => { if (data.toString().trim() === 'q') stop(); });
  }
} catch (error) {
  await shutdown();
  throw error;
}
