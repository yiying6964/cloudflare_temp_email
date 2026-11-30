<script setup>
import { ref, onMounted, computed } from 'vue';
import { useMessage } from 'naive-ui';
import { useScopedI18n } from '@/i18n/app'

import { useGlobalState } from '../../store'
import { api } from '../../api'
import MailBox from '../../components/MailBox.vue';

const { adminMailTabAddress } = useGlobalState()

const { t } = useScopedI18n('views.admin.Mails')

const mailBoxKey = ref("")
const message = useMessage();
const accounts = ref([]);
const saving = ref(false);
const editor = ref({ address: '', source: '', label: '' });
const selectedAccount = ref(null);
const accountOptions = computed(() => accounts.value.map((account, index) => ({
    value: index, label: `${account.label} · ${account.source}`
})));
const loadAccounts = async () => {
    const data = await api.fetch('/admin/forwarding_accounts');
    accounts.value = data.results;
};
onMounted(() => { loadAccounts().catch(error => message.error(error.message)); });
const selectAccount = (index) => {
    selectedAccount.value = index;
    editor.value = index === null ? { address: '', source: '', label: '' } : { ...accounts.value[index] };
};
const saveAccount = async () => {
    saving.value = true;
    try {
        await api.fetch('/admin/forwarding_accounts', { method: 'POST', body: JSON.stringify(editor.value) });
        await loadAccounts();
        queryMail();
        message.success(t('saved'));
    } catch (error) {
        message.error(error.message);
    } finally {
        saving.value = false;
    }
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
        <n-collapse style="margin-bottom: 12px;">
            <n-collapse-item :title="t('manageAccounts')" name="accounts">
                <n-text depth="3">{{ t('accountHint') }}</n-text>
                <n-select :value="selectedAccount" :options="accountOptions" clearable filterable
                    :placeholder="t('editAccount')" :aria-label="t('editAccount')" @update:value="selectAccount"
                    style="margin-top: 12px;" />
                <n-form label-placement="top" style="margin-top: 12px;" @submit.prevent="saveAccount">
                    <n-form-item :label="t('receivingAddress')">
                        <n-input v-model:value="editor.address" :placeholder="t('receivingAddress')" />
                    </n-form-item>
                    <n-form-item :label="t('sourceAccount')">
                        <n-input v-model:value="editor.source" :placeholder="t('sourceAccount')" />
                    </n-form-item>
                    <n-form-item :label="t('accountLabel')">
                        <n-input v-model:value="editor.label" :maxlength="80" :placeholder="t('accountLabel')" />
                    </n-form-item>
                    <n-button type="primary" :loading="saving" :disabled="saving" @click="saveAccount">{{ t('saveAccount') }}</n-button>
                </n-form>
            </n-collapse-item>
        </n-collapse>
        <n-input-group>
            <n-input v-model:value="adminMailTabAddress" :placeholder="t('addressQueryTip')"
                @keydown.enter="queryMail" clearable />
            <n-button @click="queryMail" type="primary" tertiary>
                {{ t('query') }}
            </n-button>
        </n-input-group>
        <div style="margin-top: 10px;"></div>
        <MailBox :key="mailBoxKey" :enableUserDeleteEmail="true" :fetchMailData="fetchMailData"
            :deleteMail="deleteMail" :showFilterInput="true" />
    </div>
</template>
