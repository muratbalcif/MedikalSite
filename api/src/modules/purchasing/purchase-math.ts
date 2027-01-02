import { Prisma } from '@prisma/client';

type Money = Prisma.Decimal;
export type LineInput = {
  quantity: number;
  unitPrice: string | Money;
  discountRate: string | Money;
  taxRate: string | Money;
};
export type LineAmounts = {
  subtotal: Money;
  discountAmount: Money;
  taxAmount: Money;
  total: Money;
};

const round = (value: Money) => value.toDecimalPlaces(2);
const ZERO = new Prisma.Decimal(0);

/** Prices are without VAT; every amount is rounded per line, as on the paper. */
export function lineAmounts(
  line: LineInput,
): LineAmounts & { unitCost: Money } {
  const subtotal = round(new Prisma.Decimal(line.unitPrice).mul(line.quantity));
  const discountAmount = round(subtotal.mul(line.discountRate).div(100));
  const net = subtotal.sub(discountAmount);
  const taxAmount = round(net.mul(line.taxRate).div(100));
  return {
    subtotal,
    discountAmount,
    taxAmount,
    total: net.add(taxAmount),
    unitCost: net.div(line.quantity).toDecimalPlaces(4),
  };
}

/**
 * The share of a purchase line that goes back. The last pieces take what is
 * left, so the returns of a line add up to exactly the line.
 */
export function returnAmounts(
  line: Omit<LineAmounts, 'total'> & { quantity: number },
  returned: Omit<LineAmounts, 'total'> & { quantity: number },
  quantity: number,
): LineAmounts {
  const last = returned.quantity + quantity >= line.quantity;
  const share = (key: 'subtotal' | 'discountAmount' | 'taxAmount') => {
    const left = line[key].sub(returned[key]);
    return last
      ? left
      : Prisma.Decimal.min(
          left,
          round(line[key].mul(quantity).div(line.quantity)),
        );
  };
  const subtotal = share('subtotal');
  const discountAmount = share('discountAmount');
  const taxAmount = share('taxAmount');
  return {
    subtotal,
    discountAmount,
    taxAmount,
    total: subtotal.sub(discountAmount).add(taxAmount),
  };
}

export function documentTotals(lines: LineAmounts[]) {
  const sum = (key: keyof LineAmounts) =>
    lines.reduce((total, line) => total.add(line[key]), ZERO);
  return {
    subtotal: sum('subtotal'),
    discountTotal: sum('discountAmount'),
    taxTotal: sum('taxAmount'),
    grandTotal: sum('total'),
  };
}
