import { addressParser } from 'postal-mime';
export const FORWARDING_ACCOUNT_PREFIX = 'forwarding_source:';
export type ForwardingAccount = { address: string; source: string; label: string };

const isEmail = (value: unknown): value is string => typeof value === 'string'
    && value.trim().length <= 254 && /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value.trim());

export function normalizeForwardingAccount(input: unknown): ForwardingAccount {
    if (!input || typeof input !== 'object') throw new Error('Invalid account');
    const { address, label = '', source } = input as Record<string, unknown>;
    if (!isEmail(address) || !isEmail(source) || typeof label !== 'string'
        || label.trim().length > 80) {
        throw new Error('Require receiving address, source email and an optional label (up to 80 characters)');
    }
    const normalizedSource = source.trim().toLowerCase();
    return { address: address.trim().toLowerCase(),
        label: label.trim().toLowerCase() === normalizedSource ? '' : label.trim(), source: normalizedSource };
}

// Classification only: neither these headers nor the envelope authenticate an account.
export function identifyForwardingAccount(row: Record<string, unknown>, accounts: ForwardingAccount[] = []) {
    const unknown = { forwarding_account: null, account_label: null,
        account_status: 'unknown', account_method: null };
    const destination = String(row.address || '').trim().toLowerCase();
    if (!isEmail(destination) || typeof row.raw !== 'string') return unknown;
    const end = row.raw.search(/\r?\n\r?\n/);
    if (end < 0 || end > 65536) return unknown;
    const headers = row.raw.slice(0, end).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)
        .filter(line => line.indexOf(':') > 0)
        .map(line => { const i = line.indexOf(':'); return {
            key: line.slice(0, i).toLowerCase(), value: line.slice(i + 1).trim()
        }; });
    const found = (source: string, method: string) => {
        const label = accounts.find(a => a.address === destination && a.source === source)?.label?.trim();
        return { forwarding_account: source,
            account_label: label && label.toLowerCase() !== source ? label : null,
            account_status: 'identified', account_method: method };
    };
    const ambiguous = { ...unknown, account_status: 'ambiguous' };
    const addresses = (keys: string[]) => new Set(headers.filter(h => keys.includes(h.key))
        .flatMap(h => addressParser(h.value, { flatten: true }))
        .flatMap(item => 'address' in item && isEmail(item.address) ? [item.address.trim().toLowerCase()] : []));
    const classify = (candidates: Set<string>, method: string) => {
        candidates.delete(destination);
        if (candidates.size > 1) return ambiguous;
        return candidates.size === 1 ? found([...candidates][0], method) : unknown;
    };
    const envelope = String(row.source || '').toLowerCase().match(/^(\d+)\+auto_=(.+)@qq\.com$/);
    if (envelope) {
        const markers = headers.filter(h => h.key === 'x-qq-auto-fwd');
        if (envelope[2] !== destination.replace('@', '=') || markers.length !== 1
            || markers[0].value.toLowerCase() !== destination) return unknown;
        return found(`${envelope[1]}@qq.com`, 'qq-envelope');
    }
    if (headers.some(h => h.key === 'x-qq-auto-fwd')) return unknown;

    // Gmail records a source/destination pair. Multi-hop or conflicting markers
    // are deliberately left unknown instead of choosing a registered account.
    const forwardedFor = headers.filter(h => h.key === 'x-forwarded-for');
    const forwardedTo = addresses(['x-forwarded-to']);
    if (forwardedFor.length) {
        if (forwardedFor.length !== 1 || forwardedTo.size !== 1 || !forwardedTo.has(destination)) return unknown;
        const chain = forwardedFor[0].value.toLowerCase().split(/[\s,]+/).filter(Boolean);
        if (chain.length > 2) return ambiguous;
        if (chain.length !== 2 || !chain.every(isEmail) || chain[1] !== destination || chain[0] === destination) return unknown;
        const deliverySources = addresses(['delivered-to', 'x-original-to']);
        deliverySources.delete(destination);
        if ([...deliverySources].some(source => source !== chain[0])) return ambiguous;
        return found(chain[0], 'forwarded-for');
    }
    if (forwardedTo.size && (forwardedTo.size !== 1 || !forwardedTo.has(destination))) return unknown;
    const deliveredTo = addresses(['delivered-to', 'x-original-to']);
    if (deliveredTo.size) return classify(deliveredTo, 'delivery-header');

    const recipients = addresses(['to', 'cc']);
    // Direct mail to the hub is not attributed to another To/Cc recipient.
    if (recipients.has(destination)) return unknown;
    return classify(recipients, 'recipient-header');
}
