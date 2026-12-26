<script setup>
import { computed, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { InboxOutlined, MarkEmailUnreadOutlined, StarBorderRound, AttachFileRound, HelpOutlineRound,
    SettingsOutlined, ContentCopyRound, SearchRound, BarChartRound, CloseRound, InfoOutlined } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { formatDate, sourceTone, selectSource, selectFolder } from './inbox-utils';
import { storageLimits, storageStatus, displayBytes } from '../d1-storage';

const props = defineProps({ box: { type: Object, required: true }, drawer: Boolean });
const emit = defineEmits(['close', 'settings', 'filter']);
const { t } = useScopedI18n('views.admin.Inbox');
const { t: admin } = useScopedI18n('views.Admin');
const { t: database } = useScopedI18n('views.admin.DatabaseManager');
const { t: copy } = useScopedI18n('components.AiExtractInfo');
const { useUTCDate } = useGlobalState();
const message = useMessage();
const term = ref('');
const showHint = ref(false);
const folders = computed(() => [
    ['all', InboxOutlined], ...(props.box.readEnabled ? [['unread', MarkEmailUnreadOutlined]] : []),
    ['starred', StarBorderRound], ['attachments', AttachFileRound], ['unknown', HelpOutlineRound],
]);
const accounts = computed(() => {
    const value = props.box.sources.length > 6 ? term.value.trim().toLowerCase() : '';
    return props.box.sources.filter(item => !value || item.address.includes(value) || item.label.toLowerCase().includes(value));
});
const currentSource = computed(() => props.box.sources.find(row => row.address === props.box.filters.account));
const sourceField = computed(() => ['all', 'unknown'].includes(props.box.filters.folder) ? 'total' : props.box.filters.folder);
function folderCount(key) {
    if (props.box.filters.account && key !== 'all' && key !== 'unknown') return currentSource.value?.[key] ?? 0;
    return props.box.overview.counts[key] ?? '';
}
const storage = computed(() => {
    const { bytes, plan } = props.box.overview.storage || {};
    if (!Number.isSafeInteger(bytes) || bytes < 0) return null;
    const limit = Object.hasOwn(storageLimits, plan) ? storageLimits[plan] : null;
    const ratio = limit ? bytes / limit * 100 : 0;
    return { bytes, limit, ratio, status: storageStatus(ratio) };
});
const destination = computed(() => props.box.filters.address || (props.box.overview.addresses.length === 1
    ? props.box.overview.addresses[0] : ''));
function accountHint(item) {
    const lines = [item.label ? item.label + ' · ' + item.address : item.address];
    if (item.latest) lines.push(t('lastReceived', { time: formatDate(item.latest, { utc: useUTCDate.value, full: true }) }));
    if (props.box.readEnabled) lines.push(t('unread') + ': ' + item.unread);
    return lines.join('\n');
}

async function copyDestination() {
    try {
        await navigator.clipboard.writeText(destination.value);
        message.success(copy('copySuccess'));
    } catch {
        message.error(copy('copyFailed'));
    }
}
</script>

<template>
    <aside class="inbox-sidebar" :aria-label="t('menu')">
        <header v-if="drawer">
            <strong>{{ t('title') }}</strong>
            <button class="ib-icon" type="button" :aria-label="t('close')" @click="emit('close')">
                <n-icon :component="CloseRound" />
            </button>
        </header>
        <div class="side-content">
            <nav class="folders" :aria-label="t('title')">
                <button v-for="[key, icon] in folders" :key="key" class="side-item" type="button"
                    :aria-current="box.filters.folder === key && (!box.filters.account || key !== 'all') ? 'page' : undefined"
                    :disabled="box.busy" @click="emit('filter', selectFolder(box.filters, key))">
                    <n-icon :component="icon" />
                    <span class="ib-truncate">{{ t(key) }}</span>
                    <span class="count">{{ folderCount(key) }}</span>
                </button>
            </nav>

            <div class="source-heading">
                <h2>{{ t('sources') }}</h2>
                <button type="button" class="ib-icon" :aria-label="t('sourceHint')" :aria-expanded="showHint"
                    aria-controls="inbox-source-hint" @click="showHint = !showHint">
                    <n-icon :component="InfoOutlined" />
                </button>
            </div>
            <p v-show="showHint" id="inbox-source-hint" class="source-hint">{{ t('sourceHint') }}</p>
            <label v-if="box.sources.length > 6" class="find-source">
                <n-icon :component="SearchRound" />
                <input v-model="term" type="search" :placeholder="t('findSource')" :aria-label="t('findSource')" />
            </label>
            <nav class="sources" :aria-label="t('sources')">
                <button v-for="item in accounts" :key="item.address" class="side-item source" type="button"
                    :class="'tone-' + sourceTone(item.address)" :aria-current="item.address === box.filters.account ? 'page' : undefined"
                    :title="accountHint(item)" :disabled="box.busy"
                    @click="emit('filter', selectSource(box.filters, item.address))">
                    <span class="source-marker"><span class="ib-dot" /></span>
                    <span class="account-name">
                        <span class="ib-truncate">{{ item.label || item.address }}</span>
                        <span v-if="item.label" class="ib-truncate email">{{ item.address }}</span>
                    </span>
                    <span class="count">{{ item[sourceField] }}</span>
                </button>
                <p v-if="!accounts.length && !box.loading">{{ t(term ? 'noSourcesMatch' : 'noSources') }}</p>
            </nav>
        </div>
        <div class="side-footer">
            <div v-if="destination" class="destination">
                <span>{{ t('destination') }}</span>
                <button type="button" :title="t('copyAddress') + ': ' + destination" :aria-label="t('copyAddress') + ': ' + destination" @click="copyDestination">
                    <span class="ib-truncate">{{ destination }}</span>
                    <n-icon :component="ContentCopyRound" />
                </button>
            </div>
            <button v-if="storage" type="button" class="capacity" :class="storage.status"
                :title="database('storage_tip')" @click="emit('settings', 'qucickSetup')">
                <span class="capacity-title">
                    <span>{{ database('storage_title') }}</span>
                    <strong v-if="storage.limit">{{ storage.ratio.toFixed(2) }}%</strong>
                </span>
                <span v-if="storage.limit" class="track"><span :style="{ width: Math.min(storage.ratio, 100) + '%' }" /></span>
                <span>{{ displayBytes(storage.bytes) }}<template v-if="storage.limit"> / {{ displayBytes(storage.limit) }}</template></span>
            </button>
            <button type="button" class="side-item" @click="emit('settings', 'statistics')">
                <n-icon :component="BarChartRound" /> {{ admin('statistics') }}
            </button>
            <button type="button" class="side-item" @click="emit('settings', 'account')">
                <n-icon :component="SettingsOutlined" /> {{ t('settings') }}
            </button>
        </div>
    </aside>
</template>

<style scoped>
.inbox-sidebar { min-width: 0; min-height: 0; height: 100%; display: flex; flex-direction: column;
    background: linear-gradient(175deg, var(--rail), var(--rail) 64%, var(--wash)); border-right: 1px solid var(--line); }
header { display: flex; justify-content: space-between; align-items: center; padding: 14px 12px 0 24px; font-size: 17px; }
.side-content { flex: 1; overflow: auto; min-height: 0; padding: 22px 14px 10px; }
nav { display: grid; gap: 4px; }
.side-item { display: flex; min-width: 0; width: 100%; align-items: center; gap: 11px; padding: 0 12px; border-radius: 9px;
    min-height: 42px; font-weight: 500; color: var(--text); transition: background .15s; }
.side-item .n-icon { font-size: 19px; color: var(--muted); }
.side-item:hover { background: var(--hover); }
.count { margin-inline-start: auto; font-variant-numeric: tabular-nums; font-size: 12px; color: var(--muted); }
.side-item[aria-current] { background: var(--active); color: var(--accent); font-weight: 650; }
.side-item[aria-current] .n-icon, .side-item[aria-current] .count { color: inherit; }
.folders .side-item[aria-current] { background: var(--brand); color: white; }
.folders .side-item[aria-current] .count { color: #fff; }
.source-heading { border-top: 1px solid var(--line); margin: 19px 9px 8px; padding: 18px 3px 0; display: flex; align-items: center; gap: 4px; color: var(--muted); }
.source-heading h2 { font-size: 12px; font-weight: 600; letter-spacing: .04em; margin: 0; }
.source-heading .ib-icon { width: 23px; height: 23px; font-size: 15px; color: inherit; }
.source-hint { margin: 4px 12px 12px; font-size: 12px; line-height: 1.7; color: var(--muted); }
.find-source { display: flex; align-items: center; gap: 6px; margin: 0 6px 10px; padding: 6px 8px; background: var(--surface);
    border: 1px solid var(--line); border-radius: 7px; color: var(--muted); }
.find-source:focus-within { border-color: var(--accent); }
.find-source input { border: 0; background: transparent; color: var(--ink); min-width: 0; width: 100%; outline: none; font-size: 13px; }
.source { font-size: 13px; font-weight: 450; min-height: 39px; gap: 10px; padding: 8px 10px 8px 13px; }
.source-marker { display: flex; flex: none; width: 13px; align-items: center; justify-content: center; color: var(--spot); }
.source-marker .ib-dot { width: 9px; height: 9px; }
.account-name { min-width: 0; display: grid; line-height: 1.5; gap: 1px; }
.email { color: var(--muted); font-size: 12px; font-weight: 400; }
.sources p { font-size: 12px; color: var(--muted); margin: 4px 11px; line-height: 1.7; }
.side-footer { padding: 8px 14px 16px; }
.side-footer .side-item { min-height: 38px; font-size: 13px; }
.destination { border-top: 1px solid var(--line); margin: 0 9px 14px; padding: 16px 3px 0; font-size: 12px; color: var(--muted); }
.destination button { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 6px;
    margin-top: 6px; min-height: 22px; color: var(--text); font-size: 13px; }
.destination button:hover { color: var(--accent); }
.destination .n-icon { font-size: 15px; }
.capacity { --meter: var(--dot); display: grid; width: 100%; gap: 5px; padding: 8px 12px;
    border-radius: 8px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.capacity:hover { background: var(--hover); }
.capacity.warning { --meter: var(--star); }
.capacity.error { --meter: var(--danger); }
.capacity-title { display: flex; justify-content: space-between; gap: 5px; color: var(--text); }
.capacity-title strong { font-weight: 600; }
.capacity.error strong { color: var(--danger); }
.track { height: 5px; background: var(--line); overflow: hidden; border-radius: 4px; }
.track span { display: block; height: 100%; background: var(--meter); border-radius: inherit; }
@media (max-height: 820px) {
    .capacity { gap: 3px; padding-block: 3px 6px; }
    .side-content { padding-top: 16px; }
    .folders .side-item { min-height: 38px; }
    .source-heading { margin-top: 13px; padding-top: 12px; }
    .source { padding-block: 5px; }
    .side-footer { padding-bottom: max(8px, env(safe-area-inset-bottom)); }
    .destination { margin-bottom: 8px; padding-top: 12px; }
}
@media (max-height: 630px) {
    .side-content { padding-top: 10px; }
    .side-footer { padding-block: 4px; }
    .destination { display: none; }
    .capacity:not(.warning, .error) { display: none; }
}
</style>
