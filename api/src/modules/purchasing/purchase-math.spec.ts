import { Prisma } from '@prisma/client';
import { nextAverage } from '../inventory/inventory.service';
import { documentTotals, lineAmounts, returnAmounts } from './purchase-math';

const d = (value: string | number) => new Prisma.Decimal(value);
const text = (row: object) =>
  Object.fromEntries(
    Object.entries(row).map(([key, value]) => [key, String(value)]),
  );

describe('purchase amounts', () => {
  it('takes the discount first, then adds VAT, without float errors', () => {
    const line = lineAmounts({
      quantity: 3,
      unitPrice: '0.1',
      discountRate: '0',
      taxRate: '20',
    });
    expect(text(line)).toEqual({
      subtotal: '0.3',
      discountAmount: '0',
      taxAmount: '0.06',
      total: '0.36',
      unitCost: '0.1',
    });
    const discounted = lineAmounts({
      quantity: 7,
      unitPrice: '12.3456',
      discountRate: '10',
      taxRate: '10',
    });
    expect(text(discounted)).toEqual({
      subtotal: '86.42',
      discountAmount: '8.64',
      taxAmount: '7.78',
      total: '85.56',
      unitCost: '11.1114',
    });
    expect(text(documentTotals([line, discounted]))).toEqual({
      subtotal: '86.72',
      discountTotal: '8.64',
      taxTotal: '7.84',
      grandTotal: '85.92',
    });
  });

  it.each([
    [9, '0.0056', '20'],
    [3, '33.3333', '10'],
    [7, '12.3456', '1'],
  ])(
    'returns of %i single pieces add up to the line',
    (quantity, price, tax) => {
      const line = {
        quantity,
        ...lineAmounts({
          quantity,
          unitPrice: price,
          discountRate: '5',
          taxRate: tax,
        }),
      };
      const sum = {
        quantity: 0,
        subtotal: d(0),
        discountAmount: d(0),
        taxAmount: d(0),
      };
      let total = d(0);
      for (let i = 0; i < quantity; i++) {
        const part = returnAmounts(line, sum, 1);
        expect(part.total.isNegative()).toBe(false);
        total = total.add(part.total);
        sum.quantity++;
        for (const key of [
          'subtotal',
          'discountAmount',
          'taxAmount',
        ] as const) {
          sum[key] = sum[key].add(part[key]);
        }
      }
      expect(String(total)).toBe(String(line.total));
    },
  );
});

describe('weighted average cost', () => {
  it('weighs old and new pieces, and takes returns out at their own cost', () => {
    const after = nextAverage(d(10), 10, 10, d(20));
    expect(String(after)).toBe('15');
    expect(String(nextAverage(after, 20, -10, d(20)))).toBe('10');
    expect(String(nextAverage(d(10), 3, 1, d('10.01')))).toBe('10.0025');
  });

  it('keeps a usable cost when the stock ends or is below zero', () => {
    expect(String(nextAverage(d(10), 0, 5, d(12)))).toBe('12');
    expect(String(nextAverage(d(10), -4, 5, d(12)))).toBe('12');
    expect(String(nextAverage(d(10), 5, -5, d(12)))).toBe('10');
    // Most pieces were sold at a lower average before the dear ones go back.
    expect(String(nextAverage(d(5), 11, -10, d(20)))).toBe('5');
  });
});
