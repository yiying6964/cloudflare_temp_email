// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import SettingsGate from '../SettingsGate.vue';

const { api, settings } = vi.hoisted(() => ({
    api: { getOpenSettings: vi.fn(), getUserSettings: vi.fn() },
    settings: { openSettings: { value: { fetched: false } }, userSettings: { value: { fetched: false } } },
}));
vi.mock('@/api', () => ({ api }));
vi.mock('@/store', () => ({ useGlobalState: () => settings }));
vi.mock('@/i18n/app', () => ({ useScopedI18n: () => ({ t: key => key }) }));
vi.mock('naive-ui', async original => ({
    ...await original(), useMessage: () => ({}), useNotification: () => ({}),
}));

let app, host;
const settle = async () => {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
    await nextTick();
};
function mount() {
    host = document.createElement('div');
    app = createApp({ render: () => h(SettingsGate, {}, { default: () => h('main', 'mail') }) });
    app.mount(host);
}
beforeEach(() => {
    vi.resetAllMocks();
    settings.openSettings.value.fetched = false;
    settings.userSettings.value.fetched = false;
});
afterEach(() => app.unmount());

it('does not mount the wrong mailbox when public settings fail, and can retry', async () => {
    api.getOpenSettings.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    mount();
    await settle();
    expect(host.querySelector('[role="alert"]').textContent).toContain('settingsFailed');
    expect(host.querySelector('main')).toBeNull();
    expect(api.getUserSettings).not.toHaveBeenCalled();
    host.querySelector('button').click();
    await settle();
    expect(host.querySelector('main').textContent).toBe('mail');
    expect(api.getUserSettings).toHaveBeenCalledOnce();
});

it('waits for user authorization before displaying a protected route', async () => {
    settings.openSettings.value.fetched = true;
    let done;
    api.getUserSettings.mockReturnValueOnce(new Promise(resolve => { done = resolve; }));
    mount();
    await nextTick();
    expect(host.querySelector('main')).toBeNull();
    expect(api.getOpenSettings).not.toHaveBeenCalled();
    done();
    await settle();
    expect(host.querySelector('main').textContent).toBe('mail');
});
