<script setup>
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import { LockOutlined, VisibilityOffOutlined, VisibilityOutlined, EastRound, MailOutlineRound } from '@vicons/material';
import { useScopedI18n } from '@/i18n/app';
import { useGlobalState } from '@/store';
import { api } from '@/api';
import { getRouterPathWithLang, hashPassword } from '@/utils';
import InboxBrand from './InboxBrand.vue';
import InboxUtilities from './InboxUtilities.vue';

const Turnstile = defineAsyncComponent(() => import('@/components/Turnstile.vue'));
const { t, locale } = useScopedI18n('views.admin.Inbox');
const { t: admin } = useScopedI18n('views.Admin');
const { t: header } = useScopedI18n('views.Header');
const { openSettings, showAuth, showAdminAuth, auth, adminAuth, userJwt, showUserSystem } = useGlobalState();
const password = ref('');
const input = ref(null);
const visible = ref(false);
const pending = ref(false);
const failed = ref(false);
const challenge = ref(null);
const token = ref('');
const site = computed(() => showAuth.value || openSettings.value.needAuth);
const label = computed(() => site.value ? header('accessHeader') : admin('accessHeader'));

watch(site, async () => {
    visible.value = failed.value = false;
    password.value = token.value = '';
    await nextTick();
    input.value?.focus();
}, { immediate: true });

async function submit() {
    if (pending.value || !password.value) return;
    pending.value = true;
    failed.value = false;
    const isSite = site.value;
    const value = password.value;
    try {
        const result = await api.fetch(isSite ? '/open_api/site_login' : '/open_api/admin_login', {
            method: 'POST', showLoading: false,
            body: JSON.stringify({ password: await hashPassword(value), cf_token: token.value }),
        });
        if (result?.success !== true) throw new Error('Authentication failed');
        if (isSite) {
            auth.value = value;
            if (showUserSystem.value && userJwt.value) await api.getUserSettings();
            openSettings.value.needAuth = showAuth.value = false;
        } else {
            adminAuth.value = value;
            showAdminAuth.value = false;
        }
        password.value = '';
    } catch {
        failed.value = true;
        visible.value = false;
        challenge.value?.refresh();
    } finally {
        pending.value = false;
        await nextTick();
        input.value?.focus();
    }
}
</script>

<template>
    <div class="access">
        <header><InboxBrand /><InboxUtilities /></header>
        <main>
            <section class="stationery" aria-hidden="true">
                <svg viewBox="0 0 480 410" fill="none">
                    <defs>
                        <linearGradient id="back" x2=".9" y2=".8"><stop stop-color="#0d715e"/><stop offset="1" stop-color="#075947"/></linearGradient>
                        <linearGradient id="front" x2=".2" y2="1"><stop stop-color="#5dc7a5"/><stop offset="1" stop-color="#1c9879"/></linearGradient>
                        <linearGradient id="fold" x2=".6" y2="1"><stop stop-color="#b5edd1"/><stop offset="1" stop-color="#69c9a7"/></linearGradient>
                        <linearGradient id="paper" x2=".15" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#d7ebe3"/></linearGradient>
                    </defs>
                    <path d="M14 268C-4 150 125 115 112 85S32 113 133 149 337 156 376 66" stroke="currentColor" stroke-width="2" stroke-dasharray="3 9" stroke-linecap="round"/>
                    <path d="m362 45 73-25-37 66-7-28z" fill="#209b7a"/><path d="m377 66 58-46-44 38-14 17z" fill="#0d6b56"/>
                    <g transform="rotate(-9 238 226)">
                        <rect x="97" y="198" width="295" height="176" rx="18" fill="#245e49" opacity=".08"/>
                        <path d="M83 175 214 78Q230 65 246 78L377 175V339Q377 356 360 356H100Q83 356 83 339Z" fill="url(#back)"/>
                        <path d="M119 117Q119 105 131 105H318L343 130V281H119Z" fill="url(#paper)"/>
                        <path d="M318 105v15q0 10 10 10h15" fill="#bdded0"/>
                        <rect x="145" y="137" width="47" height="9" rx="4.5" fill="#4ba68b"/>
                        <path d="M149 176H311M149 197H276M149 218H298" stroke="#c3ded3" stroke-width="7" stroke-linecap="round"/>
                        <path d="M83 175 239 276 97 355Q83 352 83 338Z" fill="url(#fold)"/>
                        <path d="M377 175 222 276 359 356Q377 356 377 338Z" fill="#35b28e"/>
                        <path d="m85 347 129-94q16-12 32 0l129 94q-5 9-17 9H101q-11 0-16-9Z" fill="url(#front)"/>
                        <path d="M175 282 214 253Q230 241 246 253L286 282" stroke="#c2f6df" stroke-opacity=".6" stroke-width="2"/>
                    </g>
                </svg>
            </section>
            <form @submit.prevent="submit">
                <h1>{{ t('title') }}</h1>
                <p>{{ t(site ? 'siteHint' : 'adminHint') }}</p>
                <label for="inbox-password">{{ label }}</label>
                <div class="password">
                    <n-icon :component="LockOutlined" />
                    <input id="inbox-password" ref="input" v-model="password" :type="visible ? 'text' : 'password'"
                        :disabled="pending" :aria-invalid="failed" autocomplete="current-password" required
                        :placeholder="label" @input="failed = false" />
                    <button type="button" class="ib-icon" :aria-label="t(visible ? 'hidePassword' : 'showPassword')"
                        :aria-pressed="visible" @click="visible = !visible">
                        <n-icon :component="visible ? VisibilityOffOutlined : VisibilityOutlined" />
                    </button>
                </div>
                <Turnstile v-if="openSettings.enableGlobalTurnstileCheck" :key="String(site)" ref="challenge" v-model:value="token" />
                <div class="error" role="alert">{{ failed ? t('loginFailed') : '' }}</div>
                <button class="ib-primary" type="submit" :disabled="pending || !password">
                    <n-spin v-if="pending" :size="17" />
                    {{ t(site ? 'continue' : 'enter') }}<n-icon :component="EastRound" />
                </button>
                <router-link :to="getRouterPathWithLang('/', locale)">
                    <n-icon :component="MailOutlineRound" /> {{ t('singleInbox') }}
                </router-link>
            </form>
        </main>
    </div>
</template>

<style scoped>
.access {
    min-height: 100dvh; display: flex; flex-direction: column;
    background: radial-gradient(closest-side at 28% 49%, var(--active), transparent 110%),
        linear-gradient(120deg, var(--rail), var(--surface) 72%);
}
header { padding: 30px clamp(24px, 5vw, 80px); display: flex; align-items: center; justify-content: space-between; }
main { flex: 1; width: min(90%, 990px); margin: auto; padding: 32px 0 12vh; display: grid; align-items: center;
    grid-template-columns: 1.15fr 1fr; gap: clamp(36px, 7vw, 105px); }
.stationery { color: var(--accent); }
.stationery svg { display: block; width: 100%; }
form { background: var(--surface); padding: clamp(24px, 3.4vw, 46px); border-radius: 22px; border: 1px solid var(--line);
    box-shadow: 0 20px 54px -22px #18493528; }
h1 { font-size: 27px; margin: 0; letter-spacing: -.6px; line-height: 1.4; }
p { margin: 10px 0 28px; color: var(--muted); line-height: 1.7; }
label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 8px; }
.password { display: flex; align-items: center; gap: 10px; border: 1px solid var(--field-line); padding: 5px 8px 5px 13px; border-radius: 10px; color: var(--muted); font-size: 18px; }
.password:focus-within { border-color: var(--accent); box-shadow: 0 0 0 3px var(--active); }
input { color: var(--ink); width: 100%; min-width: 0; font-size: 16px; background: transparent; border: none; outline: none !important; }
input::placeholder { font-size: 14px; }
.error { min-height: 27px; padding-top: 4px; color: var(--danger); font-size: 12px; }
form .ib-primary { width: 100%; min-height: 45px; font-weight: 600; }
a { display: flex; width: fit-content; margin: 24px auto 0; align-items: center; gap: 7px; color: var(--muted); text-decoration: none; font-size: 13px; }
a:hover { color: var(--accent); }
a .n-icon { font-size: 17px; }
@media (max-width: 780px) {
    header { padding: 22px 18px; }
    main { display: flex; flex-direction: column; gap: 8px; justify-content: center; width: min(92%, 420px); padding: 5px 0 8vh; }
    form { width: 100%; }
    .stationery { width: min(39vw, 155px); }
}
@media (max-height: 620px) { .stationery { display: none; } main { display: flex; padding: 12px 0 24px; justify-content: center; } }
</style>
