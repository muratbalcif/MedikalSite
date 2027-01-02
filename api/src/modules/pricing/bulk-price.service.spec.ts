import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { adjustPrice, BulkPriceService } from './bulk-price.service';
import type { BulkPriceDto } from './dto/bulk-price.dto';

const price = (
  value: string,
  direction: BulkPriceDto['direction'],
  mode: BulkPriceDto['mode'],
  by: string,
) =>
  adjustPrice(new Prisma.Decimal(value), {
    direction,
    mode,
    value: by,
  }).toFixed(2);

describe('adjustPrice', () => {
  it('applies percent and amount in both directions, rounded to kuruş', () => {
    expect(price('100.00', 'INCREASE', 'PERCENT', '10')).toBe('110.00');
    expect(price('100.00', 'DECREASE', 'PERCENT', '12.5')).toBe('87.50');
    expect(price('99.99', 'INCREASE', 'PERCENT', '7.5')).toBe('107.49');
    expect(price('0.10', 'INCREASE', 'PERCENT', '5')).toBe('0.11');
    expect(price('49.90', 'INCREASE', 'AMOUNT', '5.05')).toBe('54.95');
    expect(price('49.90', 'DECREASE', 'AMOUNT', '5')).toBe('44.90');
  });
});

describe('BulkPriceService scope', () => {
  const findMany = jest.fn();
  const service = new BulkPriceService({
    productPrice: { findMany },
    product: { count: jest.fn() },
  } as never);

  it.each(['PRODUCTS', 'CATEGORY', 'BRAND'] as const)(
    'rejects %s without an id instead of touching every product',
    async (scope) => {
      await expect(
        service.preview({
          direction: 'INCREASE',
          mode: 'PERCENT',
          value: '10',
          scope,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(findMany).not.toHaveBeenCalled();
    },
  );
});
