import { FORWARDING_ACCOUNT_PREFIX } from '../utils/forwarding_account';

export const entryKeyPattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/;
const emptyHead = 'empty';

// Poll only the newest id and its projection. A missing index entry for a new
// message must not compare equal to an empty inbox or a recycled numeric id.
export async function currentHead(db: D1Database): Promise<string | null> {
    const row = await db.prepare(`SELECT i.entry_key FROM raw_mails m
        LEFT JOIN aisz_inbox i ON i.mail_id = m.id ORDER BY m.id DESC LIMIT 1`)
        .first<{ entry_key: string | null }>();
    return row ? row.entry_key : emptyHead;
}

const folders = {
    all: '1',
    unread: 'm.is_unread = 1',
    starred: 'i.starred = 1',
    attachments: 'i.attachment_count > 0',
    unknown: 'i.forwarding_account IS NULL',
};

export type InboxQuery = {
    folder: keyof typeof folders;
    account: string;
    address: string;
    q: string;
    days: number;
    page: number;
    limit: number;
    sync: boolean;
    if_head: string | null;
};

export function parseInboxQuery(input: unknown): InboxQuery | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const { folder = 'all', account = '', address = '', q = '', days = 0, page = 1,
        limit = 20, sync = false, if_head = null } = input as Partial<InboxQuery>;
    if (typeof folder !== 'string' || !Object.hasOwn(folders, folder)
        || typeof account !== 'string' || account.length > 254
        || typeof address !== 'string' || address.length > 254
        || typeof q !== 'string' || q.length > 128 || typeof sync !== 'boolean'
        || (if_head !== null && (!sync || page !== 1 || days !== 0 || typeof if_head !== 'string'
            || (if_head !== emptyHead && !entryKeyPattern.test(if_head))))
        || ![0, 1, 7, 30].includes(days)
        || !Number.isSafeInteger(page) || page < 1 || page > 1000000
        || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) return null;
    return { folder, account: account.trim().toLowerCase(), address: address.trim(), q: q.trim(),
        days, page, limit, sync, if_head };
}

// Labels stay in settings, so edits apply to every page without rewriting messages.
const base = 'FROM raw_mails m JOIN aisz_inbox i ON m.id = i.mail_id';
const joinLabels = (address: string) =>
    `LEFT JOIN settings s ON s.key = '${FORWARDING_ACCOUNT_PREFIX}' || lower(${address}) || ':' || i.forwarding_account`;
const from = `${base} ${joinLabels('m.address')}`;
const label = `CASE WHEN json_valid(s.value) THEN CASE WHEN json_type(s.value, '$.label') = 'text'
    AND length(trim(json_extract(s.value, '$.label'))) BETWEEN 1 AND 80
    AND lower(trim(json_extract(s.value, '$.label'))) <> i.forwarding_account
    THEN nullif(trim(json_extract(s.value, '$.label')), '') END END`;
const columns = `i.mail_id AS id, i.entry_key, i.sender, i.subject, i.preview, i.attachment_count,
    i.forwarding_account, i.account_status, i.account_method, i.starred, m.address, m.created_at,
    coalesce(m.is_unread, 0) AS is_unread, ${label} AS account_label`;

type Group = {
    address: string; forwarding_account: string | null; account_label: string | null;
    total: number; unread: number; starred: number; attachments: number; latest: number; latest_at: string;
};

function summarizeGroups(groups: Group[]) {
    const counts = { all: 0, starred: 0, unread: 0, attachments: 0, unknown: 0 };
    const addresses = new Set<string>();
    const accounts = [];
    for (const group of groups) {
        counts.all += group.total;
        counts.starred += group.starred;
        counts.unread += group.unread;
        counts.attachments += group.attachments;
        if (group.address) addresses.add(group.address);
        if (!group.forwarding_account) counts.unknown += group.total;
        else accounts.push(group);
    }
    return { counts, accounts, addresses: [...addresses].sort() };
}

export async function queryInbox(db: D1Database, input: InboxQuery) {
    const clauses = [folders[input.folder]];
    const params: (string | number)[] = [];
    if (input.address) {
        clauses.push('m.address = ?');
        params.push(input.address);
    }
    if (input.account) {
        clauses.push('i.forwarding_account = ?');
        params.push(input.account);
    }
    if (input.days) {
        clauses.push("m.created_at >= datetime('now', ?)");
        params.push(`-${input.days} days`);
    }
    if (input.q) {
        // instr treats %, _ and backslashes as data. The term never enters the URL or SQL text.
        const fields = ['i.subject', 'i.sender', 'i.preview', 'i.forwarding_account', 'm.address', label];
        clauses.push(`(${fields.map(field => `instr(lower(${field}), lower(?)) > 0`).join(' OR ')})`);
        params.push(...fields.map(() => input.q));
    }
    const where = `WHERE ${clauses.join(' AND ')}`;
    // A source/star index can supply sorted IDs directly. Otherwise let SQLite
    // scan the narrow metadata index in ID order rather than reading MIME rows.
    const order = input.account || input.folder === 'starred' || input.folder === 'unknown' ? 'i.mail_id' : 'm.id';
    const statements = [
        db.prepare(`SELECT ${columns} ${from} ${where} ORDER BY ${order} DESC LIMIT ? OFFSET ?`)
            .bind(...params, input.limit, (input.page - 1) * input.limit),
        // Unary + keeps SQLite from choosing the address-only index and
        // fetching every original for is_unread. Address has TEXT affinity.
        db.prepare(`WITH grouped AS (SELECT m.address, i.forwarding_account,
            count(*) AS total, count(*) FILTER (WHERE m.is_unread = 1) AS unread,
            sum(i.starred) AS starred, count(*) FILTER (WHERE i.attachment_count > 0) AS attachments,
            max(i.mail_id) AS latest, max(m.created_at) AS latest_at ${base} GROUP BY +m.address, i.forwarding_account)
            SELECT i.*, ${label} AS account_label FROM grouped i ${joinLabels('i.address')} ORDER BY i.latest DESC`),
        db.prepare(`SELECT (SELECT count(*) FROM raw_mails) AS total,
            (SELECT value FROM settings WHERE key = 'admin-config:d1_storage_plan' AND value IN ('free','paid')) AS plan,
            (SELECT entry_key FROM aisz_inbox ORDER BY mail_id DESC LIMIT 1) AS head,
            (SELECT min(name) FROM (SELECT name FROM address LIMIT 2) HAVING count(*) = 1) AS destination`),
    ];
    // Unfiltered folder counts are already part of the sidebar aggregation.
    if (params.length) {
        statements.push(db.prepare(`SELECT count(*) AS total ${input.q ? from : base} ${where}`).bind(...params));
    }
    const [rows, groups, all, total] = await db.batch<Record<string, unknown>>(statements);
    const overview = summarizeGroups(groups.results as Group[]);
    if (!overview.addresses.length && typeof all.results[0].destination === 'string') {
        overview.addresses.push(all.results[0].destination);
    }
    const pending = Math.max(0, Number(all.results[0].total) - overview.counts.all);
    return {
        results: rows.results, count: total ? Number(total.results[0].total) : overview.counts[input.folder],
        storage: { bytes: all.meta.size_after ?? null, plan: all.results[0].plan ?? null },
        ...overview, pending, head: pending ? null : all.results[0].head ?? emptyHead,
    };
}
