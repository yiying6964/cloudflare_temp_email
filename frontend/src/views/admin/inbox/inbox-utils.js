import { forwardingAccountText } from '@/utils/forwarding-account';

export const defaultFilters = () => ({
    folder: 'all', account: '', address: '', days: 0, q: '', page: 1, limit: 20,
});

export function senderParts(value = '') {
    const sender = String(value || '').trim();
    const match = sender.match(/^(.*?)\s*<([^<>]+)>$/);
    const address = match ? match[2].trim() : sender;
    const name = match?.[1].replace(/^"|"$/g, '').trim();
    const label = name || address.split('@')[0] || address || '?';
    return { name: label, address, initial: Array.from(label)[0].toUpperCase() };
}

export function accountName(row, unknown) {
    if (!row?.forwarding_account) return unknown;
    return forwardingAccountText(row, unknown);
}

export function sourceList(groups) {
    const sources = new Map();
    for (const row of groups) {
        const address = row.forwarding_account;
        if (!address) continue;
        const label = row.account_label?.trim();
        let group = sources.get(address);
        if (!group) {
            group = { address, label: label && label.toLowerCase() !== address ? label : '',
                total: 0, unread: 0, starred: 0, attachments: 0 };
            sources.set(address, group);
        } else if (label !== group.label) {
            // A label can be scoped to a receiving address, never borrow another account's name.
            group.label = '';
        }
        group.total += row.total;
        group.unread += row.unread;
        group.starred += row.starred ?? 0;
        group.attachments += row.attachments ?? 0;
        if (row.latest_at && (!group.latest || row.latest_at > group.latest)) group.latest = row.latest_at;
    }
    return [...sources.values()];
}

export function selectSource(filters, address) {
    return {
        account: filters.account === address ? '' : address,
        folder: filters.folder === 'unknown' ? 'all' : filters.folder,
    };
}

export function selectFolder(filters, folder) {
    return { folder, account: folder === 'unknown' || folder === 'all' ? '' : filters.account };
}

export function avatarTone(name = '') {
    let hash = 0;
    for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return ['ocean', 'clay', 'teal', 'iris', 'gold'][hash % 5];
}

export function sourceTone(address) {
    if (!address) return 'neutral';
    if (address.endsWith('@gmail.com')) return 'clay';
    const tone = avatarTone(address);
    return address.endsWith('@qq.com') && tone === 'clay' ? 'ocean' : tone;
}

export function asDate(value) {
    if (!value) return null;
    const time = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? value.replace(' ', 'T') + 'Z' : value);
    return Number.isFinite(time) ? new Date(time) : null;
}

export function formatDate(value, { utc = false, now = new Date(), full = false, yesterday = '' } = {}) {
    const date = asDate(value);
    if (!date) return value || '';
    const part = (d, key) => d[`get${utc ? 'UTC' : ''}${key}`]();
    const pad = number => String(number).padStart(2, '0');
    const calendarDay = d => Date.UTC(part(d, 'FullYear'), part(d, 'Month'), part(d, 'Date'));
    const days = (calendarDay(now) - calendarDay(date)) / 86400000;
    const clock = `${pad(part(date, 'Hours'))}:${pad(part(date, 'Minutes'))}`;
    const monthDay = `${pad(part(date, 'Month') + 1)}/${pad(part(date, 'Date'))}`;
    if (full) return `${part(date, 'FullYear')}/${monthDay} ${clock}:${pad(part(date, 'Seconds'))}${utc ? ' UTC' : ''}`;
    if (days === 0) return clock;
    if (days === 1 && yesterday) return yesterday;
    return part(date, 'FullYear') === part(now, 'FullYear') ? monthDay : `${part(date, 'FullYear')}/${monthDay}`;
}

export function entryRef({ id, entry_key }) {
    return { id, entry_key };
}

export function attachmentsForDownload(rows) {
    return rows.map(row => ({ ...entryRef(row), name: `${row.id}.eml` }));
}
