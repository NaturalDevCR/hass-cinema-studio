import { ref } from "vue";
import type { Clip } from "@/api/types";
import { messageOf, ui } from "@/api/client";
import { useI18n } from "@/i18n";
import { useConfirm } from "./useConfirm";
import { useStudio } from "./useStudio";
import { useToast } from "./useToast";

// Shared across every list, so a pending toggle blocks the same clip everywhere.
const pending = ref<Set<string>>(new Set());

// The bar plays only clips that are enabled and have a published render.
const playable = (c: Clip): boolean => c.enabled && c.render !== null;

/** Collections that would be left with nothing playable if `ids` were disabled. */
export function emptiedCollections(clips: Clip[], ids: string[]): string[] {
  const off = new Set(ids);
  const affected = new Set(clips.filter((c) => off.has(c.id) && playable(c)).map((c) => c.collection_id));
  return [...affected].filter((id) => !clips.some((c) => c.collection_id === id && playable(c) && !off.has(c.id)));
}

function setPending(id: string, on: boolean): void {
  const next = new Set(pending.value);
  if (on) next.add(id);
  else next.delete(id);
  pending.value = next;
}

/**
 * One-click enable/disable. The new state is shown only once the App accepted it, and turning
 * off a collection's last playable clip asks first: selection would fail and fall back.
 */
export function useClipEnabled() {
  const { clips, collectionById } = useStudio();
  const { confirm } = useConfirm();
  const toast = useToast();
  const { t } = useI18n();

  async function confirmDisable(ids: string[]): Promise<boolean> {
    const emptied = emptiedCollections(clips.value, ids);
    if (!emptied.length) return true;
    const names = emptied.map((id) => collectionById(id)?.name ?? id).join(", ");
    return confirm({
      title: t("library.lastEnabled.title"),
      message: t("library.lastEnabled.message", { collection: names }),
      confirmLabel: t("library.action.disable"),
      danger: true,
    });
  }

  async function toggle(clip: Clip): Promise<void> {
    if (pending.value.has(clip.id)) return;
    setPending(clip.id, true);
    try {
      if (clip.enabled && !(await confirmDisable([clip.id]))) return;
      const updated = await ui.clips.update(clip.id, { enabled: !clip.enabled });
      clips.value = clips.value.map((c) => (c.id === updated.id ? updated : c));
    } catch (cause) {
      toast.push(messageOf(cause), "error");
    } finally {
      setPending(clip.id, false);
    }
  }

  return { toggle, confirmDisable, isPending: (id: string) => pending.value.has(id) };
}
