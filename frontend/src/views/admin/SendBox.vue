<script setup>
import { ref } from 'vue'
import { useScopedI18n } from '@/i18n/app'

import { useGlobalState } from '../../store'
import { api } from '../../api'
import SendBox from '../../components/SendBox.vue';

const { adminSendBoxTabAddress } = useGlobalState()
const address = ref(adminSendBoxTabAddress.value)
const revision = ref(0)

const { t } = useScopedI18n('views.admin.SendBox')

function query() {
    adminSendBoxTabAddress.value = address.value = (address.value || '').trim();
    revision.value++;
}

const fetchData = async (limit, offset) => {
    return await api.fetch(
        `/admin/sendbox?limit=${limit}&offset=${offset}`
        + (adminSendBoxTabAddress.value ? `&address=${encodeURIComponent(adminSendBoxTabAddress.value)}` : '')
    );
}

const deleteSentMail = async (curMailId) => {
    await api.fetch(`/admin/sendbox/${curMailId}`, { method: 'DELETE' });
};
</script>

<template>
    <div>
        <n-input-group>
            <n-input v-model:value="address" :placeholder="t('queryTip')" @keydown.enter="query" clearable />
            <n-button @click="query" type="primary" tertiary>
                {{ t('query') }}
            </n-button>
        </n-input-group>
        <SendBox :key="revision" style="margin-top: 10px;" :enableUserDeleteEmail="true" :deleteMail="deleteSentMail"
            :fetchMailData="fetchData" :showEMailFrom="true" />
    </div>
</template>

<style scoped>
.n-pagination {
    margin-top: 10px;
    margin-bottom: 10px;
}
</style>
