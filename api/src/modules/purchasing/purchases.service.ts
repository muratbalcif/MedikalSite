import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  InventoryTransactionType,
  Prisma,
  PurchaseStatus,
  PurchaseType,
} from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { inLockOrder, InventoryService } from '../inventory/inventory.service';
import { StockAccessService } from '../inventory/stock-access.service';
import {
  productSearch,
  StockDocumentsService,
} from '../inventory/stock-documents.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePurchaseDto,
  CreatePurchaseReturnDto,
  PurchaseListQueryDto,
  UpdatePurchaseDto,
} from './dto/purchasing.dto';
import { documentTotals, lineAmounts, returnAmounts } from './purchase-math';
import { PurchasingContextService } from './purchasing-context.service';
import {
  codeNumber,
  day,
  isUnique,
  LONG,
  oneAtATime,
  paymentCode,
  postToLedger,
  purchaseCode,
  reverseInLedger,
  supplierCode,
} from './supplier-ledger';

const productName = {
  select: { id: true, name: true, sku: true, barcode: true },
} as const;
const withItems = {
  items: {
    include: { product: productName },
    orderBy: { position: 'asc' },
  },
} satisfies Prisma.PurchaseInvoiceInclude;
type Document = Prisma.PurchaseInvoiceGetPayload<{ include: typeof withItems }>;

const ITEM = 'PURCHASE_ITEM';
const CANCEL = 'PURCHASE_CANCEL';
const MAX_TOTAL = 1_000_000_000;
const ledgerKey = (id: string) => `INVOICE:${id}`;
const paperNumber = (row: {
  type: string;
  number: number;
  invoiceNumber: string | null;
}) => row.invoiceNumber || purchaseCode(row);

/** Invoices and returns. Stock only changes through the stock services. */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly stock: StockDocumentsService,
    private readonly access: StockAccessService,
    private readonly audit: AuditService,
    private readonly context: PurchasingContextService,
  ) {}

  async list(query: PurchaseListQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const contains = query.q
      ? { contains: query.q, mode: 'insensitive' as const }
      : undefined;
    const where: Prisma.PurchaseInvoiceWhereInput = {
      type: query.type,
      status: query.status,
      supplierId: query.supplierId,
      warehouseId: scope ? { in: scope } : undefined,
      invoiceDate: {
        gte: query.from ? day(query.from) : undefined,
        lte: query.to ? day(query.to) : undefined,
      },
      ...(contains
        ? {
            OR: [
              { invoiceNumber: contains },
              { supplier: { name: contains } },
              { number: codeNumber(query.q) ?? -1 },
              { items: { some: { product: productSearch(query.q) } } },
            ],
          }
        : {}),
    };
    const order = query.order ?? 'desc';
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.purchaseInvoice.count({ where }),
      this.prisma.purchaseInvoice.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true } },
          warehouse: { select: { id: true, name: true } },
          _count: { select: { items: true } },
        },
        orderBy: [{ [query.sort ?? 'invoiceDate']: order }, { number: order }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    return buildPaginatedResponse(
      rows.map(({ _count, ...row }) => ({
        ...this.header(row),
        supplier: row.supplier,
        warehouse: row.warehouse,
        productCount: _count.items,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async get(id: string, actor: AuthenticatedUser) {
    const row = await this.prisma.purchaseInvoice.findUnique({
      where: { id },
      include: {
        supplier: true,
        warehouse: { select: { id: true, name: true } },
        original: { select: { id: true, number: true, type: true } },
        returns: { orderBy: { number: 'asc' } },
        payments: { orderBy: { number: 'asc' } },
        items: {
          include: {
            product: productName,
            returnItems: {
              where: { invoice: { status: PurchaseStatus.APPROVED } },
              select: { quantity: true },
            },
          },
          orderBy: { position: 'asc' },
        },
      },
    });
    if (!row) throw new NotFoundException('Fatura bulunamadı');
    await this.access.assert(actor, row.warehouseId);
    const movements = await this.prisma.inventoryTransaction.findMany({
      where: {
        referenceType: { in: [ITEM, CANCEL] },
        referenceId: { in: row.items.map((item) => item.id) },
      },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        type: true,
        productId: true,
        previousQuantity: true,
        newQuantity: true,
        createdAt: true,
      },
    });
    const people = await this.context.people([
      row.createdById,
      row.approvedById,
      row.cancelledById,
    ]);
    const { paid, returned, remaining } = settled(row);
    return {
      ...this.header(row),
      description: row.description,
      returnReason: row.returnReason,
      cancelReason: row.cancelReason,
      subtotal: row.subtotal.toFixed(2),
      discountTotal: row.discountTotal.toFixed(2),
      taxTotal: row.taxTotal.toFixed(2),
      paid: paid.toFixed(2),
      returned: returned.toFixed(2),
      remaining: remaining.toFixed(2),
      supplier: {
        id: row.supplier.id,
        name: row.supplier.name,
        code: supplierCode(row.supplier.number),
        isActive: row.supplier.isActive,
      },
      warehouse: row.warehouse,
      original: row.original && {
        id: row.original.id,
        code: purchaseCode(row.original),
      },
      createdAt: row.createdAt,
      approvedAt: row.approvedAt,
      cancelledAt: row.cancelledAt,
      createdBy: people(row.createdById),
      approvedBy: people(row.approvedById),
      cancelledBy: people(row.cancelledById),
      items: row.items.map(({ returnItems, ...item }) => ({
        id: item.id,
        product: item.product,
        quantity: item.quantity,
        returnedQuantity: returnItems.reduce((sum, r) => sum + r.quantity, 0),
        unitPrice: item.unitPrice.toFixed(4),
        discountRate: item.discountRate.toFixed(2),
        taxRate: item.taxRate.toFixed(2),
        subtotal: item.subtotal.toFixed(2),
        discountAmount: item.discountAmount.toFixed(2),
        taxAmount: item.taxAmount.toFixed(2),
        total: item.total.toFixed(2),
        unitCost: item.unitCost.toFixed(4),
      })),
      returns: row.returns.map((entry) => this.header(entry)),
      payments: row.payments.map((payment) => ({
        id: payment.id,
        code: paymentCode(payment.number),
        paymentDate: payment.paymentDate.toISOString().slice(0, 10),
        amount: payment.amount.toFixed(2),
        method: payment.method,
        isReversed: payment.reversedAt !== null,
      })),
      movements,
    };
  }

  /** Saved as a draft: nothing moves before it is approved. */
  async create(dto: CreatePurchaseDto, actor: AuthenticatedUser) {
    const id = await this.saving(() =>
      this.prisma.$transaction(async (tx) => {
        await oneAtATime(tx, dto.requestId);
        const done = await tx.purchaseInvoice.findUnique({
          where: { requestId: dto.requestId },
          select: { id: true },
        });
        if (done) return done.id;
        const { items, ...data } = await this.draft(tx, dto, actor);
        const created = await tx.purchaseInvoice.create({
          data: {
            ...data,
            requestId: dto.requestId,
            createdById: actor.id,
            items: { create: items },
          },
        });
        return created.id;
      }, LONG),
    );
    await this.log(actor, 'PURCHASE_DRAFTED', id);
    return this.get(id, actor);
  }

  async update(id: string, dto: UpdatePurchaseDto, actor: AuthenticatedUser) {
    await this.saving(() =>
      this.change(id, actor, async (tx, row) => {
        if (row.status !== PurchaseStatus.DRAFT) {
          throw new ConflictException('Yalnız taslak faturalar düzenlenebilir');
        }
        const { items, ...data } = await this.draft(tx, dto, actor);
        await tx.purchaseItem.deleteMany({ where: { invoiceId: id } });
        await tx.purchaseInvoice.update({
          where: { id },
          data: { ...data, items: { create: items } },
        });
      }),
    );
    await this.log(actor, 'PURCHASE_UPDATED', id);
    return this.get(id, actor);
  }

  /** Stock, movements, costs, debt and status together, or nothing. */
  async approve(id: string, actor: AuthenticatedUser) {
    await this.stock.tellWaiting(await this.productIds(id), () =>
      this.change(id, actor, async (tx, row) => {
        if (row.status !== PurchaseStatus.DRAFT) {
          throw new ConflictException(
            row.status === PurchaseStatus.APPROVED
              ? 'Fatura zaten onaylandı'
              : 'İptal edilmiş fatura onaylanamaz',
          );
        }
        await this.activeSupplier(tx, row.supplierId);
        await this.stock.warehouse(tx, row.warehouseId, true);
        await this.moveItems(tx, row, 1, ITEM, actor);
        await postToLedger(tx, {
          supplierId: row.supplierId,
          type: 'PURCHASE',
          date: row.invoiceDate,
          credit: row.grandTotal,
          description: `Alış faturası ${paperNumber(row)}`,
          reference: ledgerKey(id),
          documentId: id,
          createdById: actor.id,
        });
        await tx.purchaseInvoice.update({
          where: { id },
          data: {
            status: PurchaseStatus.APPROVED,
            approvedById: actor.id,
            approvedAt: new Date(),
          },
        });
      }),
    );
    await this.log(actor, 'PURCHASE_APPROVED', id);
    return this.get(id, actor);
  }

  /** A draft is only closed; an approved document is taken back completely. */
  async cancel(id: string, reason: string, actor: AuthenticatedUser) {
    await this.stock.tellWaiting(await this.productIds(id), () =>
      this.change(id, actor, async (tx, row) => {
        if (row.status === PurchaseStatus.CANCELLED) {
          throw new ConflictException('Belge zaten iptal edilmiş');
        }
        if (row.status === PurchaseStatus.APPROVED) {
          const returns = await tx.purchaseInvoice.count({
            where: { originalId: id, status: PurchaseStatus.APPROVED },
          });
          if (returns) {
            throw new ConflictException(
              'Önce bu faturanın iadelerini iptal edin',
            );
          }
          const payments = await tx.supplierPayment.count({
            where: { invoiceId: id, reversedAt: null },
          });
          if (payments) {
            throw new ConflictException(
              'Önce bu faturaya yapılan ödemeleri geri alın',
            );
          }
          const isReturn = row.type === PurchaseType.RETURN;
          await this.moveItems(tx, row, isReturn ? 1 : -1, CANCEL, actor);
          await reverseInLedger(
            tx,
            ledgerKey(id),
            reason,
            actor.id,
            this.context.todayDate(),
          );
        }
        await tx.purchaseInvoice.update({
          where: { id },
          data: {
            status: PurchaseStatus.CANCELLED,
            cancelledById: actor.id,
            cancelledAt: new Date(),
            cancelReason: reason,
          },
        });
      }),
    );
    await this.log(actor, 'PURCHASE_CANCELLED', id, { reason });
    return this.get(id, actor);
  }

  /** Takes goods of one purchase out of stock and off the debt at once. */
  async createReturn(
    originalId: string,
    dto: CreatePurchaseReturnDto,
    actor: AuthenticatedUser,
  ) {
    const id = await this.saving(() =>
      this.change(originalId, actor, async (tx, original) => {
        // The lock on the purchase makes equal requests wait for each other.
        const done = await tx.purchaseInvoice.findUnique({
          where: { requestId: dto.requestId },
          select: { id: true, originalId: true },
        });
        if (done?.originalId === originalId) return done.id;
        if (done) throw new ConflictException('Bu iade daha önce kaydedildi');
        if (
          original.type !== PurchaseType.PURCHASE ||
          original.status !== PurchaseStatus.APPROVED
        ) {
          throw new ConflictException(
            'Yalnız onaylı alış faturası iade edilir',
          );
        }
        const warehouseId = dto.warehouseId ?? original.warehouseId;
        await this.access.assert(actor, warehouseId);
        await this.stock.warehouse(tx, warehouseId, false);
        const earlier = await tx.purchaseItem.groupBy({
          by: ['originalItemId'],
          where: {
            originalItemId: { in: original.items.map((item) => item.id) },
            invoice: { status: PurchaseStatus.APPROVED },
          },
          _sum: {
            quantity: true,
            subtotal: true,
            discountAmount: true,
            taxAmount: true,
          },
        });
        const zero = new Prisma.Decimal(0);
        const items = dto.items.map(({ itemId, quantity }, position) => {
          const item = original.items.find((entry) => entry.id === itemId);
          if (!item) throw new BadRequestException('Satır bu faturada yok');
          const sum = earlier.find((e) => e.originalItemId === itemId)?._sum;
          const returned = {
            quantity: sum?.quantity ?? 0,
            subtotal: sum?.subtotal ?? zero,
            discountAmount: sum?.discountAmount ?? zero,
            taxAmount: sum?.taxAmount ?? zero,
          };
          const left = item.quantity - returned.quantity;
          if (quantity > left) {
            throw new ConflictException(
              `${item.product.name}: en fazla ${left} adet iade edilebilir`,
            );
          }
          return {
            position,
            productId: item.productId,
            originalItemId: itemId,
            quantity,
            unitPrice: item.unitPrice,
            discountRate: item.discountRate,
            taxRate: item.taxRate,
            unitCost: item.unitCost,
            ...returnAmounts(item, returned, quantity),
          };
        });
        const row = await tx.purchaseInvoice.create({
          data: {
            type: PurchaseType.RETURN,
            status: PurchaseStatus.APPROVED,
            supplierId: original.supplierId,
            warehouseId,
            originalId,
            invoiceNumber: dto.invoiceNumber || null,
            invoiceDate: day(dto.invoiceDate),
            description: dto.description || null,
            returnReason: dto.reason,
            ...documentTotals(items),
            requestId: dto.requestId,
            createdById: actor.id,
            approvedById: actor.id,
            approvedAt: new Date(),
            items: { create: items },
          },
          include: withItems,
        });
        await this.moveItems(tx, row, -1, ITEM, actor);
        await postToLedger(tx, {
          supplierId: row.supplierId,
          type: 'RETURN',
          date: row.invoiceDate,
          debit: row.grandTotal,
          description: `Alış iadesi ${paperNumber(row)} (${paperNumber(original)})`,
          reference: ledgerKey(row.id),
          documentId: row.id,
          createdById: actor.id,
        });
        return row.id;
      }),
    );
    await this.log(actor, 'PURCHASE_RETURNED', id, { originalId });
    return this.get(id, actor);
  }

  /** Product search of the invoice form, with the last cost and VAT rate. */
  async products(text: string) {
    const select = {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      vatRate: true,
      cost: { select: { lastCost: true, averageCost: true } },
    } satisfies Prisma.ProductSelect;
    const q = text.trim();
    const exact = await this.prisma.product.findMany({
      where: {
        OR: [{ barcode: q }, { sku: { equals: q, mode: 'insensitive' } }],
      },
      select,
    });
    const rows = exact.length
      ? exact
      : await this.prisma.product.findMany({
          where: { ...productSearch(q), active: true },
          select,
          orderBy: { name: 'asc' },
          take: 20,
        });
    return rows.map(({ cost, vatRate, ...product }) => ({
      ...product,
      exact: exact.length > 0,
      vatRate: vatRate.toString(),
      lastCost: cost?.lastCost.toString() ?? null,
      averageCost: cost?.averageCost.toFixed(4) ?? null,
    }));
  }

  /** Warehouses the user may book purchases in. */
  async warehouses(actor: AuthenticatedUser) {
    const scope = await this.access.scope(actor);
    return this.prisma.warehouse.findMany({
      where: scope ? { id: { in: scope } } : {},
      select: { id: true, name: true, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  private header(row: Prisma.PurchaseInvoiceGetPayload<object>) {
    return {
      id: row.id,
      code: purchaseCode(row),
      type: row.type,
      status: row.status,
      invoiceNumber: row.invoiceNumber,
      invoiceDate: row.invoiceDate.toISOString().slice(0, 10),
      dueDate: row.dueDate?.toISOString().slice(0, 10) ?? null,
      grandTotal: row.grandTotal.toFixed(2),
    };
  }

  private async draft(
    tx: Prisma.TransactionClient,
    dto: UpdatePurchaseDto,
    actor: AuthenticatedUser,
  ) {
    await this.access.assert(actor, dto.warehouseId);
    await this.activeSupplier(tx, dto.supplierId);
    await this.stock.warehouse(tx, dto.warehouseId, true);
    if (dto.dueDate && dto.dueDate < dto.invoiceDate) {
      throw new BadRequestException('Vade, fatura tarihinden önce olamaz');
    }
    const ids = [...new Set(dto.items.map((item) => item.productId))];
    if ((await tx.product.count({ where: { id: { in: ids } } })) < ids.length) {
      throw new NotFoundException('Ürün bulunamadı');
    }
    const items = dto.items.map((line, position) => ({
      position,
      productId: line.productId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountRate: line.discountRate,
      taxRate: line.taxRate,
      ...lineAmounts(line),
    }));
    const totals = documentTotals(items);
    if (totals.subtotal.greaterThan(MAX_TOTAL)) {
      throw new BadRequestException('Fatura toplamı çok büyük');
    }
    return {
      supplierId: dto.supplierId,
      warehouseId: dto.warehouseId,
      invoiceNumber: dto.invoiceNumber,
      invoiceDate: day(dto.invoiceDate),
      dueDate: dto.dueDate ? day(dto.dueDate) : null,
      description: dto.description || null,
      ...totals,
      items,
    };
  }

  /** Costs and stock of every line; each product's cost is locked first. */
  private async moveItems(
    tx: Prisma.TransactionClient,
    row: Document,
    sign: 1 | -1,
    referenceType: typeof ITEM | typeof CANCEL,
    actor: AuthenticatedUser,
  ): Promise<void> {
    const note = `${purchaseCode(row)}${referenceType === CANCEL ? ' iptali' : ''}`;
    for (const item of inLockOrder(row.items)) {
      const delta = sign * item.quantity;
      await this.inventory.changeCost(tx, item.productId, delta, item.unitCost);
      await this.stock.move(tx, item.productId, item.product.name, delta, {
        type:
          sign > 0
            ? InventoryTransactionType.PURCHASE_IN
            : InventoryTransactionType.PURCHASE_RETURN,
        warehouseId: row.warehouseId,
        createdBy: actor.id,
        referenceType,
        referenceId: item.id,
        documentNumber: row.invoiceNumber ?? undefined,
        unitCost: item.unitCost,
        note,
      });
      if (referenceType === CANCEL)
        await this.restoreLastCost(tx, item.productId);
    }
  }

  /** The last cost of entries that still stand. */
  private async restoreLastCost(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE product_costs SET "lastCost" = last."unitCost"
      FROM (
        SELECT t."unitCost" FROM inventory_transactions t
        WHERE t."productId" = ${productId}::uuid AND t."unitCost" IS NOT NULL
          AND t.type IN ('PURCHASE_IN', 'STOCK_IN')
          AND t."referenceType" IS DISTINCT FROM ${CANCEL}
          AND NOT EXISTS (
            SELECT 1 FROM inventory_transactions c
            WHERE c."referenceType" = ${CANCEL}
              AND c."referenceId" = t."referenceId")
        ORDER BY t."createdAt" DESC LIMIT 1
      ) last
      WHERE "productId" = ${productId}::uuid`;
  }

  /** Runs a change while the document is locked against every other one. */
  private async change<T>(
    id: string,
    actor: AuthenticatedUser,
    run: (tx: Prisma.TransactionClient, row: Document) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM purchase_invoices WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.purchaseInvoice.findUnique({
        where: { id },
        include: withItems,
      });
      if (!row) throw new NotFoundException('Fatura bulunamadı');
      await this.access.assert(actor, row.warehouseId);
      return run(tx, row);
    }, LONG);
  }

  private async activeSupplier(tx: Prisma.TransactionClient, id: string) {
    const supplier = await tx.supplier.findUnique({ where: { id } });
    if (!supplier) throw new NotFoundException('Tedarikçi bulunamadı');
    if (!supplier.isActive) {
      throw new ConflictException(`${supplier.name} pasif durumda`);
    }
  }

  private async productIds(invoiceId: string): Promise<string[]> {
    const rows = await this.prisma.purchaseItem.findMany({
      where: { invoiceId },
      distinct: ['productId'],
      select: { productId: true },
    });
    return rows.map((row) => row.productId);
  }

  private async saving<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (isUnique(error)) {
        throw new ConflictException(
          'Bu tedarikçinin aynı numaralı bir belgesi zaten kayıtlı',
        );
      }
      throw error;
    }
  }

  private log(
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata?: Record<string, unknown>,
  ) {
    return this.audit.log({
      adminUserId: actor.id,
      action,
      entityType: 'PurchaseInvoice',
      entityId,
      metadata,
    });
  }
}

/** What was paid and returned on a purchase, and what is still open. */
export function settled(row: {
  type: PurchaseType;
  status: PurchaseStatus;
  grandTotal: Prisma.Decimal;
  payments: { amount: Prisma.Decimal; reversedAt: Date | null }[];
  returns: { grandTotal: Prisma.Decimal; status: PurchaseStatus }[];
}) {
  const zero = new Prisma.Decimal(0);
  const paid = row.payments
    .filter((payment) => !payment.reversedAt)
    .reduce((sum, payment) => sum.add(payment.amount), zero);
  const returned = row.returns
    .filter((entry) => entry.status === PurchaseStatus.APPROVED)
    .reduce((sum, entry) => sum.add(entry.grandTotal), zero);
  const open =
    row.type === PurchaseType.PURCHASE &&
    row.status === PurchaseStatus.APPROVED;
  const remaining = open
    ? Prisma.Decimal.max(row.grandTotal.sub(paid).sub(returned), zero)
    : zero;
  return { paid, returned, remaining };
}
