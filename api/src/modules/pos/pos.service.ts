import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AdminRoleCode,
  AccountTransactionType,
  PosPaymentMethod,
  PosPaymentStatus,
  PosSaleStatus,
  Prisma,
  UserType,
} from '@prisma/client';
import { sumMoney, toMoneyString } from '../../common/utils/money.util';
import { EnvironmentVariables } from '../../config/env.validation';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  inLockOrder,
  InventoryService,
  WEB_STOCK,
} from '../inventory/inventory.service';
import { StockAccessService } from '../inventory/stock-access.service';
import { AccountingService } from '../payments/accounting.service';
import { PriceService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreatePosSaleDto,
  PosCatalogPageDto,
  PosCatalogQueryDto,
  PosProductLookupDto,
  PosRegisterDto,
  PosSaleResponseDto,
} from './dto/pos.dto';
import { seesOnlyOwnSales } from './pos-access.util';
import { CartLineInput, priceCart } from './pos-cart.util';

const posSaleInclude = {
  items: { orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const } },
  returns: {
    include: { items: true },
  },
  customer: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  user: {
    select: { id: true, firstName: true, lastName: true, email: true },
  },
  register: true,
} satisfies Prisma.PosSaleInclude;

type PosSaleRow = Prisma.PosSaleGetPayload<{ include: typeof posSaleInclude }>;

/** Max cart+line discount share of gross before requiring elevated controls (still needs pos.discount). */
const MAX_DISCOUNT_RATIO = new Prisma.Decimal('0.5');

const POS_SELLABLE = { active: true, posEnabled: true } as const;

/** PostgreSQL does not match "ı" with "I", so "ışık" would miss "IŞIK". */
function turkishCases(text: string): string[] {
  const lower = text.toLocaleLowerCase('tr-TR');
  const title = lower.replace(/(^|\s)\S/g, (c) => c.toLocaleUpperCase('tr-TR'));
  return [...new Set([text, lower, title, text.toLocaleUpperCase('tr-TR')])];
}

const posProductSelect = (warehouseId?: string) =>
  ({
    id: true,
    name: true,
    sku: true,
    barcode: true,
    vatRate: true,
    brand: { select: { name: true } },
    category: { select: { id: true, name: true } },
    images: {
      select: { url: true },
      orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
      take: 1,
    },
    attributes: {
      where: {
        OR: [
          { key: 'model' },
          { name: { equals: 'Model', mode: 'insensitive' } },
        ],
      },
      select: { value: true },
      take: 1,
    },
    inventories: {
      where: warehouseId ? { warehouseId } : WEB_STOCK.where,
      select: { quantity: true, reservedQuantity: true },
    },
  }) satisfies Prisma.ProductSelect;

/** Every word must occur in the name, brand, model or code. */
function matchesWords(text: string): Prisma.ProductWhereInput[] {
  return text.split(/\s+/).map((word) => {
    const contains = turkishCases(word).map((value) => ({
      contains: value,
      mode: 'insensitive' as const,
    }));
    return {
      OR: [
        { sku: { contains: word, mode: 'insensitive' } },
        ...contains.flatMap((match): Prisma.ProductWhereInput[] => [
          { name: match },
          { brand: { name: match } },
          {
            attributes: {
              some: {
                value: match,
                OR: [
                  { key: 'model' },
                  { name: { equals: 'Model', mode: 'insensitive' } },
                ],
              },
            },
          },
        ]),
      ],
    };
  });
}

type CategoryNode = { id: string; name: string; parentId: string | null };

type PosProductRecord = Prisma.ProductGetPayload<{
  select: ReturnType<typeof posProductSelect>;
}>;

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly prices: PriceService,
    private readonly accounting: AccountingService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly access: StockAccessService,
  ) {}

  private timezone(): string {
    return (
      this.config.get('BUSINESS_TIMEZONE', { infer: true }) ?? 'Europe/Istanbul'
    );
  }

  private hasPermission(user: AuthenticatedUser, code: string): boolean {
    if (user.roles.includes(AdminRoleCode.SUPER_ADMIN)) return true;
    return user.permissions.includes(code);
  }

  async listRegisters(actor: AuthenticatedUser): Promise<PosRegisterDto[]> {
    const rows = await this.prisma.posRegister.findMany({
      where: { isActive: true },
      orderBy: [{ code: 'asc' }],
    });
    return Promise.all(
      rows.map(async (r) => ({
        ...this.toRegister(r),
        warehouses: await this.access.posWarehouses(actor, r),
      })),
    );
  }

  async lookupProduct(
    q?: string,
    customerId?: string | null,
    categoryId?: string,
    warehouseId?: string,
  ): Promise<PosProductLookupDto[]> {
    const query = q?.trim() ?? '';
    if (!query && !categoryId) {
      throw new BadRequestException('Arama metni gerekli');
    }

    const categories = await this.loadCategories();
    const inCategory = categoryId
      ? { in: this.withSubcategories(categories, categoryId) }
      : undefined;

    // Exact barcode / SKU first, on its own so the limit cannot cut it off.
    const exact = query
      ? await this.prisma.product.findMany({
          where: {
            ...POS_SELLABLE,
            categoryId: inCategory,
            OR: [
              { barcode: query },
              { sku: { equals: query, mode: 'insensitive' } },
            ],
          },
          select: posProductSelect(warehouseId),
        })
      : [];
    const named = await this.prisma.product.findMany({
      where: {
        ...POS_SELLABLE,
        categoryId: inCategory,
        id: { notIn: exact.map((p) => p.id) },
        AND: query ? matchesWords(query) : undefined,
      },
      select: posProductSelect(warehouseId),
      take: categoryId ? 100 : 25,
      orderBy: { name: 'asc' },
    });
    const products = [...exact, ...named];

    return this.toPosProducts(
      products,
      categories,
      await this.priceContext(customerId),
    );
  }

  /** Products last sold at this register, newest first. */
  async recentProducts(
    registerId: string,
    customerId?: string,
    warehouseId?: string,
  ): Promise<PosProductLookupDto[]> {
    const sold = await this.prisma.posSaleItem.findMany({
      where: {
        sale: { registerId, status: { not: PosSaleStatus.CANCELLED } },
        product: POS_SELLABLE,
      },
      select: { productId: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const ids = [...new Set(sold.map((item) => item.productId!))].slice(0, 24);
    return this.productsById(ids, customerId, warehouseId);
  }

  /** In the order of `ids`; products that cannot be sold are left out. */
  async productsById(
    ids: string[],
    customerId?: string,
    warehouseId?: string,
  ): Promise<PosProductLookupDto[]> {
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids }, ...POS_SELLABLE },
      select: posProductSelect(warehouseId),
    });
    products.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    return this.toPosProducts(
      products,
      await this.loadCategories(),
      await this.priceContext(customerId),
    );
  }

  private async priceContext(
    customerId?: string | null,
  ): Promise<{ customerId?: string; userType?: UserType }> {
    if (!customerId) return {};
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: { id: true, userType: true, status: true },
    });
    return customer?.status === 'ACTIVE'
      ? { customerId: customer.id, userType: customer.userType }
      : {};
  }

  private async loadCategories(): Promise<Map<string, CategoryNode>> {
    const rows = await this.prisma.category.findMany({
      select: { id: true, name: true, parentId: true },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }

  /** From the top category down to this one. */
  private categoryPath(
    categories: Map<string, CategoryNode>,
    id: string,
  ): { id: string; name: string }[] {
    const path: { id: string; name: string }[] = [];
    let node = categories.get(id);
    // The length check ends a parent loop, which the database does not forbid.
    while (node && path.length < 20) {
      path.unshift({ id: node.id, name: node.name });
      node = node.parentId ? categories.get(node.parentId) : undefined;
    }
    return path;
  }

  private withSubcategories(
    categories: Map<string, CategoryNode>,
    categoryId: string,
  ): string[] {
    const below = [...categories.keys()].filter((id) =>
      this.categoryPath(categories, id).some((node) => node.id === categoryId),
    );
    return below.length ? below : [categoryId];
  }

  /**
   * Every sellable product with its guest price and stock, page by page. The
   * POS keeps the result as its offline product list.
   */
  async catalog(query: PosCatalogQueryDto): Promise<PosCatalogPageDto> {
    const { warehouseId } = query;
    const rows = await this.prisma.product.findMany({
      where: {
        ...POS_SELLABLE,
        id: query.cursor ? { gt: query.cursor } : undefined,
      },
      select: posProductSelect(warehouseId),
      orderBy: { id: 'asc' },
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    return {
      items: await this.toPosProducts(page, await this.loadCategories()),
      nextCursor: rows.length > query.limit ? page[page.length - 1].id : null,
    };
  }

  private async toPosProducts(
    products: PosProductRecord[],
    categories: Map<string, CategoryNode>,
    context: { customerId?: string; userType?: UserType } = {},
  ): Promise<PosProductLookupDto[]> {
    const prices = await this.prices.resolvePricesForProducts(
      products.map((p) => p.id),
      context,
    );
    return products.map((p) => {
      const price = prices.get(p.id);
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        vatRate: toMoneyString(p.vatRate),
        unitPrice:
          price && Number(price.amount) > 0
            ? toMoneyString(price.amount)
            : null,
        availableStock: Math.max(
          0,
          (p.inventories[0]?.quantity ?? 0) -
            (p.inventories[0]?.reservedQuantity ?? 0),
        ),
        brand: p.brand.name,
        model: p.attributes[0]?.value ?? null,
        imageUrl: p.images[0]?.url ?? null,
        category: {
          ...p.category,
          path: this.categoryPath(categories, p.category.id),
        },
      };
    });
  }

  /** Another cashier's sale is reported as missing, so numbers cannot be probed. */
  private assertVisible(
    sale: { userId: string } | null,
    actor: AuthenticatedUser,
  ): void {
    if (!sale || (seesOnlyOwnSales(actor) && sale.userId !== actor.id)) {
      throw new NotFoundException('POS satış bulunamadı');
    }
  }

  async getOwnSaleById(
    id: string,
    actor: AuthenticatedUser,
  ): Promise<PosSaleResponseDto> {
    const sale = await this.getSaleById(id);
    this.assertVisible(sale, actor);
    return sale;
  }

  /** Lets a client that lost the answer learn whether its sale was recorded. */
  async getSaleByKey(
    key: string,
    actor: AuthenticatedUser,
  ): Promise<PosSaleResponseDto> {
    const sale = await this.prisma.posSale.findUnique({
      where: { idempotencyKey: key },
      include: posSaleInclude,
    });
    if (!sale || sale.userId !== actor.id) {
      throw new NotFoundException('POS satış bulunamadı');
    }
    return this.toResponse(
      sale,
      await this.optionalAccountSnapshot(sale.customerId),
    );
  }

  async getSaleById(id: string): Promise<PosSaleResponseDto> {
    const sale = await this.prisma.posSale.findUnique({
      where: { id },
      include: posSaleInclude,
    });
    if (!sale) throw new NotFoundException('POS satış bulunamadı');
    return this.toResponse(
      sale,
      await this.optionalAccountSnapshot(sale.customerId),
    );
  }

  async getSaleByNumber(
    saleNumber: string,
    actor: AuthenticatedUser,
  ): Promise<PosSaleResponseDto> {
    const normalized = saleNumber.trim().toUpperCase();
    const sale = await this.prisma.posSale.findUnique({
      where: { saleNumber: normalized },
      include: posSaleInclude,
    });
    if (!sale) throw new NotFoundException('POS satış bulunamadı');
    this.assertVisible(sale, actor);
    return this.toResponse(
      sale,
      await this.optionalAccountSnapshot(sale.customerId),
    );
  }

  /**
   * Single transactional POS checkout.
   * Phase 1: price/stock/payment validation + sale rows + inventory SALE.
   * Phase 2: accounting / cari (ON_ACCOUNT ledger + credit limit).
   */
  async createSale(
    dto: CreatePosSaleDto,
    actor: AuthenticatedUser,
    idempotencyKey?: string | null,
  ): Promise<PosSaleResponseDto> {
    if (!dto.items?.length) {
      throw new BadRequestException('En az bir ürün gerekli');
    }
    if (!dto.payments?.length) {
      throw new BadRequestException('En az bir ödeme gerekli');
    }

    const key = idempotencyKey?.trim() || null;
    if (key) {
      const existing = await this.prisma.posSale.findUnique({
        where: { idempotencyKey: key },
        include: posSaleInclude,
      });
      if (existing) return this.replay(existing, dto, actor);
    }

    const register = await this.prisma.posRegister.findUnique({
      where: { id: dto.registerId },
    });
    if (!register || !register.isActive) {
      throw new BadRequestException('Kasa bulunamadı veya pasif');
    }
    const warehouseId = await this.access.posWarehouse(
      actor,
      register,
      dto.warehouseId,
    );

    const customerId = dto.customerId ?? null;
    let customerContext: { customerId?: string; userType?: UserType } = {};
    let termDays = 0;
    if (customerId) {
      const customer = await this.prisma.user.findUnique({
        where: { id: customerId },
        select: {
          id: true,
          userType: true,
          status: true,
          profile: { select: { archivedAt: true } },
        },
      });
      if (!customer || customer.status !== 'ACTIVE') {
        throw new NotFoundException('Müşteri bulunamadı');
      }
      if (customer.profile?.archivedAt) {
        throw new BadRequestException('Arşivdeki müşteriye satış yapılamaz');
      }
      customerContext = {
        customerId: customer.id,
        userType: customer.userType,
      };

      const wantsOnAccount = dto.payments.some(
        (p) => p.method === PosPaymentMethod.ON_ACCOUNT,
      );
      if (wantsOnAccount) {
        const terms = await this.accounting.creditTerms(customerId);
        if (!terms?.allowCredit) {
          throw new BadRequestException(
            'Bu müşteri için açık hesap (cari) satışına izin yok',
          );
        }
        termDays = terms.paymentTermDays;
      }
    } else {
      const wantsOnAccount = dto.payments.some(
        (p) => p.method === PosPaymentMethod.ON_ACCOUNT,
      );
      if (wantsOnAccount) {
        throw new BadRequestException('Açık hesap için müşteri seçimi zorunlu');
      }
    }

    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, ...POS_SELLABLE },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        vatRate: true,
      },
    });
    const productById = new Map(products.map((p) => [p.id, p]));
    if (products.length !== productIds.length) {
      const blocked = await this.prisma.product.findMany({
        where: { id: { in: productIds.filter((id) => !productById.has(id)) } },
        select: { name: true },
      });
      throw new BadRequestException(
        blocked.length
          ? `POS satışına kapalı ürün: ${blocked.map((p) => p.name).join(', ')}`
          : 'Bir veya daha fazla ürün geçersiz',
      );
    }

    // Merge duplicate product lines (barcode re-scan semantics).
    const qtyByProduct = new Map<
      string,
      { quantity: number; discount: Prisma.Decimal }
    >();
    for (const item of dto.items) {
      const prev = qtyByProduct.get(item.productId) ?? {
        quantity: 0,
        discount: new Prisma.Decimal(0),
      };
      qtyByProduct.set(item.productId, {
        quantity: prev.quantity + item.quantity,
        discount: prev.discount.add(item.discountAmount ?? 0),
      });
    }

    const linePlans: Array<
      CartLineInput & {
        productName: string;
        sku: string;
        barcode: string | null;
      }
    > = [];

    for (const [productId, { quantity, discount }] of qtyByProduct) {
      const product = productById.get(productId)!;
      const resolved = await this.prices.resolvePrice(
        productId,
        customerContext,
      );
      if (!resolved || Number(resolved.amount) <= 0) {
        throw new BadRequestException(
          `Ürün için fiyat bulunamadı: ${product.sku}`,
        );
      }
      // Backend is source of truth — ignore any client unitPrice.
      const unitPrice = new Prisma.Decimal(resolved.amount);
      linePlans.push({
        productId,
        productName: product.name,
        sku: product.sku,
        barcode: product.barcode,
        quantity,
        unitPrice,
        discountAmount: discount,
        taxRate: new Prisma.Decimal(product.vatRate),
      });
    }

    const cart = this.priceLines(linePlans, dto);
    const { subtotal, taxTotal, grandTotal, discountTotal } = cart;
    if (discountTotal.greaterThan(0)) {
      if (!this.hasPermission(actor, 'pos.discount')) {
        throw new ForbiddenException('İndirim yetkisi yok (pos.discount)');
      }
      if (discountTotal.div(cart.gross).greaterThan(MAX_DISCOUNT_RATIO)) {
        throw new BadRequestException(
          `İndirim toplamı brütün %${MAX_DISCOUNT_RATIO.mul(100).toFixed(0)} oranını aşamaz`,
        );
      }
    }

    const paymentSum = sumMoney(
      dto.payments.map((p) => new Prisma.Decimal(p.amount)),
    );
    if (!paymentSum.equals(grandTotal)) {
      throw new BadRequestException(
        `Ödeme toplamı (${toMoneyString(paymentSum)}) satış tutarıyla (${toMoneyString(grandTotal)}) eşleşmiyor`,
      );
    }

    let sale: PosSaleRow;
    try {
      sale = await this.prisma.$transaction(async (tx) => {
        if (key) {
          const raced = await tx.posSale.findUnique({
            where: { idempotencyKey: key },
            include: posSaleInclude,
          });
          if (raced) {
            this.assertSameRequest(raced, dto, actor);
            return raced;
          }
        }

        const saleNumber = await this.nextSaleNumber(tx);
        const created = await tx.posSale.create({
          data: {
            saleNumber,
            registerId: register.id,
            warehouseId,
            userId: actor.id,
            customerId,
            status: PosSaleStatus.COMPLETED,
            subtotal,
            discountTotal,
            taxTotal,
            grandTotal,
            note: dto.note,
            idempotencyKey: key,
            completedAt: new Date(),
            items: {
              create: cart.lines.map((line) => ({
                productId: line.productId,
                productName: line.productName,
                sku: line.sku,
                barcode: line.barcode,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                discountAmount: line.discountAmount,
                taxRate: line.taxRate,
                taxAmount: line.taxAmount,
                lineSubtotal: line.lineSubtotal,
                lineTotal: line.lineTotal,
              })),
            },
            payments: {
              create: dto.payments.map((p) => ({
                method: p.method,
                amount: new Prisma.Decimal(p.amount),
                status: PosPaymentStatus.COMPLETED,
                referenceNumber: p.referenceNumber,
              })),
            },
          },
          include: posSaleInclude,
        });

        for (const item of inLockOrder(created.items)) {
          if (!item.productId) continue;
          await this.inventory.sellAvailableInTransaction(
            tx,
            item.productId,
            item.quantity,
            {
              warehouseId,
              createdBy: actor.id,
              referenceType: 'POS_SALE',
              referenceId: item.id,
              note: `POS ${created.saleNumber}`,
            },
          );
        }

        // Cari ledger (AccountTransaction) — only when a customer is attached.
        // Walk-in retail (customerId null): no ledger rows (AccountTransaction.userId required).
        // Pattern mirrors orders: SALE:POS:{saleId} debit + PAYMENT:POS:{paymentId} credits.
        // Future refunds: REFUND:POS:* / REVERSAL (existing accounting.service helpers).
        if (customerId) {
          const onAccountTotal = sumMoney(
            created.payments
              .filter((p) => p.method === PosPaymentMethod.ON_ACCOUNT)
              .map((p) => p.amount),
          );

          if (onAccountTotal.greaterThan(0)) {
            await this.accounting.assertCreditLimitAllows(
              customerId,
              onAccountTotal,
              tx,
            );
          }

          await this.accounting.recordIfAbsent({
            tx,
            userId: customerId,
            type: AccountTransactionType.SALE,
            amount: created.grandTotal,
            currency: created.currency,
            description: `POS sale ${created.saleNumber}`,
            reference: `SALE:POS:${created.id}`,
            referenceType: 'POS_SALE',
            referenceId: created.id,
            createdBy: actor.id,
            dueDate: onAccountTotal.isZero()
              ? null
              : this.dueDate(dto.dueDate, termDays),
          });

          for (const payment of created.payments) {
            if (payment.method === PosPaymentMethod.ON_ACCOUNT) {
              // Open account: debt remains (DEBIT only). No CREDIT until a later payment.
              continue;
            }
            await this.accounting.recordIfAbsent({
              tx,
              userId: customerId,
              type: AccountTransactionType.PAYMENT,
              amount: payment.amount,
              currency: created.currency,
              description: `POS ${payment.method} ${created.saleNumber}`,
              reference: `PAYMENT:POS:${payment.id}`,
              referenceType: 'POS_PAYMENT',
              referenceId: payment.id,
              createdBy: actor.id,
            });
          }
        }

        return created;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        if (key) {
          const existing = await this.prisma.posSale.findUnique({
            where: { idempotencyKey: key },
            include: posSaleInclude,
          });
          if (existing) return this.replay(existing, dto, actor);
        }
        throw new ConflictException('POS satış oluşturma çakışması');
      }
      throw error;
    }

    await this.audit.log({
      adminUserId: actor.id,
      action: 'POS_SALE_CREATED',
      entityType: 'PosSale',
      entityId: sale.id,
      metadata: {
        saleNumber: sale.saleNumber,
        grandTotal: toMoneyString(sale.grandTotal),
        retail: !sale.customerId,
        registerId: sale.registerId,
      },
    });

    return this.toResponse(
      sale,
      await this.optionalAccountSnapshot(sale.customerId),
    );
  }

  /** Given day, else the days of the customer; null: no due date. */
  private dueDate(given: string | undefined, termDays: number): Date | null {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: this.timezone(),
    }).format(new Date());
    if (given) {
      if (given < today) {
        throw new BadRequestException('Vade tarihi geçmiş bir gün olamaz');
      }
      return new Date(given);
    }
    return termDays > 0
      ? new Date(new Date(today).getTime() + termDays * 86_400_000)
      : null;
  }

  private async optionalAccountSnapshot(
    customerId: string | null,
  ): Promise<PosSaleResponseDto['account']> {
    if (!customerId) return null;
    const account = await this.accounting.getCurrentAccount(customerId);
    return {
      balance: account.balance,
      currency: account.currency,
      creditLimit: account.creditLimit ?? null,
      allowCredit: account.allowCredit ?? false,
    };
  }

  private priceLines<T extends CartLineInput>(
    lines: T[],
    dto: CreatePosSaleDto,
  ) {
    return priceCart(lines, {
      percent: dto.cartDiscountPercent,
      amount: dto.cartDiscountAmount,
    });
  }

  private async replay(
    sale: PosSaleRow,
    dto: CreatePosSaleDto,
    actor: AuthenticatedUser,
  ): Promise<PosSaleResponseDto> {
    this.assertSameRequest(sale, dto, actor);
    return this.toResponse(
      sale,
      await this.optionalAccountSnapshot(sale.customerId),
    );
  }

  /**
   * A reused key must carry the same sale. The stored lines are priced again
   * with the discounts of the request, so a later price change is no conflict.
   */
  private assertSameRequest(
    sale: PosSaleRow,
    dto: CreatePosSaleDto,
    actor: AuthenticatedUser,
  ): void {
    const wanted = new Map<
      string,
      { quantity: number; discount: Prisma.Decimal }
    >();
    for (const item of dto.items) {
      const prev = wanted.get(item.productId);
      wanted.set(item.productId, {
        quantity: (prev?.quantity ?? 0) + item.quantity,
        discount: new Prisma.Decimal(item.discountAmount ?? 0).add(
          prev?.discount ?? 0,
        ),
      });
    }
    const payments = (
      rows: CreatePosSaleDto['payments'] | PosSaleRow['payments'],
    ) =>
      rows
        .map(
          (p) =>
            `${p.method}:${toMoneyString(p.amount)}:${p.referenceNumber ?? ''}`,
        )
        .sort()
        .join('|');
    const repriced = this.priceLines(
      sale.items.map((item) => ({
        productId: item.productId ?? '',
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        taxRate: item.taxRate,
        discountAmount:
          wanted.get(item.productId ?? '')?.discount ?? new Prisma.Decimal(0),
      })),
      dto,
    );
    const same =
      sale.userId === actor.id &&
      sale.registerId === dto.registerId &&
      (!dto.warehouseId ||
        !sale.warehouseId ||
        sale.warehouseId === dto.warehouseId) &&
      sale.customerId === (dto.customerId ?? null) &&
      (sale.note ?? '') === (dto.note ?? '') &&
      sale.items.length === wanted.size &&
      sale.items.every(
        (item, index) =>
          wanted.get(item.productId ?? '')?.quantity === item.quantity &&
          repriced.lines[index].discountAmount.equals(item.discountAmount),
      ) &&
      payments(sale.payments) === payments(dto.payments);
    if (!same) {
      throw new ConflictException(
        'Bu satış anahtarı farklı bir satış için kullanılmış',
      );
    }
  }

  private async nextSaleNumber(tx: Prisma.TransactionClient): Promise<string> {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: this.timezone(),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = fmt.formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    const dateKey = `${y}${m}${d}`;

    await tx.posSaleNumberSequence.upsert({
      where: { dateKey },
      create: { dateKey, lastValue: 0 },
      update: {},
    });

    const updated = await tx.$queryRaw<Array<{ lastValue: number }>>`
      UPDATE pos_sale_number_sequences
      SET "lastValue" = "lastValue" + 1
      WHERE "dateKey" = ${dateKey}
      RETURNING "lastValue"
    `;

    const seq = updated[0]?.lastValue;
    if (!seq) {
      throw new ConflictException('POS satış numarası üretilemedi');
    }

    return `POS-${dateKey}-${String(seq).padStart(6, '0')}`;
  }

  private toRegister(r: {
    id: string;
    name: string;
    code: string;
    isActive: boolean;
    openedAt: Date | null;
    closedAt: Date | null;
  }): PosRegisterDto {
    return {
      id: r.id,
      name: r.name,
      code: r.code,
      isActive: r.isActive,
      openedAt: r.openedAt?.toISOString() ?? null,
      closedAt: r.closedAt?.toISOString() ?? null,
    };
  }

  private toResponse(
    sale: PosSaleRow,
    account: PosSaleResponseDto['account'] = null,
  ): PosSaleResponseDto {
    const returnedByItem = new Map<string, number>();
    for (const ret of sale.returns ?? []) {
      for (const ri of ret.items) {
        returnedByItem.set(
          ri.saleItemId,
          (returnedByItem.get(ri.saleItemId) ?? 0) + ri.quantity,
        );
      }
    }

    return {
      id: sale.id,
      saleNumber: sale.saleNumber,
      registerId: sale.registerId,
      userId: sale.userId,
      customerId: sale.customerId,
      status: sale.status,
      currency: sale.currency,
      subtotal: toMoneyString(sale.subtotal),
      discountTotal: toMoneyString(sale.discountTotal),
      taxTotal: toMoneyString(sale.taxTotal),
      grandTotal: toMoneyString(sale.grandTotal),
      note: sale.note,
      idempotencyKey: sale.idempotencyKey,
      completedAt: sale.completedAt?.toISOString() ?? null,
      createdAt: sale.createdAt.toISOString(),
      items: sale.items.map((item) => {
        const returnedQuantity = returnedByItem.get(item.id) ?? 0;
        return {
          id: item.id,
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          barcode: item.barcode,
          quantity: item.quantity,
          returnedQuantity,
          returnableQuantity: Math.max(0, item.quantity - returnedQuantity),
          unitPrice: toMoneyString(item.unitPrice),
          discountAmount: toMoneyString(item.discountAmount),
          taxRate: toMoneyString(item.taxRate),
          taxAmount: toMoneyString(item.taxAmount),
          lineSubtotal: toMoneyString(item.lineSubtotal),
          lineTotal: toMoneyString(item.lineTotal),
        };
      }),
      payments: sale.payments.map((p) => ({
        id: p.id,
        method: p.method,
        amount: toMoneyString(p.amount),
        status: p.status,
        referenceNumber: p.referenceNumber,
        createdAt: p.createdAt.toISOString(),
      })),
      customer: sale.customer
        ? {
            id: sale.customer.id,
            firstName: sale.customer.firstName,
            lastName: sale.customer.lastName,
            email: sale.customer.email,
          }
        : null,
      cashier: sale.user
        ? {
            id: sale.user.id,
            firstName: sale.user.firstName,
            lastName: sale.user.lastName,
            email: sale.user.email,
          }
        : null,
      register: sale.register ? this.toRegister(sale.register) : null,
      account,
    };
  }
}
