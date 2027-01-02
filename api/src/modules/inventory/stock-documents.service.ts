import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InventoryTransactionType,
  Prisma,
  StockCountStatus,
  StockTransferStatus,
} from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import {
  CountItemsDto,
  CountItemsQueryDto,
  CountListQueryDto,
  CreateCountDto,
  CreateTransferDto,
  StockAdjustDto,
  StockInDto,
  StockInLineDto,
  StockLimitsDto,
  StockOutDto,
  TransferListQueryDto,
  UpdateTransferDto,
} from './dto/stock.dto';
import {
  inLockOrder,
  InventoryService,
  MovementOptions,
} from './inventory.service';
import { StockAccessService } from './stock-access.service';

const warehouseName = { select: { id: true, name: true, code: true } } as const;
const productName = {
  select: { id: true, name: true, sku: true, barcode: true },
} as const;
const transferInclude = {
  sourceWarehouse: warehouseName,
  targetWarehouse: warehouseName,
  items: { include: { product: productName }, orderBy: { id: 'asc' } },
} satisfies Prisma.StockTransferInclude;

/** A count or transfer may hold many products. */
const LONG = { timeout: 120_000, maxWait: 10_000 };

export const transferNumber = (number: number) =>
  `TR-${String(number).padStart(6, '0')}`;
export const countNumber = (number: number) =>
  `SY-${String(number).padStart(6, '0')}`;

export function productSearch(q?: string): Prisma.ProductWhereInput {
  const text = q?.trim();
  if (!text) return {};
  const contains = { contains: text, mode: 'insensitive' as const };
  return { OR: [{ name: contains }, { sku: contains }, { barcode: text }] };
}

/** Stock entries, transfers and counts. All stock changes go through InventoryService. */
@Injectable()
export class StockDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly access: StockAccessService,
    private readonly audit: AuditService,
  ) {}

  // Entries

  async stockIn(dto: StockInDto, actor: AuthenticatedUser) {
    return this.enter(dto, actor, 1, {
      type: dto.type ?? InventoryTransactionType.STOCK_IN,
      note: dto.description?.trim() || undefined,
    });
  }

  async stockOut(dto: StockOutDto, actor: AuthenticatedUser) {
    return this.enter(dto, actor, -1, {
      type: InventoryTransactionType.STOCK_OUT,
      note: [dto.reason.trim(), dto.description?.trim()]
        .filter(Boolean)
        .join(': '),
    });
  }

  private async enter(
    dto: StockInDto | StockOutDto,
    actor: AuthenticatedUser,
    sign: 1 | -1,
    entry: { type: InventoryTransactionType; note?: string },
  ): Promise<{ changed: number }> {
    await this.access.assert(actor, dto.warehouseId);
    const reference = {
      referenceType: 'STOCK_ENTRY',
      referenceId: dto.requestId,
    };
    const ids = dto.items.map((item) => item.productId);
    await this.tellWaiting(ids, () =>
      this.prisma.$transaction(async (tx) => {
        // Of two equal requests at once the second waits and finds the first.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${dto.requestId}))`;
        const done = await tx.inventoryTransaction.findMany({
          where: reference,
          select: {
            productId: true,
            quantity: true,
            type: true,
            inventory: { select: { warehouseId: true } },
          },
        });
        if (done.length) {
          const same =
            done.length === dto.items.length &&
            done.every(
              (row) =>
                row.type === entry.type &&
                row.inventory.warehouseId === dto.warehouseId &&
                dto.items.some(
                  (item) =>
                    item.productId === row.productId &&
                    item.quantity === row.quantity,
                ),
            );
          if (same) return;
          throw new ConflictException(
            'Bu giriş daha önce kaydedildi. Hareketleri kontrol edip yeni kayıt açın',
          );
        }
        await this.warehouse(tx, dto.warehouseId, sign > 0);
        const names = await this.names(tx, ids);
        for (const line of inLockOrder(dto.items)) {
          const { unitCost } = line as StockInLineDto;
          if (unitCost !== undefined) {
            await this.inventory.changeCost(
              tx,
              line.productId,
              line.quantity,
              unitCost,
            );
          }
          await this.move(
            tx,
            line.productId,
            names.get(line.productId)!,
            sign * line.quantity,
            {
              ...entry,
              ...reference,
              warehouseId: dto.warehouseId,
              createdBy: actor.id,
              documentNumber: dto.documentNumber?.trim() || undefined,
              unitCost,
            },
          );
        }
      }, LONG),
    );
    return { changed: ids.length };
  }

  async adjust(dto: StockAdjustDto, actor: AuthenticatedUser) {
    await this.access.assert(actor, dto.warehouseId);
    await this.warehouse(this.prisma, dto.warehouseId, true);
    return this.inventory.adjustStock(dto.productId, dto.quantity, {
      warehouseId: dto.warehouseId,
      note: dto.description.trim(),
      createdBy: actor.id,
    });
  }

  async setLimits(
    productId: string,
    dto: StockLimitsDto,
    actor: AuthenticatedUser,
  ) {
    await this.access.assert(actor, dto.warehouseId);
    const { minimumQuantity, maximumQuantity = null } = dto;
    if (maximumQuantity !== null && maximumQuantity < minimumQuantity) {
      throw new BadRequestException('Azami stok asgari stoktan az olamaz');
    }
    await this.names(this.prisma, [productId]);
    await this.warehouse(this.prisma, dto.warehouseId, false);
    const limits = { minimumQuantity, maximumQuantity };
    const key = { productId, warehouseId: dto.warehouseId };
    const row = await this.prisma.inventory.upsert({
      where: { productId_warehouseId: key },
      update: limits,
      create: { ...key, ...limits },
    });
    await this.log(actor, 'STOCK_LIMITS_CHANGED', 'Inventory', row.id, limits);
    return row;
  }

  // Transfers

  async listTransfers(query: TransferListQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const where: Prisma.StockTransferWhereInput = {
      status: query.status,
      ...(scope
        ? {
            OR: [
              { sourceWarehouseId: { in: scope } },
              { targetWarehouseId: { in: scope } },
            ],
          }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.stockTransfer.count({ where }),
      this.prisma.stockTransfer.findMany({
        where,
        include: {
          sourceWarehouse: warehouseName,
          targetWarehouse: warehouseName,
          items: { select: { quantity: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return buildPaginatedResponse(
      rows.map(({ items, ...row }) => ({
        ...row,
        referenceNumber: transferNumber(row.number),
        productCount: items.length,
        totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async getTransfer(id: string, actor: AuthenticatedUser) {
    const transfer = await this.prisma.stockTransfer.findUnique({
      where: { id },
      include: transferInclude,
    });
    if (!transfer) throw new NotFoundException('Transfer bulunamadı');
    const scope = await this.access.scope(actor);
    if (
      scope &&
      !scope.includes(transfer.sourceWarehouseId) &&
      !scope.includes(transfer.targetWarehouseId)
    ) {
      throw new NotFoundException('Transfer bulunamadı');
    }
    const stock = await this.prisma.inventory.findMany({
      where: {
        warehouseId: transfer.sourceWarehouseId,
        productId: { in: transfer.items.map((item) => item.productId) },
      },
    });
    const available = new Map(
      stock.map((row) => [row.productId, row.quantity - row.reservedQuantity]),
    );
    const people = await this.people([
      transfer.createdById,
      transfer.approvedById,
      transfer.completedById,
      transfer.cancelledById,
    ]);
    return {
      ...transfer,
      referenceNumber: transferNumber(transfer.number),
      items: transfer.items.map((item) => ({
        ...item,
        availableAtSource: available.get(item.productId) ?? 0,
      })),
      createdBy: people(transfer.createdById),
      approvedBy: people(transfer.approvedById),
      completedBy: people(transfer.completedById),
      cancelledBy: people(transfer.cancelledById),
    };
  }

  async createTransfer(dto: CreateTransferDto, actor: AuthenticatedUser) {
    await this.checkTransfer(this.prisma, dto, actor);
    const transfer = await this.prisma.stockTransfer.create({
      data: {
        sourceWarehouseId: dto.sourceWarehouseId,
        targetWarehouseId: dto.targetWarehouseId,
        status: dto.status,
        description: dto.description?.trim(),
        createdById: actor.id,
        items: { create: dto.items },
      },
    });
    await this.log(
      actor,
      'STOCK_TRANSFER_CREATED',
      'StockTransfer',
      transfer.id,
      { number: transferNumber(transfer.number) },
    );
    return this.getTransfer(transfer.id, actor);
  }

  async updateTransfer(
    id: string,
    dto: UpdateTransferDto,
    actor: AuthenticatedUser,
  ) {
    await this.changeTransfer(
      id,
      actor,
      [StockTransferStatus.DRAFT],
      'Yalnız taslak transfer düzenlenebilir',
      async (tx, transfer) => {
        const next = {
          sourceWarehouseId:
            dto.sourceWarehouseId ?? transfer.sourceWarehouseId,
          targetWarehouseId:
            dto.targetWarehouseId ?? transfer.targetWarehouseId,
          items: dto.items ?? transfer.items,
        };
        await this.checkTransfer(tx, next, actor);
        if (dto.items) {
          await tx.stockTransferItem.deleteMany({ where: { transferId: id } });
        }
        return {
          sourceWarehouseId: next.sourceWarehouseId,
          targetWarehouseId: next.targetWarehouseId,
          status: dto.status,
          description: dto.description?.trim(),
          items: dto.items ? { create: dto.items } : undefined,
        };
      },
    );
    return this.getTransfer(id, actor);
  }

  async approveTransfer(id: string, actor: AuthenticatedUser) {
    await this.changeTransfer(
      id,
      actor,
      [StockTransferStatus.DRAFT, StockTransferStatus.PENDING],
      'Yalnız bekleyen transfer onaylanabilir',
      async (tx, transfer) => {
        await this.checkTransfer(tx, transfer, actor);
        return {
          status: StockTransferStatus.APPROVED,
          approvedById: actor.id,
          approvedAt: new Date(),
        };
      },
    );
    await this.log(actor, 'STOCK_TRANSFER_APPROVED', 'StockTransfer', id);
    return this.getTransfer(id, actor);
  }

  async cancelTransfer(id: string, actor: AuthenticatedUser) {
    await this.changeTransfer(
      id,
      actor,
      [
        StockTransferStatus.DRAFT,
        StockTransferStatus.PENDING,
        StockTransferStatus.APPROVED,
      ],
      'Tamamlanmış veya iptal edilmiş transfer iptal edilemez',
      () =>
        Promise.resolve({
          status: StockTransferStatus.CANCELLED,
          cancelledById: actor.id,
          cancelledAt: new Date(),
        }),
    );
    await this.log(actor, 'STOCK_TRANSFER_CANCELLED', 'StockTransfer', id);
    return this.getTransfer(id, actor);
  }

  /** Takes from the source and adds to the target, all or nothing. */
  async completeTransfer(id: string, actor: AuthenticatedUser) {
    const { items } = await this.getTransfer(id, actor);
    await this.tellWaiting(
      items.map((item) => item.productId),
      () =>
        this.changeTransfer(
          id,
          actor,
          [StockTransferStatus.APPROVED],
          'Yalnız onaylı transfer tamamlanabilir',
          async (tx, transfer) => {
            const { sourceWarehouseId: from, targetWarehouseId: to } = transfer;
            await this.warehouse(tx, to, true);
            const number = transferNumber(transfer.number);
            for (const item of inLockOrder(transfer.items)) {
              // One lock order, so opposite transfers cannot block each other.
              for (const warehouseId of [from, to].sort()) {
                await this.inventory.lockForChange(tx, item.productId, {
                  warehouseId,
                });
              }
              const options = {
                createdBy: actor.id,
                referenceType: 'STOCK_TRANSFER',
                referenceId: id,
                note: number,
              };
              await this.move(
                tx,
                item.productId,
                item.product.name,
                -item.quantity,
                {
                  ...options,
                  type: InventoryTransactionType.TRANSFER_OUT,
                  warehouseId: from,
                },
              );
              await this.move(
                tx,
                item.productId,
                item.product.name,
                item.quantity,
                {
                  ...options,
                  type: InventoryTransactionType.TRANSFER_IN,
                  warehouseId: to,
                },
              );
            }
            return {
              status: StockTransferStatus.COMPLETED,
              completedById: actor.id,
              completedAt: new Date(),
            };
          },
        ),
    );
    await this.log(actor, 'STOCK_TRANSFER_COMPLETED', 'StockTransfer', id);
    return this.getTransfer(id, actor);
  }

  /** Locks the transfer, so of two equal requests the second sees the new status. */
  private async changeTransfer(
    id: string,
    actor: AuthenticatedUser,
    from: StockTransferStatus[],
    refusal: string,
    change: (
      tx: Prisma.TransactionClient,
      transfer: Prisma.StockTransferGetPayload<{
        include: typeof transferInclude;
      }>,
    ) => Promise<Prisma.StockTransferUncheckedUpdateInput>,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_transfers WHERE id = ${id}::uuid FOR UPDATE`;
      const transfer = await tx.stockTransfer.findUnique({
        where: { id },
        include: transferInclude,
      });
      if (!transfer) throw new NotFoundException('Transfer bulunamadı');
      await this.access.assert(
        actor,
        transfer.sourceWarehouseId,
        transfer.targetWarehouseId,
      );
      if (!from.includes(transfer.status)) throw new ConflictException(refusal);
      const data = await change(tx, transfer);
      await tx.stockTransfer.update({ where: { id }, data });
    }, LONG);
  }

  private async checkTransfer(
    db: Prisma.TransactionClient,
    transfer: {
      sourceWarehouseId: string;
      targetWarehouseId: string;
      items: { productId: string; quantity: number }[];
    },
    actor: AuthenticatedUser,
  ): Promise<void> {
    const { sourceWarehouseId: from, targetWarehouseId: to, items } = transfer;
    if (from === to) {
      throw new BadRequestException('Kaynak ve hedef depo aynı olamaz');
    }
    await this.access.assert(actor, from, to);
    await this.warehouse(db, from, false);
    await this.warehouse(db, to, true);
    const ids = items.map((item) => item.productId);
    const names = await this.names(db, ids);
    const stock = await db.inventory.findMany({
      where: { warehouseId: from, productId: { in: ids } },
    });
    for (const item of items) {
      const row = stock.find((entry) => entry.productId === item.productId);
      const available = row ? row.quantity - row.reservedQuantity : 0;
      if (available < item.quantity) {
        throw this.shortage(names.get(item.productId)!, available);
      }
    }
  }

  // Counts

  async listCounts(query: CountListQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const where: Prisma.StockCountWhereInput = {
      status: query.status,
      warehouseId: scope ? { in: scope } : undefined,
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.stockCount.count({ where }),
      this.prisma.stockCount.findMany({
        where,
        include: { warehouse: warehouseName },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return buildPaginatedResponse(
      await Promise.all(
        rows.map(async (row) => ({
          ...row,
          countNumber: countNumber(row.number),
          summary: await this.countSummary(row.id),
        })),
      ),
      total,
      query.page,
      query.limit,
    );
  }

  async getCount(
    id: string,
    query: CountItemsQueryDto,
    actor: AuthenticatedUser,
  ) {
    const count = await this.prisma.stockCount.findUnique({
      where: { id },
      include: { warehouse: warehouseName },
    });
    if (!count) throw new NotFoundException('Sayım bulunamadı');
    await this.access.assert(actor, count.warehouseId);
    const where: Prisma.StockCountItemWhereInput = {
      countId: id,
      product: productSearch(query.q),
      ...(query.state === 'waiting' ? { countedQuantity: null } : {}),
      ...(query.state === 'counted' ? { countedQuantity: { not: null } } : {}),
      ...(query.state === 'different'
        ? { difference: { not: 0 }, countedQuantity: { not: null } }
        : {}),
    };
    const [total, items] = await this.prisma.$transaction([
      this.prisma.stockCountItem.count({ where }),
      this.prisma.stockCountItem.findMany({
        where,
        include: { product: productName },
        orderBy: [{ product: { name: 'asc' } }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    const people = await this.people([count.createdById, count.completedById]);
    return {
      ...count,
      countNumber: countNumber(count.number),
      createdBy: people(count.createdById),
      completedBy: people(count.completedById),
      summary: await this.countSummary(id),
      items: buildPaginatedResponse(items, total, query.page, query.limit),
    };
  }

  /** Starts with every active product the warehouse has a stock record for. */
  async createCount(dto: CreateCountDto, actor: AuthenticatedUser) {
    await this.access.assert(actor, dto.warehouseId);
    try {
      const count = await this.prisma.$transaction(async (tx) => {
        await this.warehouse(tx, dto.warehouseId, true);
        const created = await tx.stockCount.create({
          data: {
            warehouseId: dto.warehouseId,
            description: dto.description?.trim(),
            createdById: actor.id,
          },
        });
        const stock = await tx.inventory.findMany({
          where: {
            warehouseId: dto.warehouseId,
            OR: [{ product: { active: true } }, { quantity: { gt: 0 } }],
          },
          select: { productId: true, quantity: true },
        });
        await tx.stockCountItem.createMany({
          data: stock.map((row) => ({
            countId: created.id,
            productId: row.productId,
            systemQuantity: row.quantity,
          })),
        });
        return created;
      }, LONG);
      await this.log(actor, 'STOCK_COUNT_STARTED', 'StockCount', count.id, {
        number: countNumber(count.number),
      });
      return { ...count, countNumber: countNumber(count.number) };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Bu depoda devam eden bir sayım var');
      }
      throw error;
    }
  }

  async saveCountItems(
    id: string,
    dto: CountItemsDto,
    actor: AuthenticatedUser,
  ) {
    return this.changeCount(id, actor, async (tx, count) => {
      await this.names(
        tx,
        dto.items.map((item) => item.productId),
      );
      const saved: {
        productId: string;
        systemQuantity: number;
        countedQuantity: number;
        difference: number;
      }[] = [];
      for (const { productId, countedQuantity } of inLockOrder(dto.items)) {
        // Locked, so no sale slips between reading the stock and the difference.
        const stock = await this.inventory.lockForChange(tx, productId, {
          warehouseId: count.warehouseId,
        });
        const counted = {
          systemQuantity: stock.quantity,
          countedQuantity,
          difference: countedQuantity - stock.quantity,
        };
        await tx.stockCountItem.upsert({
          where: { countId_productId: { countId: id, productId } },
          update: { ...counted, countedAt: new Date() },
          create: { countId: id, productId, ...counted, countedAt: new Date() },
        });
        saved.push({ productId, ...counted });
      }
      return saved;
    });
  }

  /**
   * Adds each difference to the stock as it is now, so what was sold after
   * counting stays sold. Products that were not counted do not change.
   */
  async completeCount(id: string, actor: AuthenticatedUser) {
    const open = await this.prisma.stockCountItem.findMany({
      where: { countId: id, difference: { gt: 0 } },
      select: { productId: true },
    });
    await this.tellWaiting(
      open.map((item) => item.productId),
      () =>
        this.changeCount(id, actor, async (tx, count) => {
          const items = await tx.stockCountItem.findMany({
            where: { countId: id, countedQuantity: { not: null } },
            include: { product: productName },
          });
          if (!items.length) {
            throw new BadRequestException('Henüz hiçbir ürün sayılmadı');
          }
          for (const item of inLockOrder(items)) {
            if (!item.difference) continue;
            await this.move(
              tx,
              item.productId,
              item.product.name,
              item.difference,
              {
                type:
                  item.difference > 0
                    ? InventoryTransactionType.STOCK_COUNT_INCREASE
                    : InventoryTransactionType.STOCK_COUNT_DECREASE,
                warehouseId: count.warehouseId,
                createdBy: actor.id,
                referenceType: 'STOCK_COUNT',
                referenceId: id,
                note: countNumber(count.number),
              },
            );
          }
          await tx.stockCount.update({
            where: { id },
            data: {
              status: StockCountStatus.COMPLETED,
              completedById: actor.id,
              completedAt: new Date(),
            },
          });
        }),
    );
    await this.log(actor, 'STOCK_COUNT_COMPLETED', 'StockCount', id);
    return { id, summary: await this.countSummary(id) };
  }

  async cancelCount(id: string, actor: AuthenticatedUser) {
    await this.changeCount(id, actor, (tx) =>
      tx.stockCount.update({
        where: { id },
        data: { status: StockCountStatus.CANCELLED },
      }),
    );
    await this.log(actor, 'STOCK_COUNT_CANCELLED', 'StockCount', id);
    return { id };
  }

  private async changeCount<T>(
    id: string,
    actor: AuthenticatedUser,
    change: (
      tx: Prisma.TransactionClient,
      count: { warehouseId: string; number: number },
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM stock_counts WHERE id = ${id}::uuid FOR UPDATE`;
      const count = await tx.stockCount.findUnique({ where: { id } });
      if (!count) throw new NotFoundException('Sayım bulunamadı');
      await this.access.assert(actor, count.warehouseId);
      if (count.status !== StockCountStatus.IN_PROGRESS) {
        throw new ConflictException('Sayım kapanmış, değiştirilemez');
      }
      return change(tx, count);
    }, LONG);
  }

  private async countSummary(countId: string) {
    const [total, counted, missing, surplus] = await Promise.all([
      this.prisma.stockCountItem.count({ where: { countId } }),
      this.prisma.stockCountItem.count({
        where: { countId, countedQuantity: { not: null } },
      }),
      this.prisma.stockCountItem.aggregate({
        where: { countId, difference: { lt: 0 } },
        _count: true,
        _sum: { difference: true },
      }),
      this.prisma.stockCountItem.aggregate({
        where: { countId, difference: { gt: 0 } },
        _count: true,
        _sum: { difference: true },
      }),
    ]);
    const missingQuantity = -(missing._sum.difference ?? 0);
    const surplusQuantity = surplus._sum.difference ?? 0;
    return {
      total,
      counted,
      percent: total ? Math.floor((counted / total) * 100) : 0,
      missingProducts: missing._count,
      missingQuantity,
      surplusProducts: surplus._count,
      surplusQuantity,
      difference: surplusQuantity - missingQuantity,
    };
  }

  // Shared

  /** Changes stock, or refuses with the name of the product that is short. */
  async move(
    tx: Prisma.TransactionClient,
    productId: string,
    name: string,
    delta: number,
    options: MovementOptions & {
      type: InventoryTransactionType;
      warehouseId: string;
    },
  ): Promise<void> {
    if (delta < 0) {
      const row = await this.inventory.lockForChange(tx, productId, options);
      const available = row.quantity - row.reservedQuantity;
      if (available < -delta) throw this.shortage(name, available);
    }
    await this.inventory.addStockInTransaction(tx, productId, delta, options);
  }

  private shortage(name: string, available: number) {
    return new ConflictException(
      `Yetersiz stok: ${name} (kullanılabilir ${available})`,
    );
  }

  /** Runs a change, then tells customers about products that are back. */
  async tellWaiting(
    productIds: string[],
    change: () => Promise<unknown>,
  ): Promise<void> {
    const before = await Promise.all(
      productIds.map((id) => this.inventory.getAvailableQuantity(id)),
    );
    await change();
    for (const [index, id] of productIds.entries()) {
      await this.inventory.notifyIfBack(id, before[index]);
    }
  }

  async warehouse(
    db: Prisma.TransactionClient,
    id: string,
    mustBeActive: boolean,
  ): Promise<void> {
    const warehouse = await db.warehouse.findUnique({ where: { id } });
    if (!warehouse) throw new NotFoundException('Depo bulunamadı');
    if (mustBeActive && !warehouse.isActive) {
      throw new ConflictException(`${warehouse.name} pasif durumda`);
    }
  }

  private async names(
    db: Prisma.TransactionClient,
    ids: string[],
  ): Promise<Map<string, string>> {
    const products = await db.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    if (products.length !== new Set(ids).size) {
      throw new NotFoundException('Ürün bulunamadı');
    }
    return new Map(products.map((product) => [product.id, product.name]));
  }

  private async people(ids: (string | null)[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids.filter((id) => id !== null) } },
      select: { id: true, firstName: true, lastName: true },
    });
    return (id: string | null): string | null => {
      const user = users.find((entry) => entry.id === id);
      return user ? `${user.firstName} ${user.lastName}`.trim() : null;
    };
  }

  private log(
    actor: AuthenticatedUser,
    action: string,
    entityType: string,
    entityId: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      adminUserId: actor.id,
      action,
      entityType,
      entityId,
      metadata,
    });
  }
}
