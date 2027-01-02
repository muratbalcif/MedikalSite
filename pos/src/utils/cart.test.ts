import { describe, expect, it } from "vitest";
import cases from "./cart-cases.json";
import { discountOf, exceedsMaxDiscount, priceCart } from "./cart";
import { money } from "./money";

type Case = {
  name: string;
  lines: {
    productId: string;
    unitPrice: string;
    quantity: number;
    discountAmount: string;
    taxRate: string;
  }[];
  percent?: number;
  amount?: number;
  expected: {
    lines: string[][];
    lineDiscountTotal: string;
    cartDiscount: string;
    taxTotal: string;
    grandTotal: string;
  };
};

// The screen sends a percent or an amount, never both.
const single = (cases as unknown as Case[]).filter(
  (c) => !(c.percent && c.amount),
);

describe("priceCart", () => {
  it("has the shared cases", () => expect(single.length).toBeGreaterThan(5));

  it.each(single)("same kuruş as the API: $name", (c) => {
    const cart = priceCart(
      c.lines.map((line) => ({
        ...line,
        vatRate: line.taxRate,
        discount: { type: "amount", value: line.discountAmount },
      })),
      c.percent
        ? { type: "percent", value: String(c.percent) }
        : c.amount
          ? { type: "amount", value: String(c.amount) }
          : null,
    );
    expect({
      lines: cart.lines.map((l) => [
        l.discountAmount.toFixed(2),
        l.taxAmount.toFixed(2),
        l.lineTotal.toFixed(2),
      ]),
      lineDiscountTotal: cart.lineDiscountTotal.toFixed(2),
      cartDiscount: cart.cartDiscountTotal.toFixed(2),
      taxTotal: cart.taxTotal.toFixed(2),
      grandTotal: cart.grandTotal.toFixed(2),
    }).toEqual(c.expected);
  });

  it("a percent follows the quantity; an amount never passes the line", () => {
    const line = { productId: "p", unitPrice: "10.01", vatRate: "20" };
    const percent = { type: "percent", value: "10" } as const;
    const total = (quantity: number) =>
      priceCart([{ ...line, quantity, discount: percent }]).grandTotal;
    expect(total(1).toFixed(2)).toBe("9.01");
    expect(total(3).toFixed(2)).toBe("27.03");
    expect(
      discountOf(money("10"), { type: "amount", value: "99" }).toFixed(2),
    ).toBe("10.00");
  });

  it("knows the discount limit of the API", () => {
    const at = (value: string) =>
      exceedsMaxDiscount(
        priceCart(
          [{ productId: "p", unitPrice: "100", quantity: 1, vatRate: "20" }],
          { type: "percent", value },
        ),
      );
    expect(at("50")).toBe(false);
    expect(at("50.01")).toBe(true);
  });
});
