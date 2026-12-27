<script setup>
import { computed, defineAsyncComponent } from 'vue';
import { useHead } from '@unhead/vue';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import mark from './inbox-mark.svg';
import './inbox.css';

const InboxLogin = defineAsyncComponent(() => import('./InboxLogin.vue'));
const InboxWorkspace = defineAsyncComponent(() => import('./InboxWorkspace.vue'));
const { isDark, showAdminPage, showAdminAuth, showAuth, openSettings } = useGlobalState();
const { t } = useScopedI18n('views.admin.Inbox');
const locked = computed(() => showAuth.value || openSettings.value.needAuth || !showAdminPage.value || showAdminAuth.value);
useHead({
    title: () => `${t('title')} · ${openSettings.value.title || 'Aisz Mail'}`,
    link: [{ rel: 'icon', type: 'image/svg+xml', href: mark }],
    meta: [{ name: 'referrer', content: 'no-referrer' }],
});
</script>

<template>
    <div class="aisz-inbox" :class="{ 'inbox-dark': isDark }">
        <InboxLogin v-if="locked" />
        <InboxWorkspace v-else />
    </div>
</template>
