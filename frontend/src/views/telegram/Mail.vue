<script setup>
import { useRoute } from 'vue-router'

import { useGlobalState } from '../../store'
import { api } from '../../api'
import { onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { processItem, releaseAttachments } from '../../utils/email-parser'
import { useScopedI18n } from '@/i18n/app'
import MailContentRenderer from '../../components/MailContentRenderer.vue'

const { telegramApp } = useGlobalState()
const { t } = useScopedI18n('views.admin.Inbox')
const route = useRoute()

const curMail = shallowRef(null);
const failed = ref(false);
let request;

function clear() {
    request?.abort();
    releaseAttachments(curMail.value);
    curMail.value = null;
}

const fetchMailData = async () => {
    clear();
    failed.value = false;
    const { initData } = telegramApp.value;
    if (!initData || !route.query.mail_id) return;
    const { signal } = request = new AbortController();
    try {
        const res = await api.fetch(`/telegram/get_mail`, {
            method: 'POST', signal,
            body: JSON.stringify({ initData, mailId: route.query.mail_id })
        });
        if (signal.aborted) return;
        const item = await processItem(res);
        if (signal.aborted) releaseAttachments(item);
        else curMail.value = item;
    } catch {
        if (!signal.aborted) failed.value = true;
    }
};

watch([() => telegramApp.value.initData, () => route.query.mail_id], fetchMailData, { immediate: true });
onBeforeUnmount(clear);
</script>

<template>
    <div class="center">
        <n-card :bordered="false" embedded v-if="curMail" style="max-width: 800px;">
            <MailContentRenderer :mail="curMail" private-view :show-e-mail-to="false" />
        </n-card>
        <n-result v-else-if="failed" status="error" :title="t('detailFailed')">
            <template #footer><n-button @click="fetchMailData">{{ t('retry') }}</n-button></template>
        </n-result>
    </div>
</template>


<style scoped>
.center {
    display: flex;
    text-align: left;
    place-items: center;
    justify-content: center;
    min-height: 80vh;
}
</style>
