import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AccountTransactionType, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { omit } from '../../common/utils/omit.util';
import { EnvironmentVariables } from '../../config/env.validation';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AccountingService } from '../payments/accounting.service';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasingContextService } from '../purchasing/purchasing-context.service';
import { code, day, oneAtATime } from '../purchasing/supplier-ledger';
import {
  AccountQueryDto,
  AllocationDto,
  CollectDto,
  CreatePlanDto,
  DebtQueryDto,
  PaymentQueryDto,
  RangeDto,
} from './dto/accounts.dto';
import {
  addMonths,
  DebtPart,
  debtParts,
  ledgerNote,
  localDay,
  PART_COLUMNS,
  PART_ORDER,
  partStatus,
  splitAmount,
} from './receivables';

export const customerCode = (number: number) => code('MUS', number, 5);
export const collectionCode = (number: number) => code('TAH', number);
/** The number in MUS-00012 or TAH-000123, for searches. */
export const numberIn = (text: string | undefined, prefix: 'MUS' | 'TAH') => {
  const match = new RegExp(`^${prefix}-?0*(\\d{1,9})$`, 'i').exec(text ?? '');
  return match ? Number(match[1]) : undefined;
};

/** Company name, else the person. */
export const CUSTOMER_NAME = Prisma.sql`COALESCE(
  (SELECT c."companyName" FROM corporate_customers c WHERE c."userId" = u.id),
  trim(u."firstName" || ' ' || u."lastName"))`;

/** Every word must be somewhere in the name, company or phone. */
export function customerMatches(q?: string): Prisma.Sql {
  const words = q?.trim().split(/\s+/).filter(Boolean) ?? [];
  const number = numberIn(q?.trim(), 'MUS');
  if (number !== undefined) return Prisma.sql`u."customerNumber" = ${number}`;
  // "0532 111 22 33" is one number, not four words.
  const digits = (q ?? '').replace(/\D/g, '');
  if (digits.length >= 7 && /^[\d\s()+-]+$/.test(q ?? '')) {
    const like = `%${digits.slice(-10)}%`;
    return Prisma.sql`(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g') LIKE ${like}
      OR EXISTS (SELECT 1 FROM customer_profiles cp WHERE cp."customerId" = u.id
        AND regexp_replace(COALESCE(cp."secondPhone", ''), '[^0-9]', '', 'g') LIKE ${like}))`;
  }
  const escape = (text: string) => text.replace(/[\\%_]/g, '\\$&');
  return Prisma.join(
    [
      Prisma.sql`TRUE`,
      // The database does not treat ı/I and i/İ as equal, so all become i.
      ...words.map(
        (word) =>
          Prisma.sql`translate(concat_ws(' ', u."firstName", u."lastName", u.phone, u.email,
            (SELECT concat_ws(' ', c."companyName", c."taxNumber") FROM corporate_customers c WHERE c."userId" = u.id)
          ), 'ıIİ', 'iii') ILIKE ${`%${escape(word).replace(/[ıIİ]/g, 'i')}%`}`,
      ),
    ],
    ' AND ',
  );
}

/** Stock phrases of the statement, made from the reference of a row. */
const MOVE_KIND = Prisma.sql`CASE
  WHEN t.reference LIKE 'REVERSAL:POS_RETURN:%' THEN 'SALE_RETURN'
  WHEN t.reference LIKE 'REVERSAL:%' THEN 'REVERSAL'
  WHEN t.type = 'REFUND' THEN 'REFUND'
  WHEN t."referenceType" = 'POS_SALE' THEN COALESCE((
    SELECT CASE WHEN count(DISTINCT p.method) > 1 THEN 'MIXED_SALE'
      ELSE min(CASE p.method WHEN 'CASH' THEN 'CASH_SALE' WHEN 'CARD' THEN 'CARD_SALE'
        WHEN 'ON_ACCOUNT' THEN 'CREDIT_SALE' ELSE 'BANK_SALE' END) END
    FROM pos_payments p WHERE p."saleId" = t."referenceId"::uuid), 'MIXED_SALE')
  WHEN t.type = 'SALE' THEN 'ORDER'
  WHEN t.reference LIKE 'PAYMENT:CUSTOMER:%' THEN 'COLLECTION'
  WHEN t."referenceType" IN ('MANUAL', 'ADJUSTMENT')
    THEN CASE WHEN t.type = 'PAYMENT' THEN 'CREDIT_ADJUSTMENT' ELSE 'DEBIT_ADJUSTMENT' END
  ELSE 'PAYMENT' END`;

const sum = (values: Prisma.Decimal[]) =>
  values.reduce((total, value) => total.add(value), new Prisma.Decimal(0));

/** The account of a customer: debts, collections, installments, statement. */
@Injectable()
export class CustomerAccountsService {
  readonly zone: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounting: AccountingService,
    private readonly context: PurchasingContextService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.zone =
      config.get('BUSINESS_TIMEZONE', { infer: true }) ?? 'Europe/Istanbul';
  }

  /** Open and settled parts of one customer, oldest first. */
  parts(
    customerId: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<DebtPart[]> {
    return client.$queryRaw<DebtPart[]>`
      SELECT ${PART_COLUMNS} FROM (${debtParts(this.zone, customerId)}) d
      ORDER BY ${PART_ORDER}`;
  }

  async summary(customerId: string) {
    await this.customer(customerId);
    const today = this.context.today();
    const [account, parts, [totals]] = await Promise.all([
      this.accounting.getCurrentAccount(customerId),
      this.parts(customerId),
      this.prisma.$queryRaw<{ sales: string; collected: string }[]>`
        SELECT (
          COALESCE((SELECT sum("grandTotal") FROM pos_sales
            WHERE "customerId" = ${customerId}::uuid AND status <> 'CANCELLED'), 0)
          - COALESCE((SELECT sum(r."totalAmount") FROM pos_returns r JOIN pos_sales s ON s.id = r."saleId"
            WHERE s."customerId" = ${customerId}::uuid), 0)
          + COALESCE((SELECT sum("totalAmount") FROM sales
            WHERE "customerId" = ${customerId}::uuid AND status = 'COMPLETED'), 0)
          + COALESCE((SELECT sum("totalAmount") FROM orders
            WHERE "userId" = ${customerId}::uuid AND status NOT IN ('CANCELLED', 'RETURNED')), 0)
        )::numeric(14,2)::text AS sales,
        COALESCE((SELECT sum(CASE WHEN t.type = 'PAYMENT' THEN t.amount ELSE -t.amount END)
          FROM account_transactions t WHERE t."userId" = ${customerId}::uuid
            AND (t.reference LIKE 'PAYMENT:%' OR t.reference LIKE 'REVERSAL:PAYMENT:%' OR t.type = 'REFUND')
        ), 0)::numeric(14,2)::text AS collected`,
    ]);
    const open = parts.filter((part) => Number(part.open) > 0);
    const overdue = sum(
      open
        .filter((part) => part.dueDate && part.dueDate < today)
        .map((part) => new Prisma.Decimal(part.open)),
    );
    const limit = account.creditLimit;
    return {
      totalSales: totals.sales,
      totalCollected: totals.collected,
      totalDebit: account.totalDebit,
      totalCredit: account.totalCredit,
      /** Positive: the customer owes the shop. */
      balance: account.balance,
      overdue: overdue.toFixed(2),
      allowCredit: account.allowCredit ?? false,
      creditLimit: limit ?? null,
      creditLeft: limit
        ? Prisma.Decimal.max(
            new Prisma.Decimal(limit).sub(account.balance),
            0,
          ).toFixed(2)
        : null,
      paymentTermDays: account.paymentTermDays ?? 0,
      debts: open.map((part) => ({
        ...part,
        status: partStatus(part, today),
        canCollect: part.debtId !== null && part.source !== 'ORDER',
      })),
    };
  }

  async accounts(query: AccountQueryDto) {
    const state = {
      debtor: Prisma.sql`a.balance > 0`,
      creditor: Prisma.sql`a.balance < 0`,
      overdue: Prisma.sql`a.overdue > 0`,
      all: Prisma.sql`TRUE`,
    }[query.state ?? 'all'];
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        number: number;
        name: string;
        phone: string | null;
        balance: string;
        overdue: string;
        nextDue: string | null;
        total: number;
      }[]
    >`
      SELECT a.id, a.number, a.name, a.phone, a.balance::numeric(14,2)::text AS balance,
        a.overdue::numeric(14,2)::text AS overdue, to_char(a.next, 'YYYY-MM-DD') AS "nextDue",
        count(*) OVER ()::int AS total
      FROM (
        SELECT u.id, u."customerNumber" AS number, ${CUSTOMER_NAME} AS name, u.phone, b.balance,
          COALESCE(d.overdue, 0) AS overdue, d.next
        FROM (
          SELECT "userId", sum(CASE WHEN type = 'PAYMENT' THEN -amount ELSE amount END) AS balance
          FROM account_transactions GROUP BY 1
        ) b
        JOIN users u ON u.id = b."userId"
        LEFT JOIN (
          SELECT d."customerId", sum(d.open) FILTER (WHERE d.due < ${this.context.today()}::date) AS overdue,
            min(d.due) FILTER (WHERE d.open > 0) AS next
          FROM (${debtParts(this.zone)}) d GROUP BY 1
        ) d ON d."customerId" = u.id
        WHERE ${customerMatches(query.q)}
      ) a WHERE ${state}
      ORDER BY a.balance DESC, a.name
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`;
    return buildPaginatedResponse(
      rows.map(({ number, ...row }) => ({
        ...omit(row, 'total'),
        code: customerCode(number),
      })),
      rows[0]?.total ?? 0,
      query.page,
      query.limit,
    );
  }

  /** Debts of all customers: open ones, late ones, or installments of any state. */
  async debts(query: DebtQueryDto) {
    const today = this.context.today();
    const state = {
      open: Prisma.sql`d.open > 0`,
      overdue: Prisma.sql`d.open > 0 AND d.due < ${today}::date`,
      upcoming: Prisma.sql`d.open > 0 AND d.due >= ${today}::date`,
      installments: Prisma.sql`d."installmentId" IS NOT NULL`,
    }[query.state ?? 'open'];
    const rows = await this.prisma.$queryRaw<
      (DebtPart & {
        number: number;
        name: string;
        phone: string | null;
        total: number;
        openTotal: string;
      })[]
    >`
      SELECT ${PART_COLUMNS}, u."customerNumber" AS number, ${CUSTOMER_NAME} AS name, u.phone,
        count(*) OVER ()::int AS total, (sum(d.open) OVER ())::numeric(14,2)::text AS "openTotal"
      FROM (${debtParts(this.zone, query.customerId)}) d
      JOIN users u ON u.id = d."customerId"
      WHERE ${state} AND (${customerMatches(query.q)} OR d.label ILIKE ${`%${query.q ?? ''}%`})
        ${query.from ? Prisma.sql`AND COALESCE(d.due, d.day) >= ${query.from}::date` : Prisma.empty}
        ${query.to ? Prisma.sql`AND COALESCE(d.due, d.day) <= ${query.to}::date` : Prisma.empty}
      ORDER BY ${PART_ORDER}
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`;
    return {
      ...buildPaginatedResponse(
        rows.map(({ number, name, phone, ...part }) => ({
          ...omit(part, 'total', 'openTotal'),
          status: partStatus(part, today),
          customer: {
            id: part.customerId,
            code: customerCode(number),
            name,
            phone,
          },
        })),
        rows[0]?.total ?? 0,
        query.page,
        query.limit,
      ),
      openTotal: rows[0]?.openTotal ?? '0.00',
    };
  }

  async statement(customerId: string, range: RangeDto) {
    await this.customer(customerId);
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        date: string;
        kind: string;
        number: string | null;
        debit: string;
        credit: string;
        balance: string;
        description: string;
        reference: string;
        dueDate: string | null;
        isReversed: boolean;
      }[]
    >`
      SELECT r.id, to_char(r.day, 'YYYY-MM-DD') AS date, r.kind, r.number,
        r.debit::text AS debit, r.credit::text AS credit, r.balance::numeric(14,2)::text AS balance,
        r.description, r.reference, to_char(r."dueDate", 'YYYY-MM-DD') AS "dueDate", r.reversed AS "isReversed"
      FROM (
        SELECT t.*, ${MOVE_KIND} AS kind,
          CASE WHEN t.type = 'PAYMENT' THEN 0 ELSE t.amount END AS debit,
          CASE WHEN t.type = 'PAYMENT' THEN t.amount ELSE 0 END AS credit,
          sum(CASE WHEN t.type = 'PAYMENT' THEN -t.amount ELSE t.amount END)
            OVER (ORDER BY t.day, t.sequence) AS balance,
          EXISTS (SELECT 1 FROM account_transactions x WHERE x.reference = 'REVERSAL:' || t.reference) AS reversed,
          CASE
            WHEN t."orderId" IS NOT NULL THEN (SELECT "orderNumber" FROM orders WHERE id = t."orderId")
            WHEN t."referenceType" = 'POS_SALE' THEN (SELECT "saleNumber" FROM pos_sales WHERE id = t."referenceId"::uuid)
            WHEN t."referenceType" = 'POS_PAYMENT' THEN (SELECT s."saleNumber" FROM pos_payments p
              JOIN pos_sales s ON s.id = p."saleId" WHERE p.id = t."referenceId"::uuid)
            WHEN t.reference LIKE 'REVERSAL:POS_RETURN:%' THEN (SELECT s."saleNumber" FROM pos_returns p
              JOIN pos_sales s ON s.id = p."saleId" WHERE p.id = t."referenceId"::uuid)
            WHEN t.reference LIKE 'REFUND:POS:%' THEN (SELECT s."saleNumber" FROM pos_return_payments p
              JOIN pos_returns r ON r.id = p."returnId" JOIN pos_sales s ON s.id = r."saleId"
              WHERE p.id = t."referenceId"::uuid)
            WHEN t.reference LIKE '%PAYMENT:CUSTOMER:%' THEN (SELECT 'TAH-' || lpad(number::text, 6, '0')
              FROM customer_payments WHERE id::text = split_part(t.reference, 'CUSTOMER:', 2))
          END AS number
        FROM (
          SELECT a.*, COALESCE(a.date, ${localDay(Prisma.sql`a."createdAt"`, this.zone)}) AS day
          FROM account_transactions a WHERE a."userId" = ${customerId}::uuid
        ) t
      ) r
      WHERE ${range.to ? Prisma.sql`r.day <= ${range.to}::date` : Prisma.sql`TRUE`}
      ORDER BY r.day, r.sequence`;
    const first = range.from
      ? rows.findIndex((row) => row.date >= range.from!)
      : 0;
    const shown = first < 0 ? [] : rows.slice(first);
    const before = first < 0 ? rows.at(-1) : rows[first - 1];
    const opening = before?.balance ?? '0.00';
    return {
      opening,
      closing: shown.at(-1)?.balance ?? opening,
      debit: sum(shown.map((row) => new Prisma.Decimal(row.debit))).toFixed(2),
      credit: sum(shown.map((row) => new Prisma.Decimal(row.credit))).toFixed(
        2,
      ),
      rows: shown.map((row) => ({
        ...row,
        description: ledgerNote(row.description),
      })),
    };
  }

  async payments(query: PaymentQueryDto) {
    const number = numberIn(query.q, 'TAH');
    const people = query.q
      ? await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT u.id FROM users u WHERE ${customerMatches(query.q)}`
      : [];
    const where: Prisma.CustomerPaymentWhereInput = {
      customerId: query.customerId,
      method: query.method,
      createdById: query.staffId,
      paymentDate: {
        gte: query.from ? day(query.from) : undefined,
        lte: query.to ? day(query.to) : undefined,
      },
      ...(query.q
        ? {
            OR: [
              { number: number ?? -1 },
              { customerId: { in: people.map((row) => row.id) } },
            ],
          }
        : {}),
    };
    const [total, rows, valid] = await this.prisma.$transaction([
      this.prisma.customerPayment.count({ where }),
      this.prisma.customerPayment.findMany({
        where,
        include: {
          customer: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              corporateCustomer: { select: { companyName: true } },
            },
          },
          register: { select: { name: true } },
          allocations: {
            include: {
              installment: { select: { position: true, count: true } },
              debt: {
                select: {
                  description: true,
                  referenceType: true,
                  referenceId: true,
                },
              },
            },
          },
        },
        orderBy: [{ paymentDate: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.customerPayment.aggregate({
        where: { ...where, reversedAt: null },
        _sum: { amount: true },
      }),
    ]);
    const names = await this.context.people(
      rows.flatMap((row) => [row.createdById, row.reversedById]),
    );
    const sales = new Map(
      (
        await this.prisma.posSale.findMany({
          where: {
            id: {
              in: rows.flatMap((row) =>
                row.allocations
                  .filter((a) => a.debt.referenceType === 'POS_SALE')
                  .map((a) => a.debt.referenceId!),
              ),
            },
          },
          select: { id: true, saleNumber: true },
        })
      ).map((sale) => [sale.id, sale.saleNumber]),
    );
    return {
      ...buildPaginatedResponse(
        rows.map((row) => ({
          id: row.id,
          code: collectionCode(row.number),
          paymentDate: row.paymentDate.toISOString().slice(0, 10),
          amount: row.amount.toFixed(2),
          method: row.method,
          description: row.description,
          register: row.register?.name ?? null,
          customer: {
            id: row.customer.id,
            name:
              row.customer.corporateCustomer?.companyName ??
              `${row.customer.firstName} ${row.customer.lastName}`.trim(),
          },
          allocations: row.allocations.map((a) => ({
            label:
              sales.get(a.debt.referenceId ?? '') ??
              ledgerNote(a.debt.description),
            installment: a.installment
              ? `${a.installment.position}/${a.installment.count}`
              : null,
            amount: a.amount.toFixed(2),
          })),
          onAccount: row.amount
            .sub(sum(row.allocations.map((a) => a.amount)))
            .toFixed(2),
          createdBy: names(row.createdById),
          reversedAt: row.reversedAt,
          reversedBy: names(row.reversedById),
          reverseReason: row.reverseReason,
        })),
        total,
        query.page,
        query.limit,
      ),
      /** Without the reversed ones. */
      amountTotal: (valid._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
    };
  }

  async collect(
    customerId: string,
    dto: CollectDto & { paymentDate?: string; registerId?: string },
    actor: AuthenticatedUser,
  ) {
    await this.customer(customerId);
    const today = this.context.today();
    const paymentDate = dto.paymentDate ?? today;
    if (paymentDate > today) {
      throw new BadRequestException('Tahsilat tarihi ileri bir gün olamaz');
    }
    if (dto.registerId) {
      const register = await this.prisma.posRegister.findUnique({
        where: { id: dto.registerId },
      });
      if (!register?.isActive) {
        throw new BadRequestException('Kasa bulunamadı veya pasif');
      }
    }
    const amount = new Prisma.Decimal(dto.amount);
    const payment = await this.prisma.$transaction(async (tx) => {
      await oneAtATime(tx, dto.requestId);
      const done = await tx.customerPayment.findUnique({
        where: { requestId: dto.requestId },
        include: { allocations: true },
      });
      if (done) {
        if (done.customerId === customerId && done.amount.equals(amount)) {
          return done;
        }
        throw new ConflictException('Bu tahsilat daha önce kaydedildi');
      }
      // Two payments at once must not settle the same debt twice.
      await this.accounting.lockCustomer(tx, customerId);
      const allocations = this.allocate(
        await this.parts(customerId, tx),
        amount,
        dto.allocations,
      );
      const created = await tx.customerPayment.create({
        data: {
          customerId,
          amount,
          paymentDate: day(paymentDate),
          method: dto.method,
          description: dto.description || null,
          registerId: dto.registerId,
          requestId: dto.requestId,
          createdById: actor.id,
          allocations: { create: allocations },
        },
        include: { allocations: true },
      });
      await this.accounting.recordIfAbsent({
        tx,
        userId: customerId,
        type: AccountTransactionType.PAYMENT,
        amount,
        currency: 'TRY',
        description: `Tahsilat ${collectionCode(created.number)}${
          created.description ? ` - ${created.description}` : ''
        }`,
        reference: `PAYMENT:CUSTOMER:${created.id}`,
        referenceType: 'PAYMENT',
        referenceId: created.id,
        createdBy: actor.id,
        date: created.paymentDate,
      });
      return created;
    });
    await this.audit.log({
      adminUserId: actor.id,
      action: 'CUSTOMER_PAYMENT_RECEIVED',
      entityType: 'CustomerPayment',
      entityId: payment.id,
      metadata: { customerId, amount: dto.amount, method: dto.method },
    });
    const { balance } = await this.accounting.getCurrentAccount(customerId);
    return {
      id: payment.id,
      code: collectionCode(payment.number),
      amount: payment.amount.toFixed(2),
      onAccount: payment.amount
        .sub(sum(payment.allocations.map((a) => a.amount)))
        .toFixed(2),
      balance,
    };
  }

  /** As chosen, or the oldest debts first; what is left stays on account. */
  private allocate(
    parts: DebtPart[],
    amount: Prisma.Decimal,
    chosen?: AllocationDto[],
  ) {
    // Orders are paid through their own payment, which also moves the order on.
    const open = parts.filter(
      (part) => part.debtId && part.source !== 'ORDER' && Number(part.open) > 0,
    );
    if (!chosen) {
      let left = amount;
      return open.flatMap((part) => {
        const take = Prisma.Decimal.min(left, part.open);
        left = left.sub(take);
        return take.isZero()
          ? []
          : [
              {
                debtId: part.debtId!,
                installmentId: part.installmentId,
                amount: take,
              },
            ];
      });
    }
    if (sum(chosen.map((a) => new Prisma.Decimal(a.amount))).gt(amount)) {
      throw new BadRequestException('Dağıtılan tutar tahsilattan fazla');
    }
    const used = new Set<DebtPart>();
    return chosen.map((a) => {
      const part = open.find(
        (p) =>
          p.debtId === a.debtId &&
          p.installmentId === (a.installmentId ?? null) &&
          !used.has(p),
      );
      if (!part) {
        throw new ConflictException('Seçilen borç kapanmış, listeyi yenileyin');
      }
      used.add(part);
      const take = new Prisma.Decimal(a.amount);
      if (take.gt(part.open)) {
        throw new ConflictException(
          `${part.label} için en fazla ${part.open} TL tahsil edilebilir`,
        );
      }
      return {
        debtId: a.debtId,
        installmentId: part.installmentId,
        amount: take,
      };
    });
  }

  async reverse(id: string, reason: string, actor: AuthenticatedUser) {
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.customerPayment.findUnique({ where: { id } });
      if (!payment) throw new NotFoundException('Tahsilat bulunamadı');
      await this.accounting.lockCustomer(tx, payment.customerId);
      const { count } = await tx.customerPayment.updateMany({
        where: { id, reversedAt: null },
        data: {
          reversedAt: new Date(),
          reversedById: actor.id,
          reverseReason: reason,
        },
      });
      if (!count) throw new ConflictException('Tahsilat zaten geri alındı');
      await this.accounting.recordIfAbsent({
        tx,
        userId: payment.customerId,
        type: AccountTransactionType.ADJUSTMENT,
        amount: payment.amount,
        currency: 'TRY',
        description: `Ters kayıt: Tahsilat ${collectionCode(payment.number)} (${reason})`,
        reference: `REVERSAL:PAYMENT:CUSTOMER:${id}`,
        referenceType: 'REVERSAL',
        referenceId: id,
        createdBy: actor.id,
      });
    });
    await this.audit.log({
      adminUserId: actor.id,
      action: 'CUSTOMER_PAYMENT_REVERSED',
      entityType: 'CustomerPayment',
      entityId: id,
      metadata: { reason },
    });
    return { id };
  }

  async createPlan(
    customerId: string,
    dto: CreatePlanDto,
    actor: AuthenticatedUser,
  ) {
    await this.customer(customerId);
    await this.prisma.$transaction(async (tx) => {
      await this.accounting.lockCustomer(tx, customerId);
      const parts = (await this.parts(customerId, tx)).filter(
        (part) => part.debtId === dto.debtId,
      );
      const debt = parts[0];
      if (!debt) throw new NotFoundException('Borç bulunamadı');
      if (debt.source === 'ORDER') {
        throw new BadRequestException('Web siparişi taksitlendirilemez');
      }
      if (parts.some((part) => part.installmentId)) {
        throw new ConflictException(
          'Bu borcun taksit planı var; önce onu iptal edin',
        );
      }
      if (dto.firstDueDate < debt.date) {
        throw new BadRequestException('İlk vade, borç tarihinden önce olamaz');
      }
      const open = new Prisma.Decimal(debt.debtOpen);
      if (open.lessThan(new Prisma.Decimal(dto.count).div(100))) {
        throw new ConflictException('Taksitlendirilecek borç kalmamış');
      }
      await tx.customerInstallment.createMany({
        data: splitAmount(open, dto.count).map((amount, i) => ({
          customerId,
          debtId: dto.debtId,
          position: i + 1,
          count: dto.count,
          dueDate: addMonths(day(dto.firstDueDate), i),
          amount,
          createdById: actor.id,
        })),
      });
    });
    await this.audit.log({
      adminUserId: actor.id,
      action: 'CUSTOMER_PLAN_CREATED',
      entityType: 'AccountTransaction',
      entityId: dto.debtId,
      metadata: { customerId, count: dto.count },
    });
    return this.plans(customerId);
  }

  /** The debt stays; payments on installments keep counting for it. */
  async cancelPlan(
    customerId: string,
    debtId: string,
    actor: AuthenticatedUser,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await this.accounting.lockCustomer(tx, customerId);
      const { count } = await tx.customerInstallment.updateMany({
        where: { customerId, debtId, cancelledAt: null },
        data: { cancelledAt: new Date() },
      });
      if (!count) throw new NotFoundException('Taksit planı bulunamadı');
    });
    await this.audit.log({
      adminUserId: actor.id,
      action: 'CUSTOMER_PLAN_CANCELLED',
      entityType: 'AccountTransaction',
      entityId: debtId,
      metadata: { customerId },
    });
    return this.plans(customerId);
  }

  async plans(customerId: string) {
    const today = this.context.today();
    const [parts, cancelled] = await Promise.all([
      this.parts(customerId),
      this.prisma.customerInstallment.findMany({
        where: { customerId, cancelledAt: { not: null } },
        orderBy: [{ createdAt: 'asc' }, { position: 'asc' }],
      }),
    ]);
    return [
      ...parts
        .filter((part) => part.installmentId)
        .map((part) => ({ ...part, status: partStatus(part, today) })),
      ...cancelled.map((row) => ({
        debtId: row.debtId,
        installmentId: row.id,
        position: row.position,
        count: row.count,
        label: parts.find((p) => p.debtId === row.debtId)?.label ?? '',
        dueDate: row.dueDate.toISOString().slice(0, 10),
        amount: row.amount.toFixed(2),
        open: '0.00',
        status: 'CANCELLED' as const,
      })),
    ];
  }

  private async customer(id: string) {
    const customer = await this.prisma.user.findUnique({ where: { id } });
    if (!customer) throw new NotFoundException('Müşteri bulunamadı');
    return customer;
  }
}
