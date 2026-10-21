import { describe, expect, it } from "vitest";
import { mergeVisibleOrder } from "./order";

describe("mergeVisibleOrder", () => {
  it("writes the visible sequence into the visible slots and leaves hidden ids in place", () => {
    expect(mergeVisibleOrder(["a", "b", "c", "d"], ["a", "d", "c"])).toEqual(["a", "b", "d", "c"]);
    expect(mergeVisibleOrder(["x", "a", "y", "b"], ["b", "a"])).toEqual(["x", "b", "y", "a"]);
  });
  it("returns the visible order when nothing is hidden", () => {
    expect(mergeVisibleOrder(["a", "b"], ["b", "a"])).toEqual(["b", "a"]);
  });
});
