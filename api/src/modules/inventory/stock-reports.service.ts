import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { EnvironmentVariables } from '../../config/env.validation';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import {
  StockListQueryDto,
  StockMovementQueryDto,
  StockProductQueryDto,
} from './dto/stock.dto';
import { StockAccessService } from './stock-access.service';
import { productSearch } from './stock-documents.service';

const AVAILABLE = Prisma.sql`(i.quantity - i."reservedQuantity")`;

/** The cost of the latest entry that recorded one. */
const LAST_COST = Prisma.sql`
  SELECT DISTINCT ON ("productId") "productId", "unitCost"
  FROM inventory_transactions
  WHERE "unitCost" IS NOT NULL
  ORDER BY "productId", "createdAt" DESC`;

const RETAIL = Prisma.sql`
  SELECT DISTINCT ON ("productId") "productId", price
  FROM product_prices
  WHERE type = 'RETAIL' AND active
    AND ("validFrom" IS NULL OR "validFrom" <= now() AT TIME ZONE 'UTC')
    AND ("validTo" IS NULL OR "validTo" >= now() AT TIME ZONE 'UTC')
  ORDER BY "productId", "updatedAt" DESC`;

export type StockRow = {
  productId: string;
  name: string;
  sku: string;
  barcode: string | null;
  active: boolean;
  warehouseId: string;
  warehouseName: string;
  quantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  minimumQuantity: number;
  maximumQuantity: number | null;
};

@Injectable()
export class StockReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: StockAccessService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  private timezone(): string {
    return (
      this.config.get('BUSINESS_TIMEZONE', { infer: true }) ?? 'Europe/Istanbul'
    );
  }

  /** UTC moment at which a day starts in the shop (movements store UTC). */
  private dayStart(date?: string, addDays = 0): Prisma.Sql {
    const tz = this.timezone();
    const day = date
      ? Prisma.sql`${date.slice(0, 10)}::date`
      : Prisma.sql`(now() AT TIME ZONE ${tz}::text)::date`;
    return Prisma.sql`(((${day} + ${addDays}::int)::timestamp AT TIME ZONE ${tz}::text) AT TIME ZONE 'UTC')`;
  }

  private inScope(scope: string[] | null): Prisma.Sql {
    return scope
      ? Prisma.sql`i."warehouseId" IN (${Prisma.join(
          scope.map((id) => Prisma.sql`${id}::uuid`),
        )})`
      : Prisma.sql`TRUE`;
  }

  async list(query: StockListQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const where = [this.inScope(scope)];
    const text = query.q?.trim();
    if (text) {
      const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      where.push(
        Prisma.sql`(p.name ILIKE ${like} OR p.sku ILIKE ${like} OR p.barcode = ${text})`,
      );
    }
    if (query.state) {
      where.push(
        Prisma.sql`p.active`,
        {
          critical: Prisma.sql`${AVAILABLE} > 0 AND ${AVAILABLE} <= i."minimumQuantity"`,
          out: Prisma.sql`${AVAILABLE} <= 0`,
          below: Prisma.sql`${AVAILABLE} < i."minimumQuantity"`,
        }[query.state],
      );
    }
    const from = Prisma.sql`
      FROM inventories i
      JOIN products p ON p.id = i."productId"
      JOIN warehouses w ON w.id = i."warehouseId"
      WHERE ${Prisma.join(where, ' AND ')}`;
    const order = query.state
      ? Prisma.sql`${AVAILABLE} ASC, p.name ASC, i.id ASC`
      : Prisma.sql`p.name ASC, i.id ASC`;
    const [[{ total }], rows] = await Promise.all([
      this.prisma.$queryRaw<[{ total: number }]>`
        SELECT count(*)::int AS total ${from}`,
      this.prisma.$queryRaw<StockRow[]>`
        SELECT p.id AS "productId", p.name, p.sku, p.barcode, p.active,
          w.id AS "warehouseId", w.name AS "warehouseName",
          i.quantity, i."reservedQuantity", ${AVAILABLE} AS "availableQuantity",
          i."minimumQuantity", i."maximumQuantity"
        ${from}
        ORDER BY ${order}
        LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`,
    ]);
    return buildPaginatedResponse(rows, total, query.page, query.limit);
  }

  /** Product search for entries, transfers and counts; an exact code comes first. */
  async products(query: StockProductQueryDto, actor: AuthenticatedUser) {
    await this.access.assert(actor, query.warehouseId);
    const text = query.q.trim();
    const select = {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      inventories: {
        where: { warehouseId: query.warehouseId },
        select: { quantity: true, reservedQuantity: true },
      },
    } satisfies Prisma.ProductSelect;
    const exact = await this.prisma.product.findMany({
      where: {
        OR: [{ barcode: text }, { sku: { equals: text, mode: 'insensitive' } }],
      },
      select,
    });
    const rest = exact.length
      ? []
      : await this.prisma.product.findMany({
          where: { ...productSearch(text), active: true },
          select,
          orderBy: { name: 'asc' },
          take: 20,
        });
    return [...exact, ...rest].map(({ inventories: [stock], ...product }) => ({
      ...product,
      exact: exact.length > 0,
      quantity: stock?.quantity ?? 0,
      availableQuantity: stock ? stock.quantity - stock.reservedQuantity : 0,
    }));
  }

  async product(productId: string, actor: AuthenticatedUser) {
    const scope = await this.access.scope(actor);
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        inventories: {
          where: scope ? { warehouseId: { in: scope } } : undefined,
          include: { warehouse: { select: { name: true } } },
          orderBy: { warehouse: { name: 'asc' } },
        },
      },
    });
    if (!product) throw new NotFoundException('Ürün bulunamadı');
    const { inventories, ...rest } = product;
    return {
      ...rest,
      stocks: inventories.map((row) => ({
        warehouseId: row.warehouseId,
        warehouseName: row.warehouse.name,
        quantity: row.quantity,
        reservedQuantity: row.reservedQuantity,
        availableQuantity: row.quantity - row.reservedQuantity,
        minimumQuantity: row.minimumQuantity,
        maximumQuantity: row.maximumQuantity,
      })),
    };
  }

  async movements(query: StockMovementQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const range = await this.range(query);
    const where: Prisma.InventoryTransactionWhereInput = {
      productId: query.productId,
      type: query.type,
      createdAt: range,
      inventory: {
        product: productSearch(query.q),
        warehouseId: scope ? { in: scope } : undefined,
      },
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.inventoryTransaction.count({ where }),
      this.prisma.inventoryTransaction.findMany({
        where,
        include: {
          inventory: {
            select: {
              product: { select: { name: true, sku: true } },
              warehouse: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    const users = await this.prisma.user.findMany({
      where: {
        id: {
          in: rows.flatMap((row) => (row.createdBy ? [row.createdBy] : [])),
        },
      },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(
      users.map((user) => [
        user.id,
        `${user.firstName} ${user.lastName}`.trim(),
      ]),
    );
    return buildPaginatedResponse(
      rows.map(({ inventory, unitCost, ...row }) => ({
        ...row,
        unitCost: unitCost?.toFixed(2) ?? null,
        product: inventory.product,
        warehouse: inventory.warehouse,
        createdByName: row.createdBy
          ? (names.get(row.createdBy) ?? null)
          : null,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  private async range(query: { from?: string; to?: string }) {
    if (!query.from && !query.to) return undefined;
    const [bounds] = await this.prisma.$queryRaw<[{ from: Date; to: Date }]>`
      SELECT ${this.dayStart(query.from ?? query.to)} AS "from",
        ${this.dayStart(query.to ?? query.from, 1)} AS "to"`;
    return {
      gte: query.from ? bounds.from : undefined,
      lt: query.to ? bounds.to : undefined,
    };
  }

  async overview(actor: AuthenticatedUser, warehouseId?: string) {
    const scope = await this.access.readScope(actor, warehouseId);
    // Between two shown warehouses a transfer is neither in nor out.
    const transfers =
      scope?.length === 1
        ? Prisma.sql`TRUE`
        : Prisma.sql`t.type NOT IN ('TRANSFER_IN', 'TRANSFER_OUT')`;
    const [[stock], [today], value] = await Promise.all([
      this.prisma.$queryRaw<
        [{ stocked: number; critical: number; out: number }]
      >`
        SELECT
          count(DISTINCT i."productId") FILTER (WHERE i.quantity > 0)::int AS stocked,
          count(*) FILTER (WHERE p.active AND ${AVAILABLE} > 0
            AND ${AVAILABLE} <= i."minimumQuantity")::int AS critical,
          count(*) FILTER (WHERE p.active AND ${AVAILABLE} <= 0)::int AS out
        FROM inventories i
        JOIN products p ON p.id = i."productId"
        WHERE ${this.inScope(scope)}`,
      this.prisma.$queryRaw<[{ in: number; out: number }]>`
        SELECT
          COALESCE(sum(t."newQuantity" - t."previousQuantity")
            FILTER (WHERE t."newQuantity" > t."previousQuantity"), 0)::int AS "in",
          COALESCE(sum(t."previousQuantity" - t."newQuantity")
            FILTER (WHERE t."newQuantity" < t."previousQuantity"), 0)::int AS "out"
        FROM inventory_transactions t
        JOIN inventories i ON i.id = t."inventoryId"
        WHERE ${this.inScope(scope)} AND ${transfers}
          AND t.type NOT IN ('RESERVATION', 'RELEASE')
          AND t."createdAt" >= ${this.dayStart()}`,
      this.valueRows(scope),
    ]);
    return {
      stockedProducts: stock.stocked,
      criticalProducts: stock.critical,
      outOfStockProducts: stock.out,
      todayIn: today.in,
      todayOut: today.out,
      value: this.totals(value),
    };
  }

  async value(actor: AuthenticatedUser, warehouseId?: string) {
    const rows = await this.valueRows(
      await this.access.readScope(actor, warehouseId),
    );
    return { total: this.totals(rows), warehouses: rows };
  }

  /** Goods without a recorded cost are counted apart, never guessed. */
  private async valueRows(scope: string[] | null) {
    const rows = await this.prisma.$queryRaw<
      {
        warehouseId: string;
        warehouseName: string;
        quantity: number;
        costValue: Prisma.Decimal;
        retailValue: Prisma.Decimal;
        withoutCost: number;
      }[]
    >`
      SELECT w.id AS "warehouseId", w.name AS "warehouseName",
        sum(i.quantity)::int AS quantity,
        COALESCE(sum(i.quantity * c."unitCost"), 0) AS "costValue",
        COALESCE(sum(i.quantity * r.price), 0) AS "retailValue",
        count(*) FILTER (WHERE c."unitCost" IS NULL)::int AS "withoutCost"
      FROM inventories i
      JOIN warehouses w ON w.id = i."warehouseId"
      LEFT JOIN (${LAST_COST}) c ON c."productId" = i."productId"
      LEFT JOIN (${RETAIL}) r ON r."productId" = i."productId"
      WHERE i.quantity > 0 AND ${this.inScope(scope)}
      GROUP BY w.id, w.name
      ORDER BY w.name`;
    return rows.map((row) => ({
      ...row,
      costValue: row.costValue.toFixed(2),
      retailValue: row.retailValue.toFixed(2),
    }));
  }

  private totals(
    rows: {
      quantity: number;
      costValue: string;
      retailValue: string;
      withoutCost: number;
    }[],
  ) {
    const zero = new Prisma.Decimal(0);
    return {
      quantity: rows.reduce((sum, row) => sum + row.quantity, 0),
      withoutCost: rows.reduce((sum, row) => sum + row.withoutCost, 0),
      costValue: rows
        .reduce((sum, row) => sum.add(row.costValue), zero)
        .toFixed(2),
      retailValue: rows
        .reduce((sum, row) => sum.add(row.retailValue), zero)
        .toFixed(2),
    };
  }

  /** Pieces per movement type in a period. */
  async movementTotals(query: StockMovementQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const where = [
      this.inScope(scope),
      Prisma.sql`t.type NOT IN ('RESERVATION', 'RELEASE')`,
    ];
    if (query.from) {
      where.push(Prisma.sql`t."createdAt" >= ${this.dayStart(query.from)}`);
    }
    if (query.to) {
      where.push(Prisma.sql`t."createdAt" < ${this.dayStart(query.to, 1)}`);
    }
    return this.prisma.$queryRaw<
      { type: string; movements: number; change: number }[]
    >`
      SELECT t.type::text AS type, count(*)::int AS movements,
        sum(t."newQuantity" - t."previousQuantity")::int AS change
      FROM inventory_transactions t
      JOIN inventories i ON i.id = t."inventoryId"
      WHERE ${Prisma.join(where, ' AND ')}
      GROUP BY t.type
      ORDER BY t.type`;
  }
}
