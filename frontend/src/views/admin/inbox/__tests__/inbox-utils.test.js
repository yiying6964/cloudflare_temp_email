import { describe, expect, it } from 'vitest';
import { accountName, attachmentsForDownload, formatDate, senderParts, sourceList } from '../inbox-utils';

describe('mail display', () => {
    it('keeps the sender independent from the forwarding account', () => {
        expect(senderParts('"林, 夏" <lin@example.org>')).toEqual({
            name: '林, 夏', initial: '林', address: 'lin@example.org',
        });
        expect(senderParts('person@example.org').name).toBe('person');
        expect(senderParts(null)).toEqual({ name: '?', initial: '?', address: '' });
        expect(accountName({ forwarding_account: null }, '未知')).toBe('未知');
        const source = { forwarding_account: 'hi@example.org', account_label: ' Hi@Example.org ' };
        expect(accountName({ ...source, account_status: 'identified' }, '未知')).toBe('hi@example.org');
        expect(accountName({ ...source, account_status: 'ambiguous' }, '未知')).toBe('未知');
    });
    it('merges source counts, but does not share conflicting labels across destinations', () => {
        const group = { forwarding_account: 'source@example.org', account_label: 'Work', total: 3, unread: 1 };
        const groups = [group, { ...group, total: 10 }, { ...group, total: 1, account_label: 'Private' }];
        expect(sourceList(groups.slice(0, 2))).toEqual([{ address: group.forwarding_account, label: 'Work', total: 13, unread: 2 }]);
        expect(sourceList(groups)).toEqual([{ address: group.forwarding_account, label: '', total: 14, unread: 3 }]);
        expect(group.total).toBe(3);
    });
    it('uses calendar days across month, year and UTC boundaries', () => {
        const options = { utc: true, now: new Date('2026-01-01T00:20:00Z'), yesterday: '昨天' };
        expect(formatDate('2026-01-01 00:00:35', options)).toBe('00:00');
        expect(formatDate('2025-12-31 23:59:55', options)).toBe('昨天');
        expect(formatDate('2025-12-30 14:12:34', options)).toBe('2025/12/30');
        expect(formatDate('2026-01-01T12:30:09+08:00', { ...options, full: true })).toBe('2026/01/01 04:30:09 UTC');
        expect(formatDate('bad', options)).toBe('bad');
    });
    it('keeps attacker-controlled subjects and unrelated headers out of export names', () => {
        expect(attachmentsForDownload([{ id: 8, entry_key: 'test', subject: '../../file', raw: 'secret' }]))
            .toEqual([{ id: 8, entry_key: 'test', name: '8.eml' }]);
    });
});
