import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  Cell,
  date,
  MAX_ROWS,
  money,
  number,
  Report,
  text,
  toWorkbook,
} from '../../common/utils/report.util';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasingContextService } from '../purchasing/purchasing-context.service';
import { day } from '../purchasing/supplier-ledger';
import { CrmCareService, WARRANTY_DAYS } from './crm-care.service';
import { may } from './crm-customers.service';
import {
  CUSTOMER_NAME,
  customerCode,
  CustomerAccountsService,
} from './customer-accounts.service';
import { CrmReportKind, CrmReportQueryDto } from './dto/crm.dto';
import { debtParts, localDay, PartStatus } from './receivables';

const STAGE = {
  NEW: 'Yeni',
  ACTIVE: 'Aktif',
  FOLLOW_UP: 'Takip edilecek',
  PASSIVE: 'Pasif',
};
const DEVICE = {
  TRIAL: 'Deneme',
  SOLD: 'Satıldı',
  IN_SERVICE: 'Serviste',
  DELIVERED: 'Teslim edildi',
  RETURNED: 'İade edildi',
};
const KIND = {
  FIRST_MEETING: 'İlk görüşme',
  DEVICE_TRIAL: 'Cihaz denemesi',
  DEVICE_DELIVERY: 'Cihaz teslimi',
  CHECKUP: 'Kontrol randevusu',
  MAINTENANCE: 'Bakım',
  SERVICE: 'Teknik servis',
  WARRANTY: 'Garanti takibi',
  SATISFACTION: 'Memnuniyet görüşmesi',
  PAYMENT: 'Ödeme takibi',
  VISIT: 'Ziyaret',
  OTHER: 'Diğer',
};
const METHOD = {
  CASH: 'Nakit',
  CREDIT_CARD: 'Kredi kartı',
  HAVALE: 'Havale',
  EFT: 'EFT',
};
const MOVE: Record<string, string> = {
  CASH_SALE: 'Nakit satış',
  CARD_SALE: 'Kartlı satış',
  BANK_SALE: 'Havale/EFT satış',
  CREDIT_SALE: 'Veresiye satış',
  MIXED_SALE: 'Karma ödemeli satış',
  ORDER: 'Web siparişi',
  COLLECTION: 'Tahsilat',
  PAYMENT: 'Ödeme',
  SALE_RETURN: 'Satış iadesi',
  REFUND: 'Para iadesi',
  DEBIT_ADJUSTMENT: 'Borç düzeltme',
  CREDIT_ADJUSTMENT: 'Alacak düzeltme',
  REVERSAL: 'Ters kayıt',
};
const PART: Record<PartStatus, string> = {
  PENDING: 'Bekliyor',
  PARTIAL: 'Kısmen ödendi',
  PAID: 'Ödendi',
  OVERDUE: 'Gecikti',
  CANCELLED: 'İptal edildi',
};

/** The words of a code inside a query. */
const words = (column: Prisma.Sql, labels: Record<string, string>) =>
  Prisma.sql`(${JSON.stringify(labels)}::jsonb ->> ${column}::text)`;

const CODE = Prisma.sql`'MUS-' || lpad(u."customerNumber"::text, 5, '0')`;
const CUSTOMER = [text('Müşteri'), text('Müşteri no'), text('Telefon')];
const CUSTOMER_CELLS = Prisma.sql`${CUSTOMER_NAME} AS name, ${CODE} AS code, u.phone AS phone`;
const NOT_STAFF = Prisma.sql`NOT EXISTS (SELECT 1 FROM admin_users s WHERE s."userId" = u.id)`;
const STAFF = (column: Prisma.Sql) =>
  Prisma.sql`(SELECT trim(st."firstName" || ' ' || st."lastName") FROM users st WHERE st.id = ${column})`;

@Injectable()
export class CrmReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: CustomerAccountsService,
    private readonly care: CrmCareService,
    private readonly context: PurchasingContextService,
  ) {}

  /** Each part only for those who may open its own screen. */
  async overview(actor: AuthenticatedUser) {
    const today = this.context.today();
    const since = this.daysFrom(-30);
    const zone = this.accounts.zone;
    const page = { page: 1, limit: 6 };
    const money = may(actor, 'customer.statement');
    const [[customers], finance, followUps, devices, latest] =
      await Promise.all([
        this.prisma.$queryRaw<
          { total: number; active: number; recent: number }[]
        >`
          SELECT count(*)::int AS total,
            (count(*) FILTER (WHERE p.stage = 'ACTIVE'))::int AS active,
            (count(*) FILTER (WHERE ${localDay(Prisma.sql`u."createdAt"`, zone)} > ${since}::date))::int AS recent
          FROM users u LEFT JOIN customer_profiles p ON p."customerId" = u.id
          WHERE ${NOT_STAFF} AND p."archivedAt" IS NULL`,
        money ? this.finance(today) : null,
        may(actor, 'customer.followup')
          ? Promise.all([
              this.care.followUps({ ...page, state: 'overdue' }),
              this.care.followUps({ ...page, state: 'today' }),
              this.care.followUps({
                ...page,
                state: 'open',
                appointment: true,
                from: today,
              }),
              this.prisma.customerFollowUp.count({ where: { status: 'OPEN' } }),
            ])
          : null,
        may(actor, 'customer.device.read')
          ? this.care.devices({ ...page, warrantyDays: WARRANTY_DAYS })
          : null,
        this.prisma.$queryRaw<
          {
            kind: string;
            at: Date;
            customerId: string;
            customer: string;
            title: string | null;
            amount: string | null;
          }[]
        >`
          SELECT e.kind, e.at, e."customerId", ${CUSTOMER_NAME} AS customer, e.title,
            ${money ? Prisma.sql`e.amount::text` : Prisma.sql`NULL::text`} AS amount
          FROM (
            (SELECT 'POS_SALE' AS kind, "createdAt" AS at, "customerId", "saleNumber" AS title, "grandTotal" AS amount
              FROM pos_sales WHERE "customerId" IS NOT NULL ORDER BY "createdAt" DESC LIMIT 10)
            UNION ALL
            (SELECT 'ORDER', "createdAt", "userId", "orderNumber", "totalAmount"
              FROM orders ORDER BY "createdAt" DESC LIMIT 10)
            UNION ALL
            (SELECT 'CREATED', u."createdAt", u.id, NULL, NULL
              FROM users u WHERE ${NOT_STAFF} ORDER BY u."createdAt" DESC LIMIT 10)
            ${
              money
                ? Prisma.sql`UNION ALL
                  (SELECT 'COLLECTION', "createdAt", "customerId", 'TAH-' || lpad(number::text, 6, '0'), amount
                    FROM customer_payments WHERE "reversedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 10)`
                : Prisma.empty
            }
          ) e JOIN users u ON u.id = e."customerId"
          ORDER BY e.at DESC LIMIT 10`,
      ]);
    return {
      customers,
      finance,
      followUps: followUps && {
        open: followUps[3],
        overdue: followUps[0].meta.total,
        today: followUps[1].meta.total,
        appointments: followUps[2].meta.total,
        overdueItems: followUps[0].items,
        todayItems: followUps[1].items,
        appointmentItems: followUps[2].items,
      },
      warranty: devices && { count: devices.meta.total, items: devices.items },
      latest,
    };
  }

  private async finance(today: string) {
    const [[balance], [debts], [paid], upcoming] = await Promise.all([
      this.prisma.$queryRaw<{ receivable: string; payable: string }[]>`
        SELECT COALESCE(sum(b) FILTER (WHERE b > 0), 0)::numeric(14,2)::text AS receivable,
          COALESCE(-sum(b) FILTER (WHERE b < 0), 0)::numeric(14,2)::text AS payable
        FROM (SELECT sum(CASE WHEN type = 'PAYMENT' THEN -amount ELSE amount END) AS b
          FROM account_transactions GROUP BY "userId") t`,
      this.prisma.$queryRaw<{ overdue: string; count: number }[]>`
        SELECT COALESCE(sum(d.open), 0)::numeric(14,2)::text AS overdue,
          count(DISTINCT d."customerId")::int AS count
        FROM (${debtParts(this.accounts.zone)}) d
        WHERE d.open > 0 AND d.due < ${today}::date`,
      this.prisma.$queryRaw<{ today: string; month: string }[]>`
        SELECT COALESCE(sum(amount) FILTER (WHERE "paymentDate" = ${today}::date), 0)::text AS today,
          COALESCE(sum(amount), 0)::text AS month
        FROM customer_payments
        WHERE "reversedAt" IS NULL AND "paymentDate" >= ${`${today.slice(0, 7)}-01`}::date`,
      this.accounts.debts({ page: 1, limit: 6, state: 'upcoming' }),
    ]);
    return {
      receivable: balance.receivable,
      payable: balance.payable,
      overdue: debts.overdue,
      overdueCustomers: debts.count,
      collectedToday: paid.today,
      collectedMonth: paid.month,
      upcoming: upcoming.items,
    };
  }

  async report(kind: CrmReportKind, query: CrmReportQueryDto): Promise<Report> {
    const result = await this.build(kind, query);
    // A cut report would show wrong totals, so it is refused instead.
    if (result.rows.length > MAX_ROWS) {
      throw new BadRequestException(
        'Rapor çok uzun, daha kısa bir tarih aralığı seçin',
      );
    }
    return result;
  }

  async workbook(
    kind: CrmReportKind,
    query: CrmReportQueryDto,
  ): Promise<Buffer> {
    return toWorkbook(await this.report(kind, query));
  }

  private async build(
    kind: CrmReportKind,
    query: CrmReportQueryDto,
  ): Promise<Report> {
    const limit = Prisma.sql`LIMIT ${MAX_ROWS + 1}`;
    const today = this.context.today();
    const zone = this.accounts.zone;
    const staff = (column: Prisma.Sql) =>
      query.staffId
        ? Prisma.sql`AND ${column} = ${query.staffId}::uuid`
        : Prisma.empty;
    const status = (column: Prisma.Sql) =>
      query.status
        ? Prisma.sql`AND ${column}::text = ${query.status}`
        : Prisma.empty;
    const customer = query.customerId
      ? Prisma.sql`AND u.id = ${query.customerId}::uuid`
      : Prisma.empty;
    const range = (column: Prisma.Sql, from = query.from, to = query.to) =>
      Prisma.sql`${from ? Prisma.sql`AND ${column} >= ${from}::date` : Prisma.empty}
        ${to ? Prisma.sql`AND ${column} <= ${to}::date` : Prisma.empty}`;
    const created = localDay(Prisma.sql`u."createdAt"`, zone);

    switch (kind) {
      case 'customers':
      case 'new-customers': {
        const recent = kind === 'new-customers';
        return {
          title: recent ? 'Yeni Müşteriler' : 'Müşteri Listesi',
          columns: [
            ...CUSTOMER,
            text('Tür'),
            text('Durum'),
            text('Kaynak'),
            text('Sorumlu'),
            date('Kayıt tarihi'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS},
              CASE u."userType"::text WHEN 'CORPORATE' THEN 'Kurumsal' ELSE 'Bireysel' END AS type,
              ${words(Prisma.sql`COALESCE(p.stage::text, 'NEW')`, STAGE)} AS stage,
              p.source AS source, ${STAFF(Prisma.sql`p."ownerId"`)} AS owner,
              to_char(${created}, 'YYYY-MM-DD') AS created
            FROM users u LEFT JOIN customer_profiles p ON p."customerId" = u.id
            WHERE ${NOT_STAFF} AND p."archivedAt" IS NULL ${customer}
              ${range(created, query.from ?? (recent ? this.daysFrom(-30) : undefined))}
              ${staff(Prisma.sql`p."ownerId"`)} ${status(Prisma.sql`COALESCE(p.stage::text, 'NEW')`)}
            ORDER BY u."customerNumber" DESC ${limit}`),
        };
      }
      case 'sales':
      case 'credit-sales': {
        const credit = kind === 'credit-sales';
        return {
          title: credit ? 'Veresiye Satışlar' : 'Müşteri Satışları',
          columns: [
            date('Tarih'),
            text('Belge no'),
            text('Kaynak'),
            ...CUSTOMER,
            text('Personel'),
            money('Tutar'),
            money('İade'),
            money('Net'),
            ...(credit ? [money('Veresiye')] : []),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT to_char(s.day, 'YYYY-MM-DD') AS day, s.number, s.source, ${CUSTOMER_CELLS},
              ${STAFF(Prisma.sql`s.staff`)} AS staff, s.amount, s.returned, s.amount - s.returned AS net
              ${credit ? Prisma.sql`, s.credit` : Prisma.empty}
            FROM (${this.sales()}) s JOIN users u ON u.id = s.customer
            WHERE TRUE ${customer} ${range(Prisma.sql`s.day`)} ${staff(Prisma.sql`s.staff`)}
              ${credit ? Prisma.sql`AND s.credit > 0` : Prisma.empty}
            ORDER BY s.at DESC ${limit}`),
        };
      }
      case 'top-customers':
        return {
          title: 'En Çok Alışveriş Yapanlar',
          columns: [
            ...CUSTOMER,
            number('Satış'),
            money('Tutar'),
            money('İade'),
            money('Net'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS}, count(*)::int AS count, sum(s.amount) AS amount,
              sum(s.returned) AS returned, sum(s.amount - s.returned) AS net
            FROM (${this.sales()}) s JOIN users u ON u.id = s.customer
            WHERE TRUE ${customer} ${range(Prisma.sql`s.day`)} ${staff(Prisma.sql`s.staff`)}
            GROUP BY u.id ORDER BY sum(s.amount - s.returned) DESC LIMIT 100`),
        };
      case 'profit':
        return {
          title: 'Müşteri Bazında Kârlılık',
          columns: [
            ...CUSTOMER,
            money('Ciro (KDV hariç)'),
            money('Maliyet'),
            money('Kâr'),
            number('Kâr oranı (%)'),
            money('Maliyeti bilinmeyen ciro'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS}, sum(l.net)::numeric(14,2) AS net,
              COALESCE(sum(l.cost), 0)::numeric(14,2) AS cost,
              COALESCE(sum(l.net - l.cost), 0)::numeric(14,2) AS profit,
              round(100 * sum(l.net - l.cost) / NULLIF(sum(l.net) FILTER (WHERE l.cost IS NOT NULL), 0), 1) AS rate,
              COALESCE(sum(l.net) FILTER (WHERE l.cost IS NULL), 0)::numeric(14,2) AS unknown
            FROM (${this.profitLines()}) l JOIN users u ON u.id = l.customer
            WHERE TRUE ${customer} ${range(Prisma.sql`l.day`)} ${staff(Prisma.sql`l.staff`)}
            GROUP BY u.id ORDER BY COALESCE(sum(l.net - l.cost), 0) DESC ${limit}`),
        };
      case 'debts':
      case 'credits': {
        const debt = kind === 'debts';
        return {
          title: debt ? 'Müşteri Borçları' : 'Müşteri Alacakları',
          columns: [
            ...CUSTOMER,
            money(debt ? 'Borç' : 'Alacak'),
            ...(debt ? [money('Gecikmiş')] : []),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS}, abs(b.balance)::numeric(14,2) AS balance
              ${debt ? Prisma.sql`, COALESCE(d.overdue, 0)::numeric(14,2) AS overdue` : Prisma.empty}
            FROM (
              SELECT "userId", sum(CASE WHEN type = 'PAYMENT' THEN -amount ELSE amount END) AS balance
              FROM account_transactions GROUP BY 1
            ) b JOIN users u ON u.id = b."userId"
            ${
              debt
                ? Prisma.sql`LEFT JOIN (
                    SELECT p."customerId", sum(p.open) FILTER (WHERE p.due < ${today}::date) AS overdue
                    FROM (${debtParts(zone)}) p GROUP BY 1
                  ) d ON d."customerId" = u.id`
                : Prisma.empty
            }
            LEFT JOIN customer_profiles cp ON cp."customerId" = u.id
            WHERE ${debt ? Prisma.sql`b.balance > 0` : Prisma.sql`b.balance < 0`}
              ${customer} ${staff(Prisma.sql`cp."ownerId"`)}
            ORDER BY abs(b.balance) DESC ${limit}`),
        };
      }
      case 'overdue':
        return {
          title: 'Gecikmiş Borçlar',
          columns: [
            ...CUSTOMER,
            text('Belge'),
            text('Taksit'),
            date('Vade'),
            number('Gecikme (gün)'),
            money('Tutar'),
            money('Kalan'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS}, d.label AS label, d.position || '/' || d.count AS part,
              to_char(d.due, 'YYYY-MM-DD') AS due, ${today}::date - d.due AS late,
              d.amount::numeric(14,2) AS amount, d.open::numeric(14,2) AS open
            FROM (${debtParts(zone, query.customerId)}) d JOIN users u ON u.id = d."customerId"
            LEFT JOIN customer_profiles cp ON cp."customerId" = u.id
            WHERE d.open > 0 AND d.due < ${today}::date ${range(Prisma.sql`d.due`)}
              ${staff(Prisma.sql`cp."ownerId"`)}
            ORDER BY d.due, name ${limit}`),
        };
      case 'installments': {
        const part = Prisma.sql`CASE WHEN d.open = 0 THEN 'PAID' WHEN d.due < ${today}::date THEN 'OVERDUE'
          WHEN d.open < d.amount THEN 'PARTIAL' ELSE 'PENDING' END`;
        return {
          title: 'Taksitler',
          columns: [
            ...CUSTOMER,
            text('Belge'),
            text('Taksit'),
            date('Vade'),
            money('Tutar'),
            money('Kalan'),
            text('Durum'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS}, d.label AS label, d.position || '/' || d.count AS part,
              to_char(d.due, 'YYYY-MM-DD') AS due, d.amount::numeric(14,2) AS amount,
              d.open::numeric(14,2) AS open, ${words(part, PART)} AS status
            FROM (${debtParts(zone, query.customerId)}) d JOIN users u ON u.id = d."customerId"
            LEFT JOIN customer_profiles cp ON cp."customerId" = u.id
            WHERE d."installmentId" IS NOT NULL ${range(Prisma.sql`d.due`)}
              ${staff(Prisma.sql`cp."ownerId"`)} ${status(part)}
            ORDER BY d.due, name ${limit}`),
        };
      }
      case 'collections':
        return {
          title: 'Tahsilatlar',
          columns: [
            text('Tahsilat no'),
            date('Tarih'),
            ...CUSTOMER,
            text('Yöntem'),
            text('Personel'),
            text('Açıklama'),
            text('Durum'),
            money('Tutar'),
            money('Geçerli tutar'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT 'TAH-' || lpad(p.number::text, 6, '0') AS number,
              to_char(p."paymentDate", 'YYYY-MM-DD') AS day, ${CUSTOMER_CELLS},
              ${words(Prisma.sql`p.method`, METHOD)} AS method, ${STAFF(Prisma.sql`p."createdById"`)} AS staff,
              p.description AS description,
              CASE WHEN p."reversedAt" IS NULL THEN 'Geçerli' ELSE 'Geri alındı' END AS state, p.amount AS amount,
              CASE WHEN p."reversedAt" IS NULL THEN p.amount ELSE 0 END AS valid
            FROM customer_payments p JOIN users u ON u.id = p."customerId"
            WHERE TRUE ${customer} ${range(Prisma.sql`p."paymentDate"`)}
              ${staff(Prisma.sql`p."createdById"`)} ${status(Prisma.sql`p.method`)}
            ORDER BY p."paymentDate" DESC, p.number DESC ${limit}`),
        };
      case 'follow-ups':
      case 'service': {
        const due = localDay(Prisma.sql`f."dueAt"`, zone);
        const service = kind === 'service';
        return {
          title: service ? 'Servis Takibi Gerekenler' : 'Takip Bekleyenler',
          columns: [
            ...CUSTOMER,
            text('Konu'),
            date('Tarih'),
            text('Sorumlu'),
            text('Açıklama'),
            text('Gecikme'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT * FROM (
              SELECT ${CUSTOMER_CELLS}, ${words(Prisma.sql`f.kind`, KIND)} AS kind,
                to_char(${due}, 'YYYY-MM-DD') AS day, ${STAFF(Prisma.sql`f."assigneeId"`)} AS staff,
                f.description AS description, CASE WHEN ${due} < ${today}::date THEN 'Gecikti' END AS late
              FROM customer_follow_ups f JOIN users u ON u.id = f."customerId"
              WHERE f.status = 'OPEN' ${customer} ${range(due)} ${staff(Prisma.sql`f."assigneeId"`)}
                ${service ? Prisma.sql`AND f.kind IN ('SERVICE', 'MAINTENANCE')` : status(Prisma.sql`f.kind`)}
              ${
                service
                  ? Prisma.sql`UNION ALL
                    SELECT ${CUSTOMER_CELLS}, 'Cihaz serviste', NULL, NULL,
                      concat_ws(' ', d.brand, d.model, d."serialNumber"), NULL
                    FROM customer_devices d JOIN users u ON u.id = d."customerId"
                    WHERE d.status = 'IN_SERVICE' ${customer}`
                  : Prisma.empty
              }
            ) t ORDER BY t.day NULLS FIRST, t.name ${limit}`),
        };
      }
      case 'warranty':
        return {
          title: 'Garantisi Yaklaşan Cihazlar',
          columns: [
            ...CUSTOMER,
            text('Cihaz'),
            text('Seri no'),
            text('Durum'),
            date('Garanti bitişi'),
            number('Kalan gün'),
          ],
          rows: await this.rows(Prisma.sql`
            SELECT ${CUSTOMER_CELLS}, d.brand || ' ' || d.model AS device, d."serialNumber" AS serial,
              ${words(Prisma.sql`d.status`, DEVICE)} AS status, to_char(d."warrantyEnd", 'YYYY-MM-DD') AS until,
              d."warrantyEnd" - ${today}::date AS days
            FROM customer_devices d JOIN users u ON u.id = d."customerId"
            LEFT JOIN customer_profiles cp ON cp."customerId" = u.id
            WHERE d.status <> 'RETURNED' ${customer} ${status(Prisma.sql`d.status`)}
              ${range(Prisma.sql`d."warrantyEnd"`, query.from ?? today, query.to ?? this.daysFrom(WARRANTY_DAYS))}
              ${staff(Prisma.sql`cp."ownerId"`)}
            ORDER BY d."warrantyEnd", name ${limit}`),
        };
      case 'statement': {
        if (!query.customerId) throw new BadRequestException('Müşteri seçin');
        const [person] = await this.prisma.$queryRaw<
          { name: string; number: number }[]
        >`SELECT ${CUSTOMER_NAME} AS name, u."customerNumber" AS number
          FROM users u WHERE u.id = ${query.customerId}::uuid`;
        const statement = await this.accounts.statement(
          query.customerId,
          query,
        );
        return {
          title: `Cari Ekstre - ${person.name} (${customerCode(person.number)})`,
          columns: [
            date('Tarih'),
            text('İşlem'),
            text('Belge no'),
            money('Borç'),
            money('Alacak'),
            money('Bakiye'),
            text('Açıklama'),
          ],
          rows: [
            [
              null,
              'Devreden bakiye',
              null,
              null,
              null,
              statement.opening,
              null,
            ],
            ...statement.rows.map((row): Cell[] => [
              row.date,
              MOVE[row.kind] ?? row.kind,
              row.number,
              row.debit,
              row.credit,
              row.balance,
              row.description,
            ]),
            [
              null,
              'Toplam',
              null,
              statement.debit,
              statement.credit,
              statement.closing,
              null,
            ],
          ],
        };
      }
    }
  }

  /** Every sale to a known customer: till, sales screen, web. */
  private sales() {
    const at = (column: Prisma.Sql) => localDay(column, this.accounts.zone);
    return Prisma.sql`
      SELECT s."saleNumber" AS number, 'Kasa' AS source, s."customerId" AS customer, s."userId" AS staff,
        s."createdAt" AS at, ${at(Prisma.sql`s."createdAt"`)} AS day, s."grandTotal" AS amount,
        COALESCE((SELECT sum(r."totalAmount") FROM pos_returns r WHERE r."saleId" = s.id), 0) AS returned,
        COALESCE((SELECT sum(p.amount) FROM pos_payments p
          WHERE p."saleId" = s.id AND p.method = 'ON_ACCOUNT'), 0) AS credit
      FROM pos_sales s WHERE s.status <> 'CANCELLED' AND s."customerId" IS NOT NULL
      UNION ALL
      SELECT s."saleNumber", 'Satış ekranı', s."customerId", s."createdById", s."createdAt",
        ${at(Prisma.sql`s."createdAt"`)}, s."totalAmount", 0, 0
      FROM sales s WHERE s.status = 'COMPLETED' AND s."customerId" IS NOT NULL
      UNION ALL
      SELECT o."orderNumber", 'Web', o."userId", NULL, o."createdAt",
        ${at(Prisma.sql`o."createdAt"`)}, o."totalAmount", 0, 0
      FROM orders o WHERE o.status NOT IN ('CANCELLED', 'RETURNED')`;
  }

  /**
   * Sold lines without VAT, with the cost at the moment of the sale; the cost
   * is null when the stock had none. Goods that came back broken stay a cost.
   */
  private profitLines() {
    const at = (column: Prisma.Sql) => localDay(column, this.accounts.zone);
    const cost = (reference: Prisma.Sql, item: Prisma.Sql) => Prisma.sql`(
      SELECT t."unitCost" FROM inventory_transactions t
      WHERE t.type = 'SALE' AND t."referenceId" = ${reference} AND t."productId" = ${item}."productId" LIMIT 1)`;
    return Prisma.sql`
      SELECT s."customerId" AS customer, s."userId" AS staff, ${at(Prisma.sql`s."createdAt"`)} AS day,
        i."lineTotal" - i."taxAmount" - COALESCE(r.refund, 0) / (1 + i."taxRate" / 100) AS net,
        ${cost(Prisma.sql`i.id`, Prisma.sql`i`)} * (i.quantity - COALESCE(r.restocked, 0)) AS cost
      FROM pos_sale_items i JOIN pos_sales s ON s.id = i."saleId"
      LEFT JOIN (
        SELECT "saleItemId", sum("lineRefund") AS refund,
          sum(quantity) FILTER (WHERE restocked) AS restocked
        FROM pos_return_items GROUP BY 1
      ) r ON r."saleItemId" = i.id
      WHERE s.status <> 'CANCELLED' AND s."customerId" IS NOT NULL
      UNION ALL
      SELECT s."customerId", s."createdById", ${at(Prisma.sql`s."createdAt"`)}, i."lineTotal" - i."taxAmount",
        ${cost(Prisma.sql`i.id`, Prisma.sql`i`)} * i.quantity
      FROM sale_items i JOIN sales s ON s.id = i."saleId"
      WHERE s.status = 'COMPLETED' AND s."customerId" IS NOT NULL
      UNION ALL
      SELECT o."userId", NULL, ${at(Prisma.sql`o."createdAt"`)}, i."totalAmount" - i."taxAmount",
        ${cost(Prisma.sql`o.id`, Prisma.sql`i`)} * i.quantity
      FROM order_items i JOIN orders o ON o.id = i."orderId"
      WHERE o.status NOT IN ('CANCELLED', 'RETURNED')`;
  }

  private daysFrom(days: number) {
    return new Date(day(this.context.today()).getTime() + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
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
