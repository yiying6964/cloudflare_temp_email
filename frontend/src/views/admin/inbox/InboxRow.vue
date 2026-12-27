<script setup>
import { computed } from 'vue';
import { AttachFileRound, StarRound, StarBorderRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { accountName, avatarTone, formatDate, senderParts, sourceTone } from './inbox-utils';
import InboxAction from './InboxAction.vue';
import InboxMatch from './InboxMatch';
import InboxAddress from './InboxAddress.vue';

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
            <span class="byline">
                <span class="sender ib-truncate" dir="auto" :title="row.sender">
                    <InboxMatch :text="senderName" :query="query" />
                </span>
                <span class="source" :class="'tone-' + sourceTone(row.forwarding_account)" :title="account" :aria-label="account">
                    <InboxAddress v-if="!query && source === row.forwarding_account" :address="source" inline />
                    <span v-else class="ib-truncate" dir="auto"><InboxMatch :text="source" :query="query" /></span>
                </span>
            </span>
            <span class="time" :title="date">
                <n-icon v-if="row.attachment_count" :component="AttachFileRound" :aria-label="t('attachments')" />
                {{ when }}
            </span>
            <span class="subject ib-truncate" dir="auto" :title="row.subject">
                <InboxMatch :text="row.subject || t('noSubject')" :query="query" />
            </span>
            <span v-if="lines && (!dense || query)" class="preview" dir="auto" :style="{ '--lines': dense ? 1 : lines }">
                <InboxMatch :text="row.preview || (row.attachment_count ? t('attachments') : t('noPreview'))" :query="query" />
            </span>
        </button>
        <InboxAction v-if="!selecting" class="star" :class="{ 'is-starred': row.starred }"
            :icon="row.starred ? StarRound : StarBorderRound" :label="t(row.starred ? 'unstar' : 'star')"
            :aria-pressed="!!row.starred" :disabled="busy" @click="emit('star')" />
    </li>
</template>

<style scoped>
.inbox-row {
    --edge: clamp(15px, 4.5cqw, 22px);
    --portrait: 40px;
    --gutter: 12px;
    --row-pad: 15px;
    --sender-height: calc(22px + var(--step));
    --subject-height: calc(24px + var(--step));
    --row-bg: var(--surface);
    position: relative;
    isolation: isolate;
    min-width: 0;
    background: var(--row-bg);
}
.inbox-row::after {
    content: '';
    position: absolute;
    inset: auto 0 0 calc(var(--edge) + var(--portrait) + var(--gutter));
    height: 1px;
    background: var(--faint-line);
    pointer-events: none;
}
.inbox-row :deep(mark) { color: inherit; background: color-mix(in srgb, #ffc549 44%, transparent); border-radius: 3px; }
@media (hover: hover) { .inbox-row:hover { --row-bg: var(--subtle); } }
.inbox-row.chosen { --row-bg: var(--active-row); }
.chosen::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 3px; background: var(--dot); }
.body {
    position: relative;
    display: grid;
    grid-template-columns: var(--portrait) minmax(0, 1fr) auto;
    align-items: center;
    gap: 3px var(--gutter);
    width: 100%;
    padding: var(--row-pad) var(--edge);
    color: var(--text);
}
.body:focus-visible { border-radius: 0; }
.ib-person { grid-area: 1 / 1 / 3; align-self: start; margin-top: 1px; width: var(--portrait); height: var(--portrait); }
.unread-mark {
    position: absolute;
    top: var(--row-pad);
    left: calc(var(--edge) + var(--portrait) - 9px);
    width: 9px;
    height: 9px;
    color: var(--dot);
    box-shadow: 0 0 0 2px var(--row-bg);
}
.byline { grid-area: 1 / 2; display: flex; align-items: center; gap: 9px; min-width: 0; min-height: var(--sender-height); }
.sender { font-size: var(--body); font-weight: 500; line-height: var(--sender-height); }
.time {
    grid-area: 1 / 3;
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: var(--meta);
    color: var(--muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
.time .n-icon { font-size: 16px; transform: rotate(28deg); }
.source {
    min-width: 0;
    max-width: min(71%, 100% - 5.4em);
    flex: none;
    display: flex;
    align-items: center;
    color: var(--tone);
    font-size: var(--meta);
    font-weight: 500;
    line-height: 1.5;
}
.source > span { padding: 1px 7px; background: var(--tint); border-radius: 5px; }
.source > .mailbox-address { font-weight: 480; padding-inline: 5px; }
.subject {
    grid-area: 2 / 2 / 3 / -1;
    margin-right: 29px;
    font-size: var(--subject);
    font-weight: 500;
    color: var(--ink);
    line-height: var(--subject-height);
}
.preview {
    grid-area: 3 / 2 / 4 / -1;
    color: var(--muted);
    font-size: var(--body);
    line-height: 1.55;
    overflow: hidden;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--lines);
}
.unread .sender { font-weight: 620; color: var(--ink); }
.unread .subject { font-weight: 670; }
.unread .time { color: var(--accent); font-weight: 620; }
.star.ib-icon {
    position: absolute;
    right: calc(var(--edge) - 9px);
    top: calc(var(--row-pad) + var(--sender-height) + 3px + var(--subject-height) / 2);
    transform: translateY(-50%);
    color: var(--muted);
    font-size: 20px;
}
.star.ib-icon.is-starred { color: var(--star); }
.star:not(.is-starred) { opacity: .66; }
.star:not(.is-starred):is(:hover, :focus-visible) { opacity: 1; color: var(--star); }
.check {
    display: grid;
    place-items: center;
    position: absolute;
    inset: 0 auto 0 0;
    width: 54px;
    cursor: pointer;
    z-index: 1;
}
.check input { width: 18px; height: 18px; margin: 0; accent-color: var(--brand); cursor: pointer; }
.selecting .subject { margin-right: 0; }
.selecting .unread-mark { display: none; }

@container inbox-list (width < 720px) {
    .dense .inbox-row { --row-pad: 10px; }
    .dense .body, .selecting .body { grid-template-columns: minmax(0, 1fr) auto; padding-left: 23px; }
    .dense .ib-person { display: none; }
    .dense .byline, .selecting .byline, .dense .subject, .selecting .subject, .dense .preview, .selecting .preview { grid-column-start: 1; }
    .dense .time, .selecting .time { grid-column: 2; }
    .dense .subject { font-size: var(--label); }
    .dense .unread-mark { left: 9px; top: 18px; width: 7px; height: 7px; }
    .dense .inbox-row::after { left: 22px; }
    .inbox-row.selecting .body { padding-left: 54px; }
    .inbox-row.selecting::after { left: 54px; }
}
@container inbox-list (max-width: 379px) {
    .inbox-row { --portrait: 34px; --gutter: 9px; --edge: 13px; --row-pad: 13px; }
    .byline { gap: 6px; }
    .source > span { padding-inline: 5px; }
}
@container inbox-list (max-width: 345px) {
    .inbox-row:not(.selecting) .body { grid-template-columns: minmax(0, 1fr) auto; padding-left: 22px; }
    .ib-person { display: none; }
    .byline, .subject, .preview { grid-column-start: 1; }
    .time { grid-column: 2; }
    .unread-mark { left: 8px; top: calc(var(--row-pad) + 8px); width: 7px; height: 7px; }
    .inbox-row::after { left: 22px; }
}
@container inbox-list (min-width: 720px) {
    .inbox-row .body {
        grid-template-columns: var(--portrait) minmax(115px, 18%) minmax(0, 1fr) minmax(112px, 19%) auto;
        padding: 13px 62px 13px 20px;
        column-gap: 15px;
    }
    .inbox-row .ib-person { align-self: center; margin-top: 0; }
    .byline { display: contents; }
    .inbox-row .sender { grid-area: 1 / 2 / 3; }
    .inbox-row .subject, .inbox-row .preview { grid-column: 3; }
    .inbox-row .subject { grid-row: 1; margin: 0; }
    .inbox-row .preview { grid-row: 2; }
    .inbox-row .source { grid-area: 1 / 4 / 3; max-width: 100%; }
    .inbox-row .time { grid-area: 1 / 5 / 3; justify-content: flex-end; min-width: 70px; }
    .inbox-row .star { top: 50%; right: 15px; }
    .inbox-row .unread-mark { left: calc(20px + var(--portrait) - 9px); top: calc(50% - var(--portrait) / 2); }
    .inbox-row.selecting .body { padding-right: 22px; }
    .dense .inbox-row { --portrait: 30px; }
    .dense .inbox-row .body { padding-block: 9px; }
    .dense .inbox-row .subject { font-size: var(--label); }
    .dense .inbox-row .ib-person { font-size: 14px; }
}
</style>
