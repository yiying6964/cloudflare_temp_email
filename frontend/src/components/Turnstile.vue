<script setup>
import { ref, watch, onBeforeUnmount, nextTick } from "vue";
import { loadTurnstile } from '@/utils/turnstile'
import { useScopedI18n } from '@/i18n/app'
import { useGlobalState } from '../store'
import { getTurnstileLocale } from '../i18n/locale-registry'
import { DEFAULT_LOCALE, isSupportedLocale } from '../i18n/utils'
const { openSettings, isDark } = useGlobalState()

const cfToken = defineModel('value')

const { locale, t } = useScopedI18n('components.Turnstile')

const container = ref(null)
const turnstileLoading = ref(false)
const failed = ref(false)
let widget
let generation = 0

const refresh = () => rerenderTurnstile()
defineExpose({ refresh })

function dispose() {
    generation++
    if (widget != null) window.turnstile?.remove(widget)
    widget = undefined
}
onBeforeUnmount(dispose)

async function rerenderTurnstile() {
    dispose()
    const current = generation
    cfToken.value = ""
    failed.value = false
    const sitekey = openSettings.value.cfTurnstileSiteKey
    turnstileLoading.value = !!sitekey
    if (!sitekey) return
    try {
        await nextTick()
        if (current !== generation || !container.value) return
        const service = await loadTurnstile()
        if (current !== generation || !container.value) return
        const assign = token => { if (current === generation) cfToken.value = token }
        widget = service.render(container.value, {
            sitekey,
            language: getTurnstileLocale(isSupportedLocale(locale.value) ? locale.value : DEFAULT_LOCALE),
            theme: isDark.value ? 'dark' : 'light',
            callback: assign,
            'expired-callback': () => assign(''),
        })
    } catch {
        if (current === generation) failed.value = true
    } finally {
        if (current === generation) turnstileLoading.value = false
    }
}

watch([isDark, locale, () => openSettings.value.cfTurnstileSiteKey], rerenderTurnstile, { immediate: true })
</script>

<template>
    <div v-if="openSettings.cfTurnstileSiteKey" class="center">
        <n-spin description="loading..." :show="turnstileLoading">
            <n-form-item-row>
                <n-flex vertical>
                    <div ref="container"></div>
                    <n-text v-if="failed" type="error" role="alert">{{ t('failed') }}</n-text>
                    <n-button text @click="rerenderTurnstile">
                        {{ t('refresh') }}
                    </n-button>
                </n-flex>
            </n-form-item-row>
        </n-spin>

    </div>
</template>

<style scoped>
.center {
    display: flex;
}

.n-button {
    margin-left: 10px;
}
</style>
