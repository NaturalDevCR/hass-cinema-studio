<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import Sheet from "./Sheet.vue";
import { ApiError, ui, messageOf } from "@/api/client";
import type { HassCastOptions, HassCastPlayback } from "@/api/types";
import { useHassCastScreens } from "@/composables/useHassCastScreens";
import { useStudio } from "@/composables/useStudio";
import { useI18n } from "@/i18n";
const props = defineProps<{
  open: boolean;
  clipId: string;
  previewAvailable: boolean;
  renderAvailable: boolean;
}>();
const emit = defineEmits<{ close: [] }>();
const { state } = useStudio(),
  { t } = useI18n();
const targets = computed(
  () =>
    state.value?.settings.test_targets.filter(
      (target) =>
        target.entity_id.startsWith("media_player.") &&
        !state.value!.settings.protected_entities.includes(target.entity_id),
    ) ?? [],
);
const { screens, failed: screensFailed, load: loadScreens } = useHassCastScreens();
/** HassCast screens that are not on the test list can be used too, but are never preselected. */
const otherScreens = computed(() =>
  screens.value.filter(
    (screen) =>
      !state.value?.settings.protected_entities.includes(screen.entity_id) &&
      !targets.value.some((target) => target.entity_id === screen.entity_id),
  ),
);
const targetId = ref(""),
  source = ref<"preview" | "render">("render"),
  busy = ref(false),
  error = ref<string | null>(null),
  sent = ref(false),
  loop = ref(false),
  sound = ref(true),
  duration = ref<number | "">(""),
  playback = ref<HassCastPlayback["status"] | null>(null);
const listed = computed(() => targets.value.find((target) => target.id === targetId.value));
const screen = computed(() => {
  const entity = listed.value?.entity_id ?? targetId.value;
  return screens.value.find((item) => item.entity_id === entity);
});
const durationValid = computed(
  () =>
    duration.value === "" ||
    (Number.isInteger(duration.value) && duration.value >= 5 && duration.value <= 86400),
);
const statusText = computed(() =>
  playback.value ? t(`clipEditor.hasscast.${playback.value}`) : t("clipEditor.sent"),
);
const POLL_MS = 2000;
let timer: ReturnType<typeof setTimeout> | undefined;
let following = "";
function stopFollowing() {
  clearTimeout(timer);
  following = "";
  playback.value = null;
}
/** The App keeps checking by itself; this only shows its progress while the dialog is open. */
function follow(id: string) {
  following = id;
  timer = setTimeout(async () => {
    let status = playback.value;
    try {
      status = (await ui.hasscast.playback(id)).status;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) status = "unconfirmed";
    }
    if (following !== id) return;
    playback.value = status;
    if (status === "starting" || status === "preparing") follow(id);
  }, POLL_MS);
}
onBeforeUnmount(stopFollowing);
watch(
  () => props.open,
  (isOpen) => {
    stopFollowing();
    if (isOpen) void loadScreens();
    loop.value = false;
    sound.value = true;
    duration.value = "";
    targetId.value = targets.value[0]?.id ?? "";
    source.value = props.renderAvailable ? "render" : "preview";
    error.value = null;
    sent.value = false;
  },
  { immediate: true },
);
watch([targets, otherScreens], ([list, others]) => {
  if (
    !list.some((target) => target.id === targetId.value) &&
    !others.some((item) => item.entity_id === targetId.value)
  )
    targetId.value = list[0]?.id ?? "";
});
const available = computed(() =>
  source.value === "preview" ? props.previewAvailable : props.renderAvailable,
);
async function send() {
  if (
    busy.value ||
    !available.value ||
    !durationValid.value ||
    !(listed.value || screen.value)
  )
    return;
  stopFollowing();
  busy.value = true;
  error.value = null;
  sent.value = false;
  try {
    const options: HassCastOptions = { loop: loop.value, sound: sound.value };
    if (duration.value !== "") options.duration = duration.value;
    const result = await ui.clips.test(props.clipId, {
      ...(listed.value ? { target_id: listed.value.id } : { entity_id: targetId.value }),
      source: source.value,
      ...(screen.value ? { options } : {}),
    });
    sent.value = true;
    if (result.playback_id && props.open) {
      playback.value = "starting";
      follow(result.playback_id);
    }
  } catch (cause) {
    error.value = messageOf(cause);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <Sheet :open="open" :title="t('clipEditor.test')" @close="emit('close')">
    <p v-if="screensFailed" class="mb-4 text-sm text-muted">{{ t("hasscast.loadError") }}</p>
    <RouterLink v-if="!targets.length && !otherScreens.length" to="/system" class="text-accent">{{
      t("clipEditor.noTargets")
    }}</RouterLink>
    <div v-else class="space-y-4">
      <label class="block"
        >{{ t("clipEditor.target")
        }}<select
          data-test="test-target"
          v-model="targetId"
          class="field w-full"
        >
          <option v-if="!targets.length" value="" disabled>{{ t("clipEditor.chooseTarget") }}</option>
          <option v-for="target in targets" :key="target.id" :value="target.id">
            {{ target.label }}
          </option>
          <optgroup v-if="otherScreens.length" :label="t('clipEditor.hasscast')">
            <option v-for="item in otherScreens" :key="item.entity_id" :value="item.entity_id">
              {{ item.name }}
            </option>
          </optgroup>
        </select></label
      >
      <label class="block"
        >{{ t("clipEditor.testSource")
        }}<select v-model="source" class="field w-full">
          <option value="render" :disabled="!renderAvailable">
            {{ t("clipEditor.render") }}
          </option>
          <option value="preview" :disabled="!previewAvailable">
            {{ t("clipEditor.preview") }}
          </option>
        </select></label
      >
      <template v-if="screen">
        <label class="flex min-h-11 items-start gap-3">
          <input
            v-model="loop"
            type="checkbox"
            data-test="hasscast-loop"
            class="mt-1 size-5 accent-accent"
          />
          <span class="min-w-0">
            <span class="block">{{ t("clipEditor.hasscast.loop") }}</span>
            <span class="block text-sm text-muted">{{ t("clipEditor.hasscast.loop.hint") }}</span>
          </span>
        </label>
        <label class="flex min-h-11 items-center gap-3">
          <input
            v-model="sound"
            type="checkbox"
            data-test="hasscast-sound"
            class="size-5 accent-accent"
          />
          {{ t("clipEditor.hasscast.sound") }}
        </label>
        <label class="block"
          >{{ t("clipEditor.hasscast.duration")
          }}<input
            v-model.number="duration"
            type="number"
            min="5"
            max="86400"
            step="1"
            data-test="hasscast-duration"
            class="field w-full"
            :aria-invalid="!durationValid"
        /></label>
        <p v-if="!durationValid" role="alert" class="text-sm text-warn">
          {{ t("clipEditor.hasscast.durationInvalid") }}
        </p>
      </template>
      <p v-if="error" role="alert" class="text-danger">{{ error }}</p>
      <p v-if="sent" role="status">{{ statusText }}</p>
    </div>
    <template #footer
      ><button
        data-test="send-test"
        class="btn-primary"
        :disabled="busy || !targetId || !available || !durationValid"
        @click="send"
      >
        {{ t("clipEditor.send") }}
      </button></template
    >
  </Sheet>
</template>
