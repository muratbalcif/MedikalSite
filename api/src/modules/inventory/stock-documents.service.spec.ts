/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- loosely typed in-memory database */
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { InventoryService } from './inventory.service';
import { StockAccessService } from './stock-access.service';
import { StockDocumentsService } from './stock-documents.service';

type Row = Record<string, any>;

/**
 * Keeps rows in memory and puts them back when a transaction throws. Real row
 * locks and the database constraints are covered by stock.e2e-spec.ts.
 */
function fakeDatabase() {
  const db = {
    stock: [] as Row[],
    moves: [] as Row[],
    transfer: {} as Row,
    count: {} as Row,
    countItems: [] as Row[],
    assigned: [] as string[],
  };
  const warehouses: Row[] = [
    { id: 'A', name: 'Ana', isDefault: true, isActive: true },
    { id: 'B', name: 'Şube', isDefault: false, isActive: true },
    { id: 'C', name: 'Eski', isDefault: false, isActive: false },
  ];
  const at = ({ productId_warehouseId: key }: Row) =>
    db.stock.find(
      (row) =>
        row.productId === key.productId && row.warehouseId === key.warehouseId,
    );
  const has = (row: Row, where: Row) =>
    Object.entries(where).every(([k, v]) => row[k] === v);
  const copy = (row?: Row) => (row ? { ...row } : null);
  const prisma = {
    warehouse: {
      findFirst: () => Promise.resolve({ id: 'A' }),
      findUnique: ({ where }: Row) =>
        Promise.resolve(warehouses.find((w) => w.id === where.id) ?? null),
    },
    warehouseUser: {
      findMany: () =>
        Promise.resolve(db.assigned.map((warehouseId) => ({ warehouseId }))),
    },
    product: {
      findUnique: () => Promise.resolve({ id: 'p' }),
      findMany: ({ where }: Row) =>
        Promise.resolve(
          (where.id.in as string[]).map((id) => ({ id, name: `Ürün ${id}` })),
        ),
    },
    user: { findMany: () => Promise.resolve([]) },
    inventory: {
      findUnique: ({ where }: Row) => Promise.resolve(copy(at(where))),
      findUniqueOrThrow: ({ where }: Row) => Promise.resolve(copy(at(where))),
      findMany: ({ where }: Row) =>
        Promise.resolve(
          db.stock.filter(
            (row) =>
              row.warehouseId === where.warehouseId &&
              where.productId.in.includes(row.productId),
          ),
        ),
      createMany: ({ data }: Row) => {
        db.stock.push({
          id: `i${db.stock.length}`,
          quantity: 0,
          reservedQuantity: 0,
          minimumQuantity: 0,
          ...data[0],
        });
        return Promise.resolve({});
      },
      update: ({ where, data }: Row) => {
        const row = db.stock.find((entry) => entry.id === where.id)!;
        return Promise.resolve({ ...Object.assign(row, data) });
      },
    },
    // Costs are checked on a real database in purchasing.e2e-spec.
    productCost: { findUnique: () => Promise.resolve(null) },
    inventoryTransaction: {
      create: ({ data }: Row) => Promise.resolve(db.moves.push(data)),
      findMany: ({ where }: Row) =>
        Promise.resolve(
          db.moves
            .filter((row) => has(row, where))
            .map((row) => ({
              ...row,
              inventory: db.stock.find((entry) => entry.id === row.inventoryId),
            })),
        ),
      findFirst: () => Promise.resolve(null),
    },
    stockTransfer: {
      findUnique: () => Promise.resolve(copy(db.transfer)),
      update: ({ data }: Row) =>
        Promise.resolve(Object.assign(db.transfer, data)),
    },
    stockCount: {
      findUnique: () => Promise.resolve(copy(db.count)),
      update: ({ data }: Row) => Promise.resolve(Object.assign(db.count, data)),
    },
    stockCountItem: {
      findMany: () =>
        Promise.resolve(
          db.countItems.map((item) => ({
            ...item,
            product: { name: `Ürün ${item.productId}` },
          })),
        ),
      upsert: ({ create }: Row) => Promise.resolve(db.countItems.push(create)),
      count: () => Promise.resolve(db.countItems.length),
      aggregate: () => Promise.resolve({ _count: 0, _sum: {} }),
    },
    $queryRaw: () => Promise.resolve([]),
    $executeRaw: () => Promise.resolve(0),
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      const before = structuredClone(db);
      try {
        return await run(prisma);
      } catch (error) {
        Object.assign(db, before);
        throw error;
      }
    },
  };
  return { db, prisma };
}

const user = (permissions: string[], roles = ['STOCK_MANAGER']) =>
  ({ id: 'u1', roles, permissions }) as unknown as AuthenticatedUser;
const boss = user(['warehouse.manage']);

describe('StockDocumentsService', () => {
  const setup = () => {
    const { db, prisma } = fakeDatabase();
    const access = new StockAccessService(prisma as never);
    const service = new StockDocumentsService(
      prisma as never,
      new InventoryService(prisma as never),
      access,
      { log: jest.fn() } as never,
    );
    const put = (productId: string, warehouseId: string, quantity: number) =>
      db.stock.push({
        id: `i${db.stock.length}`,
        productId,
        warehouseId,
        quantity,
        reservedQuantity: 0,
        minimumQuantity: 0,
      });
    const left = (productId: string, warehouseId: string) =>
      db.stock.find(
        (row) => row.productId === productId && row.warehouseId === warehouseId,
      )?.quantity as number | undefined;
    return { db, service, access, put, left };
  };

  const entry = (quantity: number, over = {}) => ({
    requestId: 'r1',
    warehouseId: 'A',
    items: [{ productId: 'p1', quantity }],
    ...over,
  });

  it('adds stock with its cost and document, once per request', async () => {
    const { db, service, left } = setup();
    const dto = entry(5, {
      type: 'PURCHASE_IN',
      documentNumber: 'F-1',
      items: [{ productId: 'p1', quantity: 5, unitCost: 12.5 }],
    });
    await service.stockIn(dto, boss);
    await service.stockIn(dto, boss);
    await expect(service.stockIn(entry(6), boss)).rejects.toThrow(
      'daha önce kaydedildi',
    );
    expect(left('p1', 'A')).toBe(5);
    expect(db.moves).toHaveLength(1);
    expect(db.moves[0]).toMatchObject({
      type: 'PURCHASE_IN',
      previousQuantity: 0,
      newQuantity: 5,
      unitCost: 12.5,
      documentNumber: 'F-1',
      createdBy: 'u1',
    });
  });

  it('takes nothing at all when one line is short', async () => {
    const { db, service, put, left } = setup();
    put('p1', 'A', 5);
    put('p2', 'A', 1);
    await expect(
      service.stockOut(
        {
          ...entry(3),
          reason: 'Hasarlı',
          items: [
            { productId: 'p1', quantity: 3 },
            { productId: 'p2', quantity: 2 },
          ],
        },
        boss,
      ),
    ).rejects.toThrow('Yetersiz stok: Ürün p2 (kullanılabilir 1)');
    expect(left('p1', 'A')).toBe(5);
    expect(db.moves).toHaveLength(0);
  });

  it('does not take stock that is reserved for orders', async () => {
    const { db, service, put } = setup();
    put('p1', 'A', 5);
    db.stock[0].reservedQuantity = 4;
    await expect(
      service.stockOut({ ...entry(2), reason: 'Kayıp' }, boss),
    ).rejects.toThrow('kullanılabilir 1');
  });

  it('refuses entries into a closed warehouse', async () => {
    const { service } = setup();
    await expect(
      service.stockIn(entry(1, { warehouseId: 'C' }), boss),
    ).rejects.toThrow('Eski pasif durumda');
  });

  const transfer = (status: string) => ({
    id: 't1',
    number: 7,
    status,
    sourceWarehouseId: 'A',
    targetWarehouseId: 'B',
    items: [{ productId: 'p1', quantity: 4, product: { name: 'Ürün p1' } }],
  });

  it('moves stock on completion, and only once', async () => {
    const { db, service, put, left } = setup();
    put('p1', 'A', 10);
    db.transfer = transfer('APPROVED');
    await service.completeTransfer('t1', boss);
    await expect(service.completeTransfer('t1', boss)).rejects.toThrow(
      'Yalnız onaylı transfer',
    );
    expect([left('p1', 'A'), left('p1', 'B')]).toEqual([6, 4]);
    expect(db.moves.map((move) => move.type)).toEqual([
      'TRANSFER_OUT',
      'TRANSFER_IN',
    ]);
    expect(db.moves[0]).toMatchObject({ note: 'TR-000007', referenceId: 't1' });
  });

  it('a transfer that became short changes neither warehouse', async () => {
    const { db, service, put, left } = setup();
    put('p1', 'A', 3);
    put('p1', 'B', 1);
    db.transfer = transfer('APPROVED');
    await expect(service.completeTransfer('t1', boss)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect([left('p1', 'A'), left('p1', 'B')]).toEqual([3, 1]);
    expect(db.transfer.status).toBe('APPROVED');
    expect(db.moves).toHaveLength(0);
  });

  it('a cancelled transfer moves nothing and stays closed', async () => {
    const { db, service, put } = setup();
    put('p1', 'A', 10);
    db.transfer = transfer('APPROVED');
    await service.cancelTransfer('t1', boss);
    await expect(service.completeTransfer('t1', boss)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(db.moves).toHaveLength(0);
  });

  it('refuses a transfer to the same warehouse', async () => {
    const { service } = setup();
    await expect(
      service.createTransfer(
        {
          sourceWarehouseId: 'A',
          targetWarehouseId: 'A',
          items: [{ productId: 'p1', quantity: 1 }],
        },
        boss,
      ),
    ).rejects.toThrow('aynı olamaz');
  });

  it('keeps what was sold between counting and completing', async () => {
    const { db, service, put, left } = setup();
    put('p1', 'A', 10);
    db.count = { id: 'c1', number: 3, warehouseId: 'A', status: 'IN_PROGRESS' };
    const saved = await service.saveCountItems(
      'c1',
      { items: [{ productId: 'p1', countedQuantity: 8 }] },
      boss,
    );
    expect(saved[0]).toMatchObject({ systemQuantity: 10, difference: -2 });

    db.stock[0].quantity = 7; // three were sold meanwhile
    await service.completeCount('c1', boss);
    expect(left('p1', 'A')).toBe(5);
    expect(db.moves).toMatchObject([
      { type: 'STOCK_COUNT_DECREASE', quantity: 2, newQuantity: 5 },
    ]);

    await expect(service.completeCount('c1', boss)).rejects.toThrow(
      'Sayım kapanmış',
    );
    expect(left('p1', 'A')).toBe(5);
  });

  describe('warehouse access', () => {
    it('limits a keeper to the default or the assigned warehouses', async () => {
      const { db, service, access } = setup();
      const keeper = user(['stock.update']);
      const toB = entry(1, { warehouseId: 'B' });
      await expect(service.stockIn(toB, keeper)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      db.assigned = ['B'];
      await service.stockIn(toB, keeper);
      await expect(
        service.stockIn(entry(1, { requestId: 'r2' }), keeper),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(await access.scope(boss)).toBeNull();
    });

    it('keeps cashiers out of the stock screens', async () => {
      const { access } = setup();
      await expect(
        access.scope(user(['stock.read', 'pos.sell'], ['POS_CASHIER'])),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
