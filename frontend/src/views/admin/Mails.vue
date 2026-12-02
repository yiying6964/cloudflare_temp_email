<script setup>
import { ref } from 'vue';
import { useMessage } from 'naive-ui';
import { useScopedI18n } from '@/i18n/app'

import { useGlobalState } from '../../store'
import { api } from '../../api'
import MailBox from '../../components/MailBox.vue';

const { adminMailTabAddress } = useGlobalState()

const { t } = useScopedI18n('views.admin.Mails')

const mailBoxKey = ref("")
const message = useMessage();
const saveAccountLabel = async (account) => {
    await api.fetch('/admin/forwarding_accounts', { method: 'POST', body: JSON.stringify(account) });
    message.success(t('saved'));
};

const queryMail = () => {
    adminMailTabAddress.value = (adminMailTabAddress.value || '').trim();
    mailBoxKey.value = Date.now();
}

const fetchMailData = async (limit, offset) => {
    return await api.fetch(
        `/admin/mails`
        + `?limit=${limit}`
        + `&offset=${offset}`
        + (adminMailTabAddress.value ? `&address=${encodeURIComponent(adminMailTabAddress.value)}` : '')
    );
}

const deleteMail = async (curMailId) => {
    await api.fetch(`/admin/mails/${curMailId}`, { method: 'DELETE' });
};
</script>

<template>
    <div style="margin-top: 10px;">
        <n-text depth="3" style="display: block; margin-bottom: 12px;">{{ t('accountHint') }}</n-text>
        <n-input-group>
            <n-input v-model:value="adminMailTabAddress" :placeholder="t('addressQueryTip')"
                @keydown.enter="queryMail" clearable />
            <n-button @click="queryMail" type="primary" tertiary>
                {{ t('query') }}
            </n-button>
        </n-input-group>
        <div style="margin-top: 10px;"></div>
        <MailBox :key="mailBoxKey" :enableUserDeleteEmail="true" :fetchMailData="fetchMailData"
            :deleteMail="deleteMail" :showFilterInput="true" :saveAccountLabel="saveAccountLabel" />
    </div>
</template>
