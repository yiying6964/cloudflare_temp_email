<script setup>
import { computed, ref, watch } from 'vue';
import { ArrowBackRound, ChevronLeftRound, ChevronRightRound, DraftsOutlined, EditOutlined, ErrorOutlineRound,
    MarkEmailReadOutlined, MarkEmailUnreadOutlined, StarRound, StarBorderRound, SearchRound } from '@vicons/material';
import { useGlobalState } from '@/store';
import { useScopedI18n } from '@/i18n/app';
import MailContentRenderer from '@/components/MailContentRenderer.vue';
import MailAccount from '@/components/MailAccount.vue';
import InboxAction from './InboxAction.vue';
import InboxZoom from './InboxZoom.vue';
import { accountName, avatarTone, formatDate, selectSource, senderParts, sourceTone } from './inbox-utils';

const props = defineProps({ box: { type: Object, required: true } });
const zoom = defineModel('zoom', { type: Number, default: 100 });
const emit = defineEmits(['back']);
const { t } = useScopedI18n('views.admin.Inbox');
const { t: common } = useScopedI18n('components.MailBox');
const { t: content } = useScopedI18n('components.MailContentRenderer');
const { useUTCDate, isDark } = useGlobalState();
const reader = ref(null);
const row = computed(() => props.box.active);
const mail = computed(() => {
    if (!row.value || !props.box.detail) return null;
    const detail = props.box.detail;
    // The live summary owns labels/read state, the original owns the complete subject and body.
    return { ...detail, ...row.value, subject: detail.subject || row.value.subject };
});
const sender = computed(() => senderParts(mail.value?.source || row.value?.sender || t('noSender')));
const disabled = computed(() => props.box.busy || props.box.selecting);
const received = computed(() => formatDate(row.value?.created_at, { utc: useUTCDate.value, full: true }));
const filtered = computed(() => !!props.box.filters.account && props.box.filters.account === row.value?.forwarding_account);
watch(() => row.value?.entry_key, () => { if (reader.value) reader.value.scrollTop = 0; }, { flush: 'post' });
function act(action) {
    if (row.value && !disabled.value) props.box.runAction(action, [row.value]);
}
function remove(target) {
    if (target.entry_key === row.value?.entry_key && !disabled.value) props.box.runAction('delete', [target]);
}
defineExpose({ focus: () => reader.value?.focus({ preventScroll: true }) });
</script>

<template>
    <article class="reader" :aria-label="t('readPane')" tabindex="-1" ref="reader" :aria-busy="box.reading">
        <template v-if="!mail">
            <div class="skeleton-toolbar" v-if="!box.split || row">
                <InboxAction v-if="!box.split" :icon="ArrowBackRound" :label="common('backToList')" @click="emit('back')" />
                <span v-if="box.reading" class="ib-hint">{{ t('reading') }}</span>
            </div>
            <div v-if="box.reading || box.loading" class="reader-skeleton" aria-hidden="true">
                <span class="ib-skeleton" v-for="index in 7" :key="index" />
            </div>
            <div v-else class="blank" :role="box.detailFailed ? 'alert' : 'status'">
                <n-icon :component="box.detailFailed ? ErrorOutlineRound : DraftsOutlined" />
                <span>{{ t(box.detailFailed ? 'detailFailed' : 'selectMail') }}</span>
                <button v-if="box.detailFailed" type="button" class="ib-inline" @click="box.open(row)">{{ t('retry') }}</button>
            </div>
        </template>
        <MailContentRenderer v-else :key="mail.entry_key" :mail="mail" private-view :body-zoom="zoom" :inline-fullscreen="!box.compact"
            :enable-mail-read-status="box.readEnabled" :busy="disabled" enable-user-delete-email
            :on-delete="remove">
            <template #toolbar>
                <div class="reader-actions">
                    <InboxAction v-if="!box.split" :icon="ArrowBackRound" :label="common('backToList')" @click="emit('back')" />
                    <InboxAction :icon="ChevronLeftRound" :label="common('prevMail') + ' (K)'"
                        :disabled="disabled || box.position <= 1" @click="box.navigate(-1)" />
                    <span class="position">{{ box.position }} / {{ box.overview.count }}</span>
                    <InboxAction :icon="ChevronRightRound" :label="common('nextMail') + ' (J)'"
                        :disabled="disabled || !box.position || box.position >= box.overview.count" @click="box.navigate(1)" />
                </div>
                <div class="message-actions">
                    <slot name="typography" />
                    <InboxAction :icon="mail.starred ? StarRound : StarBorderRound" :class="{ 'is-starred': mail.starred }"
                        :label="t(mail.starred ? 'unstar' : 'star') + ' (S)'" :aria-pressed="!!mail.starred"
                        :disabled="disabled" @click="act(mail.starred ? 'unstar' : 'star')" />
                    <InboxAction v-if="box.readEnabled" :icon="mail.is_unread ? MarkEmailReadOutlined : MarkEmailUnreadOutlined"
                        :label="t(mail.is_unread ? 'read' : 'markUnread')" :disabled="disabled"
                        @click="act(mail.is_unread ? 'read' : 'unread')" />
                </div>
            </template>
            <template #focusHeader="{ close }">
                <div class="aisz-inbox focus-toolbar" :class="{ 'inbox-dark': isDark }">
                    <button type="button" class="ib-button" @click="close">
                        <n-icon :component="ArrowBackRound" />{{ t('exitFullscreen') }}
                    </button>
                    <InboxZoom v-model="zoom" />
                </div>
                <header class="aisz-inbox focus-heading" :class="{ 'inbox-dark': isDark }">
                    <h1 dir="auto">{{ mail.subject || t('noSubject') }}</h1>
                    <div>
                        <strong dir="auto">{{ sender.name }}</strong>
                        <span v-if="sender.address && sender.address !== sender.name" dir="ltr">{{ sender.address }}</span>
                        <time>{{ received }}</time>
                    </div>
                    <div>{{ content('forwardingAccount') }} <span dir="auto">{{ accountName(mail, content('unknownAccount')) }}</span></div>
                </header>
            </template>
            <template #pageHeader>
                <header class="message-heading">
                    <h2 dir="auto">{{ mail.subject || t('noSubject') }}</h2>
                    <div class="sender-info">
                        <div class="ib-person" :class="'tone-' + avatarTone(sender.address)" aria-hidden="true">{{ sender.initial }}</div>
                        <div class="sender-text">
                            <strong dir="auto">{{ sender.name }}</strong>
                            <button v-if="sender.address.includes('@') && sender.address.length <= 128"
                                type="button" class="sender-search" :title="t('searchSender')" :disabled="disabled"
                                :aria-label="t('searchSender') + ': ' + sender.address" @click="box.change({ q: sender.address })">
                                <span dir="ltr">{{ sender.address }}</span><n-icon :component="SearchRound" />
                            </button>
                            <span v-else-if="sender.address && sender.address !== sender.name" dir="ltr">{{ sender.address }}</span>
                        </div>
                        <time :title="received">{{ received }}</time>
                    </div>
                    <MailAccount class="source-line" :class="'tone-' + sourceTone(mail.forwarding_account)"
                        :mail="mail" :save-label="box.selecting ? null : box.saveLabel">
                        <template #account="{ display, identified }">
                            <button v-if="identified" type="button" class="source-link" :aria-pressed="filtered"
                                :disabled="disabled" :aria-label="t(filtered ? 'clearSource' : 'filterSource') + ': ' + display"
                                :title="t(filtered ? 'clearSource' : 'filterSource') + ' · ' + content('accountClassificationHint')"
                                @click="box.change(selectSource(box.filters, mail.forwarding_account))">
                                <span class="ib-dot" /><span dir="auto">{{ display }}</span>
                            </button>
                            <span v-else class="unknown" :title="content('accountClassificationHint')">{{ display }}</span>
                        </template>
                        <template #edit>
                            <n-icon class="edit-icon" :component="EditOutlined" aria-hidden="true" />
                            <span class="edit-label">{{ content('editAccountLabel') }}</span>
                        </template>
                    </MailAccount>
                </header>
            </template>
        </MailContentRenderer>
    </article>
</template>

<style scoped>
.reader {
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--desk);
    outline: none;
    text-align: left;
    container: reader / inline-size;
    scroll-padding-top: var(--bar-height);
}
.reader:focus-visible { outline: none; }
.reader :deep(.mail-content-renderer) {
    --inset: clamp(14px, 2.5cqw, 28px);
    --gutter: clamp(22px, 4.8cqw, 54px);
    --button-width: 36px;
    gap: 0;
    min-height: 100%;
}
.reader :deep(.mail-actions), .skeleton-toolbar {
    position: sticky;
    top: 0;
    z-index: 3;
    display: flex;
    flex: none;
    align-items: center;
    min-height: var(--bar-height);
    padding: 8px clamp(12px, 2.5cqw, 26px);
    background: var(--surface);
    border-bottom: 1px solid var(--line);
    color: var(--text);
}
.reader-actions, .message-actions { display: flex; align-items: center; gap: 2px; }
.reader-actions { margin-inline-end: auto; }
.position { font-size: var(--small); padding-inline: 3px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.reader :deep(.mail-actions .ib-icon) { width: var(--button-width); }
.reader :deep(.mail-actions .n-button) { border-radius: 9px; min-height: var(--button-width); }
.reader :deep(.mail-actions .n-button__icon) { font-size: 20px; }
.reader :deep(.mail-secondary-actions) { margin-left: 0; }
.reader :deep(.mail-secondary-actions .n-button) { width: var(--button-width); }
.reader :deep(.mail-secondary-actions .n-button .n-button__icon) { margin-right: 0; }
.reader :deep(.reader-page) {
    display: flex;
    flex-direction: column;
    width: min(calc(100% - 2 * var(--inset)), 940px);
    margin: var(--inset) auto;
    padding: 0 var(--gutter);
    background: var(--surface);
    border-radius: 16px;
    box-shadow: var(--paper-shadow);
    border: 1px solid var(--line);
    flex: 1 0 auto;
}
.message-heading {
    padding: clamp(24px, 4.5cqw, 42px) 0 22px;
    border-bottom: 1px solid var(--line);
}
h2 {
    margin: 0 0 23px;
    font-size: calc(clamp(22px, 3.5cqw, 28px) + var(--step));
    font-weight: 670;
    color: var(--ink);
    line-height: 1.4;
    text-wrap: balance;
    overflow-wrap: anywhere;
}
.sender-info { display: flex; align-items: center; gap: 13px; }
.ib-person { width: 44px; height: 44px; font-size: 19px; }
.sender-text {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    flex: 1;
    min-width: 0;
    gap: 2px 10px;
    font-size: var(--body);
    color: var(--muted);
    line-height: 1.55;
    overflow-wrap: anywhere;
}
.sender-text strong { font-weight: 630; color: var(--ink); font-size: var(--subject); }
.sender-search { display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%; }
.sender-search span { min-width: 0; }
.sender-search .n-icon { font-size: 16px; }
.sender-search:hover { color: var(--accent); text-decoration: underline; text-underline-offset: 3px; }
time { color: var(--muted); white-space: nowrap; font-size: var(--small); font-variant-numeric: tabular-nums; }
.source-line {
    margin: 10px 0 0 57px;
    min-width: 0;
    gap: 6px 10px;
    font-size: var(--small);
    line-height: 1.65;
}
.source-line :deep(.n-text), .unknown { color: var(--muted); }
.source-line :deep(.n-button) { font-size: var(--small); color: var(--accent); }
.edit-icon { display: none; }
.source-link {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    max-width: 100%;
    color: var(--tone);
    font-weight: 550;
    border-radius: 6px;
}
.source-link span:last-child { min-width: 0; overflow-wrap: anywhere; }
.source-link .ib-dot { background: var(--spot); }
.source-link:hover, .source-link[aria-pressed="true"] { text-decoration: underline; text-underline-offset: 3px; }
.reader :deep(.mail-content) {
    flex: 1 0 auto;
    margin-block: clamp(22px, 3.5cqw, 34px) 44px;
    overflow-x: auto;
    isolation: isolate;
    contain: paint;
    color: var(--ink);
    font-weight: 410;
    font-size: 16px;
    line-height: 1.85;
}
.reader :deep(.mail-text) { max-width: 48em; text-wrap: pretty; }
.reader :deep(.mail-html) { height: auto; border-radius: 6px; }
.reader :deep(.dark-mode .mail-html) { padding: clamp(14px, 3%, 26px); }
.reader :deep(.mail-iframe) { display: block; min-height: 60dvh; }
.focus-toolbar, .focus-heading { background: var(--n-color, var(--surface)); }
.focus-toolbar {
    display: flex;
    position: sticky;
    top: 0;
    z-index: 1;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: calc(13px + env(safe-area-inset-top)) 0 13px;
    border-bottom: 1px solid var(--line);
}
.focus-toolbar .ib-button { margin-left: -8px; padding: 0 8px; color: var(--accent); font-weight: 580; white-space: normal; }
.focus-heading { padding-block: clamp(24px, 4vw, 48px) 23px; border-bottom: 1px solid var(--line); margin-bottom: 26px; }
.focus-heading h1 { font-size: clamp(24px, 3vw, 34px); margin: 0 0 20px; font-weight: 670; line-height: 1.38; text-wrap: balance; overflow-wrap: anywhere; }
.focus-heading > div { display: flex; flex-wrap: wrap; gap: 3px 12px; align-items: baseline; font-size: 14px; color: var(--muted); overflow-wrap: anywhere; }
.focus-heading > div + div { margin-top: 7px; }
.focus-heading strong { color: var(--ink); font-size: 16px; font-weight: 630; }
.focus-heading time { margin-inline-start: auto; font-size: 13px; }
.focus-heading div + div span { color: var(--text); }
.reader :deep(.remote-images-banner) { margin-top: 17px; font-size: var(--small); }
.blank { display: flex; height: 85%; padding: 22px; justify-content: center; align-items: center; flex-direction: column; color: var(--muted); gap: 13px; }
.blank .n-icon { font-size: 44px; color: var(--muted); }
.reader-skeleton { display: grid; margin: 42px 8%; gap: 18px; }
.reader-skeleton span { height: 15px; }
.reader-skeleton span:first-child { width: 72%; height: 29px; }
.reader-skeleton span:nth-child(2) { margin-bottom: 35px; width: 38%; height: 38px; }
.reader-skeleton span:last-child { width: 55%; }
@container reader (max-width: 660px) {
    .sender-text { flex-direction: column; }
    time { align-self: flex-start; margin-top: 3px; }
    .source-line { margin-top: 12px; }
    .reader :deep(.mail-actions > .n-button .n-space) { display: none !important; }
    .reader :deep(.mail-actions > .n-button .n-button__icon) { margin-right: 0; }
    .reader :deep(.mail-actions > .n-button) { width: var(--button-width); }
}
@container reader (max-width: 540px) {
    .reader :deep(.mail-content-renderer) { --inset: 0px; --gutter: clamp(17px, 5cqw, 24px); }
    .reader :deep(.reader-page) { border: 0; border-radius: 0; box-shadow: none; }
    .reader :deep(.mail-actions), .skeleton-toolbar { padding-inline: 8px; }
    .message-heading { padding-block: 22px 17px; }
    h2 { margin-bottom: 17px; }
    .sender-info { display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; gap: 3px 10px; }
    .ib-person { grid-row: 1 / 3; width: 40px; height: 40px; align-self: start; }
    .sender-text { display: contents; font-size: var(--small); }
    .sender-text strong { grid-area: 1 / 2; }
    .sender-text > :not(strong) { grid-area: 2 / 2 / 3 / -1; justify-self: start; }
    time { grid-area: 1 / 3; align-self: center; margin: 0; font-size: var(--meta); }
    .source-line { margin: 10px 0 -5px; align-items: center; gap: 6px; }
    .source-line:has(.source-link) { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; }
    .source-line .source-link { justify-self: start; padding-block: 4px; }
    .source-line :deep(.n-button) { width: 34px; height: 34px; border-radius: 8px; }
    .edit-icon { display: inline-flex; font-size: 18px; }
    .edit-label { display: none; }
    .reader :deep(.mail-content) { margin-block: 19px max(34px, env(safe-area-inset-bottom)); }
}
@container reader (max-width: 480px) {
    .position { display: none; }
    .message-actions, .reader-actions { gap: 0; }
    .reader :deep(.mail-content-renderer) { --button-width: clamp(32px, 10cqw, 40px); }
}
@container reader (max-width: 359px) {
    .sender-info { grid-template-columns: 36px minmax(0, 1fr); }
    .ib-person { width: 36px; height: 36px; }
    time { grid-area: 3 / 2; }
    .source-line { font-size: var(--meta); }
    .source-line .source-link { gap: 4px; }
    .source-line .ib-dot { display: none; }
    .reader :deep(.mail-actions) { padding-inline: 4px; }
}
@media (max-width: 900px) {
    .reader :deep(.mail-actions), .skeleton-toolbar { padding-top: calc(8px + env(safe-area-inset-top)); }
}
@media (max-width: 540px) {
    .focus-heading time { flex-basis: 100%; margin: 0; }
    .focus-heading { padding-bottom: 17px; margin-bottom: 19px; }
}
</style>
