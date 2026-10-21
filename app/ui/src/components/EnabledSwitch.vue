<script setup lang="ts">
defineProps<{ enabled: boolean; label: string; busy?: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>
<template><button type="button" role="switch" data-test="enabled-switch" :aria-checked="enabled" :aria-label="label" :disabled="busy" class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50" :class="enabled ? 'bg-accent' : 'bg-hover'" @click.stop="emit('toggle')"><span class="absolute top-0.5 size-5 rounded-full bg-white transition-all" :class="enabled ? 'left-[22px]' : 'left-0.5'" /></button></template>
