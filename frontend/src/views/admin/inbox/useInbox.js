import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useEventListener, useMediaQuery } from '@vueuse/core';
import { useMessage } from 'naive-ui';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { api } from '@/api';
import { processItem, releaseAttachments } from '@/utils/email-parser';
import { defaultFilters, entryRef, sourceList, attachmentsForDownload } from './inbox-utils';
import { backfill, MAX_ROUNDS } from './backfill';

const BASE = '/admin/inbox';
const LEGACY_SYNC_PASSES = 8;
const MAX_EXPORT_BYTES = 24 * 1024 * 1024;
const FULL_REFRESH_MS = 5 * 60 * 1000;

export function useInbox() {
    const { autoRefresh, configAutoRefreshInterval, mailListView, openSettings } = useGlobalState();
    const { t } = useScopedI18n('views.admin.Inbox');
    const message = useMessage();
    const compact = useMediaQuery('(max-width: 900px)');
    const filters = reactive(defaultFilters());
    const overview = shallowRef({ results: [], count: 0, addresses: [], counts: {}, accounts: [], pending: 0 });
    const sources = computed(() => sourceList(overview.value.accounts));
    const rows = computed(() => overview.value.results);
    const loading = ref(false);
    const syncing = ref(false);
    const syncPaused = ref(false);
    const remaining = ref(0);
    const offline = ref(navigator.onLine === false);
    const loadFailed = ref(false);
    const lastSync = ref(null);
    const newMail = ref(false);
    const selected = ref([]);
    const selectedKeys = computed(() => new Set(selected.value));
    const selection = computed(() => rows.value.filter(row => selectedKeys.value.has(row.entry_key)));
    const selecting = ref(false);
    const mutating = ref(false);
    const downloading = ref(false);
    const exported = ref(0);
    const download = shallowRef(null);
    const active = shallowRef(null);
    const detail = shallowRef(null);
    const reading = ref(false);
    const detailFailed = ref(false);
    const activeIndex = computed(() => rows.value.findIndex(row => row.entry_key === active.value?.entry_key));
    const position = computed(() => activeIndex.value < 0 ? 0 : (filters.page - 1) * filters.limit + activeIndex.value + 1);
    const totalPages = computed(() => Math.max(1, Math.ceil(overview.value.count / filters.limit)));
    const isFiltered = computed(() => Boolean(filters.account || filters.address || filters.days || filters.q || filters.folder !== 'all'));
    const split = computed(() => !compact.value && !mailListView.value);
    const busy = computed(() => mutating.value || downloading.value);
    let listRequest;
    let detailRequest;
    let downloadRequest;
    let lastFullRefresh = 0;
    let disposed = false;

    function clearDetail() {
        detailRequest?.abort();
        detailRequest = null;
        releaseAttachments(detail.value);
        active.value = detail.value = null;
        reading.value = detailFailed.value = false;
    }

    function fetchOriginal(item, signal) {
        return api.fetch(`${BASE}/${item.id}?key=${encodeURIComponent(item.entry_key)}`, {
            signal, showLoading: false,
        });
    }

    async function open(row) {
        if (!row || disposed) return;
        if (active.value?.entry_key === row.entry_key && !detailFailed.value) {
            active.value = row;
            return;
        }
        clearDetail();
        active.value = row;
        const request = detailRequest = new AbortController();
        reading.value = true;
        try {
            const original = await fetchOriginal(row, request.signal);
            if (request.signal.aborted) return;
            if (!original || original.id !== row.id || typeof original.raw !== 'string') throw new Error('Invalid message');
            const parsed = await processItem(original, { preferPostalMime: true });
            if (request.signal.aborted) {
                releaseAttachments(parsed);
                return;
            }
            detail.value = parsed;
        } catch {
            if (!request.signal.aborted) detailFailed.value = true;
        } finally {
            if (detailRequest === request) reading.value = false;
        }
    }

    function clearSelection() {
        selecting.value = false;
        selected.value = [];
    }

    function toggleSelection(row) {
        if (busy.value) return;
        selecting.value = true;
        const key = row.entry_key;
        selected.value = selected.value.includes(key)
            ? selected.value.filter(item => item !== key) : [...selected.value, key];
    }

    function selectPage() {
        if (busy.value || !rows.value.length) return;
        selecting.value = true;
        selected.value = selection.value.length === rows.value.length ? [] : rows.value.map(row => row.entry_key);
    }

    function pauseSync() {
        if (!syncing.value || !overview.value.pending) return;
        syncPaused.value = true;
        listRequest?.abort();
        syncing.value = loading.value = false;
    }

    // A request owns both its data and its loading flag. Slow earlier responses must
    // not replace a newer account, selected message, or a page of search results.
    async function load({ sync = false, background = false, focus = '', reset = false, nearby = 0 } = {}) {
        if (disposed) return;
        listRequest?.abort();
        const request = listRequest = new AbortController();
        const input = { ...filters, sync };
        // Check only the most recent entry between full polls. Manual refresh and
        // time-relative filters always re-evaluate the complete result set.
        if (background && !filters.days && overview.value.head && !overview.value.pending
            && !loadFailed.value && Date.now() - lastFullRefresh < FULL_REFRESH_MS) {
            input.if_head = overview.value.head;
        }
        loading.value = !background;
        syncing.value = sync;
        remaining.value = overview.value.pending;
        loadFailed.value = false;
        if (reset) {
            clearDetail();
            clearSelection();
            newMail.value = false;
            overview.value = { ...overview.value, results: [], count: 0, head: null };
        }
        try {
            let pass = 0;
            while (!request.signal.aborted) {
                const result = await api.fetch(`${BASE}/query`, {
                    method: 'POST', body: JSON.stringify(input), signal: request.signal, showLoading: false,
                });
                if (request.signal.aborted) return;
                if ((background || pass > 0) && (selecting.value || busy.value)) return;
                if (input.if_head && result?.unchanged && result.head === input.if_head) {
                    lastSync.value = new Date();
                    return;
                }
                delete input.if_head;
                if (!Array.isArray(result?.results) || !Number.isInteger(result.count) || !Array.isArray(result.accounts)
                    || !Array.isArray(result.addresses) || !result.counts) throw new Error('Invalid inbox response');
                const maxPage = Math.max(1, Math.ceil(result.count / input.limit));
                if (input.page > maxPage) {
                    input.page = filters.page = maxPage;
                    nearby = input.limit - 1;
                    continue;
                }
                const keptIndex = result.results.findIndex(row => row.entry_key === active.value?.entry_key);
                const kept = result.results[keptIndex];
                // Never pull the current message out from under the reader on a background poll.
                if ((background || pass > 0) && active.value && !kept) {
                    newMail.value = true;
                    return;
                }
                // Keep the reader stable when only the sidebar or progress changes.
                if (kept && Object.keys(kept).length === Object.keys(active.value).length
                    && Object.keys(kept).every(key => kept[key] === active.value[key])) {
                    result.results[keptIndex] = active.value;
                }
                overview.value = result;
                remaining.value = result.pending;
                lastFullRefresh = Date.now();
                loading.value = false;
                newMail.value = false;
                if (sync) lastSync.value = new Date();
                if (kept && detailFailed.value && !background) void open(kept);
                else if (kept) active.value = result.results[keptIndex];
                else if (focus || split.value) {
                    const next = focus === 'last' ? result.results.at(-1)
                        : result.results[Math.min(nearby, result.results.length - 1)];
                    if (next) void open(next);
                    else clearDetail();
                } else clearDetail();
                focus = '';
                if (!sync || !result.pending || ++pass >= (result.before ? MAX_ROUNDS : LEGACY_SYNC_PASSES)) break;
                const stopped = () => request.signal.aborted || disposed || document.hidden
                    || offline.value || selecting.value || busy.value || syncPaused.value;
                if (result.before) {
                    await backfill(result, before => api.fetch(`${BASE}/sync`, {
                        method: 'POST', body: JSON.stringify({ before }), signal: request.signal, showLoading: false,
                    }), stopped, pending => { remaining.value = pending; });
                }
                if (stopped()) break;
            }
        } catch {
            if (!request.signal.aborted) loadFailed.value = true;
        } finally {
            if (listRequest === request) loading.value = syncing.value = false;
        }
    }

    function change(patch, focus) {
        if (busy.value) return;
        Object.assign(filters, { page: 1 }, patch);
        return load({ reset: true, focus, sync: !syncPaused.value && (!lastSync.value || !!overview.value.pending) });
    }

    function resetFilters() {
        return change({ ...defaultFilters(), limit: filters.limit });
    }

    function refresh() {
        if (!busy.value && !selecting.value) {
            syncPaused.value = false;
            scheduleRefresh();
            return load({ sync: true });
        }
    }

    function navigate(step) {
        const next = position.value + step;
        if (loading.value || busy.value || selecting.value || !position.value || next < 1 || next > overview.value.count) return;
        const row = rows.value[activeIndex.value + step];
        if (row) return open(row);
        return change({ page: filters.page + step }, step < 0 ? 'last' : 'first');
    }

    async function runAction(action, items) {
        if (busy.value || !items.length || disposed) return;
        const nearby = Math.max(0, activeIndex.value);
        const refs = items.map(entryRef);
        mutating.value = true;
        listRequest?.abort();
        syncing.value = loading.value = false;
        try {
            const result = await api.fetch(`${BASE}/actions`, {
                method: 'POST', body: JSON.stringify({ action, items: refs }), showLoading: false,
            });
            if (disposed) return;
            if (result.changed !== refs.length) message.warning(t('changedElsewhere'));
            else if (action === 'delete' || refs.length > 1) message.success(t('updated', { count: result.changed }));
            if (action === 'delete' && refs.some(item => item.entry_key === active.value?.entry_key)) clearDetail();
            clearSelection();
            await load({ nearby });
        } catch {
            if (!disposed) message.error(t('actionFailed'));
        } finally {
            mutating.value = false;
        }
    }

    async function saveLabel(mail, label) {
        const { address, forwarding_account: source } = mail;
        if (disposed || busy.value || selecting.value || !source || mail.account_status !== 'identified') {
            throw new Error(t('actionFailed'));
        }
        mutating.value = true;
        listRequest?.abort();
        syncing.value = loading.value = false;
        try {
            await api.fetch('/admin/forwarding_accounts', {
                method: 'POST', body: JSON.stringify({ address, source, label }), showLoading: false,
            });
            if (!disposed) {
                message.success(t('labelSaved'));
                await load();
            }
        } catch {
            throw new Error(t('actionFailed'));
        } finally {
            mutating.value = false;
        }
    }

    function releaseDownload() {
        if (download.value) URL.revokeObjectURL(download.value.url);
        download.value = null;
    }

    function cancelExport() {
        downloadRequest?.abort();
    }

    async function exportSelection() {
        if (busy.value || !selection.value.length) return;
        const files = attachmentsForDownload(selection.value);
        const request = downloadRequest = new AbortController();
        exported.value = 0;
        downloading.value = true;
        try {
            const { default: JSZip } = await import('jszip');
            const zip = new JSZip();
            const encoder = new TextEncoder();
            let bytes = 0;
            for (const file of files) {
                if (request.signal.aborted) return;
                const row = await fetchOriginal(file, request.signal);
                if (request.signal.aborted) return;
                if (row?.id !== file.id || !row.raw) throw new Error('Missing mail');
                const content = encoder.encode(row.raw);
                bytes += content.byteLength;
                if (bytes > MAX_EXPORT_BYTES) {
                    message.warning(t('exportLimit'));
                    return;
                }
                zip.file(file.name, content);
                exported.value++;
            }
            const blob = await zip.generateAsync({ type: 'blob', streamFiles: true });
            if (request.signal.aborted) return;
            releaseDownload();
            download.value = { url: URL.createObjectURL(blob), name: `mail-${Date.now()}.zip` };
        } catch {
            if (!request.signal.aborted) message.error(t('exportFailed'));
        } finally {
            if (downloadRequest === request) downloadRequest = null;
            downloading.value = false;
        }
    }

    const nextRefresh = ref(0);
    function scheduleRefresh() {
        const seconds = Math.min(300, Math.max(30, Number(configAutoRefreshInterval.value) || 60));
        nextRefresh.value = Date.now() + seconds * 1000;
    }
    const hidden = ref(document.hidden);
    useEventListener(document, 'visibilitychange', () => { hidden.value = document.hidden; });
    useEventListener(window, 'offline', () => { offline.value = true; });
    useEventListener(window, 'online', () => { offline.value = false; });
    const canRefresh = computed(() => autoRefresh.value && !hidden.value && !offline.value
        && filters.page === 1 && !selecting.value && !busy.value && !loading.value && !syncing.value
        && (split.value || !active.value) && !newMail.value && !download.value && !syncPaused.value);
    watch([autoRefresh, configAutoRefreshInterval], scheduleRefresh, { immediate: true });
    watch([canRefresh, nextRefresh], ([enabled, due], _, onCleanup) => {
        if (!enabled) return;
        function poll() {
            if (!canRefresh.value || disposed) return;
            if (document.hidden || document.querySelector('[role="dialog"], dialog[open], .n-popconfirm')) {
                timer = setTimeout(poll, 5000);
                return;
            }
            scheduleRefresh();
            void load({ sync: true, background: true });
        }
        let timer = setTimeout(poll, Math.max(0, due - Date.now()));
        onCleanup(() => clearTimeout(timer));
    }, { immediate: true });
    onMounted(refresh);
    onBeforeUnmount(() => {
        disposed = true;
        listRequest?.abort();
        downloadRequest?.abort();
        releaseDownload();
        clearDetail();
    });

    return reactive({
        filters, overview, sources, rows, loading, syncing, lastSync, newMail, loadFailed,
        active, detail, reading, detailFailed, activeIndex, position, totalPages, isFiltered,
        selected, selectedKeys, selecting, selection, mutating, busy, downloading, exported, download, split, compact,
        remaining, syncPaused, pauseSync, offline,
        readEnabled: computed(() => openSettings.value.enableMailReadStatus), autoRefresh,
        clearDetail, open, change, resetFilters, refresh, navigate, runAction, saveLabel,
        toggleSelection, selectPage, clearSelection, exportSelection, releaseDownload, cancelExport,
    });
}
