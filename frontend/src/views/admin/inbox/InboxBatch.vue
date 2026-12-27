<script setup>
import { computed, ref } from 'vue';
import { CloseRound, DeleteOutlineRound, FileDownloadOutlined, MarkEmailReadOutlined,
    MarkEmailUnreadOutlined, StarRound, StarBorderRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import InboxAction from './InboxAction.vue';

const props = defineProps({ box: { type: Object, required: true } });
const { t } = useScopedI18n('views.admin.Inbox');
const { t: common } = useScopedI18n('components.MailBox');
const selected = computed(() => props.box.selection);
const all = computed(() => selected.value.length > 0 && selected.value.length === props.box.rows.length);
const read = computed(() => selected.value.some(row => row.is_unread));
const star = computed(() => selected.value.some(row => !row.starred));
const disabled = computed(() => !selected.value.length || props.box.busy);
const removing = ref(false);

function act(action) {
    if (disabled.value) return;
    removing.value = false;
    props.box.runAction(action, selected.value);
}
</script>

<template>
    <div class="batch" :title="t('bulkHint')">
        <label>
            <input type="checkbox" :checked="all" :indeterminate="!all && selected.length > 0"
                :aria-label="t(all ? 'undoSelection' : 'selectPage')" :title="t(all ? 'undoSelection' : 'selectPage')"
                :disabled="box.busy" @change="box.selectPage" />
            <span aria-live="polite" class="ib-truncate">{{ box.downloading
                ? t('exportProgress', { current: box.exported, count: selected.length })
                : t('selected', { count: selected.length }) }}</span>
        </label>
        <InboxAction v-if="box.readEnabled" :disabled="disabled" :label="t(read ? 'read' : 'markUnread')"
            :icon="read ? MarkEmailReadOutlined : MarkEmailUnreadOutlined" @click="act(read ? 'read' : 'unread')" />
        <InboxAction :disabled="disabled" :label="t(star ? 'star' : 'unstar')" :icon="star ? StarBorderRound : StarRound"
            @click="act(star ? 'star' : 'unstar')" />
        <InboxAction v-if="!box.downloading" :label="t('export')" :icon="FileDownloadOutlined" :disabled="disabled"
            @click="box.exportSelection" />
        <n-spin v-else :size="18" style="padding: 6px;" />
        <InboxAction :label="common('delete')" :icon="DeleteOutlineRound" class="is-danger" :disabled="disabled"
            @click="removing = true" />
        <InboxAction v-if="box.downloading" :label="t('cancelExport')" :icon="CloseRound" @click="box.cancelExport" />
        <InboxAction v-else :label="t('clearSelection')" :icon="CloseRound" :disabled="box.busy" @click="box.clearSelection" />
    </div>
    <n-modal v-model:show="removing" preset="dialog" type="warning" :title="common('delete')"
        style="max-width: calc(100vw - 28px);">
        <p>{{ t('deleteConfirm', { count: selected.length }) }}</p>
        <template #action>
            <n-button @click="removing = false">{{ t('cancel') }}</n-button>
            <n-button type="error" :disabled="disabled" @click="act('delete')">{{ common('delete') }}</n-button>
        </template>
    </n-modal>
</template>

<style scoped>
.batch { display: flex; min-height: var(--bar-height); align-items: center; padding: 0 12px 0 18px; background: var(--active);
    color: var(--accent); border-bottom: 1px solid var(--line); font-size: var(--body); font-weight: 600; }
label { display: flex; min-width: 0; flex: 1; align-items: center; gap: 10px; min-height: 42px; cursor: pointer; }
input { margin: 0; width: 18px; height: 18px; flex: none; accent-color: var(--brand); cursor: pointer; }
@container inbox-list (max-width: 380px) {
    .batch { padding-right: 4px; font-size: var(--small); }
    .batch .ib-icon { width: 34px; }
    label { gap: 6px; }
}
</style>
