import assert from "node:assert/strict";
import test from "node:test";
import {
  attributeText,
  filledAttributes,
  scriptJson,
} from "./product-attributes.ts";

test("shows the unit next to the value and drops empty values", () => {
  assert.equal(attributeText({ name: "Uzunluk", value: "210", unit: "cm" }), "210 cm");
  assert.equal(attributeText({ name: "Renk", value: "Bej", unit: null }), "Bej");
  assert.equal(filledAttributes([{ name: "Renk", value: " " }]).length, 0);
});

test("script JSON cannot close its tag and stays readable", () => {
  const data = { value: "</script><b>" };
  const json = scriptJson(data);
  assert.ok(!json.includes("<"));
  assert.deepEqual(JSON.parse(json), data);
});
