import { describe, it, expect } from 'vitest';
import { normalizeForwardingAccount, identifyForwardingAccount } from '../../../../worker/src/utils/forwarding_account';
import { forwardingAccountText } from '../forwarding-account';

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
            { address, source: 'x@y.com', label: 5 }, { address, source: 'x@y.com', label: 'a'.repeat(81) }]) {
            expect(() => normalizeForwardingAccount(value)).toThrow();
        }
    });
    it('recognizes QQ envelope independently of original sender and BCC recipient', () => {
        expect(identifyForwardingAccount(row, accounts)).toMatchObject({ forwarding_account: '123456@qq.com', account_method: 'qq-envelope' });
        expect(identifyForwardingAccount({ ...row, raw: row.raw.replace('To: 123456@qq.com', 'To: hidden@example.org') }, accounts).account_label).toBe('QQ');
    });
    it('accepts absent, empty and redundant labels without affecting identification', () => {
        for (const label of [undefined, '', ' ', ' 123456@QQ.COM ']) {
            expect(normalizeForwardingAccount({ address, source: '123456@qq.com', label }).label).toBe('');
        }
        expect(identifyForwardingAccount(row, [])).toMatchObject({
            account_status: 'identified', forwarding_account: '123456@qq.com', account_label: null,
        });
        expect(identifyForwardingAccount(row, [{ address, source: '123456@qq.com', label: '123456@qq.com' }]).account_label).toBeNull();
    });
    it('rejects mismatched envelope destination and duplicated markers', () => {
        for (const changed of [
            { ...row, source: '123456+auto_=other=in.example.com@qq.com' },
            { ...row, source: 'unrelated@example.com' },
            { ...row, raw: 'X-QQ-AUTO-FWD:inbox@in.example.com\r\n' + row.raw },
        ]) expect(identifyForwardingAccount(changed, accounts).account_status).toBe('unknown');
    });
    it('recognizes unregistered recipients with folding, not From, body or display names', () => {
        const classify = raw => identifyForwardingAccount({ address, source: 'bounce@example.org', raw }, accounts);
        expect(classify('To: Name\r\n <123456@qq.com>\r\n\r\nBody').account_method).toBe('recipient-header');
        expect(classify('To: "123456@qq.com" <stranger@example.org>\r\nFrom: 123456@qq.com\r\n\r\nTo: 123456@qq.com'))
            .toMatchObject({ forwarding_account: 'stranger@example.org', account_label: null });
        expect(classify('X-Original-To: 123456@qq.com\r\n\r\nBody').account_label).toBe('QQ');
        expect(classify('From: 123456@qq.com\r\n\r\nTo: 123456@qq.com').account_status).toBe('unknown');
    });
    it('does not use labels to break ties between any recipients', () => {
        const result = identifyForwardingAccount({ address, raw: 'To: 123456@qq.com\r\nCc: unregistered@example.com\r\n\r\nBody' }, accounts);
        expect(result).toMatchObject({ forwarding_account: null, account_status: 'ambiguous' });
    });
    it('recognizes a Gmail forwarding pair without registration even for BCC', () => {
        const raw = `X-Forwarded-To: ${address}\r\nX-Forwarded-For: me@gmail.com\r\n ${address}\r\nDelivered-To: me@gmail.com\r\nTo: undisclosed-recipients:;\r\n\r\nBody`;
        expect(identifyForwardingAccount({ address, raw })).toMatchObject({
            forwarding_account: 'me@gmail.com', account_method: 'forwarded-for', account_label: null,
        });
        for (const changed of [raw.replace('Delivered-To: me@gmail.com', 'Delivered-To: another@gmail.com'),
            raw.replace('me@gmail.com\r\n ', 'first@gmail.com me@gmail.com\r\n ')]) {
            expect(identifyForwardingAccount({ address, raw: changed }).account_status).toBe('ambiguous');
        }
        expect(identifyForwardingAccount({ address, raw: raw.replace('X-Forwarded-To:', 'Invalid:') }).account_status).toBe('unknown');
        expect(identifyForwardingAccount({ address, raw: `X-Forwarded-For: me@gmail.com ${address}\r\n${raw}` }).account_status).toBe('unknown');
    });
    it('uses unique original delivery information ahead of To/Cc but rejects conflicting delivery accounts', () => {
        const raw = `Delivered-To: ${address}\r\nX-Original-To: me@outlook.com\r\nTo: list@example.org\r\n\r\nBody`;
        expect(identifyForwardingAccount({ address, raw }).forwarding_account).toBe('me@outlook.com');
        expect(identifyForwardingAccount({ address, raw: `Delivered-To: other@outlook.com\r\n${raw}` }).account_status).toBe('ambiguous');
        expect(identifyForwardingAccount({ address, raw: `To: ${address}\r\nCc: stranger@example.org\r\n\r\nBody` }).account_status).toBe('unknown');
    });
    it('scopes labels to the actual receiving mailbox', () => {
        const result = identifyForwardingAccount({ address: 'second@in.example.com', raw: 'To: 123456@qq.com\r\n\r\nBody' }, accounts);
        expect(result).toMatchObject({ forwarding_account: '123456@qq.com', account_label: null });
    });
    it('keeps direct mail, malformed headers and other receiving mailboxes unknown', () => {
        for (const changed of [{ ...row, address: 'other@in.example.com' }, { ...row, raw: '' },
            { address, source: '123456@qq.com', raw: 'To: inbox@in.example.com\r\n\r\nBody' },
            { ...row, raw: 'A'.repeat(65537) + '\r\n\r\nBody' }]) {
            expect(identifyForwardingAccount(changed, accounts).account_status).toBe('unknown');
        }
    });
});

describe('account display', () => {
    it('shows an identified address once without requiring a label', () => {
        for (const label of [null, '', '123456@qq.com', ' 123456@QQ.COM ']) {
            expect(forwardingAccountText({ account_status: 'identified', forwarding_account: '123456@qq.com', account_label: label }, 'Unknown'))
                .toBe('123456@qq.com');
        }
    });
    it('keeps useful labels and never presents unknown or ambiguous mail as identified', () => {
        const mail = { account_status: 'identified', forwarding_account: '123456@qq.com', account_label: 'QQ' };
        expect(forwardingAccountText(mail, 'Unknown')).toBe('QQ · 123456@qq.com');
        for (const account_status of ['unknown', 'ambiguous']) {
            expect(forwardingAccountText({ ...mail, account_status }, 'Unknown')).toBe('Unknown');
        }
    });
});
