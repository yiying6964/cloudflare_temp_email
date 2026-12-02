import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

function receivedAt(value) {
  if (typeof value !== 'string') return NaN;
  return Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)
    ? value.replace(' ', 'T') + 'Z' : value);
}

function senderAddress(value = '') {
  const match = value.trim().match(/<([^<>]+)>$/);
  return (match ? match[1] : value).trim().toLowerCase();
}

function mailText(mail) {
  if (typeof mail.text === 'string' && mail.text.trim()) return mail.text;
  if (typeof mail.html !== 'string') return '';
  // Text extraction only, not an HTML renderer or sanitizer. No network or DOM.
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return mail.html.replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<(script|style|template|head)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    .replace(/<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g, tag => /^<\/?(?:p|div|br|li|tr|td|h[1-6])\b/i.test(tag) ? '\n' : '')
    .replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, name) => {
      if (!name.startsWith('#')) return entities[name.toLowerCase()];
      const value = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : ' ';
    });
}

function extractCodes(content, digits, format) {
  // Links and email addresses are not code evidence. Never execute mail HTML.
  const text = content.replace(/https?:\/\/\S+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ');
  const token = `[A-Za-z0-9]{${digits}}`;
  const codes = new Set();
  if (format !== 'mixed') {
    for (const code of text.match(new RegExp(`(?<![A-Za-z0-9_])[0-9]{${digits}}(?![A-Za-z0-9_])`, 'g')) || []) codes.add(code);
  }
  if (format !== 'numeric') {
    const cue = '(?:\\b(?:verification|security|authentication|login|sign[- ]?in|one[- ]?time)\\s+(?:code|password)\\b|\\byour\\s+code\\b|^code\\b|\\u9a8c\\u8bc1\\u7801|\\u6821\\u9a8c\\u7801|\\u52a8\\u6001\\u7801|\\u5b89\\u5168\\u7801)';
    const separator = '[\\s:：=，,。.!！*`"\u201c\u201d\u2018\u2019-]{0,16}';
    const prefix = new RegExp(`${cue}${separator}(?:(?:is\\b|\\u4e3a|\\u662f)${separator})?(${token})(?![A-Za-z0-9_])`, 'gim');
    const suffix = new RegExp(`(?<![A-Za-z0-9_])(${token})${separator}(?:is\\s+your\\s+(?:verification|security|login)\\s+code\\b)`, 'gi');
    for (const pattern of [prefix, suffix]) {
      for (const match of text.matchAll(pattern)) {
        if (/[A-Za-z]/.test(match[1]) && /[0-9]/.test(match[1])) codes.add(match[1]);
      }
    }
  }
  return [...codes];
}

export function selectCode(messages, { address, sender, subject, since, digits = 6, account, format = 'auto' }) {
  const cutoff = Date.parse(since);
  if (!address || !sender || !subject || !Number.isFinite(cutoff)
      || !/(Z|[+-]\d\d:\d\d)$/.test(since) || !Number.isInteger(digits)
      || digits < 4 || digits > 8 || !['auto', 'numeric', 'mixed'].includes(format)) {
    throw new Error('Require address, exact sender, subject, timezone-qualified since, length 4-8, and format auto/numeric/mixed');
  }
  const seen = new Set();
  const candidates = [];
  for (const mail of messages) {
    if (seen.has(mail.id)) continue;
    seen.add(mail.id);
    if (account && (mail.account_status !== 'identified'
        || mail.forwarding_account?.toLowerCase() !== account.toLowerCase())) continue;
    if ((mail.address || mail.to || '').toLowerCase() !== address.toLowerCase()
        || senderAddress(mail.sender) !== sender.toLowerCase()
        || !String(mail.subject || '').toLowerCase().includes(subject.toLowerCase())
        || !(receivedAt(mail.created_at) >= cutoff)) continue;
    // Prefer plaintext; HTML-only messages use inert text extraction.
    const content = `${mail.subject || ''}\n${mailText(mail)}`;
    const codes = extractCodes(content, digits, format);
    for (const code of codes) candidates.push({ code, mail_id: mail.id, received_at: mail.created_at });
  }
  if (!candidates.length) return { status: 'not_found' };
  if (new Set(candidates.map(item => item.code)).size !== 1) {
    return { status: 'ambiguous', mail_ids: [...new Set(candidates.map(item => item.mail_id))] };
  }
  candidates.sort((a, b) => receivedAt(b.received_at) - receivedAt(a.received_at));
  return { status: 'found', ...candidates[0] };
}

export async function readCode(options, env = process.env) {
  const base = new URL(env.MAIL_API_BASE || 'https://mail.aisz.mom');
  if (base.protocol !== 'https:' || base.username || base.password) throw new Error('Require an HTTPS API origin');
  if (!env.MAIL_ADDRESS_JWT || !env.MAIL_SITE_PASSWORD) throw new Error('Missing mailbox credentials');
  const headers = {
    Authorization: `Bearer ${env.MAIL_ADDRESS_JWT}`,
    'x-custom-auth': env.MAIL_SITE_PASSWORD,
  };
  const messages = [];
  let total;
  for (let offset = 0; offset < 1000; offset += 100) {
    const url = new URL(`/api/parsed_mails?limit=100&offset=${offset}`, base);
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Mail API HTTP ${response.status}; check credentials or retry later`);
    const page = await response.json();
    if (!Array.isArray(page.results)) throw new Error('Invalid mail API response');
    if (offset === 0 && Number.isFinite(page.count)) total = page.count;
    messages.push(...page.results);
    if (page.results.length < 100 || (total !== undefined && messages.length >= total)) {
      return selectCode(messages, options);
    }
  }
  return { status: 'scan_limit', message: 'Archive exceeds the bounded scan; no code selected' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: {
      address: { type: 'string' }, sender: { type: 'string' },
      account: { type: 'string' },
      format: { type: 'string', default: 'auto' },
      subject: { type: 'string' }, since: { type: 'string' }, digits: { type: 'string', default: '6' },
    } });
    const result = await readCode({ ...values, digits: Number(values.digits) });
    console.log(JSON.stringify(result));
    if (result.status !== 'found') process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({ status: 'error', message: error.message }));
    process.exitCode = 1;
  }
}
