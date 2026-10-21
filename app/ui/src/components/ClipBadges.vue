<script setup lang="ts">
import type { Clip } from "@/api/types";
import StatusPill from "@/components/StatusPill.vue";
import { useI18n } from "@/i18n";
defineProps<{ clip: Clip }>();
const { t } = useI18n();
</script>
<template>
  <StatusPill v-if="clip.status !== 'ready'" :status="clip.status" />
  <span v-if="clip.render_pending" data-test="pending" class="rounded bg-amber-600 px-2 py-0.5 text-xs text-white">{{ t("library.pending") }}</span>
  <span v-if="clip.needs_source" data-test="needs-source" class="rounded bg-red-700 px-2 py-0.5 text-xs text-white">{{ t("library.needsSource") }}</span>
</template>
