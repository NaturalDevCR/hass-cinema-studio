import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CustomOrderList from "./CustomOrderList.vue";
import { useToast } from "@/composables/useToast";
import { makeClip } from "@/test/factories";

const { order, update } = vi.hoisted(() => ({ order: vi.fn(), update: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), ui: { collections: { order }, clips: { update } } }));

const clips = () => ["a", "b", "c"].map((id) => makeClip({ id }));
const titles = (wrapper: ReturnType<typeof mount>) => wrapper.findAll("li").map((li) => li.find(".truncate").text());

describe("CustomOrderList", () => {
  beforeEach(() => { localStorage.clear(); update.mockReset(); order.mockReset(); order.mockResolvedValue({}); useToast().toasts.value = []; });

  it("moves a clip up, emits order, and persists through the client", async () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: clips().slice(0, 2) } });
    await wrapper.get('[data-test="up-b"]').trigger("click");
    await flushPromises();
    expect(wrapper.emitted("update:order")?.[0]).toEqual([["b", "a"]]);
    expect(order).toHaveBeenCalledWith("c", ["b", "a"]);
    expect(titles(wrapper)).toEqual(["b", "a"]);
  });

  it("persists a drag and drop reorder", async () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: clips() } });
    const items = wrapper.findAll("li");
    const data: Record<string, string> = {};
    const dataTransfer = { setData: (k: string, v: string) => { data[k] = v; }, getData: (k: string) => data[k] };
    await items[0]!.trigger("dragstart", { dataTransfer });
    await items[2]!.trigger("drop", { dataTransfer });
    await flushPromises();
    expect(order).toHaveBeenCalledWith("c", ["b", "c", "a"]);
    expect(titles(wrapper)).toEqual(["b", "c", "a"]);
    expect(wrapper.emitted("update:order")?.[0]).toEqual([["b", "c", "a"]]);
  });

  it("keeps the old order, emits nothing and shows an error toast when the API rejects", async () => {
    order.mockRejectedValue(new Error("boom"));
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: clips().slice(0, 2) } });
    await wrapper.get('[data-test="down-a"]').trigger("click");
    await flushPromises();
    expect(order).toHaveBeenCalledWith("c", ["b", "a"]);
    expect(titles(wrapper)).toEqual(["a", "b"]);
    expect(wrapper.emitted("update:order")).toBeUndefined();
    expect(useToast().toasts.value.map((t) => t.kind)).toEqual(["error"]);
    expect(useToast().toasts.value[0]!.message).toContain("boom");
  });

  it("does not show the new order while the request is still pending", async () => {
    let resolve!: () => void;
    order.mockReturnValue(new Promise<void>((r) => { resolve = r; }));
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: clips().slice(0, 2) } });
    await wrapper.get('[data-test="up-b"]').trigger("click");
    expect(titles(wrapper)).toEqual(["a", "b"]);
    resolve();
    await flushPromises();
    expect(titles(wrapper)).toEqual(["b", "a"]);
  });

  const mixed = () => [makeClip({ id: "a" }), makeClip({ id: "b", enabled: false }), makeClip({ id: "c" }), makeClip({ id: "d" })];
  const positions = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[data-test^="position-"]').map((p) => p.text());

  it("numbers only enabled clips, in playback order", () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    expect(titles(wrapper)).toEqual(["a", "b", "c", "d"]);
    expect(positions(wrapper)).toEqual(["1", "—", "2", "3"]);
  });

  it("numbers only playable clips: an enabled clip without a render gets no position", () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: [makeClip({ id: "a" }), makeClip({ id: "b", render: null }), makeClip({ id: "c" })] } });
    expect(titles(wrapper)).toEqual(["a", "b", "c"]);
    expect(positions(wrapper)).toEqual(["1", "—", "2"]);
  });

  it("hides disabled clips, remembers it, and keeps their slot when reordering", async () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    await wrapper.get('[data-test="show-disabled"]').setValue(false);
    expect(titles(wrapper)).toEqual(["a", "c", "d"]);
    expect(localStorage.getItem("cinema-studio.order.showDisabled")).toBe("0");
    await wrapper.get('[data-test="up-d"]').trigger("click");
    await flushPromises();
    expect(order).toHaveBeenCalledWith("c", ["a", "b", "d", "c"]);
    expect(titles(wrapper)).toEqual(["a", "d", "c"]);
    const again = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    expect(titles(again)).toEqual(["a", "c", "d"]);
  });

  it("toggles a clip from its row", async () => {
    update.mockResolvedValue(makeClip({ id: "b" }));
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    await wrapper.findAll("li")[1]!.get('[data-test="enabled-switch"]').trigger("click");
    await flushPromises();
    expect(update).toHaveBeenCalledWith("b", { enabled: true });
  });
});
