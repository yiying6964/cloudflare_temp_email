<script setup>
import { computed, ref, watch } from 'vue';
import { ArrowBackRound, ChevronLeftRound, ChevronRightRound, DraftsOutlined, ErrorOutlineRound,
    MarkEmailReadOutlined, MarkEmailUnreadOutlined, StarRound, StarBorderRound, SearchRound } from '@vicons/material';
import { useGlobalState } from '@/store';
import { useScopedI18n } from '@/i18n/app';
import MailContentRenderer from '@/components/MailContentRenderer.vue';
import MailAccount from '@/components/MailAccount.vue';
import InboxAction from './InboxAction.vue';
import { avatarTone, formatDate, senderParts, sourceTone } from './inbox-utils';

const props = defineProps({ box: { type: Object, required: true } });
const emit = defineEmits(['back']);
const { t } = useScopedI18n('views.admin.Inbox');
const { t: common } = useScopedI18n('components.MailBox');
const { useUTCDate } = useGlobalState();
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
        <MailContentRenderer v-else :key="mail.entry_key" :mail="mail" private-view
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
                    <span class="separator" />
                    <InboxAction :icon="mail.starred ? StarRound : StarBorderRound" :class="{ 'is-starred': mail.starred }"
                        :label="t(mail.starred ? 'unstar' : 'star') + ' (S)'" :aria-pressed="!!mail.starred"
                        :disabled="disabled" @click="act(mail.starred ? 'unstar' : 'star')" />
                    <InboxAction v-if="box.readEnabled" :icon="mail.is_unread ? MarkEmailReadOutlined : MarkEmailUnreadOutlined"
                        :label="t(mail.is_unread ? 'read' : 'markUnread')" :disabled="disabled"
                        @click="act(mail.is_unread ? 'read' : 'unread')" />
                </div>
            </template>
            <template #header>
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
                        <time>{{ received }}</time>
                    </div>
                    <div class="source-line" :class="'tone-' + sourceTone(mail.forwarding_account)">
                        <span class="ib-dot" />
                        <MailAccount :mail="mail" :save-label="box.selecting ? null : box.saveLabel" />
                    </div>
                </header>
            </template>
        </MailContentRenderer>
    </article>
</template>

<style scoped>
.reader { --gutter: clamp(21px, 3.1vw, 52px); min-width: 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
    background: var(--surface); outline: none; text-align: left; container: reader / inline-size; }
.reader:focus-visible { outline: none; }
.reader :deep(.mail-content-renderer) { gap: 0; min-height: 100%; }
.reader :deep(.mail-actions), .skeleton-toolbar { display: flex; position: sticky; top: 0; z-index: 3; align-items: center;
    background: var(--surface); border-bottom: 1px solid var(--line); min-height: 60px; padding: 8px max(14px, calc(var(--gutter) - 12px));
    order: -1; color: var(--text); flex: none; }
.reader-actions { display: flex; align-items: center; gap: 4px; }
.position { font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.separator { width: 1px; height: 18px; margin-inline: 10px; background: var(--line); }
.reader :deep(.mail-actions .n-button) { border-radius: 7px; min-height: 34px; }
.reader :deep(.mail-actions .n-button__icon) { font-size: 19px; }
.reader :deep(.mail-secondary-actions .n-button) { width: 34px; }
.reader :deep(.mail-secondary-actions .n-button .n-button__icon) { margin-right: 0; }
.message-heading, .reader :deep(.mail-content), .reader :deep(.remote-images-banner) {
    width: min(calc(100% - 2 * var(--gutter)), 920px); margin-inline: auto; }
.message-heading { padding: 30px 0 21px; border-bottom: 1px solid var(--line); }
h2 { margin: 0 0 22px; font-size: clamp(20px, 2vw, 26px); font-weight: 650; color: var(--ink); line-height: 1.4;
    letter-spacing: -.02em; overflow-wrap: anywhere; }
.sender-info { display: flex; gap: 12px; align-items: center; }
.ib-person { width: 42px; height: 42px; font-size: 18px; }
.sender-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 13px;
    color: var(--muted); line-height: 1.5; overflow-wrap: anywhere; }
.sender-text strong { font-weight: 600; color: var(--ink); font-size: 15px; }
.sender-search { display: inline-flex; align-items: center; gap: 5px; align-self: flex-start; max-width: 100%; }
.sender-search .n-icon { font-size: 15px; }
.sender-search:hover { color: var(--accent); text-decoration: underline; }
time { color: var(--muted); white-space: nowrap; align-self: flex-start; margin-top: 2px; font-size: 12px; font-variant-numeric: tabular-nums; }
.source-line { margin: 14px 0 0 54px; display: flex; align-items: baseline; gap: 7px; font-size: 13px; line-height: 1.65; }
.source-line .ib-dot { background: var(--spot); }
.source-line :deep(.mail-account) { min-width: 0; gap: 4px 9px; }
.source-line :deep(.n-text) { color: var(--muted); }
.source-line :deep(.account-value) { color: var(--text); }
.source-line :deep(.n-button) { font-size: 12px; color: var(--accent); }
.reader :deep(.mail-content) { flex: 1 0 auto; margin-top: 24px; margin-bottom: 48px; overflow-x: auto;
    isolation: isolate; contain: paint; color: var(--text); font-size: 15px; line-height: 1.85; }
.reader :deep(.mail-html) { border-radius: 6px; }
.reader :deep(.dark-mode .mail-html) { padding: clamp(14px, 3%, 26px); height: auto; }
.reader :deep(.mail-text) { overflow-wrap: anywhere; }
.reader :deep(.mail-iframe) { display: block; min-height: 60dvh; }
.reader :deep(.remote-images-banner) { margin-top: 17px; font-size: 13px; }
.blank { display: flex; height: 85%; padding: var(--gutter); justify-content: center; align-items: center; flex-direction: column;
    color: var(--muted); gap: 13px; }
.blank .n-icon { font-size: 42px; color: var(--field-line); }
.reader-skeleton { display: grid; margin: 32px var(--gutter); gap: 18px; }
.reader-skeleton span { height: 14px; }
.reader-skeleton span:first-child { width: 70%; height: 29px; }
.reader-skeleton span:nth-child(2) { margin-bottom: 35px; width: 38%; height: 38px; }
.reader-skeleton span:last-child { width: 55%; }
@container reader (max-width: 540px) {
    .reader-actions { gap: 0; }
    .separator { margin-inline: 4px; }
    .message-heading { padding-block: 20px 17px; }
    h2 { margin-bottom: 16px; }
    .sender-info { display: grid; grid-template-columns: 40px minmax(0, 1fr); gap: 4px 10px; }
    .ib-person { width: 40px; height: 40px; align-self: start; }
    time { grid-column: 2; }
    .source-line { margin-left: 0; }
    .reader :deep(.mail-content) { margin-top: 16px; }
    .reader :deep(.mail-actions) { padding-inline: 9px; min-height: 54px; }
    .reader :deep(.mail-actions > .n-button .n-space) { display: none !important; }
    .reader :deep(.mail-actions > .n-button .n-button__icon) { margin-right: 0; }
}
@container reader (max-width: 430px) {
    .position, .separator { display: none; }
    .reader :deep(.mail-actions > .n-button) { width: 34px; }
    .reader-actions .ib-icon { width: 34px; }
}
@media (max-width: 640px) {
    .reader { --gutter: 17px; }
}
</style>
