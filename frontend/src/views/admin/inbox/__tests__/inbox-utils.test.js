import { describe, expect, it } from 'vitest';
import InboxMatch from '../InboxMatch';
import { displayBytes, storageLimits, storageStatus } from '../../d1-storage';
import { accountName, attachmentsForDownload, formatDate, senderParts, sourceList, selectFolder, selectSource } from '../inbox-utils';

describe('mail display', () => {
    it('highlights literal terms without treating sender content as HTML or regular expressions', () => {
        const [prefix, mark, suffix] = InboxMatch({ text: '<b>A.*</b>', query: 'a.*' });
        expect(prefix).toBe('<b>');
        expect(mark.type).toBe('mark');
        expect(mark.children).toBe('A.*');
        expect(suffix).toBe('</b>');
        expect(InboxMatch({ text: '长标题里面的搜索结果', query: '不存在' })).toBe('长标题里面的搜索结果');
        const [start] = InboxMatch({ text: 'ab𠮷1234567结果', query: '结果' });
        expect(start).toBe('…𠮷1234567');
    });
    it('uses consistent storage units and threshold colors for both dashboards', () => {
        expect(displayBytes(storageLimits.free)).toBe('500 MB');
        expect(displayBytes(storageLimits.paid)).toBe('10.0 GB');
        expect(displayBytes(0)).toBe('0 B');
        expect(displayBytes(null)).toBe('—');
        expect(displayBytes(40689664)).toBe('38.8 MB');
        expect([0, 75, 89, 90, 110].map(storageStatus)).toEqual(['success', 'warning', 'warning', 'error', 'error']);
    });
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
        expect(sourceList(groups.slice(0, 2))).toEqual([{ address: group.forwarding_account, label: 'Work', total: 13, unread: 2, starred: 0, attachments: 0 }]);
        expect(sourceList(groups)).toEqual([{ address: group.forwarding_account, label: '', total: 14, unread: 3, starred: 0, attachments: 0 }]);
        expect(group.total).toBe(3);
    });
    it('combines folders and sources in either order without a contradictory unknown filter', () => {
        const selected = { account: 'a@example.org', folder: 'starred' };
        expect(selectFolder({ ...selected, folder: 'all' }, 'starred')).toEqual(selected);
        expect(selectSource({ folder: 'starred' }, selected.account)).toEqual(selected);
        expect(selectSource(selected, selected.account)).toEqual({ folder: 'starred', account: '' });
        expect(selectFolder(selected, 'unknown')).toEqual({ folder: 'unknown', account: '' });
        expect(selectSource({ folder: 'unknown' }, selected.account)).toEqual({ folder: 'all', account: selected.account });
        expect(selectFolder(selected, 'all')).toEqual({ folder: 'all', account: '' });
        const item = { forwarding_account: selected.account, total: 9, unread: 4, starred: 3, attachments: 2 };
        expect(sourceList([item, item])[0]).toMatchObject({ total: 18, unread: 8, starred: 6, attachments: 4 });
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
