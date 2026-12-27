<script setup>
import {
  darkTheme,
} from 'naive-ui'
import { computed, defineAsyncComponent, onMounted, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { useGlobalState } from './store'
import SettingsGate from './components/SettingsGate.vue'
import { getNaiveLocaleConfig } from './i18n/naive-locale'
import { DEFAULT_LOCALE, isSupportedLocale } from './i18n/utils'
import { APP_CONFIG } from './config'
import '@fontsource-variable/dm-sans/wght.css'

const {
  isDark, loading, telegramApp, isTelegram, openSettings
} = useGlobalState()
const ClassicLayout = defineAsyncComponent(() => import('./views/ClassicLayout.vue'))
const route = useRoute()
const workspace = computed(() => route.name === 'admin' && openSettings.value.enablePrivateInbox && route.query.view !== 'classic')
const { locale } = useI18n({ useScope: 'global' });
const theme = computed(() => isDark.value ? darkTheme : null)
const mailTheme = computed(() => {
  if (!openSettings.value.enablePrivateInbox || isTelegram.value) return undefined
  const dark = isDark.value
  return {
    common: {
      primaryColor: dark ? '#83e2c4' : '#08725c',
      primaryColorHover: dark ? '#a4efd6' : '#075f4c',
      primaryColorPressed: dark ? '#69d1af' : '#054d3d',
      textColor1: dark ? '#f0f6f5' : '#162c29',
      textColor2: dark ? '#d6e2df' : '#344a46',
      textColor3: dark ? '#acbebb' : '#5d706d',
      borderColor: dark ? '#3b4d50' : '#dce6e2',
      ...(dark && { popoverColor: '#253437', modalColor: '#1b2628' }),
      borderRadius: '10px',
      fontFamily: locale.value === 'ja'
        ? '"DM Sans Variable", "Hiragino Sans", "Yu Gothic UI", "Noto Sans JP", system-ui, sans-serif'
        : '"DM Sans Variable", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif'
    },
    Tabs: { tabFontWeight: '500', tabFontWeightActive: '650' }
  }
})
const localeConfig = computed(() => getNaiveLocaleConfig(isSupportedLocale(locale.value) ? locale.value : DEFAULT_LOCALE))

watchEffect(() => {
  if (typeof document === 'undefined') return
  document.documentElement.lang = isSupportedLocale(locale.value) ? locale.value : DEFAULT_LOCALE
})

onMounted(async () => {
  const token = APP_CONFIG.CF_WEB_ANALY_TOKEN;

  const exist = document.querySelector('script[src="https://static.cloudflareinsights.com/beacon.min.js"]') !== null
  if (token && !exist) {
    const script = document.createElement('script');
    script.defer = true;
    script.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    script.dataset.cfBeacon = `{ token: ${token} }`;
    document.body.appendChild(script);
  }


  // check if telegram is enabled
  const enableTelegram = APP_CONFIG.IS_TELEGRAM;
  if (
    (typeof enableTelegram === 'boolean' && enableTelegram === true)
    ||
    (typeof enableTelegram === 'string' && enableTelegram === 'true')
  ) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://telegram.org/js/telegram-web-app.js';
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    });
    telegramApp.value = window.Telegram?.WebApp || {};
    isTelegram.value = !!window.Telegram?.WebApp?.initData;
  }
});
</script>

<template>
  <n-config-provider :locale="localeConfig.locale" :date-locale="localeConfig.dateLocale" :theme="theme" :theme-overrides="mailTheme">
    <n-global-style />
    <n-spin description="loading..." :show="loading">
      <n-notification-provider container-style="margin-top: 60px;">
        <n-message-provider container-style="margin-top: 20px;">
          <SettingsGate>
            <router-view v-if="workspace" />
            <ClassicLayout v-else />
          </SettingsGate>
        </n-message-provider>
      </n-notification-provider>
    </n-spin>
  </n-config-provider>
</template>


<style>
.n-switch {
  margin-left: 10px;
  margin-right: 10px;
}

@media (hover: none) and (pointer: coarse) and (max-width: 1024px) {
  :where(input, textarea, select, [contenteditable="true"]) {
    font-size: 16px !important;
  }

  :where(.n-input, .n-input-number, .n-base-selection, .n-input-group-label) {
    --n-font-size: 16px !important;
  }
}
</style>
