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

export function selectCode(messages, { address, sender, subject, since, digits = 6, account }) {
  const cutoff = Date.parse(since);
  if (!address || !sender || !subject || !Number.isFinite(cutoff)
      || !/(Z|[+-]\d\d:\d\d)$/.test(since) || !Number.isInteger(digits)
      || digits < 4 || digits > 8) {
    throw new Error('Require address, exact sender, subject, timezone-qualified since, and 4-8 digits');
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
    // Prefer the plain MIME part; do not execute HTML or follow authentication links.
    const content = `${mail.subject || ''}\n${mail.text || ''}`;
    const codes = [...new Set(content.match(new RegExp(`(?<![0-9])[0-9]{${digits}}(?![0-9])`, 'g')) || [])];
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
