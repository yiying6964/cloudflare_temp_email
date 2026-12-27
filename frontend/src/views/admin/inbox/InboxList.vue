<script setup>
import { computed, nextTick, ref, watch } from 'vue';
import { useStorage } from '@vueuse/core';
import { ChecklistRound, ChevronLeftRound, ChevronRightRound, CloseRound, ExpandMoreRound,
    FormatLineSpacingRound, ErrorOutlineRound, InboxOutlined, RefreshRound,
    SearchRound, ViewListRound, ViewSidebarOutlined } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { formatDate } from './inbox-utils';
import InboxAction from './InboxAction.vue';
import InboxBatch from './InboxBatch.vue';
import InboxRow from './InboxRow.vue';

const props = defineProps({ box: { type: Object, required: true }, refreshMenu: Boolean });
const emit = defineEmits(['reset', 'classic']);
const { t } = useScopedI18n('views.admin.Inbox');
const { t: common } = useScopedI18n('components.MailBox');
const { mailListView, useUTCDate } = useGlobalState();
const scroller = ref(null);
const refreshButton = ref(null);
const refreshOpen = ref(false);
watch(() => props.refreshMenu, visible => { if (!visible) refreshOpen.value = false; });
function closeRefresh() {
    refreshOpen.value = false;
    refreshButton.value?.$el.focus({ preventScroll: true });
}
const dense = useStorage('privateInboxDense', false);
const { filters } = props.box;
const count = computed(() => props.box.overview.count);
const heading = computed(() => filters.q ? t('results') : t(filters.folder));
const source = computed(() => props.box.sources.find(item => item.address === filters.account));
const chips = computed(() => [
    ...(filters.account ? [['account', source.value?.label || filters.account, '']] : []),
    ...(filters.folder !== 'all' && filters.q ? [['folder', t(filters.folder), 'all']] : []),
    ...(filters.address ? [['address', filters.address, '']] : []),
    ...(filters.days ? [['days', t('days' + filters.days), 0]] : []),
]);
const syncLabel = computed(() => props.box.syncing ? t('syncing') : (props.box.lastSync
    ? t('synced', { time: formatDate(props.box.lastSync, { utc: useUTCDate.value }) }) : ''));
const range = computed(() => {
    const start = (filters.page - 1) * filters.limit;
    return count.value ? `${start + 1}–${start + props.box.rows.length} / ${count.value}` : '0';
});
const pageSizes = computed(() => [10, 20, 50, 100].map(size => ({ label: t('pageSize', { size }), key: size })));
const noChange = computed(() => props.box.busy || props.box.loading || props.box.selecting);
const total = computed(() => props.box.overview.pending + props.box.overview.counts.all);
function jump(value) {
    const page = Number(value);
    if (Number.isInteger(page) && page >= 1 && page <= props.box.totalPages && page !== filters.page) {
        props.box.change({ page });
    }
}
function visibleRow(key) {
    const nodes = scroller.value?.querySelectorAll('[data-entry]') || [];
    return Array.from(nodes).find(node => node.dataset.entry === key);
}
function reveal(key, focus = false) {
    const row = visibleRow(key);
    if (!row || !scroller.value?.clientHeight) return;
    if (focus) row.querySelector('.body')?.focus({ preventScroll: true });
    row.scrollIntoView({ block: 'nearest' });
}
watch(filters, () => { if (scroller.value) scroller.value.scrollTop = 0; });
watch(dense, () => {
    if (props.box.active && props.box.split) reveal(props.box.active.entry_key);
}, { flush: 'post' });
watch(() => props.box.active?.entry_key, async key => {
    if (!key) return;
    await nextTick();
    reveal(key);
});
defineExpose({ reveal });
</script>

<template>
    <section class="mail-list" :class="{ dense }" :aria-label="t('list')">
        <InboxBatch v-if="box.selecting" :box="box" />
        <header v-else class="list-head">
            <h1 class="ib-truncate">{{ heading }}</h1>
            <span class="total" aria-live="polite">{{ box.loading && !count ? '…' : count }}</span>
            <div class="controls">
                <button type="button" class="ib-button select-many" :title="common('multiAction')" :aria-label="common('multiAction')"
                    :disabled="noChange || !count" @click="box.selecting = true">
                    <n-icon :component="ChecklistRound" /><span>{{ common('multiAction') }}</span>
                </button>
                <InboxAction :icon="FormatLineSpacingRound" :aria-pressed="dense"
                    :label="t(dense ? 'comfortableRows' : 'compactRows')" :class="{ 'is-active': dense }" @click="dense = !dense" />
                <InboxAction v-if="!box.compact" :icon="box.split ? ViewListRound : ViewSidebarOutlined"
                    :label="t(box.split ? 'listMode' : 'splitMode')" :disabled="box.busy"
                    @click="mailListView = !mailListView" />
                <span class="vline" />
                <InboxAction :icon="RefreshRound" :label="common('refresh')" :disabled="noChange || box.syncing"
                    :class="{ spinning: box.syncing }" @click="box.refresh" />
                <n-popover v-if="refreshMenu" v-model:show="refreshOpen" trigger="click" :show-arrow="false"
                    placement="bottom-end" :width="245">
                    <template #trigger>
                        <InboxAction ref="refreshButton" :icon="ExpandMoreRound" :label="t('refreshOptions')" class="refresh-options"
                            :class="{ on: box.autoRefresh }" :aria-expanded="refreshOpen" @keydown.esc.stop.prevent="closeRefresh" />
                    </template>
                    <n-flex vertical @keydown.esc.stop.prevent="closeRefresh">
                        <n-flex align="center" justify="space-between">
                            <span>{{ common('autoRefresh') }}</span>
                            <n-switch v-model:value="box.autoRefresh" :aria-label="common('autoRefresh')" size="small" />
                        </n-flex>
                        <n-text depth="3" style="font-size: 12px;">{{ t('autoHint') }}</n-text>
                        <n-text v-if="syncLabel" depth="3" style="font-size: 12px;">{{ syncLabel }}</n-text>
                    </n-flex>
                </n-popover>
            </div>
        </header>
        <div class="chips" v-if="chips.length" :aria-label="t('activeFilters')">
            <button v-for="[key, label, reset] in chips" :key="key" :title="key === 'account' ? filters.account : label"
                :aria-label="t('reset') + ': ' + label" :disabled="box.busy" type="button" @click="box.change({ [key]: reset })">
                <span class="ib-truncate">{{ label }}</span> <n-icon :component="CloseRound" />
            </button>
            <button v-if="chips.length > 1" type="button" class="clear-all" :disabled="box.busy" @click="emit('reset')">
                {{ t('reset') }}
            </button>
        </div>
        <div v-if="box.offline" class="notice failure" role="status">{{ t('offline') }}</div>
        <div v-else-if="box.loadFailed" class="notice failure" role="alert">
            <n-icon :component="ErrorOutlineRound" />
            <span>{{ t('failed') }}</span>
            <button class="ib-inline" type="button" :disabled="noChange" @click="box.refresh">{{ t('retry') }}</button>
            <button class="ib-inline" type="button" @click="emit('classic')">{{ t('classic') }}</button>
        </div>
        <div v-else-if="box.newMail" class="notice">
            <button type="button" class="ib-inline" :disabled="noChange" @click="box.refresh">{{ t('fresh') }}</button>
        </div>
        <div v-else-if="box.overview.pending" class="notice progress">
            <span>{{ t(box.syncing ? 'indexing' : 'pending', { count: box.remaining }) }}</span>
            <button v-if="box.syncing" type="button" class="ib-inline" @click="box.pauseSync">{{ t('pause') }}</button>
            <button v-else type="button" class="ib-inline" :disabled="noChange" @click="box.refresh">{{ t('resume') }}</button>
            <progress :value="total - box.remaining" :max="total" :aria-label="t('indexing', { count: box.remaining })" />
        </div>
        <div class="scroll" ref="scroller" :aria-busy="box.loading">
            <ul v-if="box.rows.length">
                <InboxRow v-for="row in box.rows" :key="row.entry_key" :row="row" :query="filters.q" :dense="dense"
                    :active="row.entry_key === box.active?.entry_key" :unread="box.readEnabled && !!row.is_unread"
                    :selecting="box.selecting" :checked="box.selectedKeys.has(row.entry_key)" :busy="box.busy"
                    @toggle="box.toggleSelection(row)" @open="box.open(row)"
                    @star="box.runAction(row.starred ? 'unstar' : 'star', [row])" />
            </ul>
            <div v-else-if="box.loading || (box.syncing && box.overview.pending)" aria-hidden="true">
                <div class="placeholder" v-for="index in 5" :key="index">
                    <span class="ib-skeleton" /><span class="ib-skeleton" /><span class="ib-skeleton" /><span class="ib-skeleton" />
                </div>
            </div>
            <div v-else-if="box.overview.pending" class="empty">
                <span class="ib-hint">{{ t('incomplete') }}</span>
            </div>
            <div v-else-if="!box.loadFailed && !box.offline" class="empty">
                <n-icon :component="box.isFiltered ? SearchRound : InboxOutlined" />
                <strong>{{ t(box.isFiltered ? 'none' : 'noMail') }}</strong>
                <span v-if="!box.isFiltered" class="ib-hint">{{ t('noMailHint') }}</span>
                <button v-else class="ib-inline" type="button" @click="emit('reset')">{{ t('reset') }}</button>
            </div>
        </div>
        <footer class="paging">
            <n-dropdown trigger="click" placement="top-start" :options="pageSizes" @select="limit => box.change({ limit })">
                <button type="button" class="range" :disabled="noChange" :title="t('pageSize', { size: filters.limit })"
                    :aria-label="t('perPage') + ': ' + filters.limit + ', ' + range">
                    {{ range }} <n-icon :component="ExpandMoreRound" />
                </button>
            </n-dropdown>
            <InboxAction :icon="ChevronLeftRound" :label="t('previousPage')" :disabled="noChange || filters.page <= 1"
                @click="jump(filters.page - 1)" />
            <label :title="t('pageStatus', { page: filters.page, pages: box.totalPages })">
                <input type="text" inputmode="numeric" :aria-label="t('jump')" :value="filters.page" :disabled="noChange || box.totalPages === 1"
                    :size="Math.max(1, String(box.totalPages).length)" maxlength="7" @focus="$event.target.select()"
                    @keydown.enter="$event.target.blur()" @change="jump($event.target.value); $event.target.value = filters.page" />
                <span>/ {{ box.totalPages }}</span>
            </label>
            <InboxAction :icon="ChevronRightRound" :label="t('nextPage')" :disabled="noChange || filters.page >= box.totalPages"
                @click="jump(filters.page + 1)" />
        </footer>
    </section>
</template>

<style scoped>
.mail-list { display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--surface); container: inbox-list / inline-size; }
.split .mail-list { border-right: 1px solid var(--line); }
.list-head, .controls, .paging, .range, .notice, .chips, .chips button { display: flex; align-items: center; }
.list-head { padding: 0 13px 0 20px; min-height: var(--bar-height); gap: 10px; border-bottom: 1px solid var(--line); }
h1 { font-size: var(--heading); font-weight: 680; margin: 0; line-height: 1.4; }
.total { font-size: var(--small); font-weight: 600; color: var(--accent); font-variant-numeric: tabular-nums;
    padding: 1px 8px; border-radius: 7px; background: var(--active); }
.controls { margin-inline-start: auto; gap: 1px; }
.controls .ib-icon:not(.is-active), .controls .select-many { color: var(--muted); }
.controls .select-many { padding-inline: 9px; gap: 4px; font-size: var(--small); }
.select-many .n-icon { font-size: 21px; }
.vline { width: 1px; height: 16px; margin: 0 5px; background: var(--line); }
.refresh-options.ib-icon { position: relative; width: 28px; margin-inline-start: -3px; font-size: 18px; }
.on::after { content: ''; position: absolute; top: 5px; right: 1px; height: 6px; width: 6px; border-radius: 50%; background: var(--dot); }
.spinning :deep(.n-icon) { animation: ib-rotate 1s linear infinite; }
@keyframes ib-rotate { to { transform: rotate(360deg); } }
.scroll { min-height: 0; flex: 1; overflow-y: auto; overscroll-behavior: contain; }
ul { padding: 0; margin: 0; list-style: none; }
.empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 18px; text-align: center; min-height: min(100%, 400px); }
.empty .n-icon { color: var(--accent); font-size: 36px; margin-bottom: 4px; }
.empty strong { font-weight: 600; font-size: var(--subject); }
.placeholder { display: grid; padding: 20px 18px; grid-template-columns: 36px minmax(0, 1fr); gap: 12px; border-bottom: 1px solid var(--line); }
.placeholder span:first-child { width: 36px; height: 36px; border-radius: 50%; grid-row: 1 / 4; }
.placeholder span:not(:first-child) { height: 14px; width: 95%; }
.placeholder span:nth-child(2) { width: 42%; }
.placeholder span:nth-child(4) { width: 72%; }
.notice, .chips { flex-wrap: wrap; padding: 9px 16px; gap: 6px; font-size: var(--small); background: var(--subtle); color: var(--muted); border-bottom: 1px solid var(--line); }
.notice { justify-content: center; }
.progress { justify-content: space-between; color: var(--text); font-variant-numeric: tabular-nums; }
.progress progress { display: block; width: 100%; height: 4px; border: 0; border-radius: 4px;
    overflow: hidden; background: var(--line); accent-color: var(--dot); }
.progress progress::-webkit-progress-bar { background: var(--line); }
.progress progress::-webkit-progress-value { background: var(--dot); transition: width .2s; }
.progress progress::-moz-progress-bar { background: var(--dot); }
.failure { color: var(--danger); }
.chips { background: var(--surface); }
.chips button { max-width: 100%; gap: 5px; border-radius: 6px; background: var(--active); color: var(--accent); padding: 5px 8px; }
.chips button:hover { background: var(--hover); }
.chips .clear-all { background: none; margin-left: auto; color: var(--muted); }
.chips .n-icon { font-size: 15px; }
.paging { flex: none; padding: 0 12px 0 14px; min-height: 54px; color: var(--muted); border-top: 1px solid var(--line);
    font-size: var(--body); font-variant-numeric: tabular-nums; gap: 4px; }
.range { min-width: 0; margin-inline-end: auto; padding: 6px; gap: 3px; border-radius: 6px; white-space: nowrap; }
.range:hover { color: var(--accent); background: var(--hover); }
.range .n-icon { font-size: 16px; }
.paging label { display: flex; align-items: center; gap: 6px; }
.paging input { text-align: center; border: 1px solid var(--field-line); color: var(--text); background: var(--surface);
    border-radius: 7px; min-width: 34px; max-width: 75px; height: 31px; padding: 0 4px; font: inherit; }
.paging input:disabled { border-color: transparent; }
@media (max-width: 900px) {
    .paging { padding-bottom: env(safe-area-inset-bottom); }
}
@media (max-height: 500px) {
    .mail-list { --bar-height: 48px; }
    .paging { min-height: 44px; }
    .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .chips button { flex: none; }
}
@container inbox-list (max-width: 530px) {
    .select-many span { display: none; }
    .controls .select-many { padding-inline: 0; width: 36px; }
    .list-head { padding-inline: 17px 9px; gap: 8px; }
}
@container inbox-list (max-width: 399px) {
    .paging { padding-inline: 9px; gap: 1px; font-size: var(--small); }
    h1 { font-size: calc(18px + var(--step)); }
    .controls .ib-icon:not(.refresh-options), .controls .select-many { width: 34px; }
    .vline { margin-inline: 3px; }
}
@container inbox-list (max-width: 360px) {
    .list-head { padding-inline: 12px 6px; gap: 5px; }
    .controls .ib-icon:not(.refresh-options), .controls .select-many { width: 32px; }
    .vline { margin-inline: 2px; }
    .paging input { min-width: 28px; }
    .paging .ib-icon { width: 32px; }
    .range { padding-inline: 1px; }
}
</style>
