<script setup>
import { useGlobalState } from '@/store';
import mark from './inbox-mark.svg';
const { openSettings } = useGlobalState();
</script>

<template>
    <div class="inbox-brand">
        <img :src="mark" alt="" width="38" height="38" />
        <span>{{ openSettings.title || 'Aisz Mail' }}</span>
    </div>
</template>

<style scoped>
.inbox-brand { display: flex; align-items: center; min-width: 0; gap: 11px; color: var(--ink); }
.inbox-brand img { flex: none; filter: drop-shadow(0 2px 2px #08755f18); }
.inbox-brand span { font-size: 23px; font-weight: 740; line-height: 1.25; letter-spacing: -.045em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 720px) {
    .inbox-brand { gap: 8px; }
    .inbox-brand span { font-size: 20px; }
    .inbox-brand img { width: 31px; height: 31px; }
}
@media (max-width: 359px) {
    .inbox-brand { gap: 6px; }
    .inbox-brand span { font-size: 18px; }
    .inbox-brand img { width: 27px; height: 27px; }
}
</style>
