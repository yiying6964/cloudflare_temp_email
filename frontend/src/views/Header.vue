<script setup>
import { ref, h, computed, watch } from 'vue'
import { useMediaQuery } from '@vueuse/core'
import { useScopedI18n } from '@/i18n/app'
import { useHead } from '@unhead/vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { useIsMobile } from '../utils/composables'
import {
    DarkModeFilled, LightModeFilled, MenuFilled,
    AdminPanelSettingsFilled, MonitorHeartFilled,
    KeyboardArrowDownOutlined, OpenInNewOutlined, ArrowBackRound, InboxOutlined
} from '@vicons/material'
import { Envelope, GithubAlt, Language, User } from '@vicons/fa'

import { useGlobalState } from '../store'
import { api } from '../api'
import { getRouterPathWithLang, hashPassword } from '../utils'
import { DEFAULT_LOCALE, isSupportedLocale, replaceLocaleInFullPath } from '../i18n/utils'
import { getLocaleLabel, SUPPORTED_LOCALES } from '../i18n/locale-registry'
import Turnstile from '../components/Turnstile.vue'
import { NButton, NIcon } from 'naive-ui'
import inboxMark from './admin/inbox/inbox-mark.svg'

const message = useMessage()

const {
    toggleDark, isDark, isTelegram, showAdminPage, showUserSystem,
    showAuth, auth, loading, openSettings, preferredLocale
} = useGlobalState()
const route = useRoute()
const router = useRouter()
const privateSite = computed(() => openSettings.value.enablePrivateInbox && !isTelegram.value)
const mobile = useIsMobile()
const tablet = useMediaQuery('(max-width: 940px)')
const isMobile = computed(() => mobile.value || (privateSite.value && tablet.value))

const showMobileMenu = ref(false)
watch(isMobile, value => { if (!value) showMobileMenu.value = false })
const menuValue = computed(() => {
    if (route.path.includes("user")) return "user";
    if (route.path.includes("admin")) return "admin";
    return "home";
});

const cfToken = ref('')
const turnstileRef = ref(null)
const sitePassword = ref('')

const authFunc = async () => {
    try {
        await api.fetch('/open_api/site_login', {
            method: 'POST',
            body: JSON.stringify({
                password: await hashPassword(sitePassword.value),
                cf_token: cfToken.value
            })
        });
        auth.value = sitePassword.value
        location.reload()
    } catch (error) {
        message.error(error.message || "error");
        turnstileRef.value?.refresh?.();
    }
}

const languageOptions = SUPPORTED_LOCALES.map((locale) => ({
    label: getLocaleLabel(locale),
    value: locale,
    key: locale,
}))

const currentLocaleLabel = computed(() => {
    return languageOptions.find(opt => opt.value === locale.value)?.label || locale.value;
});

const { t, locale } = useScopedI18n('views.Header')

const changeLocale = async (lang) => {
    if (!isSupportedLocale(lang)) {
        return;
    }

    const currentFullPath = route.fullPath;
    const targetFullPath = replaceLocaleInFullPath(currentFullPath, lang);

    if (lang === locale.value && targetFullPath === currentFullPath) {
        showMobileMenu.value = false;
        return;
    }

    if (lang === DEFAULT_LOCALE) {
        preferredLocale.value = DEFAULT_LOCALE;
    }

    let localeSwitched = false;
    try {
        await router.push({ path: targetFullPath, force: true });
        localeSwitched = router.currentRoute.value.fullPath === targetFullPath;
        if (!localeSwitched) {
            await router.replace({ path: targetFullPath, force: true });
            localeSwitched = router.currentRoute.value.fullPath === targetFullPath;
        }
    } catch (error) {
        console.error('Failed to switch locale', error);
    } finally {
        showMobileMenu.value = false;
    }

    if (localeSwitched) preferredLocale.value = lang;
}

const version = import.meta.env.PACKAGE_VERSION ? `v${import.meta.env.PACKAGE_VERSION}` : "";
const showGithubForCurrentUser = computed(() => {
    if (!openSettings.value.showGithub) return false;
    if (openSettings.value.showGithubForUser) return true;
    return showAdminPage.value;
});

const goToAdmin = async () => {
    loading.value = true;
    try {
        await router.push(getRouterPathWithLang('/admin', locale.value));
        showMobileMenu.value = false;
    } finally {
        loading.value = false;
    }
}

const menuOptions = computed(() => [
    {
        label: () => h(NButton,
            {
                text: true,
                size: "small",
                type: menuValue.value == "home" ? "primary" : "default",
                style: "width: 100%",
                onClick: async () => {
                    await router.push(getRouterPathWithLang('/', locale.value));
                    showMobileMenu.value = false;
                }
            },
            {
                default: () => t('mailbox'),
                icon: () => h(NIcon, { component: Envelope })
            }),
        key: "home"
    },
    {
        label: () => h(
            NButton,
            {
                text: true,
                size: "small",
                type: menuValue.value == "user" ? "primary" : "default",
                style: "width: 100%",
                onClick: async () => {
                    await router.push(getRouterPathWithLang("/user", locale.value));
                    showMobileMenu.value = false;
                }
            },
            {
                default: () => t('userCenter'),
                icon: () => h(NIcon, { component: User }),
            }
        ),
        key: "user",
        show: showUserSystem.value && !isTelegram.value
    },
    {
        label: () => h(
            NButton,
            {
                text: true,
                size: "small",
                type: menuValue.value == "admin" ? "primary" : "default",
                style: "width: 100%",
                onClick: goToAdmin
            },
            {
                default: () => openSettings.value.enablePrivateInbox ? t('unifiedInbox') : t('admin'),
                icon: () => h(NIcon, { component: privateSite.value ? InboxOutlined : AdminPanelSettingsFilled }),
            }
        ),
        show: showAdminPage.value,
        key: "admin"
    },
    {
        label: () => h(
            NButton,
            {
                text: true,
                size: "small",
                style: "width: 100%",
                onClick: () => { toggleDark(); showMobileMenu.value = false; }
            },
            {
                default: () => isDark.value ? t('light') : t('dark'),
                icon: () => h(
                    NIcon, { component: isDark.value ? LightModeFilled : DarkModeFilled }
                )
            }
        ),
        key: "theme"
    },
    {
        label: () => h(
            NButton,
            {
                text: true,
                size: "small",
                style: "width: 100%",
                tag: "a",
                target: "_blank",
                href: openSettings.value?.statusUrl,
            },
            {
                default: () => t('status'),
                icon: () => h(NIcon, { component: MonitorHeartFilled })
            }
        ),
        show: !!openSettings.value?.statusUrl,
        key: "status"
    }
]);

useHead({
    title: () => openSettings.value.title || t('title'),
    link: () => privateSite.value ? [{ rel: 'icon', type: 'image/svg+xml', href: inboxMark }] : [],
    meta: [
        { name: "description", content: openSettings.value.description || t('title') },
    ]
});

const logoClickCount = ref(0);
const logoClick = async () => {
    if (route.path.includes("admin")) {
        logoClickCount.value = 0;
        return;
    }
    if (logoClickCount.value >= 5) {
        logoClickCount.value = 0;
        message.info("Change to admin Page");
        loading.value = true;
        await router.push(getRouterPathWithLang('/admin', locale.value));
        loading.value = false;
    } else {
        logoClickCount.value++;
    }
    if (logoClickCount.value > 0) {
        message.info(`Click ${5 - logoClickCount.value + 1} times to enter the admin page`);
    }
}

</script>

<template>
    <div>
        <n-page-header :class="{ 'mail-header': privateSite }">
            <template #title>
                <h3>{{ openSettings.title || t('title') }}</h3>
            </template>
            <template #avatar>
                <div @click="logoClick">
                    <img v-if="privateSite" class="mail-mark" :src="inboxMark" width="38" height="38" alt="" />
                    <n-avatar v-else class="header-logo" src="/logo.png" />
                </div>
            </template>
            <template #extra>
                <div class="header-extra">
                    <n-button v-if="isMobile && privateSite && showAdminPage && route.name === 'admin'"
                        class="back-to-inbox" type="primary" secondary @click="goToAdmin" :aria-label="t('unifiedInbox')">
                        <template #icon><n-icon :component="ArrowBackRound" /></template>
                        <span>{{ t('unifiedInbox') }}</span>
                    </n-button>
                    <n-menu v-if="!isMobile" mode="horizontal" :options="menuOptions" responsive />
                    <n-button v-else :text="true" :aria-label="t('menu')" :aria-expanded="showMobileMenu"
                        @click="showMobileMenu = !showMobileMenu">
                        <template #icon>
                            <n-icon :component="MenuFilled" />
                        </template>
                        <span class="menu-label">{{ t('menu') }}</span>
                    </n-button>
                    <n-dropdown v-if="!isMobile" :options="languageOptions" @select="changeLocale" trigger="click" class="header-locale-dropdown">
                        <n-button text size="small" class="header-locale-button" style="padding: 0 10px;">
                            <template #icon>
                                <n-icon :component="Language" />
                            </template>
                            {{ currentLocaleLabel }}
                            <n-icon :component="KeyboardArrowDownOutlined" style="margin-left: 4px;" />
                        </n-button>
                    </n-dropdown>
                    <n-button
                        v-if="!isMobile && showGithubForCurrentUser"
                        text
                        size="small"
                        class="header-version-button"
                        tag="a"
                        target="_blank"
                        href="https://github.com/dreamhunter2333/cloudflare_temp_email"
                    >
                        <template #icon>
                            <n-icon :component="GithubAlt" />
                        </template>
                        {{ version || 'Github' }}
                    </n-button>
                </div>
            </template>
        </n-page-header>
        <n-drawer v-model:show="showMobileMenu" placement="top" style="height: 100vh;">
            <n-drawer-content :title="t('menu')" closable>
                <n-menu :options="menuOptions" />
                <div class="mobile-menu-actions">
                    <n-dropdown :options="languageOptions" @select="changeLocale" trigger="click" class="header-locale-dropdown">
                        <button type="button" class="mobile-menu-utility-button">
                            <n-icon :component="Language" />
                            <span class="mobile-menu-action-label">{{ currentLocaleLabel }}</span>
                            <n-icon :component="KeyboardArrowDownOutlined" class="mobile-menu-action-arrow" />
                        </button>
                    </n-dropdown>
                    <a
                        v-if="showGithubForCurrentUser"
                        class="mobile-menu-utility-button"
                        target="_blank"
                        rel="noopener noreferrer"
                        href="https://github.com/dreamhunter2333/cloudflare_temp_email"
                    >
                        <n-icon :component="GithubAlt" />
                        <span class="mobile-menu-action-label">{{ version || 'Github' }}</span>
                        <n-icon :component="OpenInNewOutlined" class="mobile-menu-action-arrow" />
                    </a>
                </div>
            </n-drawer-content>
        </n-drawer>
        <n-modal v-model:show="showAuth" :closable="false" :closeOnEsc="false" :maskClosable="false" preset="dialog"
            :title="t('accessHeader')">
            <p>{{ t('accessTip') }}</p>
            <n-input v-model:value="sitePassword" type="password" show-password-on="click" @keyup.enter="authFunc" />
            <Turnstile ref="turnstileRef" v-if="openSettings.enableGlobalTurnstileCheck" v-model:value="cfToken" />
            <template #action>
                <n-button :loading="loading" @click="authFunc" type="primary">
                    {{ t('ok') }}
                </n-button>
            </template>
        </n-modal>
    </div>
</template>

<style scoped>
.header-logo {
    margin-left: 10px;
}

.mail-header :deep(.n-page-header) { min-height: 68px; }
.mail-mark { display: block; }
.mail-header h3 { margin: 0; font-size: 23px; line-height: 1.25; font-weight: 740; letter-spacing: -.045em; }
.mail-header :deep(.n-menu-item .n-button) { font-size: 14px; font-weight: 530; }
.back-to-inbox { padding-inline: 10px; }
.back-to-inbox span { max-width: 29vw; overflow: hidden; text-overflow: ellipsis; }

:deep(.n-page-header) {
    align-items: center;
    flex-wrap: nowrap;
}

:deep(.n-page-header__main) {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
}

:deep(.n-page-header__title) {
    min-width: 0;
    overflow: hidden;
}

:deep(.n-page-header__title h3) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

:deep(.n-page-header__extra) {
    flex: 0 0 auto;
}

.n-layout-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.header-extra {
    display: flex;
    align-items: center;
    gap: 12px;
}

.header-locale-button {
    display: inline-flex;
    align-items: center;
}

.header-locale-button :deep(.n-button__content) {
    display: inline-flex;
    align-items: center;
}

.header-locale-button :deep(.n-icon) {
    display: inline-flex;
    align-items: center;
}

.header-version-button {
    display: inline-flex;
    align-items: center;
}

.header-version-button :deep(.n-button__content) {
    display: inline-flex;
    align-items: center;
}

.mobile-menu-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid rgba(128, 128, 128, 0.16);
}

.mobile-menu-utility-button {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 36px;
    width: 100%;
    min-width: 0;
    padding: 0 8px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font: inherit;
    text-decoration: none;
    opacity: 0.82;
    cursor: pointer;
}

.mobile-menu-action-label {
    margin: 0 6px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.mobile-menu-action-arrow {
    flex: 0 0 auto;
    margin-left: 2px;
}

.n-alert {
    margin-top: 10px;
    margin-bottom: 10px;
    text-align: center;
}

.n-card {
    margin-top: 10px;
}

.center {
    display: flex;
    text-align: left;
    place-items: center;
    justify-content: center;
    margin: 20px;
}

.n-form .n-button {
    margin-top: 10px;
}

@media (width < 768px) {
    :deep(.n-page-header) {
        padding-inline: 16px;
    }

    .header-logo {
        margin-left: 0;
    }
    .mail-header :deep(.n-page-header) { min-height: 60px; padding-block: 0; }
    .mail-header .mail-mark { width: 31px; height: 31px; }
    .mail-header h3 { font-size: 20px; }
    .mail-header .header-extra :deep(.n-button) { min-height: 38px; }
}

@media (max-width: 359px) {
    .mail-header .header-extra { gap: 8px; }
    .mail-header .menu-label { display: none; }
    .mail-header .header-extra > .n-button:last-child { width: 36px; }
    .mail-header .header-extra > .n-button:last-child :deep(.n-button__icon) { margin-right: 0; font-size: 20px; }
    .mail-header .mail-mark { width: 27px; height: 27px; }
    .mail-header h3 { font-size: 18px; }
    .mail-header .back-to-inbox { padding-inline: 6px; }
    .mail-header :deep(.n-page-header__avatar) { margin-right: 6px; }
}

@media (max-width: 640px) {
    :deep(.n-page-header) {
        padding-block: 10px;
    }

    :deep(.n-page-header__title) {
        min-width: 0;
    }

    :deep(.n-page-header__title h3) {
        max-width: calc(100vw - 104px);
        margin: 0;
        font-size: clamp(16px, 5vw, 20px);
        line-height: 1.2;
    }
}

</style>
