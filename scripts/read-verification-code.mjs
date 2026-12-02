import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import { selectCode } from '../shared/verification-code.mjs';
export { selectCode } from '../shared/verification-code.mjs';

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
      subject: { type: 'string' }, since: { type: 'string' }, digits: { type: 'string' },
    } });
    const result = await readCode({ ...values, digits: values.digits === undefined ? undefined : Number(values.digits) });
    console.log(JSON.stringify(result));
    if (result.status !== 'found') process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({ status: 'error', message: error.message }));
    process.exitCode = 1;
  }
}
