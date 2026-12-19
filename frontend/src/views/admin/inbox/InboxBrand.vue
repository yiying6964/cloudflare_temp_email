<script setup>
import { useGlobalState } from '@/store';
const { openSettings } = useGlobalState();
</script>

<template>
    <div class="inbox-brand">
        <svg viewBox="0 0 36 36" width="36" height="36" fill="none" aria-hidden="true">
            <rect width="36" height="36" rx="11" fill="currentColor"/>
            <path d="M5.7 12.1 17.9 21l12.4-8.9v12.1c0 1.1-.9 2-2 2H7.7a2 2 0 0 1-2-2Z" fill="#fff"/>
            <path d="M7.4 9.6h21.2L18 17.4Z" fill="#b7f2d8"/>
            <path d="M6 25.1 15.7 19l2.2 1.8 2.3-1.8 9.7 6.1a2 2 0 0 1-1.7 1.1H7.7a2 2 0 0 1-1.7-1.1Z" fill="#def8eb"/>
        </svg>
        <span>{{ openSettings.title || 'Aisz Mail' }}</span>
    </div>
</template>

<style scoped>
.inbox-brand { display: flex; align-items: center; min-width: 0; gap: 11px; color: var(--ink); }
.inbox-brand svg { color: var(--brand); flex: none; }
.inbox-brand span { font: 700 23px/1.2 'Segoe UI Variable Display', 'Segoe UI', sans-serif; letter-spacing: -.9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
