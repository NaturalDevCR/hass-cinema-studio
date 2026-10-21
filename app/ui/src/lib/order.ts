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
