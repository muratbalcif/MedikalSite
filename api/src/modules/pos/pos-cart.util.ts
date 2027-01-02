import { Prisma } from '@prisma/client';
import {
  extractInclusiveTax,
  multiplyMoney,
  sumMoney,
} from '../../common/utils/money.util';

export interface CartLineInput {
  productId: string;
  quantity: number;
  /** Tax-inclusive. */
  unitPrice: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
}

const toKurus = (value: Prisma.Decimal) =>
  BigInt(value.mul(100).toDecimalPlaces(0).toFixed(0));
const fromKurus = (value: bigint) =>
  new Prisma.Decimal(value.toString()).div(100);

/**
 * Splits `discount` over the lines by their totals, in whole kuruş. Every line
 * first gets its share rounded down; the kuruş left over go one each to the
 * largest cut-off fractions. So no share exceeds its line, a line of 0 gets
 * nothing and the shares add up to `discount`. Ties go by productId, so the
 * order of the lines does not change the result.
 */
function splitDiscount(
  lines: { productId: string; total: Prisma.Decimal }[],
  discount: Prisma.Decimal,
): Prisma.Decimal[] {
  const totals = lines.map((line) => toKurus(line.total));
  const base = totals.reduce((sum, total) => sum + total, 0n);
  const amount = toKurus(discount);
  if (base <= 0n || amount <= 0n) {
    return lines.map(() => new Prisma.Decimal(0));
  }
  const shares = totals.map((total) => (amount * total) / base);
  let left = amount - shares.reduce((sum, share) => sum + share, 0n);
  const byFraction = totals
    .map((total, index) => ({
      index,
      fraction: (amount * total) % base,
      productId: lines[index].productId,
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
    if (left === 0n) break;
    shares[index] += 1n;
    left -= 1n;
  }
  return shares.map(fromKurus);
}

/**
 * The whole money calculation of a POS sale. `pos/src/utils/cart.ts` does the
 * same for the screen; `pos/src/utils/cart-cases.json` is tested against both.
 */
export function priceCart<T extends CartLineInput>(
  input: T[],
  discount: { percent?: number | null; amount?: number | null } = {},
) {
  const lines = input.map((line) => {
    const gross = multiplyMoney(line.unitPrice, line.quantity);
    const lineDiscount = Prisma.Decimal.min(line.discountAmount, gross);
    return { line, gross, lineDiscount, total: gross.sub(lineDiscount) };
  });
  const gross = sumMoney(lines.map((l) => l.gross));
  const lineDiscountTotal = sumMoney(lines.map((l) => l.lineDiscount));
  const base = gross.sub(lineDiscountTotal);

  const percentPart = base
    .mul(discount.percent ?? 0)
    .div(100)
    .toDecimalPlaces(2);
  const cartDiscount = Prisma.Decimal.min(
    percentPart.add(discount.amount ?? 0),
    base,
  );
  const shares = splitDiscount(
    lines.map((l) => ({ productId: l.line.productId, total: l.total })),
    cartDiscount,
  );

  const priced = lines.map(({ line, lineDiscount, total }, index) => {
    const lineTotal = total.sub(shares[index]);
    const taxAmount = extractInclusiveTax(lineTotal, line.taxRate);
    return {
      ...line,
      discountAmount: lineDiscount.add(shares[index]),
      taxAmount,
      lineSubtotal: lineTotal.sub(taxAmount),
      lineTotal,
    };
  });
  return {
    lines: priced,
    gross,
    lineDiscountTotal,
    cartDiscount,
    discountTotal: lineDiscountTotal.add(cartDiscount),
    subtotal: sumMoney(priced.map((l) => l.lineSubtotal)),
    taxTotal: sumMoney(priced.map((l) => l.taxAmount)),
    grandTotal: base.sub(cartDiscount),
  };
}
