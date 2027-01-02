import { ConflictException } from '@nestjs/common';
import { InventoryService } from './inventory.service';

describe('InventoryService', () => {
  const prisma = {
    warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'w1' }) },
    inventory: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
    },
    productCost: { findUnique: jest.fn(() => Promise.resolve(null)) },
    inventoryTransaction: {
      create: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    product: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
  };

  const service = new InventoryService(prisma as never);

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return (arg as (tx: typeof prisma) => Promise<unknown>)(prisma);
      }
      return Promise.all(arg as Promise<unknown>[]);
    });
    prisma.$queryRaw.mockResolvedValue([]);
  });

  it('increases stock and writes transaction', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 5,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });
    prisma.inventory.update.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 8,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });

    const result = await service.increaseStock('p1', 3, { note: 'restock' });

    expect(result.quantity).toBe(8);
    expect(result.availableQuantity).toBe(7);
    expect(prisma.inventoryTransaction.create).toHaveBeenCalledTimes(1);
  });

  it('rejects decrease below zero', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 2,
      reservedQuantity: 0,
      minimumQuantity: 0,
    });

    await expect(service.decreaseStock('p1', 3)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('reserves stock and reduces availability', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 2,
      minimumQuantity: 0,
    });
    prisma.inventory.update.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 5,
      minimumQuantity: 0,
    });

    const result = await service.reserveStock('p1', 3);
    expect(result.reservedQuantity).toBe(5);
    expect(result.availableQuantity).toBe(5);
    expect(prisma.inventoryTransaction.create).toHaveBeenCalledTimes(1);
  });

  it('rejects insufficient reservation', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 4,
      reservedQuantity: 2,
      minimumQuantity: 0,
    });

    await expect(service.reserveStock('p1', 3)).rejects.toThrow(
      'Insufficient stock',
    );
  });

  it('releases reserved stock', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 4,
      minimumQuantity: 0,
    });
    prisma.inventory.update.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });

    const result = await service.releaseStock('p1', 3);
    expect(result.reservedQuantity).toBe(1);
    expect(result.availableQuantity).toBe(9);
  });

  it('rejects release below zero reserved', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });

    await expect(service.releaseStock('p1', 2)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('commits sale decreasing quantity and reservedQuantity', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 4,
      minimumQuantity: 0,
    });
    prisma.inventory.update.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 7,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });
    prisma.inventoryTransaction.findFirst.mockResolvedValue(null);

    const result = await service.commitSaleInTransaction(
      prisma as never,
      'p1',
      3,
      { referenceType: 'ORDER', referenceId: 'o1' },
    );

    expect(result.quantity).toBe(7);
    expect(result.reservedQuantity).toBe(1);
    expect(prisma.inventory.update).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { quantity: 7, reservedQuantity: 1 },
    });
    expect(prisma.inventoryTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'SALE',
          quantity: 3,
          previousQuantity: 10,
          newQuantity: 7,
          referenceType: 'ORDER',
          referenceId: 'o1',
        }),
      }),
    );
  });

  it('is idempotent when SALE already exists for order reference', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 7,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });
    prisma.inventoryTransaction.findFirst.mockResolvedValue({
      id: 'sale-1',
      type: 'SALE',
    });

    const result = await service.commitSaleInTransaction(
      prisma as never,
      'p1',
      3,
      { referenceType: 'ORDER', referenceId: 'o1' },
    );

    expect(result.quantity).toBe(7);
    expect(prisma.inventory.update).not.toHaveBeenCalled();
    expect(prisma.inventoryTransaction.create).not.toHaveBeenCalled();
  });

  it('rejects sale when reserved stock is insufficient', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 1,
      minimumQuantity: 0,
    });
    prisma.inventoryTransaction.findFirst.mockResolvedValue(null);

    await expect(
      service.commitSaleInTransaction(prisma as never, 'p1', 3, {
        referenceType: 'ORDER',
        referenceId: 'o1',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('commits return increasing quantity without changing reservedQuantity', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 7,
      reservedQuantity: 2,
      minimumQuantity: 0,
    });
    prisma.inventory.update.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 2,
      minimumQuantity: 0,
    });
    prisma.inventoryTransaction.findFirst.mockResolvedValue(null);

    const result = await service.commitReturnInTransaction(
      prisma as never,
      'p1',
      3,
      { referenceType: 'ORDER', referenceId: 'o1' },
    );

    expect(result.quantity).toBe(10);
    expect(result.reservedQuantity).toBe(2);
    expect(prisma.inventory.update).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { quantity: 10 },
    });
    expect(prisma.inventoryTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'RETURN',
          quantity: 3,
          previousQuantity: 7,
          newQuantity: 10,
          referenceType: 'ORDER',
          referenceId: 'o1',
        }),
      }),
    );
  });

  it('is idempotent when RETURN already exists for order reference', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 10,
      reservedQuantity: 2,
      minimumQuantity: 0,
    });
    prisma.inventoryTransaction.findFirst.mockResolvedValue({
      id: 'ret-1',
      type: 'RETURN',
    });

    const result = await service.commitReturnInTransaction(
      prisma as never,
      'p1',
      3,
      { referenceType: 'ORDER', referenceId: 'o1' },
    );

    expect(result.quantity).toBe(10);
    expect(prisma.inventory.update).not.toHaveBeenCalled();
    expect(prisma.inventoryTransaction.create).not.toHaveBeenCalled();
  });

  it('supports partial return quantity', async () => {
    prisma.inventory.findUnique.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 7,
      reservedQuantity: 0,
      minimumQuantity: 0,
    });
    prisma.inventory.update.mockResolvedValue({
      id: 'inv-1',
      productId: 'p1',
      quantity: 8,
      reservedQuantity: 0,
      minimumQuantity: 0,
    });
    prisma.inventoryTransaction.findFirst.mockResolvedValue(null);

    await service.commitReturnInTransaction(prisma as never, 'p1', 1, {
      referenceType: 'ORDER',
      referenceId: 'o1',
    });

    expect(prisma.inventory.update).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { quantity: 8 },
    });
    expect(prisma.inventoryTransaction.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: 'RETURN', quantity: 1 }),
      }),
    );
  });
});

describe('InventoryService warehouses', () => {
  const row = (warehouseId: string, over = {}) => ({
    id: `inv-${warehouseId}`,
    productId: 'p1',
    warehouseId,
    quantity: 5,
    reservedQuantity: 2,
    minimumQuantity: 2,
    ...over,
  });
  const setup = (movedIn?: string) => {
    const tx = {
      warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'now' }) },
      inventory: {
        findUnique: jest.fn(
          ({ where }: { where: { productId_warehouseId: Key } }) =>
            Promise.resolve(row(where.productId_warehouseId.warehouseId)),
        ),
        update: jest.fn().mockResolvedValue(row('x')),
      },
      productCost: { findUnique: jest.fn(() => Promise.resolve(null)) },
      inventoryTransaction: {
        create: jest.fn(),
        // First call looks for the earlier movement, the next for a duplicate.
        findFirst: jest
          .fn()
          .mockResolvedValue(null)
          .mockResolvedValueOnce(
            movedIn ? { inventory: { warehouseId: movedIn } } : null,
          ),
      },
      $queryRaw: jest.fn(),
    };
    const notifications = { enqueueCriticalStock: jest.fn() };
    const service = new InventoryService(tx as never, notifications as never);
    return { tx, service, notifications };
  };
  type Key = { productId: string; warehouseId: string };
  const order = { referenceType: 'ORDER', referenceId: 'o1' };

  it('ships and restocks an order where it was reserved, not in a new default', async () => {
    for (const method of [
      'commitSaleInTransaction',
      'releaseStockInTransaction',
      'commitReturnInTransaction',
    ] as const) {
      const { tx, service } = setup('then');
      await service[method](tx as never, 'p1', 1, order);
      expect(tx.inventory.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'inv-then' } }),
      );
    }
  });

  it('warns once when stock falls to the minimum', async () => {
    const { tx, service, notifications } = setup();
    await service.sellAvailableInTransaction(tx as never, 'p1', 1, {
      warehouseId: 'w2',
    });
    expect(notifications.enqueueCriticalStock).toHaveBeenCalledWith(tx, {
      productId: 'p1',
      warehouseId: 'w2',
      available: 2,
    });

    // Already at the minimum: selling more does not warn again.
    notifications.enqueueCriticalStock.mockClear();
    tx.inventory.findUnique.mockResolvedValue(row('w2', { quantity: 4 }));
    await service.sellAvailableInTransaction(tx as never, 'p1', 1, {
      warehouseId: 'w2',
    });
    expect(notifications.enqueueCriticalStock).not.toHaveBeenCalled();
  });
});
