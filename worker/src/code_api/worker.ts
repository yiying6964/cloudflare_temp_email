import PostalMime from 'postal-mime';
import { identifyForwardingAccount } from '../utils/forwarding_account';
import { selectLatestCode } from '../../../shared/verification-code.mjs';
import { createCheckpoint, openCheckpoint, messageIdentity, matchesSite, siteOrigin } from './checkpoint';

type Policy = { id: string; hash: string; account: string; destination: string; expires_at: string; enabled: boolean };
type CodeEnv = { DB: D1Database; CODE_API_POLICIES: string; TOKEN_LIMITER: RateLimit; IP_LIMITER: RateLimit };
type MailRow = { id: number; source: string; address: string; raw: string | null; raw_blob?: number[]; created_at: string };
const MAX_ROWS = 50;
const MAX_BYTES = 1024 * 1024;
const MAX_WINDOW_SECONDS = 1800;
const emailAddress = (value: unknown): value is string => typeof value === 'string'
    && value.length <= 254 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
const isoTime = (value: unknown): value is string => typeof value === 'string'
    && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    && Number.isFinite(Date.parse(value));
const sqlTime = (value: number) => new Date(value).toISOString().slice(0, 19).replace('T', ' ');
const optionalText = (value: unknown): string | undefined => typeof value === 'string' ? value.trim() || undefined : undefined;

export function parsePolicies(value: string): Policy[] {
    const policies: Policy[] = JSON.parse(value);
    if (!Array.isArray(policies) || policies.length > 200) throw new Error('Invalid policies');
    const hashes = new Set();
    const ids = new Set();
    for (const policy of policies) {
        if (!policy || !/^[a-f0-9]{64}$/.test(policy.hash) || !/^[a-f0-9]{12}$/.test(policy.id)
            || !emailAddress(policy.account) || !emailAddress(policy.destination)
            || policy.account !== policy.account.toLowerCase() || policy.destination !== policy.destination.toLowerCase()
            || policy.account === policy.destination || !isoTime(policy.expires_at)
            || typeof policy.enabled !== 'boolean' || hashes.has(policy.hash) || ids.has(policy.id)) throw new Error('Invalid policy');
        hashes.add(policy.hash);
        ids.add(policy.id);
    }
    return policies;
}

function json(value: object, status = 200, retryAfter?: number): Response {
    const headers: Record<string, string> = { 'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (retryAfter) headers['Retry-After'] = String(retryAfter);
    return new Response(JSON.stringify(value), { status, headers });
}

class ScanLimit extends Error {}
async function boundedBytes(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > limit) { await reader.cancel(); throw new ScanLimit(); }
            chunks.push(value);
        }
    } finally { reader.releaseLock(); }
    const combined = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { combined.set(chunk, offset); offset += chunk.length; }
    return combined;
}

async function handle(request: Request, env: CodeEnv): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (!['/v1/code', '/v1/code/checkpoint', '/health'].includes(path)) return json({ status: 'route_not_found' }, 404);
    if ((path.startsWith('/v1/code') && request.method !== 'POST') || (path === '/health' && request.method !== 'GET')) {
        return json({ status: 'method_not_allowed' }, 405);
    }
    if (!env.TOKEN_LIMITER || !env.IP_LIMITER || !env.CODE_API_POLICIES || !env.DB) return json({ status: 'unavailable' }, 503);
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await env.IP_LIMITER.limit({ key: ip })).success) return json({ status: 'rate_limited' }, 429, 60);
    const authorization = request.headers.get('Authorization') || '';
    if (!/^Bearer aisz_code_[A-Za-z0-9_-]{43}$/.test(authorization)) return json({ status: 'unauthorized' }, 401);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(authorization.slice(7)));
    const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const policy = parsePolicies(env.CODE_API_POLICIES).find(item => item.hash === hash);
    const now = Date.now();
    if (!policy?.enabled || Date.parse(policy.expires_at) <= now) return json({ status: 'unauthorized' }, 401);
    if (!(await env.TOKEN_LIMITER.limit({ key: policy.id })).success) return json({ status: 'rate_limited' }, 429, 60);
    if (path === '/health') return json({ status: 'ok' });
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return json({ status: 'invalid_content_type' }, 415);
    }
    let input: Record<string, unknown>;
    try {
        input = JSON.parse(new TextDecoder().decode(await boundedBytes(request.body || new Response('').body!, 4096)));
    } catch (error) {
        return json({ status: error instanceof ScanLimit ? 'request_too_large' : 'invalid_json' }, error instanceof ScanLimit ? 413 : 400);
    }
    const allowedKeys = ['account', 'sender', 'subject', 'since', 'max_age_seconds', 'digits', 'format', 'site_origin', 'checkpoint'];
    if (!input || Array.isArray(input) || typeof input !== 'object' || Object.keys(input).some(key => !allowedKeys.includes(key))) {
        return json({ status: 'invalid_request' }, 400);
    }
    if (typeof input.account !== 'string' || input.account.trim().toLowerCase() !== policy.account) {
        return json({ status: 'account_not_allowed' }, 403);
    }
    const origin = siteOrigin(input.site_origin);
    if (path === '/v1/code/checkpoint') {
        if (!origin || Object.keys(input).some(key => !['account', 'site_origin'].includes(key))) return json({ status: 'invalid_request' }, 400);
        const latest = await env.DB.prepare('SELECT coalesce(max(id),0) AS id FROM raw_mails WHERE address = ?').bind(policy.destination).all<{ id: number }>();
        if (!latest.success) throw new Error('Read failed');
        return json({ status: 'checkpoint', account: policy.account, site_origin: origin,
            ...await createCheckpoint(policy, origin, latest.results[0]?.id ?? 0, now), server_time: new Date(now).toISOString() });
    }
    const strict = input.checkpoint !== undefined;
    const checkpoint = strict && origin ? await openCheckpoint(input.checkpoint, policy, origin, now) : undefined;
    if ((strict && !checkpoint) || (!strict && input.site_origin !== undefined)) return json({ status: 'invalid_checkpoint' }, 400);
    const maxAge = input.max_age_seconds ?? 600;
    const format = input.format ?? 'auto';
    const sender = optionalText(input.sender)?.toLowerCase();
    const subject = optionalText(input.subject);
    const requestedSince = optionalText(input.since);
    if (['sender', 'subject', 'since'].some(key => input[key] != null && typeof input[key] !== 'string')
        || (sender !== undefined && !emailAddress(sender)) || (subject !== undefined && subject.length > 200)
        || (requestedSince !== undefined && (!isoTime(requestedSince)
            || Date.parse(requestedSince) < now - MAX_WINDOW_SECONDS * 1000 || Date.parse(requestedSince) > now + 30000))
        || !Number.isInteger(maxAge) || Number(maxAge) < 30 || Number(maxAge) > MAX_WINDOW_SECONDS
        || (input.digits !== undefined && (!Number.isInteger(input.digits) || Number(input.digits) < 4 || Number(input.digits) > 12))
        || typeof format !== 'string' || !['auto', 'numeric', 'mixed', 'letters'].includes(format)) return json({ status: 'invalid_request' }, 400);
    if (strict && Boolean(sender) !== Boolean(subject)) return json({ status: 'invalid_request' }, 400);
    const cutoff = Math.max(requestedSince === undefined ? 0 : Date.parse(requestedSince), now - Number(maxAge) * 1000, checkpoint ? Date.parse(checkpoint.not_before) : 0);
    if (cutoff > now) return json({ status: 'not_found', retry_after: 5 });
    const since = new Date(cutoff).toISOString();
    // Check lengths without copying raw text into a BLOB. Pre-checkpoint
    // messages can never qualify, even if their timestamps are in the future.
    const metadata = await env.DB.prepare(`SELECT id, coalesce(octet_length(raw), 0) + coalesce(length(raw_blob), 0) AS bytes
        FROM raw_mails INDEXED BY idx_raw_mails_created_at WHERE address = ? AND created_at >= ? AND created_at <= ?
        ${checkpoint ? 'AND id > ?' : ''} ORDER BY created_at DESC, id DESC LIMIT ?`)
        .bind(policy.destination, sqlTime(cutoff), sqlTime(now), ...(checkpoint ? [checkpoint.after_id] : []), MAX_ROWS + 1)
        .all<{ id: number; bytes: number }>();
    if (!metadata.success) throw new Error('Read failed');
    if (metadata.results.length > MAX_ROWS || metadata.results.reduce((sum, row) => sum + row.bytes, 0) > MAX_BYTES) throw new ScanLimit();
    if (!metadata.results.length) return json({ status: 'not_found', retry_after: 5 });
    const placeholders = metadata.results.map(() => '?').join(',');
    const rows = await env.DB.prepare(`SELECT id,source,address,raw,raw_blob,created_at FROM raw_mails WHERE address = ? AND id IN (${placeholders}) AND created_at >= ? AND created_at <= ?`)
        .bind(policy.destination, ...metadata.results.map(row => row.id), sqlTime(cutoff), sqlTime(now)).all<MailRow>();
    if (!rows.success) throw new Error('Read failed');
    const messages = [];
    let bytes = 0;
    for (const row of rows.results) {
        let raw: string;
        if (row.raw_blob) {
            const stream = new Blob([new Uint8Array(row.raw_blob)]).stream().pipeThrough(new DecompressionStream('gzip'));
            const decoded = await boundedBytes(stream, MAX_BYTES - bytes);
            bytes += decoded.byteLength;
            raw = new TextDecoder().decode(decoded);
        } else {
            raw = row.raw || '';
            bytes += new TextEncoder().encode(raw).byteLength;
        }
        if (bytes > MAX_BYTES) throw new ScanLimit();
        const account = identifyForwardingAccount({ ...row, raw });
        // The external API requires an explicit QQ/Gmail forwarding marker;
        // recipient-only guesses used by the UI are not sufficient for access.
        if (account.forwarding_account !== policy.account || account.account_status !== 'identified'
            || !['qq-envelope', 'forwarded-for'].includes(account.account_method || '')) continue;
        const parsed = await PostalMime.parse(raw);
        const sentAt = parsed.date ? Date.parse(parsed.date) : NaN;
        const candidate = { sender: parsed.from?.address || '', text: parsed.text || '', html: parsed.html || '' };
        if (checkpoint && (row.id <= checkpoint.after_id || !Number.isFinite(sentAt) || sentAt < Date.parse(checkpoint.not_before)
            || sentAt > now + 30000 || (!(sender && subject) && !matchesSite(candidate, checkpoint.site_origin)))) continue;
        messages.push({ id: row.id, address: row.address, created_at: row.created_at, ...account,
            ...candidate, subject: parsed.subject || '', sent_at: Number.isFinite(sentAt) ? new Date(sentAt).toISOString() : null });
    }
    if (checkpoint) {
        const candidates = messages.map(mail => ({ mail, result: selectLatestCode([mail], { address: policy.destination, account: policy.account,
            sender, subject, since, digits: input.digits, format, allowNumericFallback: sender !== undefined && subject !== undefined }) }));
        if (candidates.some(item => item.result.status === 'ambiguous')) return json({ status: 'ambiguous' }, 409);
        const found = candidates.filter(item => item.result.status === 'found');
        if (new Set(found.map(item => item.result.code)).size > 1) return json({ status: 'ambiguous' }, 409);
        found.sort((a, b) => b.mail.id - a.mail.id);
        if (!found.length) return json({ status: 'not_found', retry_after: 5 });
        const { mail, result } = found[0];
        return json({ status: 'found', account: policy.account, site_origin: checkpoint.site_origin, code: result.code,
            received_at: result.received_at, sent_at: mail.sent_at, message_id: await messageIdentity(policy, mail.id, mail.created_at) });
    }
    const result = selectLatestCode(messages, { address: policy.destination, account: policy.account,
        sender, subject, since, digits: input.digits, format,
        // Without both legacy filters, ordinary six-digit order/receipt numbers
        // are not enough: a verification-code cue must identify the candidate.
        allowNumericFallback: sender !== undefined && subject !== undefined });
    if (result.status === 'ambiguous') return json({ status: 'ambiguous' }, 409);
    if (result.status !== 'found') return json({ status: 'not_found', retry_after: 5 });
    return json({ status: 'found', account: policy.account, code: result.code, received_at: result.received_at });
}

export default {
    async fetch(request: Request, env: CodeEnv): Promise<Response> {
        try { return await handle(request, env); }
        catch (error) {
            if (error instanceof ScanLimit) return json({ status: 'scan_limit', message: 'Narrow the since window and retry.' }, 422);
            console.error('Code API request failed');
            return json({ status: 'internal_error' }, 500);
        }
    },
};
