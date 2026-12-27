<script setup>
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useElementSize, useEventListener, useMediaQuery, useStorage } from '@vueuse/core';
import { MenuOpenRound, MenuRound } from '@vicons/material';
import { useMessage } from 'naive-ui';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { useInbox } from './useInbox';
import { formatDate } from './inbox-utils';
import InboxBrand from './InboxBrand.vue';
import InboxAction from './InboxAction.vue';
import InboxUtilities from './InboxUtilities.vue';
import InboxTypography from './InboxTypography.vue';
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
const hideSidebar = useStorage('privateInboxHideSidebar', false);
const uiSize = useStorage('privateInboxTextSize', 'regular');
const mailZoom = useStorage('privateInboxMailZoom', 100);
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
    const preferred = dragWidth.value || storedWidth.value || Math.min(480, Math.max(360, Math.round(width.value * .38)));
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
watch([uiSize, hideSidebar], () => {
    if (box.active && box.split) list.value?.reveal(box.active.entry_key);
}, { flush: 'post' });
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
    <div class="workspace" :class="{ narrow, 'no-rail': narrow || hideSidebar }" :data-size="uiSize">
        <header v-show="!(onlyReader && box.compact)" class="masthead">
            <div class="branding">
                <InboxAction v-if="narrow" :icon="MenuRound" :label="t('menu')" aria-haspopup="dialog" @click="drawer.showModal()" />
                <InboxBrand />
                <InboxAction v-if="!narrow" :icon="hideSidebar ? MenuRound : MenuOpenRound" class="rail-toggle"
                    :label="t(hideSidebar ? 'expandNav' : 'collapseNav')" :aria-expanded="!hideSidebar"
                    aria-controls="inbox-rail" @click="hideSidebar = !hideSidebar" />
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
                <InboxTypography v-if="!onlyReader || !box.compact" v-model:size="uiSize" v-model:zoom="mailZoom"
                    @preferences="preferences = true" />
                <InboxUtilities signed-in @settings="settings" @shortcuts="shortcuts = true" @logout="logout = true" />
            </div>
        </header>
        <div class="desk">
            <InboxSidebar v-if="!narrow" v-show="!hideSidebar" id="inbox-rail" :box="box" @filter="filter" @settings="settings" />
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
                <InboxReader v-if="box.split || box.active" :box="box" ref="reader" v-model:zoom="mailZoom" @back="back">
                    <template #typography>
                        <InboxTypography v-if="box.compact" v-model:size="uiSize" v-model:zoom="mailZoom"
                            @preferences="preferences = true" />
                    </template>
                </InboxReader>
            </main>
        </div>
    </div>
    <n-modal v-model:show="preferences" preset="card" :title="t('appearance')" style="width: min(460px, calc(100vw - 28px));"
        :content-style="{ maxHeight: 'min(670px, 72dvh)', overflowY: 'auto' }">
        <Appearance private-view :compact="box.compact" />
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
.workspace {
    --rail-width: clamp(250px, 18vw, 282px);
    display: flex;
    flex-direction: column;
    height: 100vh;
    height: 100dvh;
    max-width: 100vw;
    min-width: 0;
    overflow: hidden;
}
.workspace[data-size="large"] { --rail-width: clamp(268px, 19.5vw, 300px); }
.masthead {
    flex: none;
    display: grid;
    grid-template-columns: var(--rail-width) minmax(0, 1fr) auto;
    align-items: center;
    min-height: 72px;
    padding-inline-end: 22px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
}
.branding, .tools, .sync { display: flex; align-items: center; }
.branding { min-width: 0; gap: 10px; padding-inline: 22px 13px; }
.rail-toggle { color: var(--muted); margin-inline-start: auto; }
.masthead .inbox-search { margin-inline-start: 19px; max-width: 710px; }
.tools { margin-inline-start: 20px; gap: 4px; }
.sync {
    gap: 13px;
    margin-inline-end: 10px;
    padding-inline-end: 21px;
    border-right: 1px solid var(--line);
    color: var(--text);
    font-size: var(--small);
    font-weight: 550;
}
.sync :deep(.n-switch) { margin: 0; }
.sync small { display: block; font-size: var(--meta); line-height: 1.4; color: var(--muted); font-weight: 420; font-variant-numeric: tabular-nums; }
.sync .sync-error { color: var(--danger); }
.desk, .panes { min-width: 0; min-height: 0; display: grid; grid-template-rows: minmax(0, 1fr); }
.desk { flex: 1; grid-template-columns: var(--rail-width) minmax(0, 1fr); }
.no-rail .desk, .panes { grid-template-columns: minmax(0, 1fr); }
.panes { position: relative; }
.panes.split { grid-template-columns: var(--list-width) minmax(0, 1fr); }
.splitter {
    position: absolute;
    inset-block: 0;
    left: calc(var(--list-width) - 4px);
    width: 8px;
    z-index: 4;
    cursor: col-resize;
    touch-action: none;
}
.splitter::before, .splitter::after { content: ''; position: absolute; left: 2px; width: 3px; border-radius: 4px; }
.splitter::before { top: 50%; transform: translateY(-50%); height: 32px; background: var(--field-line); }
.splitter::after { height: 100%; background: var(--accent); opacity: 0; transition: opacity .15s; }
.splitter:hover::after, .splitter.dragging::after, .splitter:focus-visible::after { opacity: .65; }
.drawer {
    margin: 0;
    border: 0;
    padding: env(safe-area-inset-top) 0 0;
    width: min(318px, 88vw);
    max-width: none;
    max-height: none;
    height: 100dvh;
    color: var(--ink);
    background: var(--rail);
    box-shadow: var(--drop);
    overflow: hidden;
}
.drawer::backdrop { background: rgb(12 31 27 / 40%); }
.narrow .masthead { min-height: 68px; grid-template-columns: minmax(165px, auto) minmax(160px, 1fr) auto; padding-inline: 12px; }
.narrow .branding { padding-inline: 0; gap: 8px; }
.narrow .inbox-search { margin-inline-start: 18px; }
.shortcut { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding-block: 7px; }
.shortcut kbd { border: 1px solid #8a99975e; border-radius: 5px; padding: 1px 7px; font-size: 13px; }
@media (max-width: 720px) {
    .workspace .masthead {
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 9px 4px;
        padding: calc(8px + env(safe-area-inset-top)) 14px 12px;
    }
    .workspace .branding { gap: 6px; margin-left: -6px; }
    .tools { margin: 0 -4px 0 0; gap: 0; }
    .workspace .masthead .inbox-search { margin: 0; max-width: none; grid-column: 1 / -1; grid-row: 2; }
}
@media (max-width: 359px) {
    .workspace .masthead { padding-inline: 10px; }
    .workspace .branding { gap: 2px; }
    .tools :deep(.ib-icon) { width: 35px; }
}
@media (min-width: 560px) and (max-width: 720px) and (max-height: 500px) {
    .workspace .masthead {
        grid-template-columns: 164px minmax(0, 1fr) auto;
        gap: 10px;
        min-height: 58px;
        padding: env(safe-area-inset-top) 12px 0;
    }
    .workspace .masthead .inbox-search { grid-column: auto; grid-row: auto; }
}
</style>
