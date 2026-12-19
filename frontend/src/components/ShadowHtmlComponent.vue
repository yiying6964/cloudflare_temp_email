<template>
    <div class="mail-boundary">
        <iframe v-if="useFallback" class="mail-fallback" :srcdoc="htmlContent" sandbox="allow-popups"
            referrerpolicy="no-referrer" :title="t('mailBody')"></iframe>
        <div v-else ref="shadowHost" class="mail-document"></div>
    </div>
</template>

<script setup>
import { ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useScopedI18n } from '@/i18n/app';

const { t } = useScopedI18n('components.MailContentRenderer');

const props = defineProps({
    htmlContent: {
        type: String,
        required: true,
    },
    isDark: {
        type: Boolean,
        default: false,
    },
});

const shadowHost = ref(null);
let shadowRoot = null;
const useFallback = ref(false);

/**
 * Never insert email styles into the surrounding document, even on older browsers.
 */
const renderShadowDom = () => {
    if (!shadowHost.value && !useFallback.value) return;

    try {
        // Don't attempt to use Shadow DOM if already in fallback mode
        if (useFallback.value) return;

        // Initialize Shadow DOM if not already created
        if (!shadowRoot && shadowHost.value) {
            try {
                shadowRoot = shadowHost.value.attachShadow({ mode: 'open' });
            } catch (error) {
                console.warn('Shadow DOM not supported, using a sandboxed frame:', error);
                useFallback.value = true;
                return;
            }
        }

        // Update content if Shadow DOM exists
        if (shadowRoot) {
            shadowRoot.innerHTML = props.htmlContent;
        }
    } catch (error) {
        console.error('Failed to render Shadow DOM, using a sandboxed frame:', error);
        useFallback.value = true;
    }
};

// Initial render when component is mounted
onMounted(() => {
    // Check if Shadow DOM is supported in this browser
    if (typeof Element.prototype.attachShadow !== 'function') {
        console.warn('Shadow DOM is not supported in this browser, using a sandboxed frame');
        useFallback.value = true;
        return;
    }

    renderShadowDom();
});

// Clean up resources when component is unmounted
onBeforeUnmount(() => {
    if (shadowRoot) {
        shadowRoot.innerHTML = '';
    }
    shadowRoot = null;
});

// Update Shadow DOM when htmlContent or dark mode changes
watch(() => [props.htmlContent, props.isDark], () => {
    renderShadowDom();
}, { flush: 'post' });
</script>

<style scoped>
.mail-boundary {
    all: initial;
    display: block;
    width: 100%;
    contain: paint;
    overflow: auto;
    overflow-wrap: anywhere;
    box-sizing: border-box;
    font: 15px/1.65 'Segoe UI', 'Microsoft YaHei', sans-serif;
    color-scheme: normal;
    color: CanvasText;
    background-color: Canvas;
}
.mail-fallback { display: block; border: none; width: 100%; min-height: 60vh; }
</style>
