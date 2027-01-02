import assert from "node:assert/strict";
import test from "node:test";
import {
  addField,
  attributesToPayload,
  findField,
  hasAttribute,
  inTemplateOrder,
  type TemplateField,
} from "./attributes.ts";

const fields = ["Ürün tipi", "Uzunluk", "Malzeme"].map(
  (name, sortOrder): TemplateField => ({
    id: name,
    key: ["urun_tipi", "uzunluk", "malzeme"][sortOrder]!,
    name,
    type: "TEXT",
    unit: name === "Uzunluk" ? "cm" : null,
    options: [],
    required: false,
    active: true,
    sortOrder,
  }),
);
const row = (name: string, key?: string) => ({ name, key, value: "x", unit: "" });

test("a field is added in template order and keeps rows of other templates", () => {
  const rows = [row("Ürün tipi", "urun_tipi"), row("Malzeme", "malzeme"), row("Ekran", "ekran")];
  const next = addField(rows, fields[1]!, fields);
  assert.deepEqual(
    next.map((item) => item.name),
    ["Ürün tipi", "Uzunluk", "Malzeme", "Ekran"],
  );
  assert.equal(next[1]!.unit, "cm");
});

test("template order puts unknown rows last and loses none", () => {
  const rows = [row("Ekran"), row("Malzeme", "malzeme"), row("ürün tipi")];
  assert.deepEqual(
    inTemplateOrder(rows, fields).map((item) => item.name),
    ["ürün tipi", "Malzeme", "Ekran"],
  );
});

test("a row typed by hand matches the field by name", () => {
  assert.equal(findField(fields, row("UZUNLUK"))?.key, "uzunluk");
  assert.equal(findField(fields, row("Uzunluk", "ekran")), undefined);
  assert.ok(hasAttribute([row("uzunluk")], fields[1]!));
});

test("rows without a value are left out of the payload", () => {
  assert.deepEqual(
    attributesToPayload([{ ...row("A"), value: " " }, row("B", "b")]),
    [{ key: "b", name: "B", value: "x", unit: null, sortOrder: 0 }],
  );
});
