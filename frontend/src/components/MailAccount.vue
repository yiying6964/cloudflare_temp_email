<script setup>
import { computed, ref, watch } from 'vue';
import { useScopedI18n } from '@/i18n/app';
import { forwardingAccountText } from '../utils/forwarding-account';

const props = defineProps({
  mail: { type: Object, required: true },
  saveLabel: { type: Function, default: null },
});
const { t } = useScopedI18n('components.MailContentRenderer');
const editing = ref(false);
const draft = ref('');
const saving = ref(false);
const error = ref('');
const identified = computed(() => props.mail.account_status === 'identified' && !!props.mail.forwarding_account);
const display = computed(() => forwardingAccountText(props.mail, t('unknownAccount')));

watch(() => props.mail.entry_key || props.mail.id, () => { editing.value = false; });
const openEditor = () => {
  const label = props.mail.account_label?.trim() || '';
  draft.value = label.toLowerCase() === props.mail.forwarding_account.toLowerCase() ? '' : label;
  error.value = '';
  editing.value = true;
};
const save = async () => {
  if (saving.value || !identified.value || !props.saveLabel) return;
  saving.value = true;
  error.value = '';
  try {
    await props.saveLabel(props.mail, draft.value.trim());
    editing.value = false;
  } catch (cause) {
    error.value = cause.message || t('accountLabelFailed');
  } finally {
    saving.value = false;
  }
};
</script>

<template>
  <div class="mail-account">
    <n-text depth="3">{{ t('forwardingAccount') }}</n-text>
    <slot name="account" :display="display" :identified="identified">
      <n-text :type="identified ? 'success' : 'default'" :title="t('accountClassificationHint')" class="account-value">{{ display }}</n-text>
    </slot>
    <n-button v-if="identified && saveLabel" text size="small" :aria-label="t('editAccountLabel')"
      :title="t('editAccountLabel')" @click="openEditor">
      <slot name="edit">{{ t('editAccountLabel') }}</slot>
    </n-button>
    <n-modal v-model:show="editing" preset="card" :title="t('editAccountLabel')" :mask-closable="!saving"
      :closable="!saving" :close-on-esc="!saving" style="width: min(420px, calc(100vw - 32px));">
      <n-text class="account-value">{{ mail.forwarding_account }}</n-text>
      <n-form style="margin-top: 16px;" @submit.prevent="save">
        <n-form-item :label="t('accountLabelOptional')">
          <n-input v-model:value="draft" :maxlength="80" :disabled="saving" :placeholder="t('accountLabelHint')"
            :aria-label="t('accountLabelOptional')" />
        </n-form-item>
        <n-text v-if="error" type="error" role="alert">{{ error }}</n-text>
        <n-flex justify="end">
          <n-button :disabled="saving" @click="editing = false">{{ t('cancelAccountLabel') }}</n-button>
          <n-button type="primary" :loading="saving" :disabled="saving" attr-type="submit">{{ t('saveAccountLabel') }}</n-button>
        </n-flex>
      </n-form>
    </n-modal>
  </div>
</template>

<style scoped>
.mail-account { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.account-value { overflow-wrap: anywhere; min-width: 0; }
</style>
