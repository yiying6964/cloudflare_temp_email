import { Context } from 'hono'

import { handleMailListQuery, updateAddressUpdatedAt } from '../common'
import { commonParseMail } from '../utils/mail_parser'
import { resolveRawEmailRow } from '../gzip'
import type { RawMailRow } from '../models'
import { identifyForwardingAccount } from '../utils/forwarding_account';
import { annotateMailList, loadForwardingAccounts } from '../utils/forwarding_account_store';

const toParsedMailRow = async (row: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const raw = typeof row.raw === 'string' ? row.raw : '';
    const parsed = raw ? await commonParseMail({ rawEmail: raw }) : undefined;
    const { raw: _raw, ...rest } = row;
    return {
        ...rest,
        sender: parsed?.sender?.trim() ?? '',
        subject: parsed?.subject ?? '',
        text: parsed?.text ?? '',
        html: parsed?.html ?? '',
        attachments: (parsed?.attachments ?? []).map(a => ({
            filename: a.filename,
            mimeType: a.mimeType,
            disposition: a.disposition,
            size: a.content?.length ?? 0,
        })),
    };
};

const listParsedMails = async (c: Context<HonoCustomType>) => {
    const { address } = c.get("jwtPayload");
    if (!address) return c.json({ "error": "No address" }, 400);
    const { limit, offset } = c.req.query();
    if (Number.parseInt(offset) <= 0) updateAddressUpdatedAt(c, address);
    const annotate = annotateMailList(c);
    return handleMailListQuery(c,
        `SELECT * FROM raw_mails where address = ?`,
        `SELECT count(*) as count FROM raw_mails where address = ?`,
        [address], limit, offset, undefined, async row => toParsedMailRow(await annotate(row))
    );
};

const getParsedMail = async (c: Context<HonoCustomType>) => {
    const { address } = c.get("jwtPayload");
    const { mail_id } = c.req.param();
    const row = await c.env.DB.prepare(
        `SELECT * FROM raw_mails where id = ? and address = ?`
    ).bind(mail_id, address).first<RawMailRow>();
    if (!row) return c.json(null);
    const resolved = await resolveRawEmailRow(row);
    return c.json(await toParsedMailRow({ ...resolved,
        ...identifyForwardingAccount(resolved, await loadForwardingAccounts(c)) }));
};

export default { listParsedMails, getParsedMail };
