<script setup>
defineProps({
    label: { type: String, required: true },
    icon: { type: [Object, Function], required: true },
});
</script>

<template>
    <button type="button" class="ib-icon" :title="label" :aria-label="label">
        <n-icon :component="icon" aria-hidden="true" />
    </button>
</template>
