import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = name => readFile(new URL(name, import.meta.url), 'utf8');
const html = await read('./public/index.html');
const css = await read('./public/styles.css');
const headers = await read('./public/_headers');
const config = await read('./wrangler.toml');

test('only the two intended HTTPS applications are linked externally', () => {
  const links = [...html.matchAll(/<a\b[^>]*href="(https:[^"]+)"[^>]*>/g)];
  assert.deepEqual(links.map(match => match[1]), [
    'https://mail.aisz.mom/admin', 'https://vault.aisz.mom/#/vault',
  ]);
  for (const [tag, href] of links) {
    assert.match(tag, /target="_blank"/);
    assert.match(tag, /rel="noopener noreferrer"/);
    assert.match(tag, /aria-label="[^"]+"/);
    assert.equal(new URL(href).search, '');
  }
});

test('portal has no credential forms, scripts, embeds or external dependencies', () => {
  assert.doesNotMatch(html, /<(script|iframe|form|input|object|embed)\b/i);
  assert.doesNotMatch(html, /\son\w+=|style=|\.clixml|cfut_|@qq\.com|Bearer /i);
  assert.doesNotMatch(html + css, /(?:src|href)="\/\/|@import|url\(\s*["']?https?:/i);
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<meta name="viewport"/);
});

test('headers disallow scripts, connections and framing', () => {
  for (const rule of ["script-src 'none'", "connect-src 'none'", "frame-ancestors 'none'", "form-action 'none'"]) {
    assert.ok(headers.includes(rule));
  }
  assert.match(headers, /Referrer-Policy: no-referrer/);
  assert.match(headers, /X-Robots-Tag: noindex, nofollow/);
});

test('static deployment uses only the hub domain and no database or secrets', () => {
  assert.match(config, /name = "aisz-hub"/);
  assert.match(config, /pattern = "hub\.aisz\.mom"/);
  assert.doesNotMatch(config, /\bbinding\b|\bd1_databases\b|\bsecrets\b|\bmain\s*=/);
  assert.match(config, /workers_dev = false/);
  assert.match(config, /preview_urls = false/);
});

test('mobile and reduced motion styles preserve keyboard navigation', () => {
  assert.match(css, /max-width: 680px/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /:focus-visible/);
  assert.match(html, /<summary>/);
});
