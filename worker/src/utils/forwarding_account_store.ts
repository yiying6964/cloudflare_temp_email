import { Context } from 'hono';
import type { RawMailRow } from '../models';
import { FORWARDING_ACCOUNT_PREFIX, ForwardingAccount, identifyForwardingAccount, normalizeForwardingAccount } from './forwarding_account';

export async function loadForwardingAccounts(c: Context<HonoCustomType>): Promise<ForwardingAccount[]> {
    const { results } = await c.env.DB.prepare('SELECT value FROM settings WHERE key GLOB ?')
        .bind(FORWARDING_ACCOUNT_PREFIX + '*').all<{ value: string }>();
    const accounts: ForwardingAccount[] = [];
    for (const row of results) {
        try {
            accounts.push(normalizeForwardingAccount(JSON.parse(row.value)));
        } catch {
            // One damaged optional label must not hide mail from the regular API.
            continue;
        }
    }
    return accounts;
}

// Share a single labels read only within this page; never cache across tenants.
export function annotateMailList(c: Context<HonoCustomType>) {
    let accounts: Promise<ForwardingAccount[]> | undefined;
    return async (row: RawMailRow) => {
        accounts ??= loadForwardingAccounts(c);
        return { ...row, ...identifyForwardingAccount(row, await accounts) };
    };
}
