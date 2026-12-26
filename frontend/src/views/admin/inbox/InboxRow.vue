<script setup>
import { computed } from 'vue';
import { AttachFileRound, StarRound, StarBorderRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { accountName, avatarTone, formatDate, senderParts, sourceTone } from './inbox-utils';
import InboxAction from './InboxAction.vue';
import InboxMatch from './InboxMatch';

const props = defineProps({
    row: { type: Object, required: true },
    dense: Boolean, query: String,
    active: Boolean, unread: Boolean, selecting: Boolean, checked: Boolean, busy: Boolean,
});
const emit = defineEmits(['open', 'toggle', 'star']);
const { t } = useScopedI18n('views.admin.Inbox');
const { useUTCDate, mailListPreviewLineClamp } = useGlobalState();
const lines = computed(() => {
    const value = Number(mailListPreviewLineClamp.value);
    return Number.isInteger(value) ? Math.max(0, Math.min(5, value)) : 1;
});
const sender = computed(() => senderParts(props.row.sender || t('noSender')));
const account = computed(() => accountName(props.row, t('unknownShort')));
const source = computed(() => {
    if (props.row.account_status !== 'identified') return account.value;
    if (props.query && props.row.forwarding_account?.toLowerCase().includes(props.query.toLowerCase())) {
        return props.row.forwarding_account;
    }
    return props.row.account_label || account.value;
});
const senderName = computed(() => props.query && sender.value.address.toLowerCase().includes(props.query.toLowerCase())
    ? sender.value.address : sender.value.name);
const when = computed(() => formatDate(props.row.created_at, { utc: useUTCDate.value, yesterday: t('yesterday') }));
const date = computed(() => formatDate(props.row.created_at, { utc: useUTCDate.value, full: true }));
</script>

<template>
    <li class="inbox-row" :class="{ chosen: selecting ? checked : active, unread, selecting }" :data-entry="row.entry_key">
        <label v-if="selecting" class="check">
            <input type="checkbox" :checked="checked" :disabled="busy"
                :aria-label="t('select') + ': ' + (row.subject || t('noSubject'))" @change="emit('toggle')" />
        </label>
        <button type="button" class="body" :aria-current="!selecting && active ? 'true' : undefined"
            :disabled="selecting && busy" @click="emit(selecting ? 'toggle' : 'open')">
            <span v-if="!selecting" class="ib-person" :class="'tone-' + avatarTone(sender.address)" aria-hidden="true">
                {{ sender.initial }}
            </span>
            <span v-if="unread" class="unread-mark ib-dot" role="img" :aria-label="t('unread')" :title="t('readHint')" />
            <span class="sender ib-truncate" dir="auto" :title="row.sender"><InboxMatch :text="senderName" :query="query" /></span>
            <span class="time" :title="date">
                <n-icon v-if="row.attachment_count" :component="AttachFileRound" :aria-label="t('attachments')" />
                {{ when }}
            </span>
            <span class="subject ib-truncate" dir="auto" :title="row.subject">
                <InboxMatch :text="row.subject || t('noSubject')" :query="query" />
            </span>
            <span v-if="lines && (!dense || query)" class="preview" :style="{ '--lines': dense ? 1 : lines }">
                <InboxMatch :text="row.preview || (row.attachment_count ? t('attachments') : t('noPreview'))" :query="query" />
            </span>
            <span class="source" :class="'tone-' + sourceTone(row.forwarding_account)" :title="account" :aria-label="account">
                <span class="ib-truncate"><InboxMatch :text="source" :query="query" /></span>
            </span>
        </button>
        <InboxAction v-if="!selecting" class="star" :class="{ 'is-starred': row.starred }"
            :icon="row.starred ? StarRound : StarBorderRound" :label="t(row.starred ? 'unstar' : 'star')"
            :aria-pressed="!!row.starred" :disabled="busy" @click="emit('star')" />
    </li>
</template>

<style scoped>
.inbox-row { position: relative; isolation: isolate; border-bottom: 1px solid var(--line); min-width: 0; }
.inbox-row :deep(mark) { color: inherit; background: color-mix(in srgb, #ffc549 48%, transparent); border-radius: 2px; }
.inbox-row:hover { background: var(--subtle); }
.inbox-row.chosen { background: var(--active-row); }
.chosen::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 3px; background: var(--dot); }
.body { position: relative; width: 100%; display: grid; align-items: center;
    grid-template-columns: 36px minmax(0, 1fr) auto; gap: 2px 12px; padding: 13px 18px 11px; color: var(--text); }
.body:focus-visible { border-radius: 0; }
.ib-person { grid-column: 1; grid-row: 1 / 5; align-self: start; margin-top: 2px; }
.unread-mark { position: absolute; top: 14px; left: 46px; width: 9px; height: 9px; color: var(--dot); box-shadow: 0 0 0 2px var(--surface); }
.chosen .unread-mark { box-shadow: 0 0 0 2px var(--active-row); }
.sender { grid-column: 2; grid-row: 1; line-height: 21px; font-size: 14px; color: var(--ink); font-weight: 500; }
.time { grid-area: 1 / 3; display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.time .n-icon { font-size: 15px; transform: rotate(28deg); }
.subject, .preview, .source { grid-column: 2 / -1; }
.subject { grid-row: 2; font-size: 14px; font-weight: 450; color: var(--text); }
.preview { grid-row: 3; color: var(--muted); font-size: 13px; overflow: hidden; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--lines); }
.source { grid-row: 4; margin-top: 4px; margin-inline-end: 26px; display: flex; align-items: center;
    font-size: 11.5px; font-weight: 500; color: var(--tone); min-width: 0; }
.source span { padding: 1px 7px; border-radius: 5px; background: var(--tint); }
.unread .sender, .unread .subject { font-weight: 650; color: var(--ink); }
.unread .time { color: var(--accent); font-weight: 550; }
.star.ib-icon { position: absolute; right: 8px; bottom: 6px; font-size: 18px; color: var(--muted); }
.star.ib-icon.is-starred { color: var(--star); }
.star:not(.is-starred) { opacity: .67; }
.star:not(.is-starred):hover { opacity: 1; color: var(--star); }
.check { display: flex; justify-content: center; align-items: center; position: absolute; width: 54px; height: 100%; top: 0; left: 0; cursor: pointer; z-index: 1; }
.check input { width: 17px; height: 17px; accent-color: var(--brand); cursor: pointer; }
.selecting .body { grid-template-columns: minmax(0, 1fr) auto; padding-left: 0; margin-inline-start: 54px; width: calc(100% - 54px); }
.selecting .sender, .selecting .subject, .selecting .preview, .selecting .source { grid-column-start: 1; }
.selecting .time { grid-column: 2; }
.selecting .unread-mark { display: none; }
.selecting .source { margin-inline-end: 0; }
@container inbox-list (max-width: 719.99px) {
    .dense .body { grid-template-columns: minmax(0, 1fr) minmax(0, auto) auto;
        padding: 10px 14px 10px 20px; gap: 4px 9px; }
    .dense .ib-person { display: none; }
    .dense .sender { grid-column: 1; font-size: 13px; }
    .dense .source { grid-area: 1 / 2; margin: 0; max-width: 32cqw; }
    .dense .time { grid-column: 3; }
    .dense .subject, .dense .preview { grid-column: 1 / -1; margin-right: 30px; }
    .dense .unread-mark { left: 7px; top: 18px; width: 6px; height: 6px; }
    .dense .selecting .body { padding-left: 0; }
}
@container inbox-list (min-width: 720px) {
    .inbox-row .body { grid-template-columns: 36px minmax(120px, 20%) minmax(0, 1fr) minmax(110px, 19%) auto;
        column-gap: 16px; padding: 12px 62px 12px 18px; }
    .inbox-row .ib-person { grid-row: 1 / 3; align-self: center; margin-top: 0; }
    .inbox-row .sender { grid-row: 1 / 3; grid-column: 2; }
    .inbox-row .subject, .inbox-row .preview { grid-column: 3; }
    .inbox-row .subject { grid-row: 1; }
    .inbox-row .preview { grid-row: 2; }
    .inbox-row .source { grid-area: 1 / 4 / 3; margin: 0; }
    .inbox-row .time { grid-area: 1 / 5 / 3; justify-content: flex-end; min-width: 70px; }
    .inbox-row .star { top: 50%; right: 15px; bottom: auto; transform: translateY(-50%); }
    .inbox-row.selecting .body { padding-left: 0; grid-template-columns: 0 minmax(120px, 20%) minmax(0, 1fr) minmax(110px, 19%) auto; }
    .dense .inbox-row .body { padding-block: 8px; }
    .dense .inbox-row .ib-person { height: 28px; width: 28px; font-size: 13px; }
    .dense .inbox-row .unread-mark { top: 9px; left: 40px; }
}
</style>
