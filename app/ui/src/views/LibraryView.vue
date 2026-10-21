<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { mdiFilmstripBox, mdiViewGridOutline, mdiViewListOutline } from "@mdi/js";
import { ui, messageOf } from "@/api/client";
import BulkBar from "@/components/BulkBar.vue";
import ClipCard from "@/components/ClipCard.vue";
import ClipRow from "@/components/ClipRow.vue";
import CollectionChips from "@/components/CollectionChips.vue";
import CustomOrderList from "@/components/CustomOrderList.vue";
import EmptyState from "@/components/EmptyState.vue";
import Icon from "@/components/Icon.vue";
import LoudnessStrip from "@/components/LoudnessStrip.vue";
import ProfilePicker from "@/components/ProfilePicker.vue";
import Sheet from "@/components/Sheet.vue";
import { useClipEnabled } from "@/composables/useClipEnabled";
import { useConfirm } from "@/composables/useConfirm";
import { usePlayer } from "@/composables/usePlayer";
import { useStudio } from "@/composables/useStudio";
import { useToast } from "@/composables/useToast";
import { filterClips } from "@/lib/filters";
import type { StatusFilter } from "@/lib/filters";
import { customOrderClips } from "@/lib/order";
import { readPref, writePref } from "@/lib/prefs";
import { useI18n } from "@/i18n";
const { t } = useI18n(); const route = useRoute(); const router = useRouter();
const { clips, collections, seasons, normProfiles, loaded, refreshClips, seasonById, collectionById } = useStudio();
const { confirm } = useConfirm(); const toast = useToast(); const player = usePlayer();
const selectedCollection = ref<string | null>(null); const query = ref(""); const seasonId = ref<string | null>(null); const status = ref<StatusFilter | null>(null);
const selected = ref<string[]>([]); const busy = ref(false); const sheet = ref<"move" | "normalize" | "level" | null>(null); const profileId = ref<string | null>(null); const destination = ref(""); const actionError = ref("");
let debounce: ReturnType<typeof setTimeout> | undefined; let searchPending = false;
watch(() => route.query, q => { selectedCollection.value = typeof q.collection === "string" ? q.collection : null; if (!searchPending) query.value = typeof q.q === "string" ? q.q : ""; seasonId.value = typeof q.season === "string" ? q.season : null; status.value = ["processing", "ready", "rendering", "failed", "disabled"].includes(String(q.status)) ? q.status as StatusFilter : null; }, { immediate: true });
const seasonCollectionId = computed(() => seasonId.value ? seasonById(seasonId.value)?.collection_id ?? null : null);
const filtered = computed(() => filterClips(clips.value, { collectionId: selectedCollection.value, seasonId: seasonId.value, seasonCollectionId: seasonCollectionId.value, query: query.value, status: status.value }));
const counts = computed(() => Object.fromEntries(collections.value.map(c => [c.id, clips.value.filter(x => x.collection_id === c.id).length])));
const selectedCollectionModel = computed(() => collections.value.find(c => c.id === selectedCollection.value));
const collectionClips = computed(() => selectedCollection.value ? clips.value.filter(c => c.collection_id === selectedCollection.value) : []);
const customClips = computed(() => selectedCollectionModel.value ? customOrderClips(clips.value, selectedCollectionModel.value) : []);
// Keep the shared collection in step with the saved order, so a later clip refresh rebuilds the list from it.
function savedOrder(id: string, order: string[]) { collections.value = collections.value.map(c => c.id === id ? { ...c, order } : c); }
const seasonOptions = computed(() => [{ id: "", name: t("common.all") }, ...seasons.value]);
const statuses: (StatusFilter | "")[] = ["", "ready", "processing", "rendering", "failed", "disabled"];
const VIEW_KEY = "cinema-studio.library.view";
const view = ref(readPref(VIEW_KEY, ["grid", "list"] as const, "grid"));
// Switching layouts unmounts the element hosting the shared preview video.
function setView(next: "grid" | "list") { if (view.value === next) return; player.stop(); view.value = next; writePref(VIEW_KEY, next); }
const clipEnabled = useClipEnabled();
function toggleEnabled(id: string) { const clip = clips.value.find(c => c.id === id); if (clip) void clipEnabled.toggle(clip); }
// Typed text is the source of truth while the debounce is pending: other filters merge it into
// their URL update, and the route watcher never copies a stale `q` back over the input.
function updateQuery(patch: Record<string, string | null>) {
  const q = { ...route.query };
  if (searchPending) { clearTimeout(debounce); searchPending = false; patch = { q: query.value || null, ...patch }; }
  for (const [key, value] of Object.entries(patch)) { if (value) q[key] = value; else delete q[key]; }
  void router.replace({ query: q });
}
function updateSearch(value: string) { query.value = value; searchPending = true; clearTimeout(debounce); debounce = setTimeout(() => updateQuery({ q: query.value || null }), 150); }
function chooseCollection(value: string | null) { selectedCollection.value = value; updateQuery({ collection: value }); }
function toggleSelect(id: string) { selected.value = selected.value.includes(id) ? selected.value.filter(x => x !== id) : [...selected.value, id]; }
function open(id: string) { void router.push({ name: "clip", params: { id }, query: route.query }); }
function play(_id: string) { /* ClipCard owns the shared video element and inline host. */ }
async function applyProfile(ids: string[], profile: string | null) { if (profile) await ui.normProfiles.apply(profile, { clip_ids: ids }); else await ui.clips.bulk({ ids, set: { profile_id: null } }); }
async function runAction(action: string) {
  actionError.value = "";
  if (action === "move") { destination.value = collections.value[0]?.id ?? ""; sheet.value = "move"; return; }
  if (action === "normalize") { profileId.value = null; sheet.value = "normalize"; return; }
  if (action === "delete" && !(await confirm({ title: t("library.deleteTitle"), message: t("library.deleteMessage", { n: selected.value.length }), danger: true }))) return;
  if (action === "disable" && !(await clipEnabled.confirmDisable(selected.value))) return;
  busy.value = true;
  try {
    if (action === "delete") { for (const id of selected.value) await ui.clips.remove(id); }
    else if (action === "rerender") { for (const id of selected.value) await ui.clips.rerender(id); }
    else await ui.clips.bulk({ ids: selected.value, set: { enabled: action === "enable" ? true : action === "disable" ? false : undefined } });
    selected.value = []; await refreshClips(); toast.push(t("library.updated"), "success");
  } catch (cause) { actionError.value = messageOf(cause); } finally { busy.value = false; }
}
async function commitSheet() {
  busy.value = true; actionError.value = "";
  try {
    if (sheet.value === "move") await ui.clips.bulk({ ids: selected.value, set: { collection_id: destination.value } });
    else if (sheet.value === "normalize") await applyProfile(selected.value, profileId.value);
    else if (sheet.value === "level" && selectedCollection.value && profileId.value) await ui.normProfiles.apply(profileId.value, { collection_id: selectedCollection.value });
    sheet.value = null; selected.value = []; await refreshClips();
  } catch (cause) { actionError.value = messageOf(cause); } finally { busy.value = false; }
}
function levelCollection() { profileId.value = normProfiles.value[0]?.id ?? null; sheet.value = "level"; }
watch(filtered, value => {
  selected.value = selected.value.filter(id => value.some(c => c.id === id));
  // The preview's host element leaves with its clip, so don't keep playing unseen.
  const playing = player.currentId.value;
  if (playing && !value.some(c => c.id === playing)) player.stop();
});
onBeforeUnmount(() => { clearTimeout(debounce); player.stop(); });
</script>
<template>
  <section data-test="library" class="min-w-0 space-y-4" aria-labelledby="library-heading">
    <h2 id="library-heading" class="sr-only">{{ t("library.heading") }}</h2>
    <template v-if="loaded">
      <template v-if="clips.length">
        <CollectionChips :collections="collections" :model-value="selectedCollection" :counts="counts" :total="clips.length" @update:model-value="chooseCollection" />
        <div class="flex flex-col gap-2 sm:flex-row"><input class="field min-w-0 flex-1" type="search" :value="query" :placeholder="t('library.search')" @input="updateSearch(($event.target as HTMLInputElement).value)" /><select class="field sm:w-48 sm:flex-none" :value="seasonId ?? ''" :aria-label="t('library.season')" @change="seasonId = ($event.target as HTMLSelectElement).value || null; selectedCollection = null; updateQuery({ season: seasonId, collection: null })"><option v-for="season in seasonOptions" :key="season.id" :value="season.id">{{ season.name }}</option></select><select class="field sm:w-48 sm:flex-none" :value="status ?? ''" :aria-label="t('library.status')" @change="status = (($event.target as HTMLSelectElement).value || null) as StatusFilter | null; updateQuery({ status })"><option v-for="value in statuses" :key="value" :value="value">{{ value === 'disabled' ? t('library.disabled') : value ? t(`status.${value}`) : t('library.anyStatus') }}</option></select><div class="flex shrink-0 gap-1" role="group" :aria-label="t('library.view.label')"><button data-test="view-grid" class="btn" :aria-pressed="view === 'grid'" :aria-label="t('library.view.grid')" @click="setView('grid')"><Icon :path="mdiViewGridOutline" /></button><button data-test="view-list" class="btn" :aria-pressed="view === 'list'" :aria-label="t('library.view.list')" @click="setView('list')"><Icon :path="mdiViewListOutline" /></button></div></div>
        <LoudnessStrip v-if="selectedCollectionModel" :clips="collectionClips" :collection-name="selectedCollectionModel.name" @level="levelCollection" />
        <CustomOrderList v-if="selectedCollectionModel?.playback_mode === 'custom'" :collection-id="selectedCollectionModel.id" :clips="customClips" @update:order="ids => savedOrder(selectedCollectionModel!.id, ids)" />
        <div v-if="filtered.length && view === 'grid'" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"><ClipCard v-for="clip in filtered" :key="clip.id" :clip="clip" :selected="selected.includes(clip.id)" :selecting="selected.length > 0" :playing="player.currentId.value === clip.id && player.playing.value" :busy="clipEnabled.isPending(clip.id)" @open="open" @play="play" @select="toggleSelect" @toggle-enabled="toggleEnabled" /></div>
        <div v-else-if="filtered.length" data-test="clip-list" class="space-y-1"><ClipRow v-for="clip in filtered" :key="clip.id" :clip="clip" :collection="collectionById(clip.collection_id)" :selected="selected.includes(clip.id)" :busy="clipEnabled.isPending(clip.id)" @open="open" @select="toggleSelect" @toggle-enabled="toggleEnabled" /></div>
        <EmptyState v-else :icon="mdiFilmstripBox" :title="t('library.noMatches')" :description="t('library.clearFilters')"><button class="btn" @click="selectedCollection = null; query = ''; seasonId = null; status = null; void router.replace({ query: {} })">{{ t('library.clear') }}</button></EmptyState>
      </template>
      <EmptyState v-else :icon="mdiFilmstripBox" :title="t('library.empty.title')" :description="t('library.empty.body')"><RouterLink class="btn" to="/upload">{{ t('library.upload') }}</RouterLink><RouterLink class="btn" to="/system?section=import">{{ t('library.import') }}</RouterLink></EmptyState>
    </template>
    <BulkBar v-if="selected.length" :count="selected.length" :total="filtered.length" :busy="busy" @action="runAction" @done="selected = []" @select-all="selected = filtered.map(c => c.id)" />
    <Sheet :open="sheet !== null" :title="sheet === 'move' ? t('library.move') : sheet === 'level' ? t('library.level') : t('library.normalize')" @close="sheet = null"><label v-if="sheet === 'move'" class="block">{{ t('library.destination') }}<select v-model="destination" class="field mt-2 w-full"><option v-for="c in collections" :key="c.id" :value="c.id">{{ c.name }}</option></select></label><ProfilePicker v-else-if="sheet" v-model="profileId" /><p v-if="actionError" role="alert" class="mt-3 text-danger">{{ actionError }}</p><template #footer><button class="btn-primary w-full" :disabled="busy || (sheet === 'move' && !destination)" @click="commitSheet">{{ t('common.confirm') }}</button></template></Sheet>
  </section>
  <RouterView />
</template>
