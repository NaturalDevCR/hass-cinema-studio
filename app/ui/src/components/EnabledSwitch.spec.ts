import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import EnabledSwitch from "./EnabledSwitch.vue";

describe("EnabledSwitch", () => {
  it("reflects state, labels itself and emits toggle", async () => {
    const wrapper = mount(EnabledSwitch, { props: { enabled: true, label: "Alpha enabled" } });
    const button = wrapper.get('[data-test="enabled-switch"]');
    expect(button.attributes("aria-checked")).toBe("true");
    expect(button.attributes("aria-label")).toBe("Alpha enabled");
    await button.trigger("click");
    expect(wrapper.emitted("toggle")).toHaveLength(1);
  });
  it("is disabled while busy", () => {
    const wrapper = mount(EnabledSwitch, { props: { enabled: false, label: "x", busy: true } });
    expect(wrapper.get('[data-test="enabled-switch"]').attributes("disabled")).toBeDefined();
  });
});
