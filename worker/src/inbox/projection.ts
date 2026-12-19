import PostalMime from 'postal-mime';
import type { RawMailRow } from '../models';
import { resolveRawEmail } from '../gzip';
import { identifyForwardingAccount } from '../utils/forwarding_account';
import { htmlToText } from '../utils';

const BATCH_ROWS = 12;
const BATCH_BYTES = 512 * 1024;

function clean(value: string, limit: number) {
    return value.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
        .replace(/\s+/g, ' ').trim().slice(0, limit).replace(/[\ud800-\udbff]$/, '');
}

function classify(row: RawMailRow, raw: string) {
    try {
        return identifyForwardingAccount({ source: row.source, address: row.address, raw });
    } catch {
        // A broken address header must not prevent other messages from being indexed.
        return { forwarding_account: null, account_status: 'unknown', account_method: null };
    }
}

export async function summarizeMail(row: RawMailRow) {
    const raw = await resolveRawEmail(row);
    const summary = {
        sender: clean(row.source || '', 320),
        subject: '',
        preview: '',
        attachment_count: 0,
        ...classify(row, raw),
    };
    try {
        const mail = await PostalMime.parse(raw);
        if (mail.from?.address) {
            summary.sender = clean(mail.from.name
                ? `${mail.from.name} <${mail.from.address}>` : mail.from.address, 320);
        }
        summary.subject = clean(mail.subject || '', 512);
        const text = mail.text?.trim().slice(0, 65536) || htmlToText(mail.html?.slice(0, 65536) || '');
        summary.preview = clean(text, 280);
        summary.attachment_count = mail.attachments.length;
    } catch {
        // A damaged MIME message must remain available for raw download, not stall the queue.
        console.warn('Inbox preview unavailable for mail', row.id);
    }
    return summary;
}

// Populate only on admin sync. No index or MIME work on the inbound SMTP path.
// Rechecking the source record prevents a concurrent delete from reviving an old entry.
export async function syncInbox(db: D1Database) {
    const { results } = await db.prepare(`
        SELECT m.id, coalesce(length(CAST(m.raw AS BLOB)), 0) + coalesce(length(m.raw_blob), 0) AS bytes
        FROM raw_mails m WHERE NOT EXISTS (SELECT 1 FROM aisz_inbox i WHERE i.mail_id = m.id)
        ORDER BY m.id DESC LIMIT ?`).bind(BATCH_ROWS).all<{ id: number; bytes: number }>();
    const ids: number[] = [];
    let bytes = 0;
    for (const row of results) {
        // A single large message still needs to make progress.
        if (ids.length && bytes + row.bytes > BATCH_BYTES) break;
        ids.push(row.id);
        bytes += row.bytes;
    }
    if (!ids.length) return;
    const rows = await db.prepare(`SELECT id, message_id, source, address, raw, raw_blob, created_at
        FROM raw_mails WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id DESC`)
        .bind(...ids).all<RawMailRow>();
    const statements = [];
    for (const row of rows.results) {
        const mail = await summarizeMail(row);
        statements.push(db.prepare(`
            INSERT INTO aisz_inbox (mail_id, entry_key, sender, subject, preview, attachment_count,
                forwarding_account, account_status, account_method)
            SELECT id, ?, ?, ?, ?, ?, ?, ?, ? FROM raw_mails
            WHERE id = ? AND message_id IS ? AND created_at IS ? AND address IS ? AND source IS ?
            ON CONFLICT(mail_id) DO NOTHING`).bind(
            crypto.randomUUID(), mail.sender, mail.subject, mail.preview, mail.attachment_count,
            mail.forwarding_account, mail.account_status, mail.account_method,
            row.id, row.message_id ?? null, row.created_at ?? null, row.address ?? null, row.source ?? null
        ));
    }
    if (statements.length) await db.batch(statements);
}
