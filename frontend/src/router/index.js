import { createRouter, createWebHistory } from 'vue-router'
import i18n, { ensureLocale } from '../i18n'
import { useGlobalState } from '../store'
import {
    DEFAULT_LOCALE,
    SUPPORTED_LOCALES,
    getBrowserLocales,
    getPreferredLocale,
    replaceLocaleInFullPath,
    resolveSupportedLocale,
} from '../i18n/utils'

const { jwt, preferredLocale } = useGlobalState()
const localePrefix = `/:lang(${SUPPORTED_LOCALES.join('|')})?`

const router = createRouter({
    history: createWebHistory(),
    routes: [
        {
            path: localePrefix,
            component: () => import('../views/Index.vue')
        },
        {
            path: `${localePrefix}/user`,
            component: () => import('../views/User.vue')
        },
        {
            path: `${localePrefix}/redeem`,
            component: () => import('../views/Redeem.vue')
        },
        {
            path: `${localePrefix}/user/oauth2/callback`,
            component: () => import('../views/user/UserOauth2Callback.vue')
        },
        {
            name: 'admin',
            path: `${localePrefix}/admin`,
            component: () => import('../views/admin/AdminEntry.vue')
        },
        {
            path: `${localePrefix}/telegram_mail`,
            component: () => import('../views/telegram/Mail.vue')
        },
        {
            name: 'not-found',
            path: '/:pathMatch(.*)*',
            redirect: '/'
        }
    ]
});

router.beforeEach(async (to, from, next) => {
    const routeLocale = resolveSupportedLocale(to.path.split('/')[1])
    const resolvedLocale = routeLocale || DEFAULT_LOCALE

    if (routeLocale) {
        preferredLocale.value = routeLocale
    } else if (!preferredLocale.value) {
        preferredLocale.value = getPreferredLocale('', getBrowserLocales())
    }

    if (Object.prototype.hasOwnProperty.call(to.query, 'jwt')) {
        const jwtQuery = Array.isArray(to.query.jwt) ? to.query.jwt[0] : to.query.jwt
        if (typeof jwtQuery === 'string') {
            jwt.value = jwtQuery
        }
        const query = { ...to.query }
        delete query.jwt
        next({
            path: to.path,
            query,
            hash: to.hash,
            replace: true,
        })
        return
    }

    if (routeLocale) {
        const canonicalRoutePath = replaceLocaleInFullPath(to.fullPath, routeLocale)
        if (canonicalRoutePath !== to.fullPath) {
            return next(canonicalRoutePath)
        }
    }

    if (routeLocale === DEFAULT_LOCALE) {
        return next(replaceLocaleInFullPath(to.fullPath, DEFAULT_LOCALE))
    }

    await ensureLocale(resolvedLocale)
    next()
});

router.afterEach((to, from, failure) => {
    if (!failure) i18n.global.locale.value = resolveSupportedLocale(to.params.lang) || DEFAULT_LOCALE
})

export default router
