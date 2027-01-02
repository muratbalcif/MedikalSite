import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invoiceTotals, lineTotals, readAmount, readRate } from "./purchase-math.ts";

describe("purchase form amounts", () => {
  it("gives the same totals as the API", () => {
    const lines = [
      { quantity: 3, unitPrice: "0.1", discountRate: "0", taxRate: "20" },
      { quantity: 7, unitPrice: "12.3456", discountRate: "10", taxRate: "10" },
    ];
    assert.deepEqual(invoiceTotals(lines.map(lineTotals)), {
      subtotal: "86.72",
      discount: "8.64",
      tax: "7.84",
      total: "85.92",
    });
  });

  it("reads Turkish amounts and refuses what can be misread", () => {
    assert.equal(readAmount("12,50"), "12.50");
    assert.equal(readAmount(" 12.5 "), "12.5");
    assert.equal(readAmount("12,3456", 4), "12.3456");
    assert.equal(readAmount("12,345", 4), "12.345");
    for (const bad of ["1.250", "1.250,50", "-1", "", "abc", "1,234"]) {
      assert.equal(readAmount(bad), null, bad);
    }
    assert.equal(readAmount("1.250", 4), null);
    assert.equal(readRate(""), "0");
    assert.equal(readRate("100"), "100");
    assert.equal(readRate("101"), null);
  });
});
