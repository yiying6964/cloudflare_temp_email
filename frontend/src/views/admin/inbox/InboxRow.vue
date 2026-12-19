<script setup>
import { computed } from 'vue';
import { AttachFileRound, StarRound, StarBorderRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { accountName, avatarTone, formatDate, senderParts, sourceTone } from './inbox-utils';
import InboxAction from './InboxAction.vue';

const props = defineProps({
    row: { type: Object, required: true },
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
            <span class="sender ib-truncate" dir="auto" :title="row.sender">{{ sender.name }}</span>
            <span class="time" :title="date">
                <n-icon v-if="row.attachment_count" :component="AttachFileRound" :aria-label="t('attachments')" />
                {{ when }}
            </span>
            <span class="subject ib-truncate" dir="auto" :title="row.subject">{{ row.subject || t('noSubject') }}</span>
            <span v-if="lines" class="preview" :style="{ '--lines': lines }">{{ row.preview || (row.attachment_count ? t('attachments') : t('noPreview')) }}</span>
            <span class="source" :class="'tone-' + sourceTone(row.forwarding_account)" :title="account">
                <span class="ib-dot" />
                <span class="ib-truncate">{{ account }}</span>
            </span>
        </button>
        <InboxAction v-if="!selecting" class="star" :class="{ 'is-starred': row.starred }"
            :icon="row.starred ? StarRound : StarBorderRound" :label="t(row.starred ? 'unstar' : 'star')"
            :aria-pressed="!!row.starred" :disabled="busy" @click="emit('star')" />
    </li>
</template>

<style scoped>
.inbox-row { position: relative; isolation: isolate; border-bottom: 1px solid var(--line); min-width: 0; }
.inbox-row:hover { background: var(--subtle); }
.inbox-row.chosen { background: var(--active-row); }
.chosen::before { content: ''; position: absolute; inset: 0 auto 0 0; width: 3px; background: var(--dot); }
.body { position: relative; width: 100%; display: grid; align-items: center;
    grid-template-columns: 36px minmax(0, 1fr) auto; gap: 3px 12px; padding: 16px 18px 14px; color: var(--text); }
.body:focus-visible { border-radius: 0; }
.ib-person { grid-column: 1; grid-row: 1 / 5; align-self: start; margin-top: 2px; }
.unread-mark { position: absolute; top: 17px; left: 46px; width: 10px; height: 10px; color: var(--dot); box-shadow: 0 0 0 2px var(--surface); }
.chosen .unread-mark { box-shadow: 0 0 0 2px var(--active-row); }
.sender { grid-column: 2; grid-row: 1; line-height: 21px; font-size: 14px; color: var(--ink); font-weight: 500; }
.time { grid-area: 1 / 3; display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
.time .n-icon { font-size: 15px; transform: rotate(28deg); }
.subject, .preview, .source { grid-column: 2 / -1; }
.subject { grid-row: 2; font-size: 14px; font-weight: 450; color: var(--text); }
.preview { grid-row: 3; color: var(--muted); font-size: 13px; overflow: hidden; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--lines); }
.source { grid-row: 4; margin-top: 5px; margin-inline-end: 26px; display: flex; align-items: center; gap: 6px;
    font-size: 12px; color: var(--muted); min-width: 0; }
.source .ib-dot { width: 7px; height: 7px; background-color: var(--spot); }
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
}
</style>
