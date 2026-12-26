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

function extractCodes(content, digits, format, allowNumericFallback, preferBody) {
  // Links and email addresses are not code evidence. Never execute mail HTML.
  const text = content.replace(/https?:\/\/\S+|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, ' ');
  const codes = new Set();
  let hasExplicitCode = false;
  const cue = '(?:\\b(?:verification|security|authentication|login|sign[- ]?in|one[- ]?time|2fa)\\s+(?:code|password)\\b|\\byour\\s+code\\b|^code\\b|\\bOTP\\b|\\u9a8c\\u8bc1(?:\\u4ee3)?\\u7801|\\u6821\\u9a8c\\u7801|\\u52a8\\u6001\\u7801|\\u5b89\\u5168(?:\\u4ee3)?\\u7801|\\u4e00\\u6b21\\u6027\\u4ee3\\u7801)';
  const separator = '[\\s:\\uFF1A=\\uFF0C,\\u3002.!\\uFF01*`"\'\\u201c\\u201d\\u2018\\u2019-]{0,24}';
  const bridge = '(?:(?:is\\b|\\u4e3a|\\u662f|\\u5b8c\\u6210\\u9a8c\\u8bc1|\\u4ee5\\u5b8c\\u6210\\u90ae\\u7bb1\\u6ce8\\u518c)|of[ \\t]+[A-Za-z][A-Za-z0-9 ._-]{0,39}(?=[:\\uFF1A]))?';
  const compact = '[A-Za-z0-9]{4,12}(?![A-Za-z0-9_-])';
  // Digit cells can become spaces/newlines in text. Never join unrelated numbers
  // or take the first six digits of a longer sequence.
  const spaced = '[0-9](?:\\s+[0-9]){3,11}(?![A-Za-z0-9_]|\\s+[0-9](?![0-9]))';
  // Look ahead at the token so a heading cannot consume a second cue in the body.
  const prefix = new RegExp(`${cue}${separator}${bridge}${separator}(?=(${spaced}|${compact}))`, 'gim');
  const suffix = new RegExp(`(?<![A-Za-z0-9_-])(${compact})${separator}is\\s+your\\s+(?:verification|security|login)\\s+code\\b`, 'gi');
  for (const pattern of [prefix, suffix]) {
    for (const match of text.matchAll(pattern)) {
      const code = match[1].replace(/\s/g, '');
      if (/[0-9]/.test(code) || /^[A-Z]{10}$/.test(code)) hasExplicitCode = true;
      if (digits !== undefined && code.length !== digits) continue;
      const numeric = /^[0-9]+$/.test(code);
      const letters = /^[A-Za-z]+$/.test(code);
      if (format === 'numeric' && !numeric) continue;
      if (format === 'mixed' && (numeric || letters)) continue;
      if (format === 'letters' && !letters) continue;
      // The observed registrar template uses ten uppercase letters. Other
      // alphabetic formats require explicit opt-in, not guessing ordinary words.
      if (format === 'auto' && letters && !/^[A-Z]{10}$/.test(code)) continue;
      codes.add(code);
    }
  }
  if (allowNumericFallback && (format === 'auto' || format === 'numeric')) {
    // Legacy requests also scan bare numbers. A reference in an unlabelled
    // subject is not another code if the body contains a labelled one.
    const split = text.indexOf('\n');
    const skipSubject = preferBody && hasExplicitCode && split >= 0
      && !new RegExp(cue, 'i').test(text.slice(0, split));
    const fallback = skipSubject ? text.slice(split + 1) : text;
    for (const code of fallback.match(new RegExp(`(?<![A-Za-z0-9_])[0-9]{${digits ?? 6}}(?![A-Za-z0-9_])`, 'g')) || []) codes.add(code);
  }
  return [...codes];
}

function collectCodeCandidates(messages, { address, sender, subject, since, digits, account, format = 'auto', allowNumericFallback = true }, preferBody = false) {
  const cutoff = Date.parse(since);
  if (!address || !Number.isFinite(cutoff)
      || (sender !== undefined && (typeof sender !== 'string' || !sender))
      || (subject !== undefined && (typeof subject !== 'string' || !subject))
      || !/(Z|[+-]\d\d:\d\d)$/.test(since)
      || (digits !== undefined && (!Number.isInteger(digits) || digits < 4 || digits > 12))
      || !['auto', 'numeric', 'mixed', 'letters'].includes(format)) {
    throw new Error('Require address, timezone-qualified since, valid optional filters, length 4-12, and format auto/numeric/mixed/letters');
  }
  const seen = new Set();
  const candidates = [];
  for (const mail of messages) {
    if (seen.has(mail.id)) continue;
    seen.add(mail.id);
    if (account && (mail.account_status !== 'identified'
        || mail.forwarding_account?.toLowerCase() !== account.toLowerCase())) continue;
    if ((mail.address || mail.to || '').toLowerCase() !== address.toLowerCase()
        || (sender !== undefined && senderAddress(mail.sender) !== sender.toLowerCase())
        || (subject !== undefined && !String(mail.subject || '').toLowerCase().includes(subject.toLowerCase()))
        || !(receivedAt(mail.created_at) >= cutoff)) continue;
    // Prefer plaintext; HTML-only messages use inert text extraction.
    const content = `${mail.subject || ''}\n${mailText(mail)}`;
    const codes = extractCodes(content, digits, format, allowNumericFallback, preferBody);
    for (const code of codes) candidates.push({ code, mail_id: mail.id, received_at: mail.created_at });
  }
  return candidates;
}

function resolveCode(candidates) {
  if (!candidates.length) return { status: 'not_found' };
  if (new Set(candidates.map(item => item.code)).size !== 1) {
    return { status: 'ambiguous', mail_ids: [...new Set(candidates.map(item => item.mail_id))] };
  }
  candidates.sort((a, b) => receivedAt(b.received_at) - receivedAt(a.received_at));
  return { status: 'found', ...candidates[0] };
}

export function selectCode(messages, options) {
  // Keep the local reader's strict filters and cross-message ambiguity behavior.
  if (!options.sender || !options.subject) throw new Error('Require exact sender and subject');
  return resolveCode(collectCodeCandidates(messages, options));
}

export function selectLatestCode(messages, options) {
  const candidates = collectCodeCandidates(messages, options, true);
  candidates.sort((a, b) => receivedAt(b.received_at) - receivedAt(a.received_at)
    || Number(b.mail_id) - Number(a.mail_id));
  if (!candidates.length) return { status: 'not_found' };
  // A resent code supersedes older emails, but conflicting codes in the newest
  // matching email must not be guessed or replaced with an older code.
  return resolveCode(candidates.filter(item => item.mail_id === candidates[0].mail_id));
}
