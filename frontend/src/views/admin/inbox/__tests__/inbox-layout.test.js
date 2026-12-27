// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, reactive, ref } from 'vue';
import { NMessageProvider } from 'naive-ui';
import MailContentRenderer from '@/components/MailContentRenderer.vue';
import InboxReader from '../InboxReader.vue';
import InboxRow from '../InboxRow.vue';
import InboxTypography from '../InboxTypography.vue';

vi.mock('@/i18n/app', () => ({ useScopedI18n: () => ({ t: key => key }) }));
vi.mock('@/api', () => ({ api: {} }));
vi.mock('@/utils', () => ({ utcToLocalDate: value => value }));
vi.mock('@/store', () => ({ useGlobalState: () => ({
    useUTCDate: ref(false), isDark: ref(false), preferShowTextMail: ref(false),
    useIframeShowMail: ref(false), autoLoadRemoteImages: ref(false), mailListPreviewLineClamp: ref(1),
}) }));

let app, host;
const label = name => document.querySelector('[aria-label="' + name + '"]');
function mount(render) {
    app = createApp({ render: () => h(NMessageProvider, null, { default: render }) });
    app.mount(host);
}
beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    vi.stubGlobal('matchMedia', () => ({
        matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }));
});
afterEach(() => {
    app.unmount();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

describe('inbox typography', () => {
    it.each([[90, 'zoomOut', 80], [150, 'zoomIn', 160]])('keeps focus at the %s to %s limit', async (start, action, limit) => {
        const view = reactive({ size: 'regular', zoom: start });
        mount(() => h(InboxTypography, {
            ...view, 'onUpdate:size': value => view.size = value, 'onUpdate:zoom': value => view.zoom = value,
        }));
        const trigger = label('textOptions');
        trigger.click();
        await nextTick();
        await nextTick();
        expect(document.activeElement.value).toBe('regular');
        document.querySelector('input[value="large"]').click();
        await nextTick();
        expect(view.size).toBe('large');
        expect(view.zoom).toBe(start);
        const adjust = label(action);
        adjust.focus();
        adjust.click();
        await nextTick();
        expect(view.zoom).toBe(limit);
        expect(adjust.disabled).toBe(true);
        expect(document.activeElement).toBe(label('messageZoom'));
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await nextTick();
        expect(document.activeElement).toBe(trigger);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        trigger.click();
        await nextTick();
        const buttons = document.querySelectorAll('.type-panel footer button');
        [...buttons].find(button => button.textContent.trim() === 'resetText').click();
        await nextTick();
        expect(view).toEqual({ size: 'regular', zoom: 100 });
        expect(document.querySelector('.type-panel')).toBeNull();
    });
});

const mail = {
    id: 7, entry_key: 'example', sender: 'Studio <editor@example.org>', source: 'Studio <editor@example.org>',
    subject: 'Proofs', forwarding_account: 'a-very-long-team-address@example.net', account_status: 'identified',
    address: 'inbox@example.com', created_at: '2026-12-01 08:12:44', text: 'Mail text', preview: 'Mail text', hasHtml: false,
};

describe('inbox list and reader', () => {
    it('preserves the full source and shows a matched excerpt even in compact view', async () => {
        const query = ref('');
        mount(() => h(InboxRow, { row: mail, query: query.value, dense: true }));
        expect(host.querySelector('.byline .sender').textContent).toBe('Studio');
        expect(host.querySelector('.byline .source').textContent).toBe(mail.forwarding_account);
        expect(host.querySelector('.domain').textContent).toBe('@example.net');
        expect(host.querySelector('.preview')).toBeNull();
        query.value = 'mail';
        await nextTick();
        expect(host.querySelector('.preview mark').textContent).toBe('Mail');
        query.value = 'example.net';
        await nextTick();
        expect(host.querySelector('.source mark').textContent).toBe('example.net');
    });

    it('filters by the original account, not the sender, without changing mail state', async () => {
        const box = reactive({
            active: { ...mail }, detail: { ...mail }, overview: { count: 1 }, position: 1, split: true,
            filters: { folder: 'unread', account: '', q: 'proof' }, busy: false, change: vi.fn(), runAction: vi.fn(),
        });
        mount(() => h(InboxReader, { box, zoom: 120 }));
        expect(host.querySelector('.reader-page h2').textContent).toBe(mail.subject);
        expect(host.querySelector('.mail-content').style.getPropertyValue('--body-zoom')).toBe('1.2');
        const source = host.querySelector('.source-link');
        source.click();
        expect(box.change).toHaveBeenCalledWith({ folder: 'unread', account: mail.forwarding_account });
        box.filters.account = mail.forwarding_account;
        await nextTick();
        expect(source.getAttribute('aria-pressed')).toBe('true');
        source.click();
        expect(box.change).toHaveBeenLastCalledWith({ folder: 'unread', account: '' });
        box.active.account_status = 'ambiguous';
        await nextTick();
        expect(host.querySelector('.source-link')).toBeNull();
        expect(host.querySelector('.source-line').textContent).toContain('unknownAccount');
        expect(box.runAction).not.toHaveBeenCalled();
    });

    it('shares zoom between the full-screen reader and the original message without scaling its header', async () => {
        const box = reactive({
            active: { ...mail }, detail: { ...mail }, overview: { count: 1 }, position: 1, split: true,
            filters: { folder: 'all', account: '' }, compact: false, runAction: vi.fn(),
        });
        const zoom = ref(100);
        mount(() => h(InboxReader, { box, zoom: zoom.value, 'onUpdate:zoom': value => zoom.value = value }));
        label('fullscreen').click();
        await vi.waitFor(() => expect(document.querySelector('.focus-heading h1')?.textContent).toBe(mail.subject));
        const full = document.querySelector('.fullscreen-mail-content');
        expect(full.querySelector('.mail-text').textContent).toBe(mail.text);
        label('zoomIn').click();
        await nextTick();
        expect(zoom.value).toBe(110);
        expect(full.style.getPropertyValue('--body-zoom')).toBe('1.1');
        expect(full.querySelector('.focus-heading').style.zoom).toBeFalsy();
        full.querySelector('.focus-toolbar button').click();
        await vi.waitFor(() => expect(document.querySelector('.focus-heading')).toBeNull());
        expect(host.querySelector('.mail-content').style.getPropertyValue('--body-zoom')).toBe('1.1');
        box.compact = true;
        await nextTick();
        expect(label('fullscreen')).toBeNull();
        expect(label('moreActions')).not.toBeNull();
        expect(box.runAction).not.toHaveBeenCalled();
    });

    it.each([true, false])('preserves the default header without the inbox page slot (private=%s)', privateView => {
        mount(() => h(MailContentRenderer, { mail, privateView, showEMailTo: false }));
        const details = host.querySelector('.mail-details');
        expect(details.textContent).toContain(mail.source);
        expect(details.textContent).not.toContain(mail.address);
        expect(host.querySelector('.reader-page')).toBeNull();
        expect(host.querySelector('.private-content')).toBeNull();
        expect(host.querySelector('.mail-text').textContent).toBe(mail.text);
    });
});
