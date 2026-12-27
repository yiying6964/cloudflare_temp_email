<script setup>
import { computed } from 'vue';

const props = defineProps({
    address: { type: String, required: true },
    inline: Boolean,
});
const at = computed(() => props.address.lastIndexOf('@'));
</script>

<template>
    <span dir="ltr" class="mailbox-address" :class="{ inline }" :title="address">
        <template v-if="at > 0">
            <span>{{ address.slice(0, at) }}</span><wbr><span class="domain">{{ address.slice(at) }}</span>
        </template>
        <template v-else>{{ address }}</template>
    </span>
</template>

<style scoped>
.mailbox-address { min-width: 0; overflow-wrap: anywhere; }
/* Preserve the provider in a one-line label, and break before @ in the rail. */
.inline { display: inline-flex; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.inline span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.inline .domain { flex-shrink: 0; max-width: 68%; }
</style>
