<script setup>
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useElementSize, useEventListener, useMediaQuery, useStorage } from '@vueuse/core';
import { MenuRound } from '@vicons/material';
import { useMessage } from 'naive-ui';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { useInbox } from './useInbox';
import { formatDate } from './inbox-utils';
import InboxBrand from './InboxBrand.vue';
import InboxAction from './InboxAction.vue';
import InboxUtilities from './InboxUtilities.vue';
import InboxSearch from './InboxSearch.vue';
import InboxSidebar from './InboxSidebar.vue';
import InboxList from './InboxList.vue';

const box = useInbox();
const InboxReader = defineAsyncComponent(() => import('./InboxReader.vue'));
const Appearance = defineAsyncComponent(() => import('../../common/Appearance.vue'));
const preferences = ref(false);
const { t } = useScopedI18n('views.admin.Inbox');
const { t: admin } = useScopedI18n('views.Admin');
const { t: common } = useScopedI18n('components.MailBox');
const { adminAuth, adminTab, adminMailSubTab, showAdminAuth, userSettings, userJwt, mailListView, useUTCDate } = useGlobalState();
const message = useMessage();
const route = useRoute();
const router = useRouter();
const narrow = useMediaQuery('(max-width: 1140px)');
const drawer = ref(null);
const shortcuts = ref(false);
const logout = ref(false);
const list = ref(null);
const search = ref(null);
const reader = ref(null);
const panes = ref(null);
const { width } = useElementSize(panes);
const storedWidth = useStorage('privateInboxListWidth', 0);
const dragWidth = ref(0);
const minWidth = 325;
const maxWidth = computed(() => Math.max(minWidth, Math.min(660, Math.round(width.value * .51))));
const listWidth = computed(() => {
    const preferred = dragWidth.value || storedWidth.value || Math.min(450, Math.max(360, Math.round(width.value * .35)));
    return Math.max(minWidth, Math.min(maxWidth.value, preferred));
});
const onlyReader = computed(() => !box.split && !!box.active);
const showList = computed(() => !onlyReader.value);
const keys = computed(() => [
    ['/', t('searchShortcut')], ['K', common('prevMail')], ['J', common('nextMail')],
    ['S', t('starShortcut')], ['Esc', t('backShortcut')],
]);
function resize(event) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        dragWidth.value = Math.max(minWidth, event.clientX - panes.value.getBoundingClientRect().left);
    }
}
function saveWidth() {
    if (dragWidth.value) storedWidth.value = listWidth.value;
    dragWidth.value = 0;
}
function stepWidth(step) {
    storedWidth.value = Math.max(minWidth, Math.min(maxWidth.value, listWidth.value + step));
}
function settings(tab) {
    drawer.value?.close();
    if (tab === 'appearance') {
        preferences.value = true;
        return;
    }
    if (tab === 'mails') adminMailSubTab.value = 'mails';
    adminTab.value = tab;
    router.push({ path: route.path, query: { view: 'classic' } });
}
function signOut() {
    logout.value = false;
    adminTab.value = 'account';
    adminMailSubTab.value = 'mails';
    adminAuth.value = '';
    showAdminAuth.value = false;
    if (userSettings.value.is_admin) {
        userJwt.value = '';
        window.location.reload();
        return;
    }
    message.success(admin('logoutSuccess'));
}
function filter(patch) {
    drawer.value?.close();
    box.change(patch);
}
async function back() {
    const key = box.active?.entry_key;
    box.clearDetail();
    await nextTick();
    if (key) list.value?.reveal(key, true);
}

watch(narrow, value => { if (!value) drawer.value?.close(); });
watch(mailListView, value => {
    if (value && !box.compact) back();
});
watch(() => box.split, split => {
    if (split && !box.active && box.rows.length) box.open(box.rows[0]);
});
watch([onlyReader, reader], ([visible, pane]) => {
    if (visible) pane?.focus();
}, { flush: 'post' });

useEventListener(document, 'keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey
        || event.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')
        || drawer.value?.open || preferences.value || shortcuts.value || logout.value || box.download
        || document.querySelector('[role="dialog"], [role="menu"], .n-popover, .n-dropdown-menu')) return;
    const key = event.key.toLowerCase();
    if (key === '/' && !box.busy) {
        event.preventDefault();
        if (onlyReader.value && box.compact) box.clearDetail();
        nextTick(() => search.value?.focus());
    } else if (key === 'escape' && !box.busy) {
        if (box.selecting) box.clearSelection();
        else if (onlyReader.value) back();
    } else if (box.active && !box.selecting && !box.busy) {
        if (key === 'j' || key === 'k') box.navigate(key === 'j' ? 1 : -1);
        if (key === 's' && !event.repeat) box.runAction(box.active.starred ? 'unstar' : 'star', [box.active]);
    }
});
</script>

<template>
    <div class="workspace" :class="{ narrow, 'reading-only': onlyReader, compact: box.compact }">
        <header v-show="!(onlyReader && box.compact)" class="masthead">
            <div class="branding">
                <InboxAction v-if="narrow" :icon="MenuRound" :label="t('menu')" @click="drawer.showModal()" />
                <InboxBrand />
            </div>
            <InboxSearch ref="search" :box="box" />
            <div class="tools">
                <div class="sync" v-if="!narrow" :title="t('autoHint')">
                    <div>
                        <span>{{ common('autoRefresh') }}</span>
                        <small v-if="box.loadFailed" class="sync-error">{{ t('failed') }}</small>
                        <small v-else-if="box.syncing">{{ t('syncing') }}</small>
                        <small v-else-if="box.lastSync">{{ t('synced', { time: formatDate(box.lastSync, { utc: useUTCDate }) }) }}</small>
                    </div>
                    <n-switch v-model:value="box.autoRefresh" :aria-label="common('autoRefresh')" size="small" />
                </div>
                <InboxUtilities signed-in @settings="settings" @shortcuts="shortcuts = true" @logout="logout = true" />
            </div>
        </header>
        <div class="desk">
            <InboxSidebar v-if="!narrow" :box="box" @filter="filter" @settings="settings" />
            <dialog v-else ref="drawer" class="drawer" :aria-label="t('menu')" @click.self="drawer.close()">
                <InboxSidebar :box="box" drawer @close="drawer.close()" @filter="filter" @settings="settings" />
            </dialog>
            <main ref="panes" class="panes" :class="{ split: box.split }" :style="{ '--list-width': listWidth + 'px' }">
                <InboxList v-show="showList" :box="box" ref="list" :refresh-menu="narrow"
                    @reset="search.reset()" @classic="settings('mails')" />
                <div v-if="box.split" class="splitter" :class="{ dragging: dragWidth }"
                    tabindex="0" role="separator" aria-orientation="vertical" :aria-label="t('resize')"
                    :aria-valuenow="listWidth" :aria-valuemin="minWidth" :aria-valuemax="maxWidth"
                    @pointerdown.prevent="$event.currentTarget.setPointerCapture($event.pointerId)"
                    @pointermove="resize" @lostpointercapture="saveWidth" @dblclick="storedWidth = 0"
                    @keydown.left.prevent="stepWidth(-16)" @keydown.right.prevent="stepWidth(16)" />
                <InboxReader v-if="box.split || box.active" :box="box" ref="reader" @back="back" />
            </main>
        </div>
    </div>
    <n-modal v-model:show="preferences" preset="card" :title="t('appearance')" style="width: min(460px, calc(100vw - 28px));">
        <Appearance private-view />
    </n-modal>
    <n-modal v-model:show="shortcuts" preset="card" :title="t('shortcuts')" style="width: min(380px, calc(100vw - 28px));">
        <div class="shortcut" v-for="[key, label] in keys" :key="key">
            <span>{{ label }}</span><kbd>{{ key }}</kbd>
        </div>
    </n-modal>
    <n-modal v-model:show="logout" preset="dialog" :title="admin('logoutConfirmTitle')" style="max-width: calc(100vw - 28px);">
        <p>{{ admin('logoutConfirmContent') }}</p>
        <template #action>
            <n-button @click="logout = false">{{ t('cancel') }}</n-button>
            <n-button type="primary" @click="signOut">{{ admin('confirm') }}</n-button>
        </template>
    </n-modal>
    <n-modal :show="!!box.download" preset="dialog" type="success" :title="t('export')"
        style="max-width: calc(100vw - 28px);" @update:show="value => { if (!value) box.releaseDownload() }">
        <n-button v-if="box.download" tag="a" :href="box.download.url" :download="box.download.name" type="primary">
            {{ common('downloadMail') }}
        </n-button>
    </n-modal>
</template>

<style scoped>
.workspace { --rail-width: clamp(240px, 17.8vw, 276px); display: flex; flex-direction: column;
    height: 100vh; height: 100dvh; max-width: 100vw; min-width: 0; overflow: hidden; }
.masthead { flex: none; height: 76px; min-width: 0; display: grid; align-items: center;
    grid-template-columns: var(--rail-width) minmax(0, 1fr) auto; padding-inline-end: 24px;
    border-bottom: 1px solid var(--line); background: var(--surface); }
.branding { display: flex; align-items: center; min-width: 0; padding-inline: 24px 16px; }
.masthead .inbox-search { margin-inline-start: 20px; max-width: 660px; }
.tools { justify-self: end; margin-inline-start: 20px; display: flex; align-items: center; }
.sync { display: flex; align-items: center; gap: 3px; margin-right: 17px; border-right: 1px solid var(--line);
    padding-right: 9px; font-size: 13px; color: var(--text); }
.sync small { display: block; font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.sync .sync-error { color: var(--danger); }
.desk { min-height: 0; flex: 1; display: grid; grid-template-columns: var(--rail-width) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.panes { position: relative; display: grid; min-width: 0; min-height: 0; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.panes.split { grid-template-columns: var(--list-width) minmax(0, 1fr); }
.splitter { position: absolute; top: 0; bottom: 0; left: calc(var(--list-width) - 4px); width: 7px; z-index: 4; cursor: col-resize; touch-action: none; }
.splitter::after { content: ''; position: absolute; left: 2px; width: 3px; height: 100%; background: var(--accent);
    opacity: 0; transition: opacity .2s; }
.splitter:hover::after, .splitter.dragging::after, .splitter:focus-visible::after { opacity: .55; }
.drawer { margin: 0; padding: 0; border: 0; color: var(--ink); background: var(--rail); max-height: none; height: 100dvh; overflow: hidden;
    width: min(310px, 88vw); max-width: none; box-shadow: var(--drop); }
.drawer::backdrop { background: rgb(15 31 27 / 40%); }
.narrow .desk { grid-template-columns: minmax(0, 1fr); }
.narrow .masthead { height: 68px; grid-template-columns: minmax(155px, auto) minmax(170px, 640px) auto; padding-inline: 12px; }
.narrow .branding { padding-inline: 0; gap: 8px; }
.narrow .inbox-search { margin-inline-start: 18px; }
.shortcut { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding-block: 7px; }
.shortcut kbd { border: 1px solid #8a99975e; border-radius: 5px; padding: 1px 7px; font-size: 13px; }
@media (max-width: 720px) {
    .workspace .masthead { height: auto; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 4px;
        padding: calc(8px + env(safe-area-inset-top)) 12px 11px; }
    .workspace .branding { gap: 5px; }
    .branding :deep(.inbox-brand) { gap: 7px; }
    .branding :deep(.inbox-brand span) { font-size: 20px; letter-spacing: -.7px; }
    .branding :deep(.inbox-brand svg) { width: 29px; height: 29px; }
    .tools { margin: 0; }
    .workspace .masthead .inbox-search { margin: 0; max-width: none; grid-column: 1 / -1; grid-row: 2; }
}
</style>
