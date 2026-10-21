import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptiedCollections, useClipEnabled } from "./useClipEnabled";
import { useConfirm } from "./useConfirm";
import { useStudio } from "./useStudio";
import { useToast } from "./useToast";
import { useI18n } from "@/i18n";
import { makeClip, makeCollection } from "@/test/factories";

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), ui: { clips: { update } } }));

describe("emptiedCollections", () => {
  it("lists collections left with no enabled clip", () => {
    const clips = [makeClip({ id: "a" }), makeClip({ id: "b" }), makeClip({ id: "c", collection_id: "x" }), makeClip({ id: "d", collection_id: "x", enabled: false })];
    expect(emptiedCollections(clips, ["a"])).toEqual([]);
    expect(emptiedCollections(clips, ["a", "b"])).toEqual(["regular"]);
    expect(emptiedCollections(clips, ["c"])).toEqual(["x"]);
    expect(emptiedCollections(clips, ["d"])).toEqual([]);
  });

  it("counts only playable clips: enabled and with a published render", () => {
    const clips = [makeClip({ id: "ready" }), makeClip({ id: "unrendered", render: null })];
    expect(emptiedCollections(clips, ["ready"])).toEqual(["regular"]);
    expect(emptiedCollections(clips, ["unrendered"])).toEqual([]);
    expect(emptiedCollections(clips, ["ready", "unrendered"])).toEqual(["regular"]);
  });
});

describe("useClipEnabled", () => {
  beforeEach(() => {
    update.mockReset();
    useI18n().setLocale("en");
    useToast().toasts.value = [];
    useStudio().collections.value = [makeCollection({ id: "regular", name: "Regular" })];
    useStudio().clips.value = [makeClip({ id: "a" }), makeClip({ id: "b" })];
  });

  it("replaces the clip in the store once the App accepts", async () => {
    update.mockResolvedValue(makeClip({ id: "a", enabled: false }));
    await useClipEnabled().toggle(useStudio().clips.value[0]!);
    expect(update).toHaveBeenCalledWith("a", { enabled: false });
    expect(useStudio().clips.value.map((c) => c.enabled)).toEqual([false, true]);
  });

  it("toasts and keeps state when the App rejects", async () => {
    update.mockRejectedValue(new Error("nope"));
    await useClipEnabled().toggle(useStudio().clips.value[0]!);
    expect(useStudio().clips.value[0]!.enabled).toBe(true);
    expect(useToast().toasts.value.map((t) => t.kind)).toEqual(["error"]);
  });

  it("ignores a second toggle while the first is pending", async () => {
    let resolve!: (clip: unknown) => void;
    update.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { toggle, isPending } = useClipEnabled();
    const clip = useStudio().clips.value[0]!;
    const first = toggle(clip);
    await flushPromises();
    expect(isPending("a")).toBe(true);
    await toggle(clip);
    expect(update).toHaveBeenCalledTimes(1);
    resolve(makeClip({ id: "a", enabled: false }));
    await first;
    expect(isPending("a")).toBe(false);
  });

  it("asks before disabling the last enabled clip and sends nothing on cancel", async () => {
    useStudio().clips.value = [makeClip({ id: "a" }), makeClip({ id: "b", enabled: false })];
    const pending = useClipEnabled().toggle(useStudio().clips.value[0]!);
    await flushPromises();
    expect(useConfirm().request.value?.danger).toBe(true);
    expect(useConfirm().request.value?.message).toContain("Regular");
    useConfirm().answer(false);
    await pending;
    expect(update).not.toHaveBeenCalled();
  });

  it("enables without asking", async () => {
    useStudio().clips.value = [makeClip({ id: "a", enabled: false })];
    update.mockResolvedValue(makeClip({ id: "a" }));
    await useClipEnabled().toggle(useStudio().clips.value[0]!);
    expect(useConfirm().request.value).toBeNull();
    expect(update).toHaveBeenCalledWith("a", { enabled: true });
  });
});
