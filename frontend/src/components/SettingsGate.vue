<script setup>
import { onMounted, ref } from 'vue';
import { useMessage, useNotification } from 'naive-ui';
import { api } from '@/api';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';

const message = useMessage();
const notification = useNotification();
const { t } = useScopedI18n('views.Header');
const { t: inbox } = useScopedI18n('views.admin.Inbox');
const { openSettings, userSettings } = useGlobalState();
const state = ref('loading');

// Do not mount the wrong login form or start mailbox requests before we know
// which features and authentication methods this installation uses.
async function start() {
    state.value = 'loading';
    if (!openSettings.value.fetched && !(await api.getOpenSettings(message, notification))) {
        state.value = 'failed';
        return;
    }
    if (!userSettings.value.fetched) await api.getUserSettings(message);
    state.value = 'ready';
}
onMounted(start);
</script>

<template>
    <slot v-if="state === 'ready'" />
    <div v-else class="site-start" :aria-busy="state === 'loading'">
        <div v-if="state === 'failed'" role="alert">
            <p>{{ t('settingsFailed') }}</p>
            <n-button type="primary" @click="start">{{ inbox('retry') }}</n-button>
        </div>
    </div>
</template>

<style scoped>
.site-start { display: grid; min-height: 100vh; min-height: 100dvh; place-items: center; padding: 20px; box-sizing: border-box; text-align: center; }
</style>
