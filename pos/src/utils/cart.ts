import Decimal from "decimal.js";
import { money } from "./money";

export type Discount = { type: "percent" | "amount"; value: string };

export interface PricedLine {
  productId: string;
  unitPrice: string;
  quantity: number;
  vatRate: string;
  discount?: Discount | null;
}

/** The API refuses more than this share of the gross total. */
export const MAX_DISCOUNT_PERCENT = 50;

// BigInt(0) and not 0n: the macOS build target has no such literals.
const ZERO = BigInt(0);
const ONE = BigInt(1);
const toKurus = (value: Decimal) => BigInt(value.mul(100).toFixed(0));
const fromKurus = (value: bigint) => new Decimal(value.toString()).div(100);

/** What a discount takes off `total`; never more than `total`. */
export function discountOf(
  total: Decimal,
  discount: Discount | null | undefined,
): Decimal {
  if (!discount) return money(0);
  const value = money(discount.value || 0);
  return Decimal.min(
    discount.type === "percent"
      ? total.mul(value).div(100).toDecimalPlaces(2)
      : value,
    total,
  );
}

/** Same rule as `splitDiscount` in api/src/modules/pos/pos-cart.util.ts. */
function splitDiscount(
  lines: { productId: string; total: Decimal }[],
  discount: Decimal,
): Decimal[] {
  const totals = lines.map((line) => toKurus(line.total));
  const base = totals.reduce((sum, total) => sum + total, ZERO);
  const amount = toKurus(discount);
  if (base <= ZERO || amount <= ZERO) return lines.map(() => money(0));
  const shares = totals.map((total) => (amount * total) / base);
  let left = amount - shares.reduce((sum, share) => sum + share, ZERO);
  const byFraction = totals
    .map((total, index) => ({
      index,
      fraction: (amount * total) % base,
      productId: lines[index]!.productId,
    }))
    .sort((a, b) =>
      a.fraction === b.fraction
        ? a.productId < b.productId
          ? -1
          : 1
        : a.fraction > b.fraction
          ? -1
          : 1,
    );
  for (const { index } of byFraction) {
    if (left === ZERO) break;
    shares[index]! += ONE;
    left -= ONE;
  }
  return shares.map(fromKurus);
}

/**
 * Totals for the screen. The API calculates them again and its result counts;
 * `cart-cases.json` is tested against both, so they agree to the kuruş.
 */
export function priceCart(
  input: PricedLine[],
  cartDiscount: Discount | null = null,
) {
  const lines = input.map((line) => {
    const gross = money(line.unitPrice).mul(line.quantity);
    const lineDiscount = discountOf(gross, line.discount);
    return { line, gross, lineDiscount, total: gross.sub(lineDiscount) };
  });
  const sum = (values: Decimal[]) =>
    values.reduce((acc, value) => acc.add(value), money(0));
  const gross = sum(lines.map((l) => l.gross));
  const lineDiscountTotal = sum(lines.map((l) => l.lineDiscount));
  const base = gross.sub(lineDiscountTotal);
  const cartDiscountTotal = discountOf(base, cartDiscount);
  const shares = splitDiscount(
    lines.map((l) => ({ productId: l.line.productId, total: l.total })),
    cartDiscountTotal,
  );
  const priced = lines.map(({ line, lineDiscount, total }, index) => {
    const lineTotal = total.sub(shares[index]!);
    const rate = money(line.vatRate);
    return {
      productId: line.productId,
      lineDiscount,
      /** After the line's own discount, before its part of the cart discount. */
      total,
      discountAmount: lineDiscount.add(shares[index]!),
      taxAmount: lineTotal.mul(rate).div(rate.add(100)).toDecimalPlaces(2),
      lineTotal,
    };
  });
  return {
    lines: priced,
    gross,
    lineDiscountTotal,
    cartDiscountTotal,
    taxTotal: sum(priced.map((l) => l.taxAmount)),
    grandTotal: base.sub(cartDiscountTotal),
  };
}

export type PricedCart = ReturnType<typeof priceCart>;

export function exceedsMaxDiscount(cart: PricedCart): boolean {
  return cart.lineDiscountTotal
    .add(cart.cartDiscountTotal)
    .mul(100)
    .greaterThan(cart.gross.mul(MAX_DISCOUNT_PERCENT));
}
