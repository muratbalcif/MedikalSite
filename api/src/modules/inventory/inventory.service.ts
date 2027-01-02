import {
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { InventoryTransactionType, Prisma } from '@prisma/client';
import {
  PaginatedResponseDto,
  PaginationQueryDto,
  buildPaginatedResponse,
} from '../../common/dto/pagination.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  BulkStockDto,
  BulkStockResultDto,
  CriticalInventoryItemDto,
  InventoryResponseDto,
  InventoryTransactionResponseDto,
  PublicStockDto,
} from './dto/inventory.dto';

type InventoryRow = {
  id: string;
  productId: string;
  warehouseId: string;
  quantity: number;
  reservedQuantity: number;
  minimumQuantity: number;
};

/** Created by the warehouse migration; also the column default. */
export const FIRST_WAREHOUSE_ID = '00000000-0000-4000-8000-000000000001';

/** Web orders, imports and callers that name no warehouse use this one. */
export async function defaultWarehouseId(
  db: Prisma.TransactionClient,
): Promise<string> {
  const warehouse = await db.warehouse.findFirst({
    where: { isDefault: true },
    select: { id: true },
  });
  return warehouse?.id ?? FIRST_WAREHOUSE_ID;
}

/**
 * Every transaction that changes stock of several products takes them in this
 * order. Otherwise two of them can wait for each other's rows (deadlock).
 */
export const STOCK_LOCK_ORDER = {
  productId: 'asc',
} satisfies Prisma.OrderItemOrderByWithRelationInput;

export const inLockOrder = <T extends { productId: string | null }>(
  rows: T[],
): T[] =>
  [...rows].sort((a, b) =>
    (a.productId ?? '') < (b.productId ?? '') ? -1 : 1,
  );

/** Cost changes at the fourth decimal; a stock that ends keeps its last average. */
export function nextAverage(
  average: Prisma.Decimal,
  stock: number,
  delta: number,
  cost: Prisma.Decimal,
): Prisma.Decimal {
  const before = Math.max(stock, 0);
  const after = before + delta;
  if (after <= 0) return average;
  const value = average.mul(before).add(cost.mul(delta));
  return value.isNegative() ? average : value.div(after).toDecimalPlaces(4);
}

/** Relation filter: the stock the web store sells. */
export const WEB_STOCK = {
  where: { warehouse: { isDefault: true } },
} satisfies Prisma.Product$inventoriesArgs;

export type MovementOptions = {
  note?: string;
  createdBy?: string;
  referenceType?: string;
  referenceId?: string;
  documentNumber?: string;
  unitCost?: number | Prisma.Decimal;
  /** Omitted: where the earlier movement of this sale was, or the default. */
  warehouseId?: string;
};

type StockChangeOptions = MovementOptions & {
  type?: InventoryTransactionType;
  /** Written together with the stock change, or not at all. */
  also?: (tx: Prisma.TransactionClient) => Promise<void>;
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(forwardRef(() => NotificationsService))
    private readonly notificationsService?: NotificationsService,
  ) {}

  toResponse(inventory: InventoryRow): InventoryResponseDto {
    return {
      id: inventory.id,
      productId: inventory.productId,
      quantity: inventory.quantity,
      reservedQuantity: inventory.reservedQuantity,
      availableQuantity: inventory.quantity - inventory.reservedQuantity,
      minimumQuantity: inventory.minimumQuantity,
    };
  }

  toPublicStock(inventory: InventoryRow | null): PublicStockDto {
    const availableQuantity = inventory
      ? inventory.quantity - inventory.reservedQuantity
      : 0;
    return {
      available: availableQuantity > 0,
      quantity: Math.max(availableQuantity, 0),
    };
  }

  async ensureInventory(
    productId: string,
    minimumQuantity = 0,
  ): Promise<InventoryResponseDto> {
    const warehouseId = await defaultWarehouseId(this.prisma);
    const inventory = await this.prisma.inventory.upsert({
      where: { productId_warehouseId: { productId, warehouseId } },
      update: {},
      create: {
        productId,
        warehouseId,
        quantity: 0,
        reservedQuantity: 0,
        minimumQuantity,
      },
    });
    return this.toResponse(inventory);
  }

  private async find(productId: string, warehouseId?: string) {
    return this.prisma.inventory.findUnique({
      where: {
        productId_warehouseId: {
          productId,
          warehouseId: warehouseId ?? (await defaultWarehouseId(this.prisma)),
        },
      },
    });
  }

  async getInventory(
    productId: string,
    warehouseId?: string,
  ): Promise<InventoryResponseDto> {
    const inventory = await this.find(productId, warehouseId);
    if (!inventory) {
      throw new NotFoundException('Inventory not found');
    }
    return this.toResponse(inventory);
  }

  async getAvailableQuantity(
    productId: string,
    warehouseId?: string,
  ): Promise<number> {
    const inventory = await this.find(productId, warehouseId);
    if (!inventory) {
      return 0;
    }
    return inventory.quantity - inventory.reservedQuantity;
  }

  /** Locks the row and reads what web orders can still reserve. */
  async lockAvailable(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<number> {
    const warehouseId = await defaultWarehouseId(tx);
    await this.lockInventory(tx, productId, warehouseId);
    const inventory = await tx.inventory.findUnique({
      where: { productId_warehouseId: { productId, warehouseId } },
    });
    return inventory ? inventory.quantity - inventory.reservedQuantity : 0;
  }

  async findAll(
    query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<InventoryResponseDto>> {
    const where = { warehouseId: await defaultWarehouseId(this.prisma) };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.inventory.count({ where }),
      this.prisma.inventory.findMany({
        where,
        include: {
          product: { select: { sku: true, name: true } },
        },
        orderBy: { updatedAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return buildPaginatedResponse(
      items.map((item) => ({
        ...this.toResponse(item),
        product: item.product,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async findCritical(): Promise<CriticalInventoryItemDto[]> {
    const warehouseId = await defaultWarehouseId(this.prisma);
    const rows = await this.prisma.$queryRaw<
      Array<{
        productId: string;
        sku: string;
        name: string;
        quantity: number;
        reservedQuantity: number;
        minimumQuantity: number;
      }>
    >`
      SELECT
        i."productId",
        p.sku,
        p.name,
        i.quantity,
        i."reservedQuantity",
        i."minimumQuantity"
      FROM inventories i
      INNER JOIN products p ON p.id = i."productId"
      WHERE i."warehouseId" = ${warehouseId}::uuid
        AND (i.quantity - i."reservedQuantity") <= i."minimumQuantity"
      ORDER BY (i.quantity - i."reservedQuantity") ASC, p.sku ASC
    `;

    return rows.map((row) => ({
      productId: row.productId,
      sku: row.sku,
      name: row.name,
      quantity: row.quantity,
      reservedQuantity: row.reservedQuantity,
      availableQuantity: row.quantity - row.reservedQuantity,
      minimumQuantity: row.minimumQuantity,
    }));
  }

  async getTransactions(
    productId: string,
    query: PaginationQueryDto,
  ): Promise<PaginatedResponseDto<InventoryTransactionResponseDto>> {
    const inventory = await this.find(productId);
    if (!inventory) {
      throw new NotFoundException('Inventory not found');
    }

    const [total, items] = await this.prisma.$transaction([
      this.prisma.inventoryTransaction.count({
        where: { inventoryId: inventory.id },
      }),
      this.prisma.inventoryTransaction.findMany({
        where: { inventoryId: inventory.id },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return buildPaginatedResponse(
      items.map((item) => ({
        id: item.id,
        productId: item.productId,
        type: item.type,
        quantity: item.quantity,
        previousQuantity: item.previousQuantity,
        newQuantity: item.newQuantity,
        note: item.note,
        createdAt: item.createdAt,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async increaseStock(
    productId: string,
    quantity: number,
    options?: StockChangeOptions,
  ): Promise<InventoryResponseDto> {
    return this.changeStock(productId, options, (tx) =>
      this.addStockInTransaction(tx, productId, quantity, {
        type: InventoryTransactionType.STOCK_IN,
        ...options,
      }),
    );
  }

  async decreaseStock(
    productId: string,
    quantity: number,
    options?: StockChangeOptions,
  ): Promise<InventoryResponseDto> {
    return this.changeStock(productId, options, (tx) =>
      this.addStockInTransaction(tx, productId, -quantity, {
        type: InventoryTransactionType.STOCK_OUT,
        ...options,
      }),
    );
  }

  async adjustStock(
    productId: string,
    quantity: number,
    options?: StockChangeOptions,
  ): Promise<InventoryResponseDto> {
    return this.changeStock(productId, options, async (tx) => {
      const inventory = await this.lockForChange(tx, productId, options);
      if (quantity < inventory.reservedQuantity) {
        throw new ConflictException(
          'Adjusted quantity cannot be below reserved quantity',
        );
      }
      return this.write(
        tx,
        inventory,
        InventoryTransactionType.ADJUSTMENT,
        Math.abs(quantity - inventory.quantity),
        { quantity },
        options,
      );
    });
  }

  private async changeStock(
    productId: string,
    options: StockChangeOptions | undefined,
    change: (tx: Prisma.TransactionClient) => Promise<InventoryResponseDto>,
  ): Promise<InventoryResponseDto> {
    const before = await this.getAvailableQuantity(productId);
    const result = await this.prisma.$transaction(async (tx) => {
      const changed = await change(tx);
      await options?.also?.(tx);
      return changed;
    });
    await this.notifyIfBack(productId, before);
    return result;
  }

  /** Customers wait for the web store, which sells from the default warehouse. */
  async notifyIfBack(productId: string, before: number): Promise<void> {
    if (before > 0 || !this.notificationsService) return;
    if ((await this.getAvailableQuantity(productId)) > 0) {
      await this.notificationsService.notifyProductBackInStock(productId);
    }
  }

  /** Same stock change for many products; one that cannot change is reported. */
  async bulkUpdate(
    dto: BulkStockDto,
    createdBy: string,
  ): Promise<BulkStockResultDto> {
    const change = (
      {
        SET: 'adjustStock',
        INCREASE: 'increaseStock',
        DECREASE: 'decreaseStock',
      } as const
    )[dto.operation];
    const failed: BulkStockResultDto['failed'] = [];
    for (const productId of new Set(dto.productIds)) {
      try {
        await this[change](productId, dto.quantity, {
          note: dto.note,
          createdBy,
        });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        failed.push({ productId, message: error.message });
      }
    }
    return {
      updated: new Set(dto.productIds).size - failed.length,
      failed,
    };
  }

  async reserveStock(
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    return this.prisma.$transaction(async (tx) =>
      this.reserveStockInTransaction(tx, productId, quantity, options),
    );
  }

  async releaseStock(
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    return this.prisma.$transaction(async (tx) =>
      this.releaseStockInTransaction(tx, productId, quantity, options),
    );
  }

  async reserveStockInTransaction(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    const inventory = await this.lockForChange(tx, productId, options);
    if (inventory.quantity - inventory.reservedQuantity < quantity) {
      throw new ConflictException('Insufficient stock');
    }
    return this.write(
      tx,
      inventory,
      InventoryTransactionType.RESERVATION,
      quantity,
      { reservedQuantity: inventory.reservedQuantity + quantity },
      options,
    );
  }

  async releaseStockInTransaction(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    const inventory = await this.lockForChange(
      tx,
      productId,
      options,
      InventoryTransactionType.RESERVATION,
    );
    if (inventory.reservedQuantity < quantity) {
      throw new ConflictException('Cannot release more than reserved stock');
    }
    return this.write(
      tx,
      inventory,
      InventoryTransactionType.RELEASE,
      quantity,
      { reservedQuantity: inventory.reservedQuantity - quantity },
      options,
    );
  }

  /**
   * Converts a prior RESERVATION into a SALE:
   * quantity -= sold, reservedQuantity -= sold.
   * Caller must hold/own the surrounding order transaction; this locks inventory.
   * Idempotent when referenceType+referenceId are provided (checks under row lock).
   */
  async commitSaleInTransaction(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    if (quantity <= 0) {
      throw new ConflictException('Sale quantity must be positive');
    }
    const inventory = await this.lockForChange(
      tx,
      productId,
      options,
      InventoryTransactionType.RESERVATION,
    );
    const type = InventoryTransactionType.SALE;
    if (await this.isRecorded(tx, productId, type, options)) {
      return this.toResponse(inventory);
    }
    if (inventory.reservedQuantity < quantity) {
      throw new ConflictException(
        'Cannot commit sale for more than reserved stock',
      );
    }
    if (inventory.quantity < quantity) {
      throw new ConflictException('Insufficient stock');
    }
    return this.write(
      tx,
      inventory,
      type,
      quantity,
      {
        quantity: inventory.quantity - quantity,
        reservedQuantity: inventory.reservedQuantity - quantity,
      },
      options,
    );
  }

  /**
   * POS / günlük satış: decrease on-hand from available stock (no prior reservation).
   * available = quantity - reservedQuantity must be >= sold qty.
   * Idempotent when referenceType+referenceId are provided.
   */
  async sellAvailableInTransaction(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    if (quantity <= 0) {
      throw new ConflictException('Sale quantity must be positive');
    }
    const inventory = await this.lockForChange(tx, productId, options);
    const type = InventoryTransactionType.SALE;
    if (await this.isRecorded(tx, productId, type, options)) {
      return this.toResponse(inventory);
    }
    if (inventory.quantity - inventory.reservedQuantity < quantity) {
      throw new ConflictException('Insufficient stock');
    }
    return this.write(
      tx,
      inventory,
      type,
      quantity,
      { quantity: inventory.quantity - quantity },
      options,
    );
  }

  /**
   * Restocks on-hand quantity after a return (post-SALE), in the warehouse the
   * goods were sold from. reservedQuantity unchanged.
   * Idempotent when referenceType+referenceId are provided (checks under row lock).
   */
  async commitReturnInTransaction(
    tx: Prisma.TransactionClient,
    productId: string,
    quantity: number,
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    if (quantity <= 0) {
      throw new ConflictException('Return quantity must be positive');
    }
    const inventory = await this.lockForChange(
      tx,
      productId,
      options,
      InventoryTransactionType.SALE,
    );
    const type = InventoryTransactionType.RETURN;
    if (await this.isRecorded(tx, productId, type, options)) {
      return this.toResponse(inventory);
    }
    return this.write(
      tx,
      inventory,
      type,
      quantity,
      { quantity: inventory.quantity + quantity },
      options,
    );
  }

  /** Adds (or with a negative delta takes) stock inside a running transaction. */
  async addStockInTransaction(
    tx: Prisma.TransactionClient,
    productId: string,
    delta: number,
    options: MovementOptions & { type?: InventoryTransactionType },
  ): Promise<InventoryResponseDto> {
    const inventory = await this.lockForChange(tx, productId, options);
    const quantity = inventory.quantity + delta;
    if (quantity < 0) {
      throw new ConflictException('Insufficient stock');
    }
    if (delta < 0 && quantity < inventory.reservedQuantity) {
      throw new ConflictException('Stock cannot fall below reserved quantity');
    }
    return this.write(
      tx,
      inventory,
      options.type ??
        (delta < 0
          ? InventoryTransactionType.STOCK_OUT
          : InventoryTransactionType.STOCK_IN),
      Math.abs(delta),
      { quantity },
      options,
    );
  }

  private async averageCost(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<Prisma.Decimal | undefined> {
    const cost = await tx.productCost.findUnique({ where: { productId } });
    return cost?.averageCost;
  }

  /**
   * Moving weighted average over all warehouses, without VAT. Call it before
   * the stock change of the same product: the cost row is always locked before
   * the stock row. A negative delta takes goods back out at their own cost.
   */
  async changeCost(
    tx: Prisma.TransactionClient,
    productId: string,
    delta: number,
    unitCost: number | Prisma.Decimal,
  ): Promise<void> {
    const cost = new Prisma.Decimal(unitCost);
    if (delta > 0) {
      // The first cost also counts for older pieces, whose cost is unknown.
      await tx.$executeRaw`
        INSERT INTO product_costs ("productId", "averageCost", "lastCost", "updatedAt")
        VALUES (${productId}::uuid, ${cost}, ${cost}, now() AT TIME ZONE 'UTC')
        ON CONFLICT DO NOTHING`;
    }
    await tx.$queryRaw`
      SELECT 1 FROM product_costs WHERE "productId" = ${productId}::uuid FOR UPDATE`;
    const current = await tx.productCost.findUnique({ where: { productId } });
    if (!current) return;
    const { _sum } = await tx.inventory.aggregate({
      where: { productId },
      _sum: { quantity: true },
    });
    await tx.productCost.update({
      where: { productId },
      data: {
        averageCost: nextAverage(
          current.averageCost,
          _sum.quantity ?? 0,
          delta,
          cost,
        ),
        ...(delta > 0 ? { lastCost: cost } : {}),
      },
    });
  }

  /** Locks the stock row; the caller reads and writes it until commit. */
  async lockForChange(
    tx: Prisma.TransactionClient,
    productId: string,
    options?: MovementOptions,
    /** Movement of the same reference that tells the warehouse. */
    after?: InventoryTransactionType,
  ): Promise<InventoryRow> {
    let warehouseId = options?.warehouseId;
    if (!warehouseId && after && options?.referenceId) {
      const earlier = await tx.inventoryTransaction.findFirst({
        where: {
          productId,
          type: after,
          referenceType: options.referenceType,
          referenceId: options.referenceId,
        },
        select: { inventory: { select: { warehouseId: true } } },
      });
      warehouseId = earlier?.inventory?.warehouseId;
    }
    warehouseId ??= await defaultWarehouseId(tx);
    await this.lockInventory(tx, productId, warehouseId);
    return this.getOrCreateLocked(tx, productId, warehouseId);
  }

  private async isRecorded(
    tx: Prisma.TransactionClient,
    productId: string,
    type: InventoryTransactionType,
    options?: MovementOptions,
  ): Promise<boolean> {
    if (!options?.referenceType || !options.referenceId) return false;
    const existing = await tx.inventoryTransaction.findFirst({
      where: {
        productId,
        type,
        referenceType: options.referenceType,
        referenceId: options.referenceId,
      },
    });
    return existing !== null;
  }

  /** The only place that changes a stock row: always with its movement. */
  private async write(
    tx: Prisma.TransactionClient,
    inventory: InventoryRow,
    type: InventoryTransactionType,
    quantity: number,
    next: { quantity?: number; reservedQuantity?: number },
    options?: MovementOptions,
  ): Promise<InventoryResponseDto> {
    const updated = await tx.inventory.update({
      where: { id: inventory.id },
      data: next,
    });
    // RESERVATION and RELEASE record the reserved quantity, others the stock.
    const counts =
      next.quantity === undefined ? 'reservedQuantity' : 'quantity';
    try {
      await tx.inventoryTransaction.create({
        data: {
          productId: inventory.productId,
          inventoryId: inventory.id,
          type,
          quantity,
          previousQuantity: inventory[counts],
          newQuantity: next[counts] ?? inventory[counts],
          unitCost:
            options?.unitCost ??
            (type === InventoryTransactionType.SALE
              ? await this.averageCost(tx, inventory.productId)
              : undefined),
          documentNumber: options?.documentNumber,
          note: options?.note,
          createdBy: options?.createdBy,
          referenceType: options?.referenceType,
          referenceId: options?.referenceId,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // Another transaction recorded the same movement first. Throwing rolls
        // the quantity of this one back.
        throw new ConflictException('Stock movement already committed');
      }
      throw error;
    }

    const before = inventory.quantity - inventory.reservedQuantity;
    const available =
      (next.quantity ?? inventory.quantity) -
      (next.reservedQuantity ?? inventory.reservedQuantity);
    if (
      before > inventory.minimumQuantity &&
      available <= inventory.minimumQuantity
    ) {
      await this.notificationsService?.enqueueCriticalStock(tx, {
        productId: inventory.productId,
        warehouseId: inventory.warehouseId,
        available,
      });
    }
    return this.toResponse(updated);
  }

  private async lockInventory(
    tx: Prisma.TransactionClient,
    productId: string,
    warehouseId: string,
  ): Promise<void> {
    await tx.$queryRaw`
      SELECT id
      FROM inventories
      WHERE "productId" = ${productId}::uuid
        AND "warehouseId" = ${warehouseId}::uuid
      FOR UPDATE
    `;
  }

  private async getOrCreateLocked(
    tx: Prisma.TransactionClient,
    productId: string,
    warehouseId: string,
  ): Promise<InventoryRow> {
    const where = { productId_warehouseId: { productId, warehouseId } };
    const existing = await tx.inventory.findUnique({ where });
    if (existing) {
      return existing;
    }

    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    // Two first entries at once: the second waits and finds the first's row.
    await tx.inventory.createMany({
      data: [{ productId, warehouseId }],
      skipDuplicates: true,
    });
    await this.lockInventory(tx, productId, warehouseId);
    return tx.inventory.findUniqueOrThrow({ where });
  }
}
