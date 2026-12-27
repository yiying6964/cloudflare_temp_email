<script setup>
import { useScopedI18n } from '@/i18n/app'

import { useIsMobile } from '../../utils/composables'
import { useGlobalState } from '../../store'
const props = defineProps({
    privateView: Boolean,
    compact: Boolean,
    showUseSimpleIndex: {
        type: Boolean,
        default: false
    }
})

const {
    mailboxSplitSize, mailListView, mailListPreviewLineClamp, useIframeShowMail, preferShowTextMail, configAutoRefreshInterval,
    globalTabplacement, useSideMargin, useUTCDate, useSimpleIndex, autoLoadRemoteImages
} = useGlobalState()
const isMobile = useIsMobile()
const switchRow = { labelPlacement: 'left', labelAlign: 'left', showFeedback: false, class: 'reader-option' }

const { t } = useScopedI18n('views.common.Appearance')
</script>

<template>
    <div class="center" :class="{ preferences: privateView }">
        <n-card :bordered="false" :embedded="!privateView" :content-style="privateView ? { padding: 0 } : undefined">
            <n-form-item-row v-if="!privateView && !isMobile" :label="t('mailboxSplitSize')">
                <n-slider v-model:value="mailboxSplitSize" :min="0" :max="0.75" :step="0.01" :marks="{
                    0: '0',
                    0.25: '0.25',
                    0.5: '0.5',
                    0.75: '0.75'
                }" />
            </n-form-item-row>
            <n-form-item-row v-if="privateView ? !compact : !isMobile" v-bind="privateView ? switchRow : {}" :label="t('mailListView')">
                <n-switch v-model:value="mailListView" :round="privateView" :aria-label="t('mailListView')" />
            </n-form-item-row>
            <n-form-item-row :label="t('mailListPreviewLineClamp')" class="range-setting">
                <template v-if="privateView" #label>
                    {{ t('mailListPreviewLineClamp') }}
                    <output>{{ mailListPreviewLineClamp || t('off') }}</output>
                </template>
                <n-slider v-model:value="mailListPreviewLineClamp" :aria-label="t('mailListPreviewLineClamp')" :min="0" :max="5" :step="1" :marks="{
                    0: t('off'),
                    1: '1',
                    2: '2',
                    3: '3',
                    4: '4',
                    5: '5'
                }" />
            </n-form-item-row>
            <n-form-item-row :label="t('autoRefreshInterval')" class="range-setting">
                <template v-if="privateView" #label>
                    {{ t('autoRefreshInterval') }}
                    <output>{{ configAutoRefreshInterval }}</output>
                </template>
                <n-slider v-model:value="configAutoRefreshInterval" :aria-label="t('autoRefreshInterval')" :min="30" :max="300" :step="1" :marks="{
                    60: '60', 120: '120', 180: '180', 240: '240'
                }" />
            </n-form-item-row>
            <n-form-item-row v-if="props.showUseSimpleIndex" :label="t('useSimpleIndex')">
                <n-switch v-model:value="useSimpleIndex" :round="false" />
            </n-form-item-row>
            <n-form-item-row v-bind="privateView ? switchRow : {}" :label="t('preferShowTextMail')">
                <n-switch v-model:value="preferShowTextMail" :round="privateView" :aria-label="t('preferShowTextMail')" />
            </n-form-item-row>
            <n-form-item-row v-bind="privateView ? switchRow : {}" :label="t('useIframeShowMail')">
                <n-switch v-model:value="useIframeShowMail" :round="privateView" :aria-label="t('useIframeShowMail')" />
            </n-form-item-row>
            <n-form-item-row v-bind="privateView ? switchRow : {}" :label="t('useUTCDate')">
                <n-switch v-model:value="useUTCDate" :round="privateView" :aria-label="t('useUTCDate')" />
            </n-form-item-row>
            <n-form-item-row v-if="!privateView" :label="t('autoLoadRemoteImages')">
                <n-switch v-model:value="autoLoadRemoteImages" :round="false" />
            </n-form-item-row>
            <n-form-item-row v-if="!privateView && !isMobile" :label="t('useSideMargin')">
                <n-switch v-model:value="useSideMargin" :round="false" />
            </n-form-item-row>
            <n-form-item-row v-if="!privateView" :label="t('globalTabplacement')">
                <n-radio-group v-model:value="globalTabplacement">
                    <n-radio-button value="top" :label="t('top')" />
                    <n-radio-button value="left" :label="t('left')" />
                    <n-radio-button value="right" :label="t('right')" />
                    <n-radio-button value="bottom" :label="t('bottom')" />
                </n-radio-group>
            </n-form-item-row>
        </n-card>
    </div>
</template>

<style scoped>
.center {
    display: flex;
    justify-content: center;
}


.n-card {
    max-width: 800px;
    text-align: left;
}
.preferences :deep(.n-form-item-label) { font-weight: 520; font-size: 14px; }
.preferences :deep(.reader-option .n-form-item) { display: flex; align-items: center; justify-content: space-between; min-height: 52px; }
.preferences :deep(.reader-option .n-form-item-blank) { flex: none; }
.preferences :deep(.n-switch) { margin-inline: 0; }
.preferences :deep(.n-row + .n-row) { border-top: 1px solid #899d972b; }
.preferences :deep(.range-setting) { padding-top: 13px; }
.preferences :deep(.range-setting .n-form-item-blank) { padding-inline: 14px; }
.preferences :deep(.range-setting .n-form-item-label__text) { width: 100%; }
.preferences output { float: right; font-variant-numeric: tabular-nums; font-weight: 650; }
</style>
