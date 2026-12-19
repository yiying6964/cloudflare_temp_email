<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { SearchRound, TuneRound, CloseRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';

const props = defineProps({ box: { type: Object, required: true } });
const { t } = useScopedI18n('views.admin.Inbox');
const query = ref(props.box.filters.q);
const input = ref(null);
const opened = ref(false);
const draft = reactive({ days: 0, account: '', address: '', folder: 'all' });
const folders = computed(() => [
    'all', ...(props.box.readEnabled ? ['unread'] : []), 'starred', 'attachments', 'unknown',
]);
const hasOptions = computed(() => !!(props.box.filters.days || props.box.filters.address || props.box.filters.account
    || props.box.filters.folder !== 'all'));
const addresses = computed(() => props.box.overview.addresses);
const sources = computed(() => props.box.sources);
function focus() {
    input.value?.focus();
    input.value?.select();
}
function submit() {
    const q = query.value.trim();
    if (q !== props.box.filters.q && !props.box.busy) props.box.change({ q });
}
function clear() {
    query.value = '';
    submit();
    focus();
}
function escape(event) {
    if (event.isComposing) return;
    if (query.value) clear();
    else input.value?.blur();
}
watch(() => props.box.filters.q, value => { query.value = value; });
watch([query, () => props.box.busy], ([value, busy], _, onCleanup) => {
    if (busy || value.trim() === props.box.filters.q) return;
    const timer = setTimeout(submit, 320);
    onCleanup(() => clearTimeout(timer));
});
watch(opened, show => {
    if (!show) return;
    const { days, account, address, folder } = props.box.filters;
    Object.assign(draft, { days, account, address, folder });
});
function apply() {
    opened.value = false;
    props.box.change({ ...draft, q: query.value.trim() });
}
function reset() {
    opened.value = false;
    query.value = '';
    props.box.resetFilters();
}
defineExpose({ focus, reset });
</script>

<template>
    <div class="inbox-search" role="search">
        <n-icon :component="SearchRound" class="search-icon" />
        <input v-model="query" ref="input" type="search" autocomplete="off" spellcheck="false" maxlength="128"
            :placeholder="t('search')" :aria-label="t('search')" :title="t('searchHint')"
            @keydown.esc.stop="escape" @keydown.enter="!$event.isComposing && submit()" />
        <button v-if="query" type="button" class="ib-icon" :title="t('clearSearch')" :aria-label="t('clearSearch')" @click="clear">
            <n-icon :component="CloseRound" />
        </button>
        <kbd v-else class="ib-keys">/</kbd>
        <n-popover v-model:show="opened" trigger="click" placement="bottom-end" :show-arrow="false"
            :width="330" style="box-sizing: border-box; max-width: calc(100vw - 28px); padding: 18px;" @keydown.esc="opened = false">
            <template #trigger>
                <button type="button" class="ib-icon" :class="{ 'is-active': hasOptions || opened }"
                    :aria-expanded="opened" :aria-label="t('filters')" :title="t('filters')">
                    <n-icon :component="TuneRound" />
                </button>
            </template>
            <form class="filter-form" :aria-label="t('filters')" @submit.prevent="apply" @keydown.esc.stop="opened = false">
                <strong>{{ t('filters') }}</strong>
                <label>
                    {{ t('sources') }}
                    <select v-model="draft.account" :disabled="draft.folder === 'unknown'">
                        <option value="">{{ t('anySource') }}</option>
                        <option v-for="item in sources" :key="item.address" :value="item.address">
                            {{ item.label ? item.label + ' · ' + item.address : item.address }}
                        </option>
                        <option v-if="draft.account && !sources.some(item => item.address === draft.account)" :value="draft.account">{{ draft.account }}</option>
                    </select>
                </label>
                <label>
                    {{ t('category') }}
                    <select v-model="draft.folder" @change="draft.folder === 'unknown' && (draft.account = '')">
                        <option v-for="folder in folders" :key="folder" :value="folder">{{ t(folder) }}</option>
                    </select>
                </label>
                <label>
                    {{ t('period') }}
                    <select v-model="draft.days">
                        <option v-for="days in [0, 1, 7, 30]" :key="days" :value="days">{{ t('days' + days) }}</option>
                    </select>
                </label>
                <label v-if="addresses.length > 1 || draft.address">
                    {{ t('destination') }}
                    <select v-model="draft.address">
                        <option value="">{{ t('destinations') }}</option>
                        <option v-for="address in addresses" :key="address" :value="address">{{ address }}</option>
                        <option v-if="draft.address && !addresses.includes(draft.address)" :value="draft.address">{{ draft.address }}</option>
                    </select>
                </label>
                <n-text depth="3" style="font-size: 12px;">{{ t('searchHint') }}</n-text>
                <n-flex align="center" justify="space-between">
                    <n-button quaternary :disabled="box.busy" @click="reset">{{ t('reset') }}</n-button>
                    <n-button type="primary" attr-type="submit" :disabled="box.busy">{{ t('apply') }}</n-button>
                </n-flex>
            </form>
        </n-popover>
    </div>
</template>

<style scoped>
.inbox-search { display: flex; align-items: center; gap: 6px; padding: 0 6px 0 14px; height: 44px; min-width: 0;
    background: var(--subtle); border: 1px solid var(--line); color: var(--muted); border-radius: 12px;
    transition: background .15s, border-color .15s, box-shadow .15s; }
.inbox-search:focus-within { background: var(--surface); border-color: var(--accent); box-shadow: 0 0 0 3px var(--active); }
input { min-width: 0; flex: 1; height: 100%; background: transparent; outline: none; border: 0; color: var(--ink); padding: 0 3px; }
input::-webkit-search-cancel-button { display: none; }
.search-icon { font-size: 21px; }
.ib-keys { margin-inline-end: 5px; }
.ib-icon { color: var(--muted); }
.filter-form { display: grid; gap: 12px; max-height: min(550px, 72dvh); overflow-y: auto; overscroll-behavior: contain; }
.filter-form strong { font-size: 16px; font-weight: 600; }
.filter-form label { display: grid; gap: 5px; min-width: 0; font-size: 13px; font-weight: 500; }
.filter-form select { appearance: auto; min-width: 0; max-width: 100%; color: inherit; background-color: transparent;
    padding: 7px 8px; font: inherit; font-weight: 400; border-radius: 7px; border: 1px solid #8e9b985c; }
.filter-form option { background: Canvas; color: CanvasText; }
@media (max-width: 640px) {
    .ib-keys { display: none; }
    .inbox-search { height: 42px; padding-right: 2px; gap: 2px; }
}
</style>
