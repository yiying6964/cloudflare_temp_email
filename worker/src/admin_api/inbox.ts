import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { getBooleanValue } from '../utils';
import { resolveRawEmailRow } from '../gzip';
import type { RawMailRow } from '../models';
import { privateInboxEnabled } from '../inbox/config';
import { syncInbox } from '../inbox/projection';
import { currentHead, entryKeyPattern, parseInboxQuery, queryInbox } from '../inbox/query';

export const inbox = new Hono<HonoCustomType>();

inbox.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store');
    if (!privateInboxEnabled(c.env)) return c.notFound();
    if (c.req.method === 'POST' && c.req.header('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return c.json({ error: 'application/json required' }, 415);
    }
    await next();
});
inbox.use('*', bodyLimit({ maxSize: 16 * 1024, onError: c => c.json({ error: 'Request too large' }, 413) }));

inbox.post('/query', async c => {
    const input = parseInboxQuery(await c.req.json());
    if (!input) return c.json({ error: 'Invalid inbox query' }, 400);
    if (input.sync) {
        const head = await currentHead(c.env.DB);
        if (head !== null) {
            if (head === input.if_head) return c.json({ unchanged: true, head });
            // With delivery-time summaries the common case is already caught up.
            // Use the exact overview counts before scanning for older gaps.
            const current = await queryInbox(c.env.DB, input);
            if (!current.pending) return c.json(current);
        }
    }
    const batch = input.sync ? await syncInbox(c.env.DB) : null;
    const page = await queryInbox(c.env.DB, input);
    return c.json(page.pending && batch?.before ? { ...page, before: batch.before } : page);
});

// Continue a backfill without rerunning the search, sidebar aggregation and
// label joins or returning the same page of private previews on every pass.
inbox.post('/sync', async c => {
    const input = await c.req.json<{ before: number }>();
    if (!Number.isSafeInteger(input?.before) || input.before <= 0) {
        return c.json({ error: 'Invalid inbox cursor' }, 400);
    }
    return c.json(await syncInbox(c.env.DB, input.before));
});

type Entry = { id: number; entry_key: string };
const validEntry = (item: Entry) => item && Number.isSafeInteger(item.id) && item.id > 0
    && typeof item.entry_key === 'string' && entryKeyPattern.test(item.entry_key);

// SQLite can reuse the last deleted INTEGER PRIMARY KEY. A stale tab must never
// open, mark or delete a replacement message that happens to have the same id.
inbox.get('/:id', async c => {
    const item = { id: Number(c.req.param('id')), entry_key: c.req.query('key') || '' };
    if (!validEntry(item)) return c.json({ error: 'Invalid message reference' }, 400);
    const row = await c.env.DB.prepare(`SELECT m.* FROM raw_mails m JOIN aisz_inbox i ON m.id = i.mail_id
        WHERE m.id = ? AND i.entry_key = ?`).bind(item.id, item.entry_key).first<RawMailRow>();
    if (!row) return c.json({ error: 'Message no longer available' }, 404);
    return c.json(await resolveRawEmailRow(row));
});

const matchingIds = `SELECT i.mail_id FROM json_each(?) AS row
    JOIN aisz_inbox i ON i.mail_id = json_extract(row.value, '$.id')
    AND i.entry_key = json_extract(row.value, '$.entry_key')`;
const actions = {
    star: `UPDATE aisz_inbox SET starred = 1 WHERE mail_id IN (${matchingIds}) AND starred = 0`,
    unstar: `UPDATE aisz_inbox SET starred = 0 WHERE mail_id IN (${matchingIds}) AND starred = 1`,
    read: `UPDATE raw_mails SET is_unread = 0 WHERE id IN (${matchingIds}) AND is_unread = 1`,
    unread: `UPDATE raw_mails SET is_unread = 1 WHERE id IN (${matchingIds}) AND is_unread IS NOT 1`,
    delete: `DELETE FROM raw_mails WHERE id IN (${matchingIds})`,
};

inbox.post('/actions', async c => {
    const input = await c.req.json<{ action: keyof typeof actions; items: Entry[] }>();
    if (!input || typeof input.action !== 'string' || !Object.hasOwn(actions, input.action)
        || !Array.isArray(input.items) || !input.items.length || input.items.length > 100
        || !input.items.every(validEntry) || new Set(input.items.map(item => item.id)).size !== input.items.length) {
        return c.json({ error: 'Invalid inbox action' }, 400);
    }
    if ((input.action === 'read' || input.action === 'unread') && !getBooleanValue(c.env.ENABLE_MAIL_READ_STATUS)) {
        return c.json({ error: 'Mail read status is disabled' }, 403);
    }
    const refs = JSON.stringify(input.items.map(({ id, entry_key }) => ({ id, entry_key })));
    // Count live references in the same transaction. This preserves the API's
    // matched-row semantics without rewriting already-correct flags, and
    // excludes cascaded deletions from the count.
    const [matched, update] = await c.env.DB.batch<{ n: number }>([
        c.env.DB.prepare(`SELECT count(*) AS n FROM (${matchingIds})`).bind(refs),
        c.env.DB.prepare(actions[input.action]).bind(refs),
    ]);
    if (!matched.success || !update.success) return c.json({ error: 'Could not update messages' }, 500);
    return c.json({ changed: matched.results[0].n, requested: input.items.length });
});
