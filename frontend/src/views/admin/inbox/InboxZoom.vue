<script setup>
import { ref } from 'vue';
import { AddRound, RemoveRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import InboxAction from './InboxAction.vue';

const zoom = defineModel({ type: Number, required: true });
const { t } = useScopedI18n('views.admin.Inbox');
const controls = ref(null);
const min = 80;
const max = 160;
function adjust(step) {
    const next = zoom.value + step;
    // Keep Esc reachable when Vue disables the last pressed button.
    if (next === min || next === max) controls.value.focus({ preventScroll: true });
    zoom.value = next;
}
</script>

<template>
    <div ref="controls" class="zoom-options" role="group" tabindex="-1" :aria-label="t('messageZoom')">
        <InboxAction :icon="RemoveRound" :label="t('zoomOut')" :disabled="zoom <= min" @click="adjust(-10)" />
        <output aria-live="polite">{{ zoom }}%</output>
        <InboxAction :icon="AddRound" :label="t('zoomIn')" :disabled="zoom >= max" @click="adjust(10)" />
    </div>
</template>

<style scoped>
.zoom-options { display: flex; align-items: center; border: 1px solid var(--line); border-radius: 10px; }
output { text-align: center; font-size: 14px; font-weight: 550; font-variant-numeric: tabular-nums; width: 53px; }
</style>
