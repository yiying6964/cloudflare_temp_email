<script setup>
import { computed, defineAsyncComponent } from 'vue';
import { useHead } from '@unhead/vue';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import './inbox.css';

const InboxLogin = defineAsyncComponent(() => import('./InboxLogin.vue'));
const InboxWorkspace = defineAsyncComponent(() => import('./InboxWorkspace.vue'));
const { isDark, showAdminPage, showAdminAuth, showAuth, openSettings } = useGlobalState();
const { t } = useScopedI18n('views.admin.Inbox');
const locked = computed(() => showAuth.value || openSettings.value.needAuth || !showAdminPage.value || showAdminAuth.value);
useHead({
    title: () => `${t('title')} · ${openSettings.value.title || 'Aisz Mail'}`,
    meta: [{ name: 'referrer', content: 'no-referrer' }],
});
const theme = computed(() => ({
    common: {
        primaryColor: isDark.value ? '#81dec1' : '#09765f',
        primaryColorHover: isDark.value ? '#99ead1' : '#086953',
        primaryColorPressed: isDark.value ? '#62c9aa' : '#045642',
        borderRadius: '8px',
    },
}));
</script>

<template>
    <n-config-provider :theme-overrides="theme" :abstract="true">
        <div class="aisz-inbox" :class="{ 'inbox-dark': isDark }">
            <InboxLogin v-if="locked" />
            <InboxWorkspace v-else />
        </div>
    </n-config-provider>
</template>
