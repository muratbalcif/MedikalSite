import { readFileSync } from 'fs';
import { resolve } from 'path';
import { Prisma } from '@prisma/client';
import { priceCart } from './pos-cart.util';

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
    lines: [string, string, string][];
    lineDiscountTotal: string;
    cartDiscount: string;
    taxTotal: string;
    grandTotal: string;
  };
};
const d = (value: string) => new Prisma.Decimal(value);
const price = ({ lines, percent, amount }: Omit<Case, 'name' | 'expected'>) =>
  priceCart(
    lines.map((line) => ({
      ...line,
      unitPrice: d(line.unitPrice),
      discountAmount: d(line.discountAmount),
      taxRate: d(line.taxRate),
    })),
    { percent, amount },
  );
const summary = (cart: ReturnType<typeof price>): Case['expected'] => ({
  lines: cart.lines.map((l) => [
    l.discountAmount.toFixed(2),
    l.taxAmount.toFixed(2),
    l.lineTotal.toFixed(2),
  ]),
  lineDiscountTotal: cart.lineDiscountTotal.toFixed(2),
  cartDiscount: cart.cartDiscount.toFixed(2),
  taxTotal: cart.taxTotal.toFixed(2),
  grandTotal: cart.grandTotal.toFixed(2),
});

// The POS screen runs the same file, so both sides agree to the kuruş.
const cases = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../../pos/src/utils/cart-cases.json'),
    'utf8',
  ),
) as Case[];

describe('priceCart', () => {
  it.each(cases)('$name', (c) => {
    expect(summary(price(c))).toEqual(c.expected);
  });

  it('keeps its promises for many random carts', () => {
    let seed = 7;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    for (let round = 0; round < 500; round += 1) {
      const lines = Array.from({ length: 1 + next(60) }, (_, i) => ({
        productId: `p${i}`,
        unitPrice: (next(4) ? next(5000) / 100 : next(3) / 100).toFixed(2),
        quantity: 1 + next(5),
        discountAmount: (next(3) ? 0 : next(300) / 100).toFixed(2),
        taxRate: ['0', '1', '10', '20'][next(4)],
      }));
      const discount = { percent: next(101), amount: next(2000) / 100 };
      const cart = price({ lines, ...discount });
      const sum = cart.lines.reduce((s, l) => s.add(l.lineTotal), d('0'));
      expect(sum.equals(cart.grandTotal)).toBe(true);
      expect(cart.gross.sub(cart.discountTotal).equals(cart.grandTotal)).toBe(
        true,
      );
      expect(cart.subtotal.add(cart.taxTotal).equals(cart.grandTotal)).toBe(
        true,
      );
      cart.lines.forEach((l, i) => {
        expect(l.lineTotal.isNegative()).toBe(false);
        expect(l.lineTotal.decimalPlaces()).toBeLessThanOrEqual(2);
        if (d(lines[i].unitPrice).isZero()) {
          expect(l.discountAmount.isZero()).toBe(true);
        }
      });
      // Reversed lines give every product the same result.
      const reversed = price({ lines: [...lines].reverse(), ...discount });
      expect(summary(reversed).lines.reverse()).toEqual(summary(cart).lines);
    }
  });
});
