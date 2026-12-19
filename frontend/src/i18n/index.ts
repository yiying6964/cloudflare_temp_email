import { createI18n } from 'vue-i18n'

import {
    FALLBACK_LOCALE,
    getInitialLocale,
} from './utils'
import { loadMessages, sourceMessages } from './message-trees'
import type { SupportedLocale } from './locale-registry'

const i18n = createI18n({
    legacy: false, // you must set `false`, to use Composition API
    locale: getInitialLocale(),
    fallbackLocale: FALLBACK_LOCALE,
    messages: sourceMessages,
    missingWarn: false,
    fallbackWarn: false,
})

export async function ensureLocale(locale: SupportedLocale) {
    if (locale === 'zh' || locale === 'en' || i18n.global.availableLocales.some(key => key === locale)) return
    try {
        i18n.global.setLocaleMessage(locale, await loadMessages(locale))
    } catch {
        // Keep the bundled fallback usable if a locale chunk is temporarily unavailable.
        console.warn('Could not load language:', locale)
    }
}

export default i18n;
