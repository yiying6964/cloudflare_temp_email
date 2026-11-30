import { addressParser } from 'postal-mime';
export const FORWARDING_ACCOUNT_PREFIX = 'forwarding_source:';
export type ForwardingAccount = { address: string; source: string; label: string };

export function normalizeForwardingAccount(input: unknown): ForwardingAccount {
    if (!input || typeof input !== 'object') throw new Error('Invalid account');
    const { address, label, source } = input as Record<string, unknown>;
    const email = (value: unknown) => typeof value === 'string'
        && value.trim().length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
    if (!email(address) || !email(source) || typeof label !== 'string'
        || !label.trim() || label.trim().length > 80) {
        throw new Error('Require receiving address, source email and label (1-80 characters)');
    }
    return { address: (address as string).trim().toLowerCase(),
        label: label.trim(), source: (source as string).trim().toLowerCase() };
}

// Classification only: neither these headers nor the envelope authenticate an account.
export function identifyForwardingAccount(row: Record<string, unknown>, accounts: ForwardingAccount[]) {
    const unknown = { forwarding_account: null, account_label: null,
        account_status: 'unknown', account_method: null };
    const destination = String(row.address || '').toLowerCase();
    const known = accounts.filter(a => a.address === destination && a.source !== destination);
    if (!known.length || typeof row.raw !== 'string') return unknown;
    const end = row.raw.search(/\r?\n\r?\n/);
    if (end < 0 || end > 65536) return unknown;
    const headers = row.raw.slice(0, end).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)
        .map(line => { const i = line.indexOf(':'); return {
            key: line.slice(0, i).toLowerCase(), value: line.slice(i + 1).trim()
        }; });
    const found = (account: ForwardingAccount, method: string) => ({
        forwarding_account: account.source, account_label: account.label,
        account_status: 'identified', account_method: method
    });
    const envelope = String(row.source || '').toLowerCase().match(/^(\d+)\+auto_=(.+)@qq\.com$/);
    if (envelope) {
        const markers = headers.filter(h => h.key === 'x-qq-auto-fwd');
        if (envelope[2] !== destination.replace('@', '=') || markers.length !== 1
            || markers[0].value.toLowerCase() !== destination) return unknown;
        const account = known.find(a => a.source === `${envelope[1]}@qq.com`);
        return account ? found(account, 'qq-envelope') : unknown;
    }
    const candidates = new Set<string>();
    for (const header of headers) {
        if (!['to', 'cc', 'delivered-to', 'x-original-to', 'x-forwarded-to'].includes(header.key)) continue;
        for (const item of addressParser(header.value, { flatten: true })) {
            if ('address' in item && item.address) candidates.add(item.address.toLowerCase());
        }
    }
    const matches = known.filter(a => candidates.has(a.source));
    if (matches.length > 1) return { ...unknown, account_status: 'ambiguous' };
    return matches.length === 1 ? found(matches[0], 'recipient-header') : unknown;
}
