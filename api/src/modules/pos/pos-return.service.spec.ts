import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { PosPaymentMethod, PosSaleStatus, Prisma } from '@prisma/client';
import { PosReturnService } from './pos-return.service';

function money(v: string) {
  return new Prisma.Decimal(v);
}

describe('PosReturnService', () => {
  const prisma = {
    posReturn: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    posSale: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    posPayment: {
      update: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const inventory = {
    commitReturnInTransaction: jest.fn().mockResolvedValue({}),
  };

  const accounting = {
    recordIfAbsent: jest.fn().mockResolvedValue({ created: true }),
  };

  const audit = { log: jest.fn() };

  const service = new PosReturnService(
    prisma as never,
    inventory as never,
    accounting as never,
    audit as never,
  );

  const cashier = {
    id: 'cashier-1',
    email: 'c@t.com',
    firstName: 'Kas',
    lastName: 'İyer',
    phone: null,
    userType: 'INDIVIDUAL' as const,
    status: 'ACTIVE' as const,
    roles: ['POS_CASHIER'],
    permissions: ['pos.read', 'pos.sell', 'pos.refund'],
  };

  const noRefund = {
    ...cashier,
    permissions: ['pos.read', 'pos.sell'],
  };

  function baseSale(
    overrides?: Partial<{
      status: PosSaleStatus;
      customerId: string | null;
      returns: unknown[];
    }>,
  ) {
    return {
      id: 'sale-1',
      userId: 'cashier-1',
      saleNumber: 'POS-20260923-000001',
      status: overrides?.status ?? PosSaleStatus.COMPLETED,
      currency: 'TRY',
      customerId: overrides?.customerId ?? null,
      grandTotal: money('200.00'),
      items: [
        {
          id: 'item-1',
          productId: 'p1',
          productName: 'Cola',
          sku: 'COLA',
          quantity: 5,
          lineTotal: money('100.00'),
        },
        {
          id: 'item-2',
          productId: 'p2',
          productName: 'Ekmek',
          sku: 'EKM',
          quantity: 2,
          lineTotal: money('100.00'),
        },
      ],
      payments: [
        {
          id: 'pay-1',
          method: PosPaymentMethod.CASH,
          amount: money('200.00'),
        },
      ],
      returns: overrides?.returns ?? [],
    };
  }

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.posReturn.findUnique.mockResolvedValue(null);
  });

  it('rejects unauthorized return', async () => {
    await expect(
      service.createReturn(
        'sale-1',
        { items: [{ saleItemId: 'item-1', quantity: 1 }] },
        noRefund,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects zero quantity', async () => {
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          $executeRaw: jest.fn(),
          posReturn: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn(),
          },
          posSale: {
            findUnique: jest.fn().mockResolvedValue(baseSale()),
            update: jest.fn(),
          },
          posPayment: { update: jest.fn() },
        };
        return Promise.resolve(fn(tx));
      },
    );
    await expect(
      service.createReturn(
        'sale-1',
        { items: [{ saleItemId: 'item-1', quantity: 0 }] },
        cashier,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects over-return', async () => {
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          $executeRaw: jest.fn(),
          posReturn: { findUnique: jest.fn().mockResolvedValue(null) },
          posSale: {
            findUnique: jest.fn().mockResolvedValue(baseSale()),
            update: jest.fn(),
          },
          posPayment: { update: jest.fn() },
        };
        return Promise.resolve(fn(tx));
      },
    );
    await expect(
      service.createReturn(
        'sale-1',
        { items: [{ saleItemId: 'item-1', quantity: 99 }] },
        cashier,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('partial return restocks and does not set REFUNDED', async () => {
    const created = {
      id: 'ret-1',
      saleId: 'sale-1',
      userId: 'cashier-1',
      currency: 'TRY',
      totalAmount: money('20.00'),
      reason: null,
      note: null,
      createdAt: new Date(),
      items: [
        {
          id: 'ri-1',
          saleItemId: 'item-1',
          productId: 'p1',
          productName: 'Cola',
          sku: 'COLA',
          quantity: 1,
          lineRefund: money('20.00'),
          restocked: true,
        },
      ],
      payments: [
        { id: 'rp-1', method: PosPaymentMethod.CASH, amount: money('20.00') },
      ],
      sale: {
        id: 'sale-1',
        saleNumber: 'POS-20260923-000001',
        status: PosSaleStatus.COMPLETED,
      },
    };

    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          $executeRaw: jest.fn(),
          posReturn: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue(created),
          },
          posSale: {
            findUnique: jest.fn().mockResolvedValue(baseSale()),
            update: jest.fn(),
          },
          posPayment: { update: jest.fn() },
        };
        return Promise.resolve(fn(tx));
      },
    );

    const result = await service.createReturn(
      'sale-1',
      { items: [{ saleItemId: 'item-1', quantity: 1 }] },
      cashier,
      'idem-1',
    );

    expect(result.totalAmount).toBe('20.00');
    expect(inventory.commitReturnInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      'p1',
      1,
      expect.objectContaining({
        referenceType: 'POS_SALE',
        referenceId: 'ri-1',
      }),
    );
    expect(result.saleStatus).toBe(PosSaleStatus.COMPLETED);

    // Damaged goods: refunded, but not put back.
    inventory.commitReturnInTransaction.mockClear();
    created.items[0].restocked = false;
    await service.createReturn(
      'sale-1',
      { items: [{ saleItemId: 'item-1', quantity: 1, restock: false }] },
      cashier,
    );
    expect(inventory.commitReturnInTransaction).not.toHaveBeenCalled();

    await expect(
      service.createReturn(
        'sale-1',
        {
          items: [
            { saleItemId: 'item-1', quantity: 1, restock: false },
            { saleItemId: 'item-1', quantity: 1 },
          ],
        },
        cashier,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('full return sets REFUNDED and posts accounting for customer', async () => {
    const created = {
      id: 'ret-full',
      saleId: 'sale-1',
      userId: 'cashier-1',
      currency: 'TRY',
      totalAmount: money('200.00'),
      reason: null,
      note: null,
      createdAt: new Date(),
      items: [
        {
          id: 'ri-1',
          saleItemId: 'item-1',
          productId: 'p1',
          productName: 'Cola',
          sku: 'COLA',
          quantity: 5,
          lineRefund: money('100.00'),
        },
        {
          id: 'ri-2',
          saleItemId: 'item-2',
          productId: 'p2',
          productName: 'Ekmek',
          sku: 'EKM',
          quantity: 2,
          lineRefund: money('100.00'),
        },
      ],
      payments: [
        {
          id: 'rp-1',
          method: PosPaymentMethod.CASH,
          amount: money('200.00'),
        },
      ],
      sale: {
        id: 'sale-1',
        saleNumber: 'POS-20260923-000001',
        status: PosSaleStatus.COMPLETED,
      },
    };

    const saleUpdate = jest.fn();
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          $executeRaw: jest.fn(),
          posReturn: {
            findUnique: jest.fn().mockResolvedValue(null),
            create: jest.fn().mockResolvedValue(created),
          },
          posSale: {
            findUnique: jest
              .fn()
              .mockResolvedValue(baseSale({ customerId: 'cust-1' })),
            update: saleUpdate,
          },
          posPayment: { update: jest.fn() },
        };
        return Promise.resolve(fn(tx));
      },
    );

    await service.createReturn(
      'sale-1',
      {
        items: [
          { saleItemId: 'item-1', quantity: 5 },
          { saleItemId: 'item-2', quantity: 2 },
        ],
      },
      cashier,
    );

    expect(saleUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: PosSaleStatus.REFUNDED },
      }),
    );
    expect(accounting.recordIfAbsent).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'REVERSAL:POS_RETURN:ret-full',
        type: 'PAYMENT',
      }),
    );
    expect(accounting.recordIfAbsent).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'REFUND:POS:rp-1',
        type: 'REFUND',
      }),
    );
  });

  it('idempotency key returns existing', async () => {
    prisma.posReturn.findUnique.mockResolvedValue({
      id: 'ret-1',
      saleId: 'sale-1',
      userId: 'cashier-1',
      currency: 'TRY',
      totalAmount: money('20.00'),
      reason: null,
      note: null,
      createdAt: new Date(),
      items: [{ saleItemId: 'item-1', quantity: 1, lineRefund: money('20') }],
      payments: [],
      sale: {
        saleNumber: 'POS-20260923-000001',
        status: PosSaleStatus.COMPLETED,
      },
    });

    const result = await service.createReturn(
      'sale-1',
      { items: [{ saleItemId: 'item-1', quantity: 1 }] },
      cashier,
      'same-key',
    );
    expect(result.id).toBe('ret-1');
    await expect(
      service.createReturn(
        'sale-1',
        { items: [{ saleItemId: 'item-1', quantity: 2 }] },
        cashier,
        'same-key',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects second full return', async () => {
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          $executeRaw: jest.fn(),
          posReturn: { findUnique: jest.fn().mockResolvedValue(null) },
          posSale: {
            findUnique: jest
              .fn()
              .mockResolvedValue(baseSale({ status: PosSaleStatus.REFUNDED })),
            update: jest.fn(),
          },
          posPayment: { update: jest.fn() },
        };
        return Promise.resolve(fn(tx));
      },
    );

    await expect(
      service.createReturn(
        'sale-1',
        { items: [{ saleItemId: 'item-1', quantity: 1 }] },
        cashier,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('several returns of one sale', () => {
    type Return = {
      items: {
        saleItemId: string;
        quantity: number;
        lineRefund: Prisma.Decimal;
      }[];
      payments: { method: PosPaymentMethod; amount: Prisma.Decimal }[];
    };
    const sale = (
      payments: [PosPaymentMethod, string][],
      items: [number, string][] = [[2, '100.00']],
    ) => {
      const row = {
        ...baseSale(),
        items: items.map(([quantity, lineTotal], i) => ({
          id: `item-${i + 1}`,
          productId: `p${i + 1}`,
          productName: 'Ürün',
          sku: 'U',
          quantity,
          lineTotal: money(lineTotal),
        })),
        payments: payments.map(([method, amount], i) => ({
          id: `pay-${i + 1}`,
          method,
          amount: money(amount),
          status: 'COMPLETED',
        })),
        returns: [] as Return[],
      };
      prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
        Promise.resolve(
          fn({
            $executeRaw: jest.fn(),
            posSale: {
              findUnique: () => Promise.resolve(row),
              update: ({ data }: { data: { status: PosSaleStatus } }) =>
                Promise.resolve(Object.assign(row, data)),
            },
            posPayment: {
              update: (args: { where: { id: string }; data: object }) =>
                Promise.resolve(
                  Object.assign(
                    row.payments.find((p) => p.id === args.where.id)!,
                    args.data,
                  ),
                ),
            },
            posReturn: {
              findUnique: () => Promise.resolve(null),
              create: ({
                data,
              }: {
                data: { items: { create: [] }; payments: { create: [] } };
              }) => {
                const created = {
                  ...data,
                  id: `ret-${row.returns.length + 1}`,
                  createdAt: new Date(),
                  items: data.items.create,
                  payments: data.payments.create,
                  sale: { saleNumber: row.saleNumber, status: row.status },
                };
                row.returns.push(created);
                return Promise.resolve(created);
              },
            },
          }),
        ),
      );
      return row;
    };
    const giveBack = (quantity: number, saleItemId = 'item-1') =>
      service.createReturn(
        'sale-1',
        { items: [{ saleItemId, quantity }] },
        cashier,
      );
    const { CARD, CASH } = PosPaymentMethod;

    it('two card payments of 50: both halves come back, one payment each', async () => {
      const row = sale([
        [CARD, '50.00'],
        [CARD, '50.00'],
      ]);
      expect((await giveBack(1)).totalAmount).toBe('50.00');
      expect(row.payments.map((p) => p.status)).toEqual([
        'REFUNDED',
        'COMPLETED',
      ]);
      expect(row.status).toBe(PosSaleStatus.COMPLETED);

      expect((await giveBack(1)).totalAmount).toBe('50.00');
      expect(row.payments.map((p) => p.status)).toEqual([
        'REFUNDED',
        'REFUNDED',
      ]);
      expect(row.status).toBe(PosSaleStatus.REFUNDED);
      await expect(giveBack(1)).rejects.toBeInstanceOf(BadRequestException);
    });

    it('a payment that is covered in part stays COMPLETED', async () => {
      const row = sale(
        [
          [CARD, '60.00'],
          [CARD, '40.00'],
        ],
        [[4, '100.00']],
      );
      await giveBack(2);
      expect(row.payments.map((p) => p.status)).toEqual([
        'COMPLETED',
        'COMPLETED',
      ]);
      await giveBack(1);
      expect(row.payments[0].status).toBe('REFUNDED');
      expect(row.payments[1].status).toBe('COMPLETED');
    });

    it('mixed methods: refunds never exceed what each method paid', async () => {
      const row = sale(
        [
          [CARD, '50.00'],
          [CASH, '30.00'],
          [CARD, '20.00'],
        ],
        [[10, '100.00']],
      );
      for (let i = 0; i < 10; i += 1) await giveBack(1);
      const total = (method: PosPaymentMethod) =>
        row.returns
          .flatMap((r) => r.payments)
          .filter((p) => p.method === method)
          .reduce((sum, p) => sum.add(p.amount), money('0'))
          .toFixed(2);
      expect([total(CARD), total(CASH)]).toEqual(['70.00', '30.00']);
      expect(row.status).toBe(PosSaleStatus.REFUNDED);
    });

    it('rounded slices never pass the line total; a line of 0 can be returned', async () => {
      const row = sale(
        [[CASH, '0.02']],
        [
          [4, '0.02'],
          [1, '0.00'],
        ],
      );
      for (let i = 0; i < 4; i += 1) await giveBack(1);
      expect((await giveBack(1, 'item-2')).totalAmount).toBe('0.00');
      const refunds = row.returns.flatMap((r) => r.items);
      expect(refunds.every((i) => !i.lineRefund.isNegative())).toBe(true);
      expect(
        refunds.reduce((s, i) => s.add(i.lineRefund), money('0')).toFixed(2),
      ).toBe('0.02');
      expect(row.status).toBe(PosSaleStatus.REFUNDED);
    });

    it("hides another cashier's sale, not from a manager", async () => {
      sale([[CASH, '100.00']]).userId = 'someone-else';
      await expect(giveBack(1)).rejects.toBeInstanceOf(NotFoundException);
      const manager = {
        ...cashier,
        permissions: [...cashier.permissions, 'pos.register'],
      };
      await expect(
        service.createReturn(
          'sale-1',
          { items: [{ saleItemId: 'item-1', quantity: 1 }] },
          manager,
        ),
      ).resolves.toMatchObject({ totalAmount: '50.00' });
    });
  });

  it('missing sale → 404', async () => {
    prisma.$transaction.mockImplementation(
      async (fn: (tx: unknown) => unknown) => {
        const tx = {
          $executeRaw: jest.fn(),
          posReturn: { findUnique: jest.fn().mockResolvedValue(null) },
          posSale: {
            findUnique: jest.fn().mockResolvedValue(null),
            update: jest.fn(),
          },
          posPayment: { update: jest.fn() },
        };
        return Promise.resolve(fn(tx));
      },
    );
    await expect(
      service.createReturn(
        'missing',
        { items: [{ saleItemId: 'item-1', quantity: 1 }] },
        cashier,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
