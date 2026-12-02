// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, reactive } from 'vue';
import MailAccount from '../MailAccount.vue';

vi.mock('@/i18n/app', () => ({ useScopedI18n: () => ({ t: key => key }) }));

let app;
let host;
const settle = async () => { await nextTick(); await new Promise(resolve => setTimeout(resolve, 0)); await nextTick(); };
const button = text => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text);
const render = (mail, saveLabel) => {
    app = createApp({ render: () => h(MailAccount, { mail, saveLabel }) });
    app.mount(host);
};

beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});
afterEach(() => { app?.unmount(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

describe('optional account label editor', () => {
    it('does not show a registration form and saves a blank label for the detected source', async () => {
        const mail = reactive({ id: 1, account_status: 'identified', address: 'inbox@example.com',
            forwarding_account: 'me@qq.com', account_label: 'me@qq.com' });
        const save = vi.fn(async (_, label) => { mail.account_label = label; });
        render(mail, save);
        await settle();
        expect(host.textContent.match(/me@qq.com/g)).toHaveLength(1);
        expect(document.querySelector('input')).toBeNull();
        button('editAccountLabel').click();
        await settle();
        expect(document.querySelectorAll('input')).toHaveLength(1);
        expect(document.querySelector('input').value).toBe('');
        document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
        expect(save).toHaveBeenCalledWith(mail, '');
        expect(host.textContent.match(/me@qq.com/g)).toHaveLength(1);
    });
    it('keeps the editor open on a failed save without changing the existing label', async () => {
        const mail = { id: 2, account_status: 'identified', forwarding_account: 'me@gmail.com', account_label: 'Main' };
        render(mail, vi.fn().mockRejectedValue(new Error('Save failed')));
        button('editAccountLabel').click();
        await settle();
        const input = document.querySelector('input');
        input.value = 'New';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
        expect(document.querySelector('[role="alert"]').textContent).toBe('Save failed');
        expect(mail.account_label).toBe('Main');
        expect(document.querySelector('input')).not.toBeNull();
    });
    it('never offers manual source assignment for unknown mail', async () => {
        render({ id: 3, account_status: 'unknown' }, vi.fn());
        await settle();
        expect(host.textContent).toContain('unknownAccount');
        expect(button('editAccountLabel')).toBeUndefined();
        expect(document.querySelector('input')).toBeNull();
    });
});
