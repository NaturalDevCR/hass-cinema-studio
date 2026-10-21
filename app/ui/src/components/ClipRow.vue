<script setup lang="ts">
import { computed, ref } from "vue";
import { mdiCheckboxBlankCircleOutline, mdiCheckCircle, mdiClose, mdiPlay } from "@mdi/js";
import type { Clip, Collection } from "@/api/types";
import { mediaUrl } from "@/api/client";
import EnabledSwitch from "@/components/EnabledSwitch.vue";
import Icon from "@/components/Icon.vue";
import StatusPill from "@/components/StatusPill.vue";
import { formatDuration, formatLufs } from "@/lib/format";
import { useI18n } from "@/i18n";
import { usePlayer } from "@/composables/usePlayer";
const props = defineProps<{ clip: Clip; collection?: Collection; selected?: boolean; busy?: boolean }>();
const emit = defineEmits<{ open: [id: string]; select: [id: string]; "toggle-enabled": [id: string] }>();
const { t } = useI18n(); const player = usePlayer(); const previewHost = ref<HTMLElement | null>(null);
// The shared video moves into this row's panel; the panel stays mounted (hidden) so it can receive it.
const active = computed(() => player.currentId.value === props.clip.id);
const duration = computed(() => (props.clip.render ? formatDuration(props.clip.render.duration) : "—"));
const lufs = computed(() => formatLufs(props.clip.render?.integrated_lufs ?? null));
function play() { player.toggle(props.clip.id, mediaUrl(props.clip.id, "render", props.clip.render?.id), previewHost.value ?? undefined); }
</script>
<template>
  <article data-test="clip-row" class="rounded-lg border border-line bg-surface" :class="{ 'opacity-60': !clip.enabled, 'border-accent': selected }">
    <div class="flex cursor-pointer items-center gap-2 p-2" @click="emit('open', clip.id)">
      <button data-test="select" role="checkbox" :aria-checked="selected" :aria-label="t('library.select', { title: clip.title })" class="grid size-8 shrink-0 place-items-center" @click.stop="emit('select', clip.id)"><Icon :path="selected ? mdiCheckCircle : mdiCheckboxBlankCircleOutline" /></button>
      <button v-if="!active" data-test="play" class="grid size-8 shrink-0 place-items-center rounded-full bg-hover disabled:opacity-50" :aria-label="t('library.play', { title: clip.title })" :disabled="!clip.render" @click.stop="play"><Icon :path="mdiPlay" :size="20" /></button>
      <button v-else data-test="close-preview" class="grid size-8 shrink-0 place-items-center rounded-full bg-hover" :aria-label="t('library.stop', { title: clip.title })" @click.stop="player.stop()"><Icon :path="mdiClose" :size="20" /></button>
      <div class="min-w-0 flex-1">
        <button data-test="open" class="block max-w-full truncate text-left font-medium" @click.stop="emit('open', clip.id)">{{ clip.title }}</button>
        <span class="flex gap-2 text-xs text-muted tabular-nums sm:hidden"><span>{{ duration }}</span><span>{{ lufs }}</span></span>
      </div>
      <span v-if="collection" data-test="collection" class="hidden w-32 shrink-0 items-center gap-1.5 truncate text-sm text-muted sm:flex"><span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: collection.color }" />{{ collection.name }}</span>
      <span data-test="duration" class="hidden w-16 shrink-0 text-right text-sm tabular-nums sm:block">{{ duration }}</span>
      <span data-test="content" class="hidden w-16 shrink-0 text-right text-sm text-muted tabular-nums sm:block">{{ clip.render ? formatDuration(clip.render.content_duration) : "—" }}</span>
      <span data-test="lufs" class="hidden w-24 shrink-0 text-right text-sm tabular-nums sm:block">{{ lufs }}</span>
      <span class="flex shrink-0 flex-wrap justify-end gap-1">
        <StatusPill v-if="clip.status !== 'ready'" :status="clip.status" />
        <span v-if="clip.render_pending" data-test="pending" class="rounded bg-amber-600 px-2 py-0.5 text-xs">{{ t("library.pending") }}</span>
        <span v-if="clip.needs_source" data-test="needs-source" class="rounded bg-red-700 px-2 py-0.5 text-xs">{{ t("library.needsSource") }}</span>
      </span>
      <EnabledSwitch :enabled="clip.enabled" :busy="busy" :label="t('library.enabledFor', { title: clip.title })" @toggle="emit('toggle-enabled', clip.id)" />
    </div>
    <div v-show="active" ref="previewHost" data-test="preview" class="relative mx-2 mb-2 aspect-video overflow-hidden rounded bg-black" />
  </article>
</template>
