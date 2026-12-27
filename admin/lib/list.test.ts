import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchAllPages, moveItem, reorderVisible } from "./list.ts";

describe("list helpers", () => {
  it("moves an item in both directions without mutating", () => {
    const items = ["a", "b", "c"];
    assert.deepEqual(moveItem(items, 0, 2), ["b", "c", "a"]);
    assert.deepEqual(moveItem(items, 2, 0), ["c", "a", "b"]);
    assert.deepEqual(items, ["a", "b", "c"]);
  });

  it("keeps hidden sections in place when a filtered list is reordered", () => {
    assert.deepEqual(
      reorderVisible(
        ["hero", "p1", "brands", "p2", "p3"],
        ["p1", "p2", "p3"],
        2,
        0,
      ),
      ["hero", "p3", "brands", "p1", "p2"],
    );
  });

  it("collects every page", async () => {
    const pages: Record<number, number[]> = { 1: [1, 2], 2: [3], 3: [4] };
    assert.deepEqual(
      await fetchAllPages(async (page) => ({
        items: pages[page]!,
        meta: { totalPages: 3 },
      })),
      [1, 2, 3, 4],
    );
  });
});
