<script setup>
import { computed, h } from 'vue';
import { NIcon } from 'naive-ui';
import { DarkModeOutlined, LightModeOutlined, LanguageRound, PersonOutlineRound,
    KeyboardArrowDownRound, ExitToAppRound, SettingsOutlined, MailOutlineRound, KeyboardRound } from '@vicons/material';
import { useRouter, useRoute } from 'vue-router';
import { useScopedI18n } from '@/i18n/app';
import { getLocaleOptions } from '@/i18n/locale-registry';
import { replaceLocaleInFullPath } from '@/i18n/utils';
import { getRouterPathWithLang } from '@/utils';
import { useGlobalState } from '@/store';

defineProps({ signedIn: Boolean });
const emit = defineEmits(['settings', 'shortcuts', 'logout']);
const { isDark, toggleDark, preferredLocale } = useGlobalState();
const { t, locale } = useScopedI18n('views.admin.Inbox');
const { t: header } = useScopedI18n('views.Header');
const router = useRouter();
const route = useRoute();
const languages = getLocaleOptions();
const themeLabel = computed(() => header(isDark.value ? 'light' : 'dark'));
const icon = component => () => h(NIcon, { component });
const options = computed(() => [
    { label: t('singleInbox'), key: 'mailbox', icon: icon(MailOutlineRound) },
    { label: t('appearance'), key: 'appearance', icon: icon(SettingsOutlined) },
    { label: t('shortcuts'), key: 'shortcuts', icon: icon(KeyboardRound) },
    { type: 'divider', key: 'divider' },
    { label: t('exit'), key: 'logout', icon: icon(ExitToAppRound) },
]);

function select(key) {
    if (key === 'mailbox') return router.push(getRouterPathWithLang('/', locale.value));
    if (key === 'appearance') return emit('settings', key);
    emit(key);
}

async function changeLocale(lang) {
    await router.push(replaceLocaleInFullPath(route.fullPath, lang));
    preferredLocale.value = lang;
}
</script>

<template>
    <div class="inbox-utilities">
        <button type="button" class="ib-icon" :title="themeLabel" :aria-label="themeLabel" @click="toggleDark()">
            <n-icon :component="isDark ? LightModeOutlined : DarkModeOutlined" />
        </button>
        <n-dropdown trigger="click" placement="bottom-end" :options="languages" @select="changeLocale">
            <button type="button" class="ib-icon ib-language" :title="header('language')" :aria-label="header('language')">
                <n-icon :component="LanguageRound" />
            </button>
        </n-dropdown>
        <n-dropdown v-if="signedIn" trigger="click" placement="bottom-end" :options="options" @select="select">
            <button type="button" class="ib-admin" :aria-label="t('account')">
                <span class="ib-avatar"><n-icon :component="PersonOutlineRound" /></span>
                <span class="ib-admin-name">{{ t('account') }}</span>
                <n-icon :component="KeyboardArrowDownRound" class="ib-chevron" />
            </button>
        </n-dropdown>
    </div>
</template>

<style scoped>
.inbox-utilities, .ib-admin, .ib-avatar { display: flex; align-items: center; }
.inbox-utilities { gap: 4px; flex: none; }
.ib-admin { gap: 10px; margin-inline-start: 10px; padding: 3px 5px; font-size: var(--body, 14px); font-weight: 550; border-radius: 10px; color: var(--ink); }
.ib-admin:hover { background: var(--hover); }
.ib-avatar { width: 34px; height: 34px; background: var(--active); color: var(--accent); justify-content: center; font-size: 21px; border-radius: 50%; }
.ib-chevron { font-size: 16px; color: var(--muted); }
@media (max-width: 1140px) {
    .ib-admin-name, .ib-chevron { display: none; }
    .ib-admin { margin-inline-start: 2px; }
}
@media (max-width: 720px) {
    .inbox-utilities { gap: 0; }
    .ib-admin { margin: 0; padding: 3px; }
    .ib-avatar { width: 32px; height: 32px; }
}
</style>
