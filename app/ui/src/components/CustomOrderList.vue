<script setup lang="ts">
import { computed, ref, watch } from "vue"; import type { Clip } from "@/api/types"; import { ui, messageOf } from "@/api/client"; import EnabledSwitch from "@/components/EnabledSwitch.vue"; import { useClipEnabled } from "@/composables/useClipEnabled"; import { useToast } from "@/composables/useToast"; import { useI18n } from "@/i18n"; import { mergeVisibleOrder } from "@/lib/order"; import { readPref, writePref } from "@/lib/prefs";
const props = defineProps<{ collectionId: string; clips: Clip[] }>(); const emit = defineEmits<{ "update:order": [ids: string[]] }>(); const ids = ref(props.clips.map(c => c.id)); const { t } = useI18n(); const toast = useToast(); const clipEnabled = useClipEnabled(); let saving = false;
watch(() => props.clips, clips => { ids.value = clips.map(c => c.id); }, { deep: true });
const SHOW_KEY = "cinema-studio.order.showDisabled";
const showDisabled = ref(readPref(SHOW_KEY, ["1", "0"] as const, "1") === "1");
function setShowDisabled(value: boolean) { showDisabled.value = value; writePref(SHOW_KEY, value ? "1" : "0"); }
const byId = computed(() => new Map(props.clips.map(c => [c.id, c])));
// Only enabled clips with a render play, so only they get a position; hidden ones keep their slot in `ids`.
const visible = computed(() => showDisabled.value ? ids.value : ids.value.filter(id => byId.value.get(id)?.enabled !== false));
const positions = computed(() => { const out = new Map<string, number>(); let n = 0; for (const id of ids.value) { const c = byId.value.get(id); if (c?.enabled && c.render !== null) out.set(id, ++n); } return out; });
// The new order is only shown once the integration accepted it; a failure leaves the list as it was.
async function persist(nextVisible: string[]) {
  if (saving) return;
  saving = true;
  const next = mergeVisibleOrder(ids.value, nextVisible);
  try { await ui.collections.order(props.collectionId, next); ids.value = next; emit('update:order', next); }
  catch (cause) { toast.push(messageOf(cause), "error"); }
  finally { saving = false; }
}
async function move(index: number, delta: number) { const target = index + delta; if (target < 0 || target >= visible.value.length) return; const next = [...visible.value]; [next[index], next[target]] = [next[target]!, next[index]!]; await persist(next); }
function drop(index: number, event: DragEvent) { const from = Number(event.dataTransfer?.getData('text/plain')); if (!Number.isInteger(from) || from === index) return; const next = [...visible.value]; const [moved] = next.splice(from, 1); next.splice(index, 0, moved!); void persist(next); }
function toggle(id: string) { const clip = byId.value.get(id); if (clip) void clipEnabled.toggle(clip); }
</script>
<template><div class="space-y-2"><label class="flex items-center gap-2 text-sm text-muted"><input data-test="show-disabled" type="checkbox" :checked="showDisabled" @change="setShowDisabled(($event.target as HTMLInputElement).checked)" />{{ t('order.showDisabled') }}</label><ol class="space-y-1"><li v-for="(id, index) in visible" :key="id" draggable="true" class="flex items-center gap-2 rounded-lg border border-line p-2" :class="{ 'opacity-60': byId.get(id)?.enabled === false }" @dragstart="e => e.dataTransfer?.setData('text/plain', String(index))" @dragover.prevent @drop="drop(index, $event)"><span :data-test="`position-${id}`" aria-label="Position" class="w-7 text-center text-muted">{{ positions.get(id) ?? '—' }}</span><span class="cursor-grab" aria-label="Drag handle">⠿</span><span class="min-w-0 flex-1 truncate">{{ byId.get(id)?.title ?? id }}</span><EnabledSwitch :enabled="byId.get(id)?.enabled !== false" :busy="clipEnabled.isPending(id)" :label="t('library.enabledFor', { title: byId.get(id)?.title ?? id })" @toggle="toggle(id)" /><button :data-test="`up-${id}`" class="btn" :aria-label="t('library.moveUp')" :disabled="index === 0" @click="move(index, -1)">↑</button><button :data-test="`down-${id}`" class="btn" :aria-label="t('library.moveDown')" :disabled="index === visible.length - 1" @click="move(index, 1)">↓</button></li></ol></div></template>
