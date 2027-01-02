import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateSupplierPaymentDto,
  PaymentListQueryDto,
} from './dto/purchasing.dto';
import { settled } from './purchases.service';
import { PurchasingContextService } from './purchasing-context.service';
import {
  codeNumber,
  day,
  oneAtATime,
  paymentCode,
  postToLedger,
  purchaseCode,
  reverseInLedger,
} from './supplier-ledger';

const names = {
  supplier: { select: { id: true, name: true } },
  invoice: {
    select: { id: true, number: true, type: true, invoiceNumber: true },
  },
} satisfies Prisma.SupplierPaymentInclude;

/**
 * Money that goes to suppliers. The project has no cash ledger yet; the
 * transactions in `create` and `reverse` are where one would book its row.
 */
@Injectable()
export class SupplierPaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: PurchasingContextService,
  ) {}

  async list(query: PaymentListQueryDto) {
    const contains = { contains: query.q, mode: 'insensitive' as const };
    const where: Prisma.SupplierPaymentWhereInput = {
      supplierId: query.supplierId,
      method: query.method,
      paymentDate: {
        gte: query.from ? day(query.from) : undefined,
        lte: query.to ? day(query.to) : undefined,
      },
      ...(query.q
        ? {
            OR: [
              { supplier: { name: contains } },
              { description: contains },
              { invoice: { invoiceNumber: contains } },
              { number: codeNumber(query.q) ?? -1 },
            ],
          }
        : {}),
    };
    const order = query.order ?? 'desc';
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.supplierPayment.count({ where }),
      this.prisma.supplierPayment.findMany({
        where,
        include: names,
        orderBy: [{ [query.sort ?? 'paymentDate']: order }, { number: order }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    const people = await this.context.people(
      rows.flatMap((row) => [row.createdById, row.reversedById]),
    );
    return buildPaginatedResponse(
      rows.map((row) => ({
        id: row.id,
        code: paymentCode(row.number),
        paymentDate: row.paymentDate.toISOString().slice(0, 10),
        amount: row.amount.toFixed(2),
        method: row.method,
        description: row.description,
        supplier: row.supplier,
        invoice: row.invoice && {
          id: row.invoice.id,
          code: purchaseCode(row.invoice),
          invoiceNumber: row.invoice.invoiceNumber,
        },
        createdBy: people(row.createdById),
        reversedAt: row.reversedAt,
        reversedBy: people(row.reversedById),
        reverseReason: row.reverseReason,
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async create(dto: CreateSupplierPaymentDto, actor: AuthenticatedUser) {
    const supplier = await this.context.supplier(dto.supplierId);
    const amount = new Prisma.Decimal(dto.amount);
    const payment = await this.prisma.$transaction(async (tx) => {
      await oneAtATime(tx, dto.requestId);
      const done = await tx.supplierPayment.findUnique({
        where: { requestId: dto.requestId },
      });
      if (done) {
        if (
          done.supplierId === dto.supplierId &&
          done.amount.equals(amount) &&
          done.invoiceId === (dto.invoiceId ?? null)
        ) {
          return done;
        }
        throw new ConflictException('Bu ödeme daha önce kaydedildi');
      }
      let target = '';
      if (dto.invoiceId) {
        // Locked, so two payments cannot both take the same open amount.
        await tx.$queryRaw`SELECT 1 FROM purchase_invoices WHERE id = ${dto.invoiceId}::uuid FOR UPDATE`;
        const invoice = await tx.purchaseInvoice.findUnique({
          where: { id: dto.invoiceId },
          include: { payments: true, returns: true },
        });
        if (!invoice || invoice.supplierId !== dto.supplierId) {
          throw new NotFoundException('Bu tedarikçinin böyle bir faturası yok');
        }
        const { remaining } = settled(invoice);
        if (amount.greaterThan(remaining)) {
          throw new ConflictException(
            remaining.isZero()
              ? 'Bu faturanın ödenecek tutarı yok'
              : `Ödeme faturanın kalan tutarından fazla olamaz (${remaining.toFixed(2)} TL)`,
          );
        }
        target = ` (${invoice.invoiceNumber ?? purchaseCode(invoice)})`;
      }
      const created = await tx.supplierPayment.create({
        data: {
          supplierId: dto.supplierId,
          invoiceId: dto.invoiceId,
          paymentDate: day(dto.paymentDate),
          amount,
          method: dto.method,
          description: dto.description || null,
          requestId: dto.requestId,
          createdById: actor.id,
        },
      });
      await postToLedger(tx, {
        supplierId: dto.supplierId,
        type: 'PAYMENT',
        date: created.paymentDate,
        debit: amount,
        description: `Ödeme ${paymentCode(created.number)}${target}`,
        reference: `PAYMENT:${created.id}`,
        documentId: created.id,
        createdById: actor.id,
      });
      return created;
    });
    await this.audit.log({
      adminUserId: actor.id,
      action: 'SUPPLIER_PAID',
      entityType: 'SupplierPayment',
      entityId: payment.id,
      metadata: { supplierId: supplier.id, amount: dto.amount },
    });
    return {
      id: payment.id,
      code: paymentCode(payment.number),
      amount: payment.amount.toFixed(2),
    };
  }

  async reverse(id: string, reason: string, actor: AuthenticatedUser) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.supplierPayment.updateMany({
        where: { id, reversedAt: null },
        data: {
          reversedAt: new Date(),
          reversedById: actor.id,
          reverseReason: reason,
        },
      });
      if (!count) {
        throw new ConflictException('Ödeme bulunamadı veya zaten geri alındı');
      }
      await reverseInLedger(
        tx,
        `PAYMENT:${id}`,
        reason,
        actor.id,
        this.context.todayDate(),
      );
    });
    await this.audit.log({
      adminUserId: actor.id,
      action: 'SUPPLIER_PAYMENT_REVERSED',
      entityType: 'SupplierPayment',
      entityId: id,
      metadata: { reason },
    });
    return { id };
  }
}
