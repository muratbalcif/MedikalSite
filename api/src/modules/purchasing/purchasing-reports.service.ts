import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { StockAccessService } from '../inventory/stock-access.service';
import { PrismaService } from '../prisma/prisma.service';
import { ReportKind, ReportQueryDto } from './dto/purchasing.dto';
import { PurchasesService } from './purchases.service';
import { PurchasingContextService } from './purchasing-context.service';
import { day } from './supplier-ledger';
import { SupplierPaymentsService } from './supplier-payments.service';
import {
  LEDGER_TOTALS,
  OPEN_INVOICES,
  OpenInvoice,
  openInvoice,
  SuppliersService,
} from './suppliers.service';

type Cell = string | number | null;
type Column = { label: string; kind: 'text' | 'money' | 'number' | 'date' };
export type Report = { title: string; columns: Column[]; rows: Cell[][] };

const MAX_ROWS = 10_000;
const text = (label: string): Column => ({ label, kind: 'text' });
const money = (label: string): Column => ({ label, kind: 'money' });
const number = (label: string): Column => ({ label, kind: 'number' });
const date = (label: string): Column => ({ label, kind: 'date' });

const STATUS = { DRAFT: 'Taslak', APPROVED: 'Onaylı', CANCELLED: 'İptal' };
const METHOD = {
  CASH: 'Nakit',
  HAVALE: 'Havale',
  EFT: 'EFT',
  CREDIT_CARD: 'Kredi kartı',
  OTHER: 'Diğer',
};

/** Returns count negative, so every total is what was really bought. */
const SIGN = Prisma.sql`(CASE WHEN h.type = 'RETURN' THEN -1 ELSE 1 END)`;
const AMOUNT_COLUMNS = [
  money('Alış (KDV dahil)'),
  money('İade (KDV dahil)'),
  money('Net (KDV hariç)'),
  money('KDV'),
  money('Net toplam'),
];
const AMOUNTS = Prisma.sql`
  COALESCE(sum(h."grandTotal") FILTER (WHERE h.type = 'PURCHASE'), 0),
  COALESCE(sum(h."grandTotal") FILTER (WHERE h.type = 'RETURN'), 0),
  COALESCE(sum(${SIGN} * (h.subtotal - h."discountTotal")), 0),
  COALESCE(sum(${SIGN} * h."taxTotal"), 0),
  COALESCE(sum(${SIGN} * h."grandTotal"), 0)`;

@Injectable()
export class PurchasingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: StockAccessService,
    private readonly suppliers: SuppliersService,
    private readonly purchases: PurchasesService,
    private readonly payments: SupplierPaymentsService,
    private readonly context: PurchasingContextService,
  ) {}

  async overview(actor: AuthenticatedUser) {
    const where = await this.documents({}, actor);
    const today = this.context.today();
    const month = day(`${today.slice(0, 7)}-01`);
    const soon = new Date(day(today).getTime() + 30 * 86_400_000);
    const scope = await this.access.readScope(actor);
    const open = Prisma.sql`
      SELECT * FROM (${OPEN_INVOICES}) o
      WHERE ${scope ? Prisma.sql`o."warehouseId"::text = ANY(${scope})` : Prisma.sql`TRUE`}`;
    const [[sums], [ledger], drafts, top, latest, upcoming] = await Promise.all(
      [
        this.prisma.$queryRaw<Record<'total' | 'month' | 'returned', number>[]>`
          SELECT
            COALESCE(sum(h."grandTotal") FILTER (WHERE h.type = 'PURCHASE'), 0)::text AS total,
            COALESCE(sum(h."grandTotal") FILTER (WHERE h.type = 'PURCHASE'
              AND h."invoiceDate" >= ${month}), 0)::text AS month,
            COALESCE(sum(h."grandTotal") FILTER (WHERE h.type = 'RETURN'), 0)::text AS returned
          FROM purchase_invoices h WHERE ${where}`,
        this.prisma.$queryRaw<{ debt: string; paid: string }[]>`
          SELECT COALESCE(sum(balance) FILTER (WHERE balance > 0), 0)::text AS debt,
            COALESCE(sum(paid), 0)::text AS paid
          FROM (${LEDGER_TOTALS}) t`,
        this.purchases.list(
          { page: 1, limit: 1, type: 'PURCHASE', status: 'DRAFT' },
          actor,
        ),
        this.prisma.$queryRaw<{ id: string; name: string; total: string }[]>`
          SELECT s.id, s.name, sum(${SIGN} * h."grandTotal")::text AS total
          FROM purchase_invoices h JOIN suppliers s ON s.id = h."supplierId"
          WHERE ${where}
          GROUP BY s.id ORDER BY sum(${SIGN} * h."grandTotal") DESC LIMIT 5`,
        this.purchases.list({ page: 1, limit: 8, type: 'PURCHASE' }, actor),
        this.prisma.$queryRaw<OpenInvoice[]>`
          ${open} AND o."dueDate" <= ${soon.toISOString().slice(0, 10)}
          ORDER BY o."dueDate", o.number LIMIT 10`,
      ],
    );
    return {
      totalPurchases: sums.total,
      monthPurchases: sums.month,
      totalReturns: sums.returned,
      openDebt: ledger.debt,
      paid: ledger.paid,
      pendingInvoices: drafts.meta.total,
      topSuppliers: top,
      latestInvoices: latest.items,
      upcomingPayments: upcoming.map((row) => ({
        ...openInvoice(row),
        overdue: row.dueDate! < today,
      })),
    };
  }

  async report(
    kind: ReportKind,
    query: ReportQueryDto,
    actor: AuthenticatedUser,
  ): Promise<Report> {
    const result = await this.build(kind, query, actor);
    // A cut report would show wrong totals, so it is refused instead.
    if (result.rows.length > MAX_ROWS) {
      throw new BadRequestException(
        'Rapor çok uzun, daha kısa bir tarih aralığı seçin',
      );
    }
    return result;
  }

  private async build(
    kind: ReportKind,
    query: ReportQueryDto,
    actor: AuthenticatedUser,
  ): Promise<Report> {
    const where = await this.documents(query, actor);
    const limit = Prisma.sql`LIMIT ${MAX_ROWS + 1}`;
    const page = { page: 1, limit: MAX_ROWS + 1 };
    switch (kind) {
      case 'dates': {
        const format = query.period === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
        return {
          title: 'Tarihe Göre Satın Alma',
          columns: [
            query.period === 'month' ? text('Ay') : date('Tarih'),
            number('Belge'),
            ...AMOUNT_COLUMNS,
          ],
          rows: await this.rows(Prisma.sql`
            SELECT to_char(h."invoiceDate", ${format}), count(*)::int, ${AMOUNTS}
            FROM purchase_invoices h WHERE ${where}
            GROUP BY 1 ORDER BY 1 DESC ${limit}`),
        };
      }
      case 'suppliers':
        return {
          title: 'Tedarikçiye Göre Satın Alma',
          columns: [text('Tedarikçi'), number('Belge'), ...AMOUNT_COLUMNS],
          rows: await this.rows(Prisma.sql`
            SELECT s.name, count(*)::int, ${AMOUNTS}
            FROM purchase_invoices h JOIN suppliers s ON s.id = h."supplierId"
            WHERE ${where}
            GROUP BY s.id ORDER BY sum(${SIGN} * h."grandTotal") DESC ${limit}`),
        };
      case 'warehouses':
        return {
          title: 'Depoya Göre Satın Alma',
          columns: [text('Depo'), number('Belge'), ...AMOUNT_COLUMNS],
          rows: await this.rows(Prisma.sql`
            SELECT w.name, count(*)::int, ${AMOUNTS}
            FROM purchase_invoices h JOIN warehouses w ON w.id = h."warehouseId"
            WHERE ${where}
            GROUP BY w.id ORDER BY sum(${SIGN} * h."grandTotal") DESC ${limit}`),
        };
      case 'products':
        return {
          title: 'Ürüne Göre Satın Alma',
          columns: [
            text('Ürün'),
            text('Ürün kodu'),
            number('Alınan'),
            number('İade'),
            money('Net (KDV hariç)'),
            money('KDV'),
            money('Net toplam'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT p.name, p.sku,
              COALESCE(sum(i.quantity) FILTER (WHERE h.type = 'PURCHASE'), 0)::int,
              COALESCE(sum(i.quantity) FILTER (WHERE h.type = 'RETURN'), 0)::int,
              sum(${SIGN} * (i.subtotal - i."discountAmount")),
              sum(${SIGN} * i."taxAmount"),
              sum(${SIGN} * i.total)
            FROM purchase_items i
            JOIN purchase_invoices h ON h.id = i."invoiceId"
            JOIN products p ON p.id = i."productId"
            WHERE ${where}
            GROUP BY p.id ORDER BY sum(${SIGN} * i.total) DESC ${limit}`),
        };
      case 'vat':
        return {
          title: 'KDV Raporu',
          columns: [
            text('KDV oranı (%)'),
            money('Alış matrahı'),
            money('Alış KDV'),
            money('İade matrahı'),
            money('İade KDV'),
            money('Net KDV'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT trim_scale(i."taxRate")::text,
              COALESCE(sum(i.subtotal - i."discountAmount") FILTER (WHERE h.type = 'PURCHASE'), 0),
              COALESCE(sum(i."taxAmount") FILTER (WHERE h.type = 'PURCHASE'), 0),
              COALESCE(sum(i.subtotal - i."discountAmount") FILTER (WHERE h.type = 'RETURN'), 0),
              COALESCE(sum(i."taxAmount") FILTER (WHERE h.type = 'RETURN'), 0),
              sum(${SIGN} * i."taxAmount")
            FROM purchase_items i JOIN purchase_invoices h ON h.id = i."invoiceId"
            WHERE ${where}
            GROUP BY i."taxRate" ORDER BY i."taxRate" ${limit}`),
        };
      case 'debts': {
        const { items } = await this.suppliers.list({
          ...page,
          q: query.q,
          state: query.state,
          sort: 'balance',
          order: 'desc',
        });
        return {
          title: 'Tedarikçi Borçları',
          columns: [
            text('Kod'),
            text('Tedarikçi'),
            text('Telefon'),
            money('Alış'),
            money('İade'),
            money('Ödenen'),
            money('Bakiye'),
          ],
          rows: items.map((row) => [
            row.code,
            row.name,
            row.phone,
            row.purchased,
            row.returned,
            row.paid,
            row.balance,
          ]),
        };
      }
      case 'payments': {
        const { items } = await this.payments.list({ ...query, ...page });
        return {
          title: 'Tedarikçi Ödemeleri',
          columns: [
            text('Ödeme no'),
            date('Tarih'),
            text('Tedarikçi'),
            text('Yöntem'),
            text('Fatura'),
            text('Açıklama'),
            text('Durum'),
            money('Tutar'),
          ],
          rows: items.map((row) => [
            row.code,
            row.paymentDate,
            row.supplier.name,
            METHOD[row.method],
            row.invoice?.invoiceNumber ?? row.invoice?.code ?? '',
            row.description,
            row.reversedAt ? 'Geri alındı' : 'Geçerli',
            // A reversed payment adds nothing to the total.
            row.reversedAt ? '0.00' : row.amount,
          ]),
        };
      }
      case 'invoices':
      case 'returns': {
        const isReturn = kind === 'returns';
        const { items } = await this.purchases.list(
          { ...query, ...page, type: isReturn ? 'RETURN' : 'PURCHASE' },
          actor,
        );
        return {
          title: isReturn ? 'Alış İadeleri' : 'Alış Faturaları',
          columns: [
            text('Kayıt no'),
            text('Fatura no'),
            date('Tarih'),
            text('Tedarikçi'),
            text('Depo'),
            text('Durum'),
            money('Tutar'),
          ],
          rows: items.map((row) => [
            row.code,
            row.invoiceNumber,
            row.invoiceDate,
            row.supplier.name,
            row.warehouse.name,
            STATUS[row.status],
            row.grandTotal,
          ]),
        };
      }
      case 'costs': {
        const scope = await this.access.readScope(actor, query.warehouseId);
        return {
          title: 'Ürün Maliyetleri (KDV hariç)',
          columns: [
            text('Ürün'),
            text('Ürün kodu'),
            number('Stok'),
            money('Son alış maliyeti'),
            money('Ortalama maliyet'),
            money('Stok değeri'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT p.name, p.sku, COALESCE(sum(n.quantity), 0)::int,
              c."lastCost", c."averageCost",
              round(COALESCE(sum(n.quantity), 0) * c."averageCost", 2)
            FROM product_costs c
            JOIN products p ON p.id = c."productId"
            LEFT JOIN inventories n ON n."productId" = p.id
              ${scope ? Prisma.sql`AND n."warehouseId"::text = ANY(${scope})` : Prisma.empty}
            GROUP BY p.id, c."productId" ORDER BY p.name ${limit}`),
        };
      }
      case 'statement': {
        if (!query.supplierId) throw new BadRequestException('Tedarikçi seçin');
        const statement = await this.suppliers.statement(
          query.supplierId,
          query,
        );
        return {
          title: `Cari Ekstre - ${statement.supplier.name}`,
          columns: [
            date('Tarih'),
            text('Açıklama'),
            money('Borç'),
            money('Alacak'),
            money('Bakiye'),
          ],
          rows: [
            [null, 'Devreden bakiye', null, null, statement.opening],
            ...statement.rows.map((row) => [
              row.date,
              row.description,
              row.debit,
              row.credit,
              row.balance,
            ]),
            [
              null,
              'Toplam',
              statement.debit,
              statement.credit,
              statement.closing,
            ],
          ],
        };
      }
    }
  }

  async workbook(
    kind: ReportKind,
    query: ReportQueryDto,
    actor: AuthenticatedUser,
  ): Promise<Buffer> {
    const { columns, rows } = await this.report(kind, query, actor);
    const sheet = XLSX.utils.aoa_to_sheet([
      columns.map((column) => column.label),
      ...rows.map((row) =>
        row.map((cell, index) =>
          cell === null
            ? null
            : columns[index].kind === 'money'
              ? { t: 'n', v: Number(cell), z: '#,##0.00' }
              : columns[index].kind === 'number'
                ? Number(cell)
                : cell,
        ),
      ),
    ]);
    sheet['!cols'] = columns.map((column, index) => ({
      wch: index === 0 || column.kind === 'text' ? 28 : 18,
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Rapor');
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  /** Approved documents in the range that the user may see. */
  private async documents(query: ReportQueryDto, actor: AuthenticatedUser) {
    const scope = await this.access.readScope(actor, query.warehouseId);
    const where = [Prisma.sql`h.status = 'APPROVED'`];
    if (scope) where.push(Prisma.sql`h."warehouseId"::text = ANY(${scope})`);
    if (query.supplierId) {
      where.push(Prisma.sql`h."supplierId" = ${query.supplierId}::uuid`);
    }
    if (query.from) {
      where.push(Prisma.sql`h."invoiceDate" >= ${day(query.from)}`);
    }
    if (query.to) where.push(Prisma.sql`h."invoiceDate" <= ${day(query.to)}`);
    return Prisma.join(where, ' AND ');
  }

  /** Rows as arrays in column order; amounts stay exact text. */
  private async rows(query: Prisma.Sql): Promise<Cell[][]> {
    const rows = await this.prisma.$queryRaw<{ cells: Cell[] }[]>`
      SELECT to_jsonb(ARRAY(
        SELECT value FROM json_each_text(row_to_json(r))
      )) AS cells FROM (${query}) r`;
    return rows.map((row) => row.cells);
  }
}
