import type { Clip, Collection } from "@/api/types";

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The clips of a custom collection in playback order, as the integration's `order_candidates`
 * builds it: the stored order first, then every other clip by sort key.
 */
export function customOrderClips(clips: Clip[], collection: Collection): Clip[] {
  const members = clips
    .filter((c) => c.collection_id === collection.id)
    .sort((a, b) => compare(a.sort_key.toLowerCase(), b.sort_key.toLowerCase()) || compare(a.sort_key, b.sort_key) || compare(a.id, b.id));
  const byId = new Map(members.map((c) => [c.id, c]));
  const stored = collection.order.flatMap((id) => byId.get(id) ?? []);
  return [...new Set([...stored, ...members])];
}

/**
 * Writes `visible` (a reordering of the ids currently shown) back into the slots those ids
 * occupy in `full`; ids that are hidden keep their absolute slot.
 */
export function mergeVisibleOrder(full: string[], visible: string[]): string[] {
  const shown = new Set(visible);
  const next = [...full];
  let i = 0;
  full.forEach((id, slot) => {
    if (shown.has(id)) next[slot] = visible[i++]!;
  });
  return next;
}
