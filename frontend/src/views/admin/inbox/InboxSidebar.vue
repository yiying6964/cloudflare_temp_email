<script setup>
import { computed, ref } from 'vue';
import { useMessage } from 'naive-ui';
import { InboxOutlined, MarkEmailUnreadOutlined, StarBorderRound, AttachFileRound, HelpOutlineRound,
    SettingsOutlined, ContentCopyRound, SearchRound, BarChartRound, CloseRound, InfoOutlined } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { formatDate, sourceTone, selectSource, selectFolder } from './inbox-utils';
import { storageLimits, storageStatus, displayBytes } from '../d1-storage';
import InboxAddress from './InboxAddress.vue';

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
                        <span v-if="item.label" class="ib-truncate" dir="auto">{{ item.label }}</span>
                        <InboxAddress :address="item.address" :class="{ email: item.label }" />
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
                    <InboxAddress :address="destination" />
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
            <div class="side-links">
                <button type="button" class="side-item" @click="emit('settings', 'statistics')">
                    <n-icon :component="BarChartRound" /> {{ admin('statistics') }}
                </button>
                <button type="button" class="side-item" @click="emit('settings', 'account')">
                    <n-icon :component="SettingsOutlined" /> {{ t('settings') }}
                </button>
            </div>
        </div>
    </aside>
</template>

<style scoped>
.inbox-sidebar {
    min-width: 0;
    min-height: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: linear-gradient(175deg, var(--rail) 50%, var(--wash));
    border-right: 1px solid var(--line);
}
header { display: flex; justify-content: space-between; align-items: center; padding: 12px 12px 0 24px; font-size: var(--heading); }
.side-content { flex: 1; overflow: auto; min-height: 0; padding: 20px 13px 10px; overscroll-behavior: contain; }
nav { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; }
.side-item {
    display: flex;
    min-width: 0;
    width: 100%;
    align-items: center;
    gap: 12px;
    padding: 0 13px;
    border-radius: 10px;
    min-height: 44px;
    font-size: var(--label);
    font-weight: 510;
    color: var(--text);
    transition: background .15s;
}
.side-item .n-icon { font-size: 21px; color: var(--muted); }
.side-item:hover { background: var(--hover); }
.count { margin-inline-start: auto; font-variant-numeric: tabular-nums; font-size: var(--small); color: var(--muted); }
.side-item[aria-current] { background: var(--active); color: var(--accent); font-weight: 640; }
.side-item[aria-current] .n-icon, .side-item[aria-current] .count { color: inherit; }
.folders .side-item[aria-current] {
    background: linear-gradient(105deg, var(--brand), #096e59);
    color: white;
    box-shadow: 0 2px 5px #123e2b12;
}
.folders .side-item[aria-current] .count { background: #ffffff21; border-radius: 6px; padding: 1px 7px; margin-right: -6px; }
.source-heading {
    border-top: 1px solid var(--line);
    margin: 19px 10px 6px;
    padding: 15px 3px 0;
    display: flex;
    align-items: center;
    gap: 2px;
    color: var(--muted);
}
.source-heading h2 { font-size: var(--small); font-weight: 610; letter-spacing: .025em; margin: 0; }
.source-heading .ib-icon { width: 28px; height: 28px; font-size: 16px; color: inherit; }
.source-hint, .sources p { margin: 4px 12px 12px; font-size: var(--small); line-height: 1.65; color: var(--muted); }
.find-source {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 6px 10px;
    padding: 8px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 8px;
    color: var(--muted);
}
.find-source:focus-within { border-color: var(--accent); }
.find-source input { border: 0; background: transparent; color: var(--ink); min-width: 0; width: 100%; outline: none; font-size: var(--body); }
.source { min-height: 42px; padding: 8px 12px; gap: 9px; font-size: var(--body); }
.source-marker { flex: none; display: grid; place-items: center; width: 18px; color: var(--spot); }
.source-marker .ib-dot { width: 9px; height: 9px; box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 12%, transparent); }
.source[aria-current] { background: var(--tint); color: var(--tone); }
.account-name { min-width: 0; display: grid; line-height: 1.5; gap: 2px; }
.source .mailbox-address { font-size: var(--small); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.source .email { color: var(--muted); font-size: var(--meta); font-weight: 430; }
.side-footer { padding: 8px 13px max(12px, env(safe-area-inset-bottom)); }
.destination { margin: 0 10px; border-top: 1px solid var(--line); padding: 17px 3px 13px; font-size: var(--meta); font-weight: 510; color: var(--muted); }
.destination button {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-height: 31px;
    color: var(--text);
    font-size: var(--body);
    font-weight: 540;
}
.destination button:hover { color: var(--accent); }
.destination .n-icon { font-size: 16px; }
.capacity {
    --meter: var(--dot);
    display: grid;
    width: 100%;
    gap: 6px;
    padding: 10px 13px;
    border-radius: 9px;
    color: var(--muted);
    font-size: var(--meta);
    font-variant-numeric: tabular-nums;
}
.capacity:hover { background: var(--hover); }
.capacity.warning { --meter: var(--star); }
.capacity.error { --meter: var(--danger); }
.capacity-title { display: flex; justify-content: space-between; gap: 5px; color: var(--text); font-weight: 510; }
.capacity-title strong { font-weight: 620; }
.capacity.error strong { color: var(--danger); }
.track { height: 5px; background: var(--line); overflow: hidden; border-radius: 4px; }
.track span { display: block; height: 100%; background: var(--meter); border-radius: inherit; }
.side-links { display: flex; flex-wrap: wrap; column-gap: 8px; padding-top: 8px; }
.side-links .side-item { width: auto; flex-grow: 1; gap: 8px; font-size: var(--body); padding: 0 12px; min-height: 39px; }
@media (max-height: 820px) {
    .side-content { padding-top: 15px; }
    .folders .side-item { min-height: 40px; }
    .source-heading { margin-top: 13px; padding-top: 10px; }
    .source { padding-block: 4px; }
    .side-footer { padding-block: 3px max(8px, env(safe-area-inset-bottom)); }
    .destination { padding-block: 11px 3px; }
    .capacity { gap: 4px; padding-block: 5px; }
}
@media (max-height: 640px) {
    .inbox-sidebar { overflow-y: auto; overscroll-behavior: contain; }
    .side-content { overflow: visible; flex: none; }
    .side-footer { margin-top: auto; }
}
</style>
