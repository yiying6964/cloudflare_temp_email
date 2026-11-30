import { describe, it, expect } from 'vitest';
import { normalizeForwardingAccount, identifyForwardingAccount } from '../../../../worker/src/utils/forwarding_account';

const address = 'inbox@in.example.com';
const accounts = [{ address, source: '123456@qq.com', label: 'QQ' },
    { address, source: 'other@example.com', label: 'Other' }];
const row = { address, source: '123456+auto_=inbox=in.example.com@qq.com',
    raw: 'From: sender@example.org\r\nTo: 123456@qq.com\r\nX-QQ-AUTO-FWD:inbox@in.example.com\r\n\r\nCode: 123456' };

describe('shared inbox attribution', () => {
    it('normalizes configuration and rejects invalid accounts', () => {
        expect(normalizeForwardingAccount({ address: ' Inbox@in.example.com ', source: ' Me@QQ.COM ', label: ' Main QQ ' }))
            .toEqual({ address, source: 'me@qq.com', label: 'Main QQ' });
        for (const value of [null, {}, { address, source: 'bad', label: 'QQ' },
            { address, source: 'x@y.com', label: ' ' }, { address, source: 'x@y.com', label: 'a'.repeat(81) }]) {
            expect(() => normalizeForwardingAccount(value)).toThrow();
        }
    });
    it('recognizes QQ envelope independently of original sender and BCC recipient', () => {
        expect(identifyForwardingAccount(row, accounts)).toMatchObject({ forwarding_account: '123456@qq.com', account_method: 'qq-envelope' });
        expect(identifyForwardingAccount({ ...row, raw: row.raw.replace('To: 123456@qq.com', 'To: hidden@example.org') }, accounts).account_label).toBe('QQ');
    });
    it('rejects mismatched envelope destination, duplicated markers and unregistered QQ', () => {
        for (const changed of [
            { ...row, source: '123456+auto_=other=in.example.com@qq.com' },
            { ...row, source: '999999+auto_=inbox=in.example.com@qq.com' },
            { ...row, raw: 'X-QQ-AUTO-FWD:inbox@in.example.com\r\n' + row.raw },
        ]) expect(identifyForwardingAccount(changed, accounts).account_status).toBe('unknown');
    });
    it('matches registered recipient headers with folding, not From, body or display names', () => {
        const classify = raw => identifyForwardingAccount({ address, source: 'bounce@example.org', raw }, accounts);
        expect(classify('To: Name\r\n <123456@qq.com>\r\n\r\nBody').account_method).toBe('recipient-header');
        expect(classify('To: "123456@qq.com" <stranger@example.org>\r\nFrom: 123456@qq.com\r\n\r\nTo: 123456@qq.com').account_status).toBe('unknown');
        expect(classify('X-Original-To: 123456@qq.com\r\n\r\nBody').account_label).toBe('QQ');
    });
    it('does not guess when multiple registered recipients match', () => {
        const result = identifyForwardingAccount({ address, raw: 'To: 123456@qq.com, other@example.com\r\n\r\nBody' }, accounts);
        expect(result).toMatchObject({ forwarding_account: null, account_status: 'ambiguous' });
    });
    it('keeps direct mail, malformed headers and other receiving mailboxes unknown', () => {
        for (const changed of [{ ...row, address: 'other@in.example.com' }, { ...row, raw: '' },
            { address, source: '123456@qq.com', raw: 'To: inbox@in.example.com\r\n\r\nBody' },
            { ...row, raw: 'A'.repeat(65537) + '\r\n\r\nBody' }]) {
            expect(identifyForwardingAccount(changed, accounts).account_status).toBe('unknown');
        }
    });
});
