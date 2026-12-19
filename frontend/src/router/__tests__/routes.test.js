// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ jwt: { value: '' }, preferredLocale: { value: '' } }));
vi.mock('@/store', () => ({ useGlobalState: () => state }));
import router from '../index';
import i18n from '@/i18n';

describe('localized mail routes', () => {
    it.each(['/', '/user', '/redeem', '/admin', '/telegram_mail', '/user/oauth2/callback'])(
        'matches %s with or without a locale', path => {
            const base = router.resolve(path);
            expect(base.name).not.toBe('not-found');
            for (const prefix of ['/en', '/zh', '/pt-BR', '/ja', '/de', '/es']) {
                expect(router.resolve(prefix + path).matched[0]).toBe(base.matched[0]);
            }
        });
    it('preserves the classic admin selector while normalizing language and removing the address token', async () => {
        await router.push('/EN/admin?view=classic&jwt=demo#example');
        expect(router.currentRoute.value.name).toBe('admin');
        expect(router.currentRoute.value.fullPath).toBe('/en/admin?view=classic#example');
        expect(state.jwt.value).toBe('demo');
        expect(i18n.global.locale.value).toBe('en');
        await router.push('/ja/admin');
        expect(i18n.global.locale.value).toBe('ja');
        expect(i18n.global.t('views.admin.Inbox.title')).toBe('統合受信トレイ');
        await router.push('/zh/admin');
        expect(router.currentRoute.value.fullPath).toBe('/admin');
        expect(i18n.global.locale.value).toBe('zh');
    });
});
