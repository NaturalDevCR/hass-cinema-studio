import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TestDeviceDialog from "./TestDeviceDialog.vue";
import { ApiError } from "@/api/client";
import { useStudio } from "@/composables/useStudio";
import { useI18n } from "@/i18n";
import { makeState } from "@/test/system";

const mocks = vi.hoisted(() => ({ test: vi.fn(), screens: vi.fn(), playback: vi.fn() }));
vi.mock("@/api/client", async (original) => ({
  ...(await original<typeof import("@/api/client")>()),
  ui: { clips: { test: mocks.test }, hasscast: { screens: mocks.screens, playback: mocks.playback } },
}));

const LOBBY = { entity_id: "media_player.lobby", name: "Lobby" };
const POOL = { entity_id: "media_player.pool", name: "Pool" };
let wrapper: ReturnType<typeof mount>;

async function open(targets = [{ id: "tv", label: "TV", entity_id: "media_player.tv" }]) {
  const state = makeState();
  useStudio().state.value = { ...state, settings: { ...state.settings, test_targets: targets } };
  wrapper = mount(TestDeviceDialog, {
    props: { open: false, clipId: "a", previewAvailable: true, renderAvailable: true },
    global: { stubs: { teleport: true, RouterLink: { template: "<a><slot /></a>" } } },
  });
  await wrapper.setProps({ open: true });
  await flushPromises();
  return wrapper;
}
const send = async () => {
  await wrapper.get("[data-test=send-test]").trigger("click");
  await flushPromises();
};
const tick = async () => {
  await vi.advanceTimersByTimeAsync(2000);
  await flushPromises();
};

describe("TestDeviceDialog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    useI18n().setLocale("en");
    mocks.screens.mockResolvedValue([LOBBY, POOL]);
    mocks.test.mockResolvedValue({ ok: true, media_content_id: "m", playback_id: "p1" });
    mocks.playback.mockResolvedValue({ status: "starting" });
  });
  afterEach(() => {
    wrapper.unmount();
    vi.useRealTimers();
  });

  it("keeps the request of other players as it was", async () => {
    mocks.test.mockResolvedValue({ ok: true, media_content_id: "m" });
    await open();
    expect(wrapper.find("[data-test=hasscast-loop]").exists()).toBe(false);
    await send();
    expect(mocks.test).toHaveBeenCalledWith("a", { target_id: "tv", source: "render" });
    expect(wrapper.get("[role=status]").text()).toBe("Test sent");
    await tick();
    expect(mocks.playback).not.toHaveBeenCalled();
  });

  it("offers HassCast screens that are not on the test list", async () => {
    await open();
    await wrapper.get("[data-test=test-target]").setValue("media_player.pool");
    await send();
    expect(mocks.test).toHaveBeenCalledWith("a", {
      entity_id: "media_player.pool",
      source: "render",
      options: { loop: false, sound: true },
    });
  });

  it("sends the options to a HassCast screen of the test list, listed once", async () => {
    await open([{ id: "t1", label: "Front desk", entity_id: "media_player.lobby" }]);
    const labels = wrapper.findAll("[data-test=test-target] option").map((o) => o.text());
    expect(labels).toEqual(["Front desk", "Pool"]);
    await wrapper.get("[data-test=hasscast-loop]").setValue(true);
    await wrapper.get("[data-test=hasscast-sound]").setValue(false);
    await wrapper.get("[data-test=hasscast-duration]").setValue("600");
    await send();
    expect(mocks.test).toHaveBeenCalledWith("a", {
      target_id: "t1",
      source: "render",
      options: { loop: true, sound: false, duration: 600 },
    });
  });

  it("never preselects a screen that is not on the test list", async () => {
    await open([]);
    expect((wrapper.get("[data-test=test-target]").element as HTMLSelectElement).value).toBe("");
    expect(wrapper.get("[data-test=send-test]").attributes("disabled")).toBeDefined();
  });

  it.each(["4", "86401", "7.5"])("rejects a duration of %s", async (value) => {
    await open([{ id: "t1", label: "Front desk", entity_id: "media_player.lobby" }]);
    await wrapper.get("[data-test=hasscast-duration]").setValue(value);
    expect(wrapper.text()).toContain("from 5 to 86400");
    expect(wrapper.get("[data-test=send-test]").attributes("disabled")).toBeDefined();
  });

  it("follows buffering until the screen plays", async () => {
    await open([{ id: "t1", label: "Front desk", entity_id: "media_player.lobby" }]);
    await send();
    const status = () => wrapper.get("[role=status]").text();
    expect(status()).toContain("Waiting");
    mocks.playback.mockResolvedValue({ status: "preparing" });
    await tick();
    expect(status()).toContain("preparing");
    mocks.playback.mockRejectedValueOnce(new ApiError(0, "offline"));
    await tick();
    expect(status()).toContain("preparing");
    mocks.playback.mockResolvedValue({ status: "playing" });
    await tick();
    expect(status()).toContain("Playing");
    const calls = mocks.playback.mock.calls.length;
    await tick();
    expect(mocks.playback).toHaveBeenCalledTimes(calls);
  });

  it("says when playback could not be confirmed", async () => {
    await open([{ id: "t1", label: "Front desk", entity_id: "media_player.lobby" }]);
    mocks.playback.mockRejectedValue(new ApiError(404, "Unknown playback."));
    await send();
    await tick();
    expect(wrapper.get("[role=status]").text()).toContain("not confirmed");
  });

  it("stops following when it closes", async () => {
    await open([{ id: "t1", label: "Front desk", entity_id: "media_player.lobby" }]);
    await send();
    await wrapper.setProps({ open: false });
    await tick();
    expect(mocks.playback).not.toHaveBeenCalled();
  });

  it("still tests other players when HassCast cannot be read", async () => {
    mocks.screens.mockRejectedValue(new ApiError(502, "boom"));
    await open();
    expect(wrapper.text()).toContain("HassCast screens could not be loaded");
    await send();
    expect(mocks.test).toHaveBeenCalledWith("a", { target_id: "tv", source: "render" });
  });
});
