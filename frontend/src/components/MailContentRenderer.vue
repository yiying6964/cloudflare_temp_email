<script setup>
import { ref, computed, watch, nextTick, onBeforeUnmount } from "vue";
import { useThemeVars } from 'naive-ui';
import { useScopedI18n } from '@/i18n/app'
import { CloudDownloadRound, ReplyFilled, ForwardFilled, FullscreenRound, ImageRound, AttachFileRound,
  MarkEmailReadRound, MarkEmailUnreadRound, MoreHorizRound, DeleteOutlineRound, TextSnippetRound, InfoOutlined,
  TranslateRound } from '@vicons/material'
import ShadowHtmlComponent from "./ShadowHtmlComponent.vue";
import AiExtractInfo from "./AiExtractInfo.vue";
import MailAccount from "./MailAccount.vue";
import { useMailProcessing } from "./mail-ai-processing/useMailProcessing";
import { getDownloadEmlUrl } from '../utils/email-parser';
import { blockRemoteContent } from '../utils/remote-content-policy';
import { utcToLocalDate } from '../utils';
import { useGlobalState } from '../store';

const { preferShowTextMail, useIframeShowMail, useUTCDate, isDark, autoLoadRemoteImages, settings } = useGlobalState();

const { t } = useScopedI18n('components.MailContentRenderer')
const themeVars = useThemeVars();
const replyColor = computed(() => isDark.value ? themeVars.value.infoColor : themeVars.value.infoColorPressed);
const neutralActionColor = computed(() =>
  `color-mix(in srgb, ${themeVars.value.textColor2} 50%, ${themeVars.value.textColor3})`);
const deleteColor = computed(() => isDark.value
  ? `color-mix(in srgb, ${themeVars.value.errorColor} 65%, ${themeVars.value.textColor1})`
  : themeVars.value.errorColorPressed);

const props = defineProps({
  mail: {
    type: Object,
    required: true
  },
  showEMailTo: {
    type: Boolean,
    default: true
  },
  enableUserDeleteEmail: {
    type: Boolean,
    default: false
  },
  showReply: {
    type: Boolean,
    default: false
  },
  showSaveS3: {
    type: Boolean,
    default: false
  },
  enableMailReadStatus: {
    type: Boolean,
    default: false
  },
  enableMailProcessing: Boolean,
  privateView: Boolean,
  bodyZoom: Number,
  inlineFullscreen: Boolean,
  busy: Boolean,
  saveAccountLabel: { type: Function, default: null },
  // 回调函数 props
  onDelete: {
    type: Function,
    default: () => { }
  },
  onReply: {
    type: Function,
    default: () => { }
  },
  onForward: {
    type: Function,
    default: () => { }
  },
  onSaveToS3: {
    type: Function,
    default: () => { }
  },
  onUpdateMailReadStatus: {
    type: Function,
    default: () => { }
  }
});

const showTextMail = ref(preferShowTextMail.value);
watch(preferShowTextMail, value => { showTextMail.value = value; });
const showAttachments = ref(false);
const curAttachments = ref([]);
const attachmentLoading = ref(false);
const readStatusUpdating = ref(false);
const showFullscreen = ref(false);
const showMoreActions = ref(false);
const showMailDetails = ref(false);
const moreActionsButton = ref(null);
const downloadMailButton = ref(null);
const emlUrl = ref('');
const releaseDownload = () => {
  if (emlUrl.value) URL.revokeObjectURL(emlUrl.value);
  emlUrl.value = '';
};
onBeforeUnmount(releaseDownload);
const summarizeButton = ref(null);
const translation = defineModel('translation', { default: null });
const canProcessMail = computed(() => props.enableMailProcessing && props.mail?.address === settings.value.address);
const translated = computed(() => canProcessMail.value && translation.value?.mailId === props.mail?.id
  ? translation.value : null);
const { t: aiT, pending, summary, error: processingError, processMail } = useMailProcessing(
  () => canProcessMail.value ? props.mail : null, translation, showTextMail
);

const closeSummary = () => {
  summary.value = null;
  summarizeButton.value?.$el.focus();
};

watch(showMoreActions, async (show) => {
  if (!show) return;
  if (!emlUrl.value) emlUrl.value = getDownloadEmlUrl(props.mail.raw);
  await nextTick();
  if (showMoreActions.value) downloadMailButton.value?.$el.focus();
});

// Per-mail consent, deliberately independent of the global setting: it only
// ever turns true when the user clicks "load images" for this specific mail,
// and resets when a different mail is shown.
const showRemoteImages = ref(false);
watch(() => props.mail.entry_key || props.mail.id, () => {
  releaseDownload();
  showRemoteImages.value = false;
  showMoreActions.value = false;
  showMailDetails.value = false;
  showAttachments.value = false;
  curAttachments.value = [];
  showFullscreen.value = false;
});

const allowRemoteImages = computed(() => (!props.privateView && autoLoadRemoteImages.value) || showRemoteImages.value);
const plainOnly = computed(() => props.mail.hasHtml === false && !translated.value);
const renderText = computed(() => plainOnly.value || (showTextMail.value && (!props.privateView || props.mail.text)));
const textBody = computed(() => props.mail.text || (plainOnly.value ? props.mail.message : '')
  || (props.privateView ? t('emptyBody') : ''));
const readingStyle = computed(() => props.bodyZoom ? { '--body-zoom': props.bodyZoom / 100 } : undefined);

// Changes to the label, star or read state do not change the HTML being sanitized.
const htmlBody = computed(() => translated.value?.html ?? props.mail.message);
const processedMail = computed(() => {
  if (plainOnly.value) return { message: '', blocked: 0 };
  const { html, blocked } = blockRemoteContent(htmlBody.value, {
    allowRemoteImages: allowRemoteImages.value, privateView: props.privateView,
  });
  return { message: html, blocked };
});

const showTranslatedText = computed(() => translated.value?.text !== undefined);

const handleLoadRemoteImages = () => {
  showRemoteImages.value = true;
};

const handleDelete = () => {
  props.onDelete(props.mail);
};

const handleViewAttachments = () => {
  curAttachments.value = props.mail.attachments;
  showAttachments.value = true;
};

const handleReply = () => {
  props.onReply();
};

const handleForward = () => {
  props.onForward();
};

const closeMoreActions = () => {
  showMoreActions.value = false;
  moreActionsButton.value?.$el.focus();
};

const toggleTextMail = () => {
  showTextMail.value = !showTextMail.value;
  closeMoreActions();
};

const openFullscreen = () => {
  if (showMoreActions.value) closeMoreActions();
  showFullscreen.value = true;
};

const closeFullscreen = () => { showFullscreen.value = false; };

const openMailDetails = () => {
  showMailDetails.value = true;
  closeMoreActions();
};

const handleUpdateMailReadStatus = async () => {
  readStatusUpdating.value = true;
  closeMoreActions();
  try {
    await props.onUpdateMailReadStatus();
  } finally {
    readStatusUpdating.value = false;
  }
};


const handleSaveToS3 = async (filename, blob) => {
  attachmentLoading.value = true;
  try {
    await props.onSaveToS3(filename, blob);
  } finally {
    attachmentLoading.value = false;
  }
};

</script>

<template>
  <div class="mail-content-renderer">
    <slot v-if="!$slots.pageHeader" name="header">
    <div class="mail-details">
      <MailAccount v-if="mail.account_status" :mail="mail" :save-label="saveAccountLabel" />
      <div class="mail-address">
        <n-text depth="3" class="mail-address-label">{{ t('from') }}</n-text>
        <n-text depth="2">{{ mail.source }}</n-text>
      </div>
      <div v-if="showEMailTo" class="mail-address">
        <n-text depth="3" class="mail-address-label">{{ t('to') }}</n-text>
        <n-text depth="2">{{ mail.address }}</n-text>
      </div>
      <div class="mail-details-footer">
        <n-text depth="3">{{ utcToLocalDate(mail.created_at, useUTCDate) }}</n-text>
      </div>
    </div>
    </slot>
    <n-flex class="mail-actions" align="center" :size="4">
      <slot name="toolbar" />
      <template v-if="canProcessMail">
        <n-button ref="summarizeButton" size="small" quaternary :loading="pending === 'summarize'"
          :aria-disabled="!!pending" @click="processMail('summarize')">
          <template #icon>
            <n-icon aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M10 4c1.1 5.2 2.8 6.9 8 8-5.2 1.1-6.9 2.8-8 8-1.1-5.2-2.8-6.9-8-8 5.2-1.1 6.9-2.8 8-8Zm9.5-2c.5 2.3 1.2 3 3.5 3.5-2.3.5-3 1.2-3.5 3.5-.5-2.3-1.2-3-3.5-3.5 2.3-.5 3-1.2 3.5-3.5Z" />
              </svg>
            </n-icon>
          </template>
          {{ aiT('summarize') }}
        </n-button>
        <n-button size="small" quaternary :loading="pending === 'translate'" :aria-disabled="!!pending && !translated"
          @click="processMail('translate')">
          <template #icon><n-icon :component="TranslateRound" aria-hidden="true" /></template>
          {{ aiT(translated ? 'showOriginal' : 'translate') }}
        </n-button>
      </template>
      <n-button v-if="showReply" size="small" quaternary type="info" :color="replyColor" @click="handleReply">
        <template #icon><n-icon :component="ReplyFilled" /></template>
        {{ t('reply') }}
      </n-button>
      <n-button v-if="showReply" size="small" quaternary :color="neutralActionColor" @click="handleForward">
        <template #icon><n-icon :component="ForwardFilled" /></template>
        {{ t('forward') }}
      </n-button>
      <n-button v-if="mail.attachments?.length" size="small" quaternary :color="neutralActionColor"
        :title="t('attachments')" :aria-label="t('attachments')" @click="handleViewAttachments">
        <template #icon><n-icon :component="AttachFileRound" /></template>
        <n-space align="center" :size="4">
          <span>{{ t('attachments') }}</span>
          <n-badge :value="mail.attachments.length" :color="themeVars.tagColor" />
        </n-space>
      </n-button>
      <div class="mail-secondary-actions">
        <n-space align="center" :wrap="false" :size="4">
          <n-button v-if="inlineFullscreen" size="small" quaternary :color="neutralActionColor"
            :title="t('fullscreen')" :aria-label="t('fullscreen')" @click="openFullscreen">
            <template #icon><n-icon :component="FullscreenRound" /></template>
          </n-button>
          <n-popover v-model:show="showMoreActions" trigger="click" placement="bottom-end" :show-arrow="false">
            <template #trigger>
              <n-button ref="moreActionsButton" size="small" quaternary :color="neutralActionColor" :title="t('moreActions')" :aria-label="t('moreActions')"
                :aria-expanded="showMoreActions" @keydown.esc.stop.prevent="closeMoreActions">
                <template #icon><n-icon :component="MoreHorizRound" /></template>
                <template v-if="!privateView">{{ t('more') }}</template>
              </n-button>
            </template>
            <div class="mail-more-actions" @keydown.esc.stop.prevent="closeMoreActions">
              <n-button ref="downloadMailButton" tag="a" rel="noopener noreferrer" block quaternary size="small" :download="mail.id + '.eml'"
                :href="emlUrl" @click="closeMoreActions">
                <template #icon><n-icon :component="CloudDownloadRound" /></template>
                {{ t('downloadMail') }}
              </n-button>
              <n-button v-if="enableMailReadStatus && !privateView" block quaternary size="small" :loading="readStatusUpdating"
                @click="handleUpdateMailReadStatus">
                <template #icon>
                  <n-icon :component="mail.is_unread === 1 ? MarkEmailReadRound : MarkEmailUnreadRound" />
                </template>
                {{ mail.is_unread === 1 ? t('markAsRead') : t('markAsUnread') }}
              </n-button>
              <n-button v-if="!privateView || (mail.text && !plainOnly)" block quaternary size="small" @click="toggleTextMail">
                <template #icon><n-icon :component="TextSnippetRound" /></template>
                {{ showTextMail ? t('showHtmlMail') : t('showTextMail') }}
              </n-button>
              <n-button v-if="!inlineFullscreen" block quaternary size="small" @click="openFullscreen">
                <template #icon><n-icon :component="FullscreenRound" /></template>
                {{ t('fullscreen') }}
              </n-button>
              <n-button block quaternary size="small" @click="openMailDetails">
                <template #icon><n-icon :component="InfoOutlined" /></template>
                {{ t('mailDetails') }}
              </n-button>
            </div>
          </n-popover>
          <n-popconfirm v-if="enableUserDeleteEmail" @positive-click="handleDelete">
            <template #trigger>
              <n-button size="small" quaternary type="error" :disabled="busy" :color="deleteColor" :title="t('delete')" :aria-label="t('delete')">
                <template #icon><n-icon :component="DeleteOutlineRound" /></template>
                <template v-if="!privateView">{{ t('delete') }}</template>
              </n-button>
            </template>
            {{ privateView ? t('permanentDeleteTip') : t('deleteMailTip') }}
          </n-popconfirm>
        </n-space>
      </div>
    </n-flex>

    <div class="message-flow" :class="{ 'reader-page': $slots.pageHeader }">
      <slot name="pageHeader" />
      <!-- 外部资源阻断提示 -->
      <n-alert v-if="!renderText && processedMail.blocked" type="warning" :show-icon="false" :bordered="false"
        class="remote-images-banner">
        <n-space align="center" justify="space-between">
          <span>{{ t('remoteImagesBlocked', { count: processedMail.blocked }) }}</span>
          <n-button size="tiny" tertiary type="warning" @click="handleLoadRemoteImages">
            <template #icon>
              <n-icon :component="ImageRound" />
            </template>
            {{ t('loadRemoteImages') }}
          </n-button>
        </n-space>
      </n-alert>

      <!-- AI 提取信息 -->
      <AiExtractInfo :metadata="mail.metadata" />

      <!-- 邮件内容 -->
      <div class="mail-content" :class="{ 'dark-mode': isDark, 'private-content': !!readingStyle }"
        :style="readingStyle" :lang="translated?.language">
        <div v-if="canProcessMail" role="status" class="mail-processing-status">
          <n-alert v-if="processingError" type="error" :bordered="false">{{ processingError }}</n-alert>
          <n-alert v-if="summary" type="info" :bordered="false" :show-icon="false" closable
            :title="aiT('summary')" @close="closeSummary">
            <div class="mail-processing-summary" :lang="summary.language">{{ summary.text }}</div>
          </n-alert>
        </div>
        <pre v-if="showTranslatedText" class="mail-text mail-translation" :lang="translated.language">{{ translated.text }}</pre>
        <pre v-else-if="renderText" class="mail-text">{{ textBody }}</pre>
        <iframe v-else-if="useIframeShowMail" :title="t('mailBody')" :srcdoc="processedMail.message" class="mail-iframe" sandbox="allow-same-origin allow-popups" referrerpolicy="no-referrer">
        </iframe>
        <ShadowHtmlComponent v-else :key="mail.id" :htmlContent="processedMail.message" :isDark="isDark" class="mail-html" />
      </div>
    </div>
  </div>

  <n-modal v-model:show="showMailDetails" preset="card" :title="t('mailDetails')" :bordered="false"
    class="mail-details-modal" style="width: min(480px, calc(100vw - 32px));">
    <n-descriptions :column="1" label-placement="left" :content-style="{ overflowWrap: 'anywhere' }">
      <n-descriptions-item v-if="mail.subject" :label="t('subject')">{{ mail.subject }}</n-descriptions-item>
      <n-descriptions-item :label="t('from')">{{ mail.source }}</n-descriptions-item>
      <n-descriptions-item v-if="mail.originalSource && mail.originalSource !== mail.source"
        :label="t('envelope')">{{ mail.originalSource }}</n-descriptions-item>
      <n-descriptions-item v-if="showEMailTo" :label="t('to')">{{ mail.address }}</n-descriptions-item>
      <n-descriptions-item v-if="mail.account_status" :label="t('forwardingAccount')">{{ mail.forwarding_account || t('unknownAccount') }}</n-descriptions-item>
      <n-descriptions-item v-if="mail.account_status" :label="t('originMethod')">{{ t(mail.account_method || mail.account_status) }}</n-descriptions-item>
      <n-descriptions-item :label="t('receivedAt')">{{ utcToLocalDate(mail.created_at, useUTCDate) }}</n-descriptions-item>
      <n-descriptions-item v-if="enableMailReadStatus && (mail.is_unread === 0 || mail.is_unread === 1)"
        :label="t('status')">{{ mail.is_unread === 1 ? t('unread') : t('read') }}</n-descriptions-item>
      <n-descriptions-item v-if="mail.attachments?.length" :label="`${t('attachments')} (${mail.attachments.length})`">
        <n-space vertical :size="4">
          <span v-for="attachment in mail.attachments" :key="attachment.url">
            {{ attachment.filename || '—' }} · {{ attachment.size }}
          </span>
        </n-space>
      </n-descriptions-item>
      <n-descriptions-item v-if="mail.message_id" label="Message-ID">{{ mail.message_id }}</n-descriptions-item>
      <n-descriptions-item label="ID">{{ mail.id }}</n-descriptions-item>
    </n-descriptions>
  </n-modal>

  <n-drawer v-model:show="showFullscreen" width="100%" placement="bottom" :trap-focus="!!$slots.focusHeader" :block-scroll="false"
    style="height: 100vh; height: 100dvh;">
    <n-drawer-content :title="$slots.focusHeader ? undefined : (translated?.subject ?? mail.subject)"
      :closable="!$slots.focusHeader" :body-content-style="$slots.focusHeader ? { padding: 0 } : undefined">
      <div class="fullscreen-mail-content" :class="{ 'dark-mode': isDark, 'private-content': !!readingStyle }"
        :style="readingStyle" :lang="translated?.language">
        <slot name="focusHeader" :close="closeFullscreen" />
        <pre v-if="showTranslatedText" class="mail-text mail-translation" :lang="translated.language">{{ translated.text }}</pre>
        <pre v-else-if="renderText" class="mail-text">{{ textBody }}</pre>
        <iframe v-else-if="useIframeShowMail" :title="t('mailBody')" :srcdoc="processedMail.message" class="mail-iframe" sandbox="allow-same-origin allow-popups" referrerpolicy="no-referrer">
        </iframe>
        <ShadowHtmlComponent v-else :key="mail.id" :htmlContent="processedMail.message" :isDark="isDark" class="mail-html" />
      </div>
    </n-drawer-content>
  </n-drawer>

  <!-- 附件模态框 -->
  <n-modal v-model:show="showAttachments" preset="dialog" :title="t('attachments')">
    <template #header>
      <div>{{ t('attachments') }}</div>
    </template>
    <n-spin :show="attachmentLoading">
      <n-list hoverable clickable>
        <n-list-item v-for="row in curAttachments" v-bind:key="row.id">
          <n-thing class="center" :title="row.filename">
            <template #description>
              <n-space>
                <n-tag type="info">
                  {{ t('size') }}: {{ row.size }}
                </n-tag>
                <n-button v-if="showSaveS3" @click="handleSaveToS3(row.filename, row.blob)" ghost type="info"
                  size="small">
                  {{ t('saveToS3') }}
                </n-button>
              </n-space>
            </template>
          </n-thing>
          <template #suffix>
            <n-button tag="a" rel="noopener noreferrer" tertiary type="info" size="small" :download="row.filename || 'attachment'"
              :href="row.url" :aria-label="t('downloadAttachment', { name: row.filename })">
              <n-icon :component="CloudDownloadRound" />
            </n-button>
          </template>
        </n-list-item>
      </n-list>
    </n-spin>
  </n-modal>
</template>

<style scoped>
.mail-content-renderer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.message-flow:not(.reader-page) { display: contents; }
.private-content { font-size: 16px; line-height: 1.85; }
.private-content > .mail-text { font-size: calc(1em * var(--body-zoom)); overflow-wrap: anywhere; }
/* Scale the outer document, not the sender's markup or the surrounding controls. */
.private-content > .mail-html, .private-content > .mail-iframe { zoom: var(--body-zoom); }
.private-content > .mail-html { font: inherit; }

.mail-details {
  font-size: 13px;
  line-height: 22px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--n-border-color);
}

.mail-address {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  gap: 8px;
  overflow-wrap: anywhere;
}

.mail-address-label {
  font-size: 11px;
}

.mail-details-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 6px;
  font-size: 12px;
}

.mail-secondary-actions {
  margin-left: auto;
}

.mail-actions :deep(.n-badge-sup) {
  color: v-bind('themeVars.textColor2');
}

.mail-more-actions {
  width: 200px;
  max-width: calc(100vw - 48px);
}

.mail-more-actions :deep(.n-button) {
  justify-content: flex-start;
  height: auto;
  min-height: 32px;
  padding: 6px 8px;
}

.mail-more-actions :deep(.n-button__content) {
  white-space: normal;
  text-align: left;
}

/* Let the banner's inner space fill the alert so the button sits on the right. */
.remote-images-banner :deep(.n-space) {
  width: 100%;
}

.mail-content {
  margin-top: 10px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
}

.mail-processing-status :deep(.n-alert) {
  margin-bottom: 10px;
}

.mail-processing-summary {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.mail-text {
  white-space: pre-wrap;
  word-wrap: break-word;
  margin: 0;
  padding: 0;
  font-family: inherit;
  font-size: inherit;
  line-height: inherit;
}

.dark-mode .mail-text {
  color: #e0e0e0;
}

.mail-iframe {
  width: 100%;
  height: 100%;
  border: none;
  min-height: 400px;
}

.dark-mode .mail-iframe {
  background-color: #fff;
}

.mail-html {
  width: 100%;
  height: 100%;
}

.center {
  text-align: center;
}

.fullscreen-mail-content {
  height: calc(100vh - 120px);
  overflow: auto;
}

.fullscreen-mail-content .mail-iframe {
  min-height: calc(100vh - 120px);
}

.fullscreen-mail-content.private-content {
  box-sizing: border-box;
  width: min(100%, 872px);
  height: auto;
  min-height: 100dvh;
  overflow: visible;
  margin-inline: auto;
  padding: 0 clamp(17px, 5vw, 46px) max(40px, env(safe-area-inset-bottom));
}
.fullscreen-mail-content.private-content > .mail-html { height: auto; border-radius: 8px; }
.fullscreen-mail-content.private-content.dark-mode > .mail-html { box-sizing: border-box; padding: 18px; }
</style>
