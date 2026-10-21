import { afterEach, describe, expect, it, vi } from "vitest";
import { readPref, writePref } from "./prefs";

describe("prefs", () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
  it("round-trips an allowed value and ignores unknown ones", () => {
    writePref("k", "list");
    expect(readPref("k", ["grid", "list"] as const, "grid")).toBe("list");
    writePref("k", "weird");
    expect(readPref("k", ["grid", "list"] as const, "grid")).toBe("grid");
  });
  it("falls back when storage throws and never throws itself", () => {
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => writePref("k", "list")).not.toThrow();
    expect(readPref("k", ["grid", "list"] as const, "grid")).toBe("grid");
  });
});
