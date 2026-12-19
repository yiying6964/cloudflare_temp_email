<script setup>
import { defineAsyncComponent } from 'vue';
import { useRoute } from 'vue-router';
import { useGlobalState } from '../../store';

const { openSettings } = useGlobalState();
const route = useRoute();
const ClassicAdmin = defineAsyncComponent(() => import('../Admin.vue'));
const PrivateInbox = defineAsyncComponent(() => import('./inbox/PrivateInbox.vue'));
</script>

<template>
    <template v-if="openSettings.fetched">
        <PrivateInbox v-if="openSettings.enablePrivateInbox && route.query.view !== 'classic'" />
        <ClassicAdmin v-else />
    </template>
</template>
