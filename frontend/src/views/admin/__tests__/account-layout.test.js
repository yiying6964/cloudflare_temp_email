// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, ref } from 'vue';
import { NMessageProvider } from 'naive-ui';
import Account from '../Account.vue';

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock('@/api', () => ({ api: { fetch } }));
vi.mock('@/store', () => ({ useGlobalState: () => settings }));
vi.mock('@/utils', () => ({ utcToLocalDate: value => value, isAddressExpiredAt: () => false }));
vi.mock('@/i18n/app', () => ({ useScopedI18n: () => ({ t: key => key, locale: ref('en') }) }));
vi.mock('@vueuse/core', async importOriginal => ({
    ...await importOriginal(), useElementSize: () => ({ width }),
}));

const row = {
    id: 13, name: 'team+support@example.org', mail_count: 1642, send_count: 0,
    created_at: '2026-10-09', updated_at: '2026-12-04', source_meta: 'admin',
};
const width = ref(354);
let app, settings, host;

beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    width.value = 354;
    vi.stubGlobal('matchMedia', () => ({
        matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
    }));
    settings = {
        openSettings: ref({ enablePrivateInbox: true, enableAddressExpiry: true, enableAddressPassword: false }),
        loading: ref(false), useUTCDate: ref(false), adminTab: ref('account'),
        adminMailTabAddress: ref(''), adminSendBoxTabAddress: ref(''), adminMailSubTab: ref(''),
    };
    fetch.mockReset().mockResolvedValue({ results: [row], count: 1 });
});
afterEach(() => {
    app.unmount();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

async function mount() {
    app = createApp({ render: () => h(NMessageProvider, null, { default: () => h(Account) }) });
    app.mount(host);
    await vi.waitFor(() => expect(host.textContent).toContain(row.name));
}
const button = key => [...host.querySelectorAll('button')].find(element => element.textContent.trim() === key);

describe('private mailbox list', () => {
    it('fits counts and actions on a phone and opens the correct mailbox without another request', async () => {
        await mount();
        const summary = host.querySelector('.account-summary');
        expect(summary.textContent).toContain('received1,642');
        expect(summary.textContent).toContain('sent0');
        expect(summary.textContent).toContain('neverExpires');
        expect(summary.querySelectorAll('button')).toHaveLength(1);
        expect(host.querySelector('.account-more').getAttribute('aria-label')).toContain(row.name);
        summary.querySelector('button').click();
        expect(settings.adminTab.value).toBe('mails');
        expect(settings.adminMailTabAddress.value).toBe(row.name);
        expect(settings.adminMailSubTab.value).toBe('mails');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('keeps the selection, dates and all sortable columns available across layouts', async () => {
        await mount();
        host.querySelector('tbody [role="checkbox"]').click();
        await nextTick();
        expect(host.textContent).toContain('selectedItems: 1');
        button('tableView').click();
        await nextTick();
        expect(host.textContent).toContain(row.updated_at);
        expect(host.textContent).toContain('1,642');
        expect(host.textContent).toContain('selectedItems: 1');
        button('listView').click();
        await nextTick();
        expect(host.querySelector('.account-summary')).not.toBeNull();
        width.value = 1200;
        await nextTick();
        expect(host.querySelector('.account-summary')).toBeNull();
        expect(host.textContent).toContain(row.created_at);
        expect(host.textContent).toContain('selectedItems: 1');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('keeps the classic mailbox table on sites without the private inbox', async () => {
        settings.openSettings.value.enablePrivateInbox = false;
        await mount();
        expect(host.querySelector('.account-summary')).toBeNull();
        expect(button('tableView')).toBeUndefined();
        expect(host.textContent).toContain(row.updated_at);
        expect(host.querySelector('tbody .n-menu')).not.toBeNull();
    });

    it('keeps plus-addresses intact and does not submit during text composition', async () => {
        await mount();
        const input = host.querySelector('input[aria-label="emailAddress"]');
        input.value = row.name;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await nextTick();
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
        expect(fetch).toHaveBeenCalledTimes(1);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(fetch).toHaveBeenCalledTimes(2);
        const request = new URL(fetch.mock.calls[1][0], 'https://example.org');
        expect(request.searchParams.get('query')).toBe(row.name);
    });
});
