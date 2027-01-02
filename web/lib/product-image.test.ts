import assert from "node:assert/strict";
import { it } from "node:test";
import { primaryFirst } from "./product-image.ts";

it("puts the main photo first and keeps the order of the others", () => {
  const image = (id: string, isPrimary = false) => ({ id, isPrimary });
  const given = [image("a"), image("b"), image("c", true), image("d")];
  assert.deepEqual(primaryFirst(given).map((i) => i.id), ["c", "a", "b", "d"]);
  assert.deepEqual(given.map((i) => i.id), ["a", "b", "c", "d"]);
  assert.deepEqual(primaryFirst([]), []);
});
