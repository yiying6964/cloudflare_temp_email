import { Context } from 'hono';
import { saveSetting } from '../utils';
import { FORWARDING_ACCOUNT_PREFIX, normalizeForwardingAccount } from '../utils/forwarding_account';
import { loadForwardingAccounts } from '../utils/forwarding_account_store';

export async function listForwardingAccounts(c: Context<HonoCustomType>) {
    return c.json({ results: await loadForwardingAccounts(c) });
}

export async function saveForwardingAccount(c: Context<HonoCustomType>) {
    const input = await c.req.json();
    let account;
    try {
        account = normalizeForwardingAccount(input);
    } catch (error) {
        return c.text((error as Error).message, 400);
    }
    const exists = await c.env.DB.prepare('SELECT id FROM address WHERE name = ?')
        .bind(account.address).first();
    if (!exists) return c.text('Create the receiving mailbox first', 400);
    if (account.address === account.source) return c.text('Source must differ from receiving address', 400);
    await saveSetting(c, FORWARDING_ACCOUNT_PREFIX + account.address + ':' + account.source, JSON.stringify(account));
    return c.json({ success: true });
}
