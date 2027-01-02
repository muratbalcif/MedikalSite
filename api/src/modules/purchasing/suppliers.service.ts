import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Supplier } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateSupplierDto,
  SupplierAdjustmentDto,
  SupplierListQueryDto,
  UpdateSupplierDto,
} from './dto/purchasing.dto';
import { PurchasingContextService } from './purchasing-context.service';
import {
  codeNumber,
  day,
  isUnique,
  oneAtATime,
  postToLedger,
  purchaseCode,
  reverseInLedger,
  supplierCode,
} from './supplier-ledger';

/** Reversed rows cancel out, so cancelled documents count in no total. */
export const LEDGER_TOTALS = Prisma.sql`
  SELECT "supplierId",
    COALESCE(sum(credit - debit) FILTER (WHERE type = 'PURCHASE'), 0) AS purchased,
    COALESCE(sum(debit - credit) FILTER (WHERE type = 'RETURN'), 0) AS returned,
    COALESCE(sum(debit - credit) FILTER (WHERE type = 'PAYMENT'), 0) AS paid,
    COALESCE(sum(credit - debit), 0) AS balance
  FROM supplier_transactions
  GROUP BY "supplierId"`;

type Totals = {
  purchased: Prisma.Decimal;
  returned: Prisma.Decimal;
  paid: Prisma.Decimal;
  balance: Prisma.Decimal;
};
const money = (totals?: Totals) => ({
  purchased: (totals?.purchased ?? 0).toFixed(2),
  returned: (totals?.returned ?? 0).toFixed(2),
  paid: (totals?.paid ?? 0).toFixed(2),
  /** Positive: we owe the supplier. */
  balance: (totals?.balance ?? 0).toFixed(2),
});

export const likeText = (text: string) =>
  `%${text.replace(/[\\%_]/g, '\\$&')}%`;

@Injectable()
export class SuppliersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: PurchasingContextService,
  ) {}

  async list(query: SupplierListQueryDto) {
    const where = [Prisma.sql`TRUE`];
    if (query.state === 'active') where.push(Prisma.sql`s."isActive"`);
    if (query.state === 'passive') where.push(Prisma.sql`NOT s."isActive"`);
    if (query.state === 'debt') where.push(Prisma.sql`t.balance > 0`);
    if (query.q) {
      const like = likeText(query.q);
      where.push(
        Prisma.sql`(s.name ILIKE ${like} OR s."contactName" ILIKE ${like}
          OR s."taxNumber" ILIKE ${like} OR s.phone ILIKE ${like}
          OR s.email ILIKE ${like} OR s.number = ${codeNumber(query.q) ?? -1})`,
      );
    }
    const column = {
      name: Prisma.sql`lower(s.name)`,
      number: Prisma.sql`s.number`,
      purchased: Prisma.sql`COALESCE(t.purchased, 0)`,
      balance: Prisma.sql`COALESCE(t.balance, 0)`,
    }[query.sort ?? 'name'];
    const direction =
      query.order === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const from = Prisma.sql`
      FROM suppliers s
      LEFT JOIN (${LEDGER_TOTALS}) t ON t."supplierId" = s.id
      WHERE ${Prisma.join(where, ' AND ')}`;
    const [[{ total }], rows] = await Promise.all([
      this.prisma.$queryRaw<[{ total: number }]>`
        SELECT count(*)::int AS total ${from}`,
      this.prisma.$queryRaw<(Supplier & Totals)[]>`
        SELECT s.*, t.purchased, t.returned, t.paid, t.balance ${from}
        ORDER BY ${column} ${direction}, s.number
        LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`,
    ]);
    return buildPaginatedResponse(
      rows.map(({ purchased, returned, paid, balance, ...supplier }) => ({
        ...supplier,
        code: supplierCode(supplier.number),
        ...(balance === null
          ? money()
          : money({ purchased, returned, paid, balance })),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async get(id: string) {
    const supplier = await this.context.supplier(id);
    const [totals] = await this.prisma.$queryRaw<Totals[]>`
      SELECT * FROM (${LEDGER_TOTALS}) t WHERE "supplierId" = ${id}::uuid`;
    return {
      ...supplier,
      code: supplierCode(supplier.number),
      ...money(totals),
    };
  }

  async create(dto: CreateSupplierDto, actor: AuthenticatedUser) {
    const supplier = await this.save(() =>
      this.prisma.supplier.create({
        data: { ...emptyToNull(dto), name: dto.name },
      }),
    );
    await this.log(actor, 'SUPPLIER_CREATED', supplier.id);
    return this.get(supplier.id);
  }

  async update(id: string, dto: UpdateSupplierDto, actor: AuthenticatedUser) {
    await this.context.supplier(id);
    await this.save(() =>
      this.prisma.supplier.update({ where: { id }, data: emptyToNull(dto) }),
    );
    await this.log(actor, 'SUPPLIER_UPDATED', id, {
      fields: Object.keys(dto),
      isActive: dto.isActive,
    });
    return this.get(id);
  }

  /** What was bought from the supplier, with the latest price. */
  async products(id: string) {
    await this.context.supplier(id);
    const rows = await this.prisma.$queryRaw<
      {
        productId: string;
        name: string;
        sku: string;
        quantity: number;
        total: Prisma.Decimal;
        lastCost: Prisma.Decimal;
        lastDate: string;
      }[]
    >`
      SELECT p.id AS "productId", p.name, p.sku,
        sum(CASE WHEN h.type = 'RETURN' THEN -i.quantity ELSE i.quantity END)::int AS quantity,
        sum(CASE WHEN h.type = 'RETURN' THEN -i.total ELSE i.total END) AS total,
        (array_agg(i."unitCost" ORDER BY h."invoiceDate" DESC, h.number DESC)
          FILTER (WHERE h.type = 'PURCHASE'))[1] AS "lastCost",
        to_char(max(h."invoiceDate") FILTER (WHERE h.type = 'PURCHASE'), 'YYYY-MM-DD') AS "lastDate"
      FROM purchase_items i
      JOIN purchase_invoices h ON h.id = i."invoiceId"
      JOIN products p ON p.id = i."productId"
      WHERE h."supplierId" = ${id}::uuid AND h.status = 'APPROVED'
      GROUP BY p.id
      ORDER BY p.name
      LIMIT 1000`;
    return rows.map((row) => ({
      ...row,
      total: row.total.toFixed(2),
      lastCost: row.lastCost.toFixed(4),
    }));
  }

  /** Opening balance, every row with its running balance, and the totals. */
  async statement(id: string, range: { from?: string; to?: string }) {
    const supplier = await this.get(id);
    const before = range.from
      ? await this.prisma.supplierTransaction.aggregate({
          where: { supplierId: id, date: { lt: day(range.from) } },
          _sum: { debit: true, credit: true },
        })
      : null;
    const zero = new Prisma.Decimal(0);
    const opening = (before?._sum.credit ?? zero).sub(
      before?._sum.debit ?? zero,
    );
    const rows = await this.prisma.supplierTransaction.findMany({
      where: {
        supplierId: id,
        date: {
          gte: range.from ? day(range.from) : undefined,
          lte: range.to ? day(range.to) : undefined,
        },
      },
      include: { reversedBy: { select: { id: true } } },
      orderBy: [{ date: 'asc' }, { sequence: 'asc' }],
      take: 10_001,
    });
    if (rows.length > 10_000) {
      throw new BadRequestException(
        'Ekstre çok uzun, daha kısa bir tarih aralığı seçin',
      );
    }
    const people = await this.context.people(rows.map((r) => r.createdById));
    let balance = opening;
    let debit = zero;
    let credit = zero;
    const lines = rows.map((row) => {
      balance = balance.add(row.credit).sub(row.debit);
      debit = debit.add(row.debit);
      credit = credit.add(row.credit);
      return {
        id: row.id,
        type: row.type,
        date: row.date.toISOString().slice(0, 10),
        description: row.description,
        debit: row.debit.toFixed(2),
        credit: row.credit.toFixed(2),
        balance: balance.toFixed(2),
        documentId: row.documentId,
        isReversal: row.reversalOfId !== null,
        isReversed: row.reversedBy !== null,
        createdBy: people(row.createdById),
      };
    });
    return {
      supplier,
      opening: opening.toFixed(2),
      rows: lines,
      debit: debit.toFixed(2),
      credit: credit.toFixed(2),
      closing: balance.toFixed(2),
    };
  }

  /** Opening balances and corrections that have no document. */
  async adjust(
    supplierId: string,
    dto: SupplierAdjustmentDto,
    actor: AuthenticatedUser,
  ) {
    await this.context.supplier(supplierId);
    const reference = `ADJUSTMENT:${dto.requestId}`;
    const amount = new Prisma.Decimal(dto.amount);
    await this.prisma.$transaction(async (tx) => {
      await oneAtATime(tx, dto.requestId);
      const done = await tx.supplierTransaction.findUnique({
        where: { reference },
      });
      if (done) {
        const side = dto.side === 'DEBIT' ? done.debit : done.credit;
        if (done.supplierId === supplierId && side.equals(amount)) return;
        throw new ConflictException('Bu düzeltme daha önce kaydedildi');
      }
      await postToLedger(tx, {
        supplierId,
        type: dto.side === 'DEBIT' ? 'DEBIT_ADJUSTMENT' : 'CREDIT_ADJUSTMENT',
        date: day(dto.date),
        [dto.side === 'DEBIT' ? 'debit' : 'credit']: amount,
        description: dto.description,
        reference,
        createdById: actor.id,
      });
    });
    await this.log(actor, 'SUPPLIER_ADJUSTED', supplierId, {
      side: dto.side,
      amount: dto.amount,
    });
    return this.get(supplierId);
  }

  async reverseAdjustment(
    transactionId: string,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    const row = await this.prisma.supplierTransaction.findUnique({
      where: { id: transactionId },
    });
    if (!row) throw new NotFoundException('Cari hareket bulunamadı');
    if (!row.reference.startsWith('ADJUSTMENT:')) {
      throw new ConflictException(
        'Fatura ve ödeme hareketleri kendi belgelerinden iptal edilir',
      );
    }
    await this.prisma.$transaction((tx) =>
      reverseInLedger(
        tx,
        row.reference,
        reason,
        actor.id,
        this.context.todayDate(),
      ),
    );
    await this.log(actor, 'SUPPLIER_ADJUSTMENT_REVERSED', row.supplierId, {
      transactionId,
      reason,
    });
    return this.get(row.supplierId);
  }

  /** Approved purchases that are not fully paid, for the payment screen. */
  async openInvoices(id: string) {
    await this.context.supplier(id);
    const rows = await this.prisma.$queryRaw<OpenInvoice[]>`
      SELECT * FROM (${OPEN_INVOICES}) o
      WHERE o."supplierId" = ${id}::uuid
      ORDER BY o."dueDate" NULLS LAST, o.number
      LIMIT 500`;
    return rows.map(openInvoice);
  }

  private async save<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (isUnique(error)) {
        throw new ConflictException(
          'Bu vergi numarasıyla kayıtlı bir tedarikçi var',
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
      entityType: 'Supplier',
      entityId,
      metadata,
    });
  }
}

export type OpenInvoice = {
  id: string;
  number: number;
  supplierId: string;
  supplierName: string;
  warehouseId: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  grandTotal: Prisma.Decimal;
  remaining: Prisma.Decimal;
};
/** Payments on account close no invoice; the supplier balance counts them. */
export const OPEN_INVOICES = Prisma.sql`
  SELECT * FROM (
    SELECT h.id, h.number, h."supplierId", s.name AS "supplierName",
      h."warehouseId", h."invoiceNumber",
      to_char(h."invoiceDate", 'YYYY-MM-DD') AS "invoiceDate",
      to_char(h."dueDate", 'YYYY-MM-DD') AS "dueDate",
      h."grandTotal",
      h."grandTotal"
        - COALESCE((SELECT sum(p.amount) FROM supplier_payments p
            WHERE p."invoiceId" = h.id AND p."reversedAt" IS NULL), 0)
        - COALESCE((SELECT sum(r."grandTotal") FROM purchase_invoices r
            WHERE r."originalId" = h.id AND r.status = 'APPROVED'), 0) AS remaining
    FROM purchase_invoices h
    JOIN suppliers s ON s.id = h."supplierId"
    WHERE h.type = 'PURCHASE' AND h.status = 'APPROVED'
  ) x WHERE x.remaining > 0`;
export const openInvoice = (row: OpenInvoice) => ({
  ...row,
  code: purchaseCode({ type: 'PURCHASE', number: row.number }),
  grandTotal: row.grandTotal.toFixed(2),
  remaining: row.remaining.toFixed(2),
});

/** An emptied field is stored as null, one that was not sent is kept. */
function emptyToNull<T extends object>(dto: T): T {
  return Object.fromEntries(
    Object.entries(dto).map(([key, value]) => [
      key,
      value === '' ? null : (value as unknown),
    ]),
  ) as T;
}
