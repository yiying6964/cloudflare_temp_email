import { Context } from 'hono';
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

export async function annotateMailList(c: Context<HonoCustomType>, response: Response) {
    if (response.status !== 200) return response;
    const data = await response.json() as { results: Record<string, unknown>[]; count: number };
    const accounts = await loadForwardingAccounts(c);
    return c.json({ ...data, results: data.results.map(row => ({
        ...row, ...identifyForwardingAccount(row, accounts)
    })) });
}
