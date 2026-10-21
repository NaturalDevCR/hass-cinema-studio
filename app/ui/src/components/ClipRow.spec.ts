import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ClipRow from "./ClipRow.vue";
import { usePlayer } from "@/composables/usePlayer";
import { useI18n } from "@/i18n";
import { makeClip, makeCollection } from "@/test/factories";

describe("ClipRow", () => {
  beforeEach(() => useI18n().setLocale("en"));
  afterEach(() => { usePlayer().stop(); document.body.innerHTML = ""; });

  it("shows the compact columns and state badges", () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", title: "Film", render_pending: true, needs_source: true, status: "failed" }), collection: makeCollection({ id: "regular", name: "Regular" }) } });
    expect(wrapper.get('[data-test="open"]').text()).toBe("Film");
    expect(wrapper.get('[data-test="collection"]').text()).toBe("Regular");
    expect(wrapper.get('[data-test="duration"]').text()).toBe("0:12.0");
    expect(wrapper.get('[data-test="lufs"]').text()).toBe("−18.0 LUFS");
    expect(wrapper.find('[data-test="pending"]').exists()).toBe(true);
    expect(wrapper.find('[data-test="needs-source"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("Failed");
  });

  it("repeats the badges under the title for small screens", () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", title: "Film", render_pending: true, needs_source: true, status: "failed" }) } });
    const block = wrapper.get('[data-test="open"]').element.parentElement!;
    expect(block.querySelector('[data-test="pending"]')).not.toBeNull();
    expect(block.querySelector('[data-test="needs-source"]')).not.toBeNull();
    expect(block.textContent).toContain("Failed");
    const [mobileBadge, desktopBadge] = wrapper.findAll('[data-test="pending"]');
    expect(mobileBadge.element.parentElement!.classList).toContain("sm:hidden");
    expect(desktopBadge.element.parentElement!.classList).toContain("hidden");
    expect(desktopBadge.element.parentElement!.classList).toContain("sm:flex");
    expect(wrapper.get('[data-test="pending"]').classes()).toContain("text-white");
  });

  it("opens on row click and emits select and toggle-enabled without opening", async () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", title: "Film" }) } });
    // The first <div> inside the row is the clickable line (the preview panel comes after it).
    await wrapper.get("div").trigger("click");
    expect(wrapper.emitted("open")?.[0]).toEqual(["film"]);
    await wrapper.get('[data-test="select"]').trigger("click");
    await wrapper.get('[data-test="enabled-switch"]').trigger("click");
    expect(wrapper.emitted("select")?.[0]).toEqual(["film"]);
    expect(wrapper.emitted("toggle-enabled")?.[0]).toEqual(["film"]);
    expect(wrapper.emitted("open")).toHaveLength(1);
    expect(wrapper.get('[data-test="enabled-switch"]').attributes("aria-label")).toBe("Film enabled");
  });

  it("dims a disabled clip", () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", enabled: false }) } });
    expect(wrapper.get('[data-test="clip-row"]').classes()).toContain("opacity-60");
    expect(wrapper.get('[data-test="enabled-switch"]').attributes("aria-checked")).toBe("false");
  });

  it("plays in a panel under the row and closes it", async () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film" }) }, attachTo: document.body });
    await wrapper.get('[data-test="play"]').trigger("click");
    expect(usePlayer().currentId.value).toBe("film");
    expect(wrapper.get('[data-test="preview"]').element.querySelector("video")).not.toBeNull();
    expect(wrapper.get('[data-test="preview"]').isVisible()).toBe(true);
    await wrapper.get('[data-test="close-preview"]').trigger("click");
    expect(usePlayer().currentId.value).toBeNull();
  });
});
