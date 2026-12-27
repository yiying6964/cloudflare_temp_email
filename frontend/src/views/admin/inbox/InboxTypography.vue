<script setup>
import { computed, nextTick, ref, useId } from 'vue';
import { onClickOutside, useEventListener } from '@vueuse/core';
import { ChevronRightRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import InboxZoom from './InboxZoom.vue';

const size = defineModel('size', { type: String, required: true });
const zoom = defineModel('zoom', { type: Number, required: true });
const emit = defineEmits(['preferences']);
const { t } = useScopedI18n('views.admin.Inbox');
const { isDark } = useGlobalState();
const group = useId();
const opened = ref(false);
const trigger = ref(null);
const panel = ref(null);
const position = ref({});
const defaultSizes = computed(() => size.value === 'regular' && zoom.value === 100);

// The phone reader places Aa between other actions. Neither edge of the
// button is a safe alignment point for a full-width popover on that screen.
function align() {
    if (!opened.value) return;
    const { bottom, right } = trigger.value.getBoundingClientRect();
    position.value = { '--top': bottom + 7 + 'px', '--right': window.innerWidth - right + 'px' };
}
useEventListener(window, 'resize', align);
onClickOutside(panel, () => { opened.value = false; }, { ignore: [trigger] });

async function toggle() {
    opened.value = !opened.value;
    if (!opened.value) return;
    align();
    await nextTick();
    panel.value?.querySelector('input:checked')?.focus({ preventScroll: true });
}
function blur(event) {
    const next = event.relatedTarget;
    if (next && next !== trigger.value && !panel.value?.contains(next)) opened.value = false;
}
function close() {
    opened.value = false;
    trigger.value?.focus({ preventScroll: true });
}
function reset() {
    size.value = 'regular';
    zoom.value = 100;
    close();
}
</script>

<template>
    <button ref="trigger" type="button" class="ib-icon typography" :class="{ 'is-active': opened }"
        :aria-label="t('textOptions')" :title="t('textOptions')" :aria-expanded="opened"
        aria-haspopup="dialog" :aria-controls="opened ? group : undefined" @click="toggle" @keydown.esc.stop="close">Aa</button>
    <Teleport v-if="opened" to="body">
        <div ref="panel" :id="group" class="aisz-inbox type-panel" :class="{ 'inbox-dark': isDark }"
            tabindex="-1" role="dialog" :style="position" :aria-label="t('textOptions')"
            @keydown.esc.stop.prevent="close" @focusout="blur">
            <fieldset>
                <legend>{{ t('interfaceSize') }}</legend>
                <div class="size-options">
                    <label v-for="option in ['small', 'regular', 'large']" :key="option">
                        <input v-model="size" :name="group" type="radio" :value="option" />
                        <span>{{ t(option) }}</span>
                    </label>
                </div>
            </fieldset>
            <div class="zoom">
                <span>{{ t('messageZoom') }}</span>
                <InboxZoom v-model="zoom" />
            </div>
            <footer>
                <button type="button" class="ib-button" :disabled="defaultSizes" @click="reset">{{ t('resetText') }}</button>
                <button type="button" class="ib-button" @click="close(); emit('preferences')">
                    {{ t('appearance') }} <n-icon :component="ChevronRightRound" />
                </button>
            </footer>
        </div>
    </Teleport>
</template>

<style scoped>
.typography.ib-icon { font-size: 18px; font-weight: 650; letter-spacing: -.06em; }
.type-panel {
    --panel-width: min(324px, 100vw - 24px);
    position: fixed;
    z-index: 100;
    top: var(--top);
    right: clamp(12px, var(--right), 100vw - var(--panel-width) - 12px);
    box-sizing: border-box;
    width: var(--panel-width);
    max-height: calc(100dvh - var(--top) - 12px);
    overflow: auto;
    overscroll-behavior: contain;
    padding: 18px 18px 8px;
    border-radius: 15px;
    border: 1px solid var(--line);
    box-shadow: var(--drop);
    font-size: 14px;
    font-weight: 550;
}
.type-panel:focus-visible { outline: 2px solid var(--accent); }
fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
legend { padding: 0; margin-bottom: 10px; }
.size-options { display: grid; grid-template-columns: repeat(3, 1fr); background: var(--subtle); border-radius: 10px; padding: 3px; }
label { position: relative; cursor: pointer; }
input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
label span { display: grid; place-items: center; height: 36px; color: var(--muted); border-radius: 8px; }
label:first-child span { font-size: 13px; }
label:last-child span { font-size: 16px; }
input:checked + span { color: var(--accent); background: var(--surface); box-shadow: 0 1px 4px #11352b24; font-weight: 650; }
input:focus-visible + span { outline: 2px solid var(--accent); }
.zoom, footer { display: flex; align-items: center; justify-content: space-between; }
.zoom { margin: 16px 0; gap: 8px; flex-wrap: wrap; }
footer { border-top: 1px solid var(--line); padding-top: 8px; flex-wrap: wrap; }
footer .ib-button { font-size: 13px; padding-inline: 6px; gap: 2px; white-space: normal; }
footer .ib-button:last-child { color: var(--accent); }
</style>
