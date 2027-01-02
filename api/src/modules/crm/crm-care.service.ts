import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FollowUpKind, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { omit } from '../../common/utils/omit.util';
import { EnvironmentVariables } from '../../config/env.validation';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasingContextService } from '../purchasing/purchasing-context.service';
import { day, isUnique } from '../purchasing/supplier-ledger';
import {
  CUSTOMER_NAME,
  customerMatches,
  CustomerAccountsService,
} from './customer-accounts.service';
import {
  CompleteFollowUpDto,
  CreateDeviceDto,
  CreateFollowUpDto,
  DeviceQueryDto,
  FollowUpQueryDto,
  UpdateDeviceDto,
  UpdateFollowUpDto,
} from './dto/crm.dto';
import { debtParts, localDay } from './receivables';

export const WARRANTY_DAYS = 30;
/** A payment task appears this long before the due date. */
const PAYMENT_DAYS = 3;
/** A customer who bought something and was not seen for so long. */
const ABSENT_DAYS = 180;

/** The instant at which the clock of the shop shows this. */
export function atLocalTime(date: string, time: string, zone: string): Date {
  const guess = new Date(`${date}T${time}:00.000Z`);
  const shown = new Date(
    `${new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      dateStyle: 'short',
      timeStyle: 'medium',
    })
      .format(guess)
      .replace(' ', 'T')}.000Z`,
  );
  return new Date(guess.getTime() * 2 - shown.getTime());
}

const MAGIC: [string, number[]][] = [
  ['application/pdf', [0x25, 0x50, 0x44, 0x46]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
];

/** Devices, follow-ups, appointments, notes and documents of customers. */
@Injectable()
export class CrmCareService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CrmCareService.name);
  private readonly zone: string;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly context: PurchasingContextService,
    accounts: CustomerAccountsService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.zone = accounts.zone;
  }

  onModuleInit(): void {
    // Tests call the job themselves.
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(
      () => {
        this.autoTasks().catch((error: unknown) =>
          this.logger.error(`crm.auto_tasks.failed: ${String(error)}`),
        );
      },
      60 * 60 * 1000,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // Devices

  async devices(query: DeviceQueryDto) {
    const today = this.context.today();
    const until = new Date(
      day(today).getTime() + (query.warrantyDays ?? 0) * 86_400_000,
    );
    const like = `%${query.q ?? ''}%`;
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        customerId: string;
        customer: string;
        brand: string;
        model: string;
        serialNumber: string | null;
        ear: string;
        status: string;
        soldAt: string | null;
        warrantyStart: string | null;
        warrantyEnd: string | null;
        price: string | null;
        posSaleId: string | null;
        saleNumber: string | null;
        note: string | null;
        total: number;
      }[]
    >`
      SELECT d.id, d."customerId", ${CUSTOMER_NAME} AS customer, d.brand, d.model, d."serialNumber",
        d.ear::text AS ear, d.status::text AS status, to_char(d."soldAt", 'YYYY-MM-DD') AS "soldAt",
        to_char(d."warrantyStart", 'YYYY-MM-DD') AS "warrantyStart",
        to_char(d."warrantyEnd", 'YYYY-MM-DD') AS "warrantyEnd",
        d.price::text AS price, d."posSaleId", s."saleNumber", d.note, count(*) OVER ()::int AS total
      FROM customer_devices d JOIN users u ON u.id = d."customerId"
      LEFT JOIN pos_sales s ON s.id = d."posSaleId"
      WHERE (${customerMatches(query.q)} OR concat_ws(' ', d.brand, d.model, d."serialNumber") ILIKE ${like})
        ${query.customerId ? Prisma.sql`AND d."customerId" = ${query.customerId}::uuid` : Prisma.empty}
        ${query.status ? Prisma.sql`AND d.status::text = ${query.status}` : Prisma.empty}
        ${
          query.warrantyDays
            ? Prisma.sql`AND d.status <> 'RETURNED'
                AND d."warrantyEnd" BETWEEN ${today}::date AND ${until}::date`
            : Prisma.empty
        }
      ORDER BY ${query.warrantyDays ? Prisma.sql`d."warrantyEnd",` : Prisma.empty} d."createdAt" DESC
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`;
    return buildPaginatedResponse(
      rows.map((row) => omit(row, 'total')),
      rows[0]?.total ?? 0,
      query.page,
      query.limit,
    );
  }

  async createDevice(
    customerId: string,
    dto: CreateDeviceDto,
    actor: AuthenticatedUser,
  ) {
    await this.customer(customerId);
    await this.checkDevice(customerId, dto);
    return this.uniqueSerial(async () => {
      const { id } = await this.prisma.customerDevice.create({
        data: {
          brand: dto.brand,
          model: dto.model,
          ear: dto.ear,
          status: dto.status,
          ...this.device(dto),
          customerId,
          createdById: actor.id,
        },
      });
      await this.log(actor, 'CUSTOMER_DEVICE_ADDED', 'CustomerDevice', id, {
        customerId,
      });
      return { id };
    });
  }

  async updateDevice(
    id: string,
    dto: UpdateDeviceDto,
    actor: AuthenticatedUser,
  ) {
    const old = await this.prisma.customerDevice.findUnique({ where: { id } });
    if (!old) throw new NotFoundException('Cihaz bulunamadı');
    const iso = (date: Date | null) => date?.toISOString().slice(0, 10);
    await this.checkDevice(old.customerId, {
      warrantyStart: dto.warrantyStart ?? iso(old.warrantyStart),
      warrantyEnd: dto.warrantyEnd ?? iso(old.warrantyEnd),
      posSaleId: dto.posSaleId,
    });
    return this.uniqueSerial(async () => {
      await this.prisma.customerDevice.update({
        where: { id },
        data: {
          brand: dto.brand,
          model: dto.model,
          ear: dto.ear,
          status: dto.status,
          ...this.device(dto),
        },
      });
      const moved = dto.status && dto.status !== old.status;
      await this.log(
        actor,
        moved ? 'CUSTOMER_DEVICE_STATUS' : 'CUSTOMER_DEVICE_UPDATED',
        'CustomerDevice',
        id,
        moved ? { from: old.status, status: dto.status } : {},
      );
      return { id };
    });
  }

  private device(dto: UpdateDeviceDto) {
    const date = (value?: string) =>
      value === undefined ? undefined : value ? day(value) : null;
    return {
      serialNumber:
        dto.serialNumber === undefined
          ? undefined
          : dto.serialNumber.toLocaleUpperCase('en-US') || null,
      soldAt: date(dto.soldAt),
      warrantyStart: date(dto.warrantyStart),
      warrantyEnd: date(dto.warrantyEnd),
      price: dto.price === undefined ? undefined : dto.price || null,
      posSaleId:
        dto.posSaleId === undefined ? undefined : dto.posSaleId || null,
      note: dto.note === undefined ? undefined : dto.note || null,
    };
  }

  private async checkDevice(customerId: string, dto: UpdateDeviceDto) {
    if (
      dto.warrantyStart &&
      dto.warrantyEnd &&
      dto.warrantyEnd < dto.warrantyStart
    ) {
      throw new BadRequestException('Garanti bitişi başlangıçtan önce olamaz');
    }
    if (dto.posSaleId) {
      const sale = await this.prisma.posSale.findUnique({
        where: { id: dto.posSaleId },
      });
      if (sale?.customerId !== customerId) {
        throw new BadRequestException('Seçilen satış bu müşterinin değil');
      }
    }
  }

  private async uniqueSerial<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      if (isUnique(error)) {
        throw new ConflictException(
          'Bu seri numarası başka bir kayıtta kullanılıyor',
        );
      }
      throw error;
    }
  }

  // Follow-ups and appointments

  async followUps(query: FollowUpQueryDto) {
    const today = this.context.today();
    const due = localDay(Prisma.sql`f."dueAt"`, this.zone);
    const state = {
      open: Prisma.sql`f.status = 'OPEN'`,
      overdue: Prisma.sql`f.status = 'OPEN' AND ${due} < ${today}::date`,
      today: Prisma.sql`f.status = 'OPEN' AND ${due} = ${today}::date`,
      upcoming: Prisma.sql`f.status = 'OPEN' AND ${due} > ${today}::date`,
      done: Prisma.sql`f.status = 'DONE'`,
      cancelled: Prisma.sql`f.status = 'CANCELLED'`,
      all: Prisma.sql`TRUE`,
    }[query.state ?? 'all'];
    const newest = !query.state || ['done', 'cancelled'].includes(query.state);
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        customerId: string;
        customer: string;
        phone: string | null;
        kind: FollowUpKind;
        status: string;
        appointment: boolean;
        date: string;
        time: string | null;
        assigneeId: string | null;
        description: string | null;
        result: string | null;
        isAuto: boolean;
        createdById: string | null;
        closedById: string | null;
        closedAt: Date | null;
        total: number;
      }[]
    >`
      SELECT f.id, f."customerId", ${CUSTOMER_NAME} AS customer, u.phone, f.kind::text AS kind,
        f.status::text AS status, f.appointment, to_char(${due}, 'YYYY-MM-DD') AS date,
        CASE WHEN f.appointment THEN
          to_char(f."dueAt" AT TIME ZONE 'UTC' AT TIME ZONE ${this.zone}, 'HH24:MI') END AS time,
        f."assigneeId", f.description, f.result, f."autoKey" IS NOT NULL AS "isAuto",
        f."createdById", f."closedById", f."closedAt", count(*) OVER ()::int AS total
      FROM customer_follow_ups f JOIN users u ON u.id = f."customerId"
      WHERE ${state} AND ${customerMatches(query.q)}
        ${query.customerId ? Prisma.sql`AND f."customerId" = ${query.customerId}::uuid` : Prisma.empty}
        ${query.kind ? Prisma.sql`AND f.kind::text = ${query.kind}` : Prisma.empty}
        ${query.assigneeId ? Prisma.sql`AND f."assigneeId" = ${query.assigneeId}::uuid` : Prisma.empty}
        ${query.appointment !== undefined ? Prisma.sql`AND f.appointment = ${query.appointment}` : Prisma.empty}
        ${query.from ? Prisma.sql`AND ${due} >= ${query.from}::date` : Prisma.empty}
        ${query.to ? Prisma.sql`AND ${due} <= ${query.to}::date` : Prisma.empty}
      ORDER BY f."dueAt" ${newest ? Prisma.sql`DESC` : Prisma.sql`ASC`}, f."createdAt"
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`;
    const names = await this.context.people(
      rows.flatMap((row) => [row.assigneeId, row.createdById, row.closedById]),
    );
    return buildPaginatedResponse(
      rows.map(({ createdById, closedById, ...row }) => ({
        ...omit(row, 'total'),
        overdue: row.status === 'OPEN' && row.date < today,
        assignee: names(row.assigneeId),
        createdBy: names(createdById),
        closedBy: names(closedById),
      })),
      rows[0]?.total ?? 0,
      query.page,
      query.limit,
    );
  }

  async createFollowUp(dto: CreateFollowUpDto, actor: AuthenticatedUser) {
    await this.customer(dto.customerId);
    await this.checkStaff(dto.assigneeId);
    const { id } = await this.prisma.customerFollowUp.create({
      data: {
        customerId: dto.customerId,
        kind: dto.kind,
        ...this.when(dto.date, dto.time),
        assigneeId: dto.assigneeId || null,
        description: dto.description || null,
        createdById: actor.id,
      },
    });
    await this.log(actor, 'FOLLOW_UP_CREATED', 'CustomerFollowUp', id);
    return { id };
  }

  async updateFollowUp(
    id: string,
    dto: UpdateFollowUpDto,
    actor: AuthenticatedUser,
  ) {
    await this.checkStaff(dto.assigneeId);
    const old = await this.prisma.customerFollowUp.findUnique({
      where: { id },
    });
    if (!old) throw new NotFoundException('Takip bulunamadı');
    if (dto.time !== undefined && !dto.date) {
      throw new BadRequestException('Saatle birlikte tarih de gönderin');
    }
    const when = dto.date ? this.when(dto.date, dto.time) : {};
    const { count } = await this.prisma.customerFollowUp.updateMany({
      where: { id, status: 'OPEN' },
      data: {
        kind: dto.kind,
        ...when,
        assigneeId:
          dto.assigneeId === undefined ? undefined : dto.assigneeId || null,
        description:
          dto.description === undefined ? undefined : dto.description || null,
      },
    });
    if (!count) throw new ConflictException('Takip zaten kapatılmış');
    await this.log(
      actor,
      dto.date ? 'FOLLOW_UP_MOVED' : 'FOLLOW_UP_UPDATED',
      'CustomerFollowUp',
      id,
      dto.date ? { from: old.dueAt.toISOString(), to: dto.date } : {},
    );
    return { id };
  }

  /** Closes it and, when asked, plans the next one of the same kind. */
  async complete(
    id: string,
    dto: CompleteFollowUpDto,
    actor: AuthenticatedUser,
  ) {
    const nextId = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.customerFollowUp.updateMany({
        where: { id, status: 'OPEN' },
        data: {
          status: 'DONE',
          result: dto.result || null,
          closedById: actor.id,
          closedAt: new Date(),
        },
      });
      if (!count) {
        throw new ConflictException('Takip bulunamadı veya zaten kapatılmış');
      }
      if (!dto.nextDate) return null;
      const old = await tx.customerFollowUp.findUniqueOrThrow({
        where: { id },
      });
      const next = await tx.customerFollowUp.create({
        data: {
          customerId: old.customerId,
          kind: old.kind,
          ...this.when(dto.nextDate, dto.nextTime),
          assigneeId: old.assigneeId,
          previousId: id,
          createdById: actor.id,
        },
      });
      return next.id;
    });
    await this.log(actor, 'FOLLOW_UP_DONE', 'CustomerFollowUp', id);
    if (nextId) {
      await this.log(actor, 'FOLLOW_UP_CREATED', 'CustomerFollowUp', nextId);
    }
    return { id, nextId };
  }

  async cancelFollowUp(id: string, reason: string, actor: AuthenticatedUser) {
    const { count } = await this.prisma.customerFollowUp.updateMany({
      where: { id, status: 'OPEN' },
      data: {
        status: 'CANCELLED',
        result: reason,
        closedById: actor.id,
        closedAt: new Date(),
      },
    });
    if (!count) {
      throw new ConflictException('Takip bulunamadı veya zaten kapatılmış');
    }
    await this.log(actor, 'FOLLOW_UP_CANCELLED', 'CustomerFollowUp', id);
    return { id };
  }

  /** What was done to one task: moved, assigned, closed. */
  async followUpHistory(id: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: { entityType: 'CustomerFollowUp', entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    const names = await this.context.people(rows.map((row) => row.adminUserId));
    return rows.map((row) => ({
      action: row.action,
      at: row.createdAt,
      by: names(row.adminUserId),
      metadata: row.metadata,
    }));
  }

  /**
   * Makes reminder tasks; it never writes to customers. Each reason has one
   * key, so running it again or on two servers makes nothing twice.
   */
  async autoTasks(force = false): Promise<{ created: number; closed: number }> {
    const settings = await this.prisma.crmSettings.findUnique({
      where: { id: 1 },
    });
    if (!force && !settings?.autoTasks) return { created: 0, closed: 0 };
    const today = this.context.today();
    const from = (days: number) =>
      new Date(day(today).getTime() + days * 86_400_000)
        .toISOString()
        .slice(0, 10);
    const active = Prisma.sql`NOT EXISTS (SELECT 1 FROM customer_profiles p
      WHERE p."customerId" = u.id AND p."archivedAt" IS NOT NULL)`;
    const part = Prisma.sql`COALESCE(d."installmentId", d."debtId")`;
    const found = await this.prisma.$queryRaw<
      {
        customerId: string;
        kind: FollowUpKind;
        due: string;
        key: string;
        description: string;
        ownerId: string | null;
      }[]
    >`
      SELECT t.*, (SELECT p."ownerId" FROM customer_profiles p WHERE p."customerId" = t."customerId") AS "ownerId"
      FROM (
        SELECT d."customerId", 'WARRANTY' AS kind, to_char(d."warrantyEnd", 'YYYY-MM-DD') AS due,
          'WARRANTY:' || d.id || ':' || d."warrantyEnd" AS key,
          d.brand || ' ' || d.model || ' garantisi bitiyor' AS description
        FROM customer_devices d JOIN users u ON u.id = d."customerId"
        WHERE ${active} AND d.status <> 'RETURNED'
          AND d."warrantyEnd" BETWEEN ${today}::date AND ${from(WARRANTY_DAYS)}::date
        UNION ALL
        SELECT d."customerId", 'PAYMENT', to_char(d.due, 'YYYY-MM-DD'), 'PAYMENT:' || ${part},
          d.label || COALESCE(' - ' || d.position || '/' || d.count || '. taksit', '') || ' ödemesi'
        FROM (${debtParts(this.zone)}) d JOIN users u ON u.id = d."customerId"
        WHERE ${active} AND d.open > 0 AND d.due <= ${from(PAYMENT_DAYS)}::date AND ${part} IS NOT NULL
        UNION ALL
        SELECT v.id, 'VISIT', ${today}, 'VISIT:' || v.id || ':' || v.last,
          'Son ziyaret: ' || to_char(v.last, 'DD.MM.YYYY')
        FROM (
          SELECT u.id, GREATEST(
            (SELECT max(s."createdAt") FROM pos_sales s WHERE s."customerId" = u.id),
            (SELECT max(f."closedAt") FROM customer_follow_ups f WHERE f."customerId" = u.id AND f.status = 'DONE')
          )::date AS last
          FROM users u WHERE ${active}
            AND EXISTS (SELECT 1 FROM pos_sales s WHERE s."customerId" = u.id)
        ) v
        WHERE v.last < ${from(-ABSENT_DAYS)}::date
          AND NOT EXISTS (SELECT 1 FROM customer_follow_ups f WHERE f."customerId" = v.id AND f.status = 'OPEN')
      ) t`;
    const { count: created } = await this.prisma.customerFollowUp.createMany({
      data: found.map((row) => ({
        customerId: row.customerId,
        kind: row.kind,
        dueAt: atLocalTime(row.due, '00:00', this.zone),
        description: row.description,
        assigneeId: row.ownerId,
        autoKey: row.key,
      })),
      skipDuplicates: true,
    });
    const closed = await this.prisma.$executeRaw`
      UPDATE customer_follow_ups f SET status = 'DONE', result = 'Borç kapandı', "closedAt" = now() AT TIME ZONE 'UTC'
      WHERE f.status = 'OPEN' AND f."autoKey" LIKE 'PAYMENT:%' AND NOT EXISTS (
        SELECT 1 FROM (${debtParts(this.zone)}) d
        WHERE d.open > 0 AND 'PAYMENT:' || ${part} = f."autoKey")`;
    return { created, closed };
  }

  // Notes and documents

  async notes(customerId: string) {
    await this.customer(customerId);
    const rows = await this.prisma.customerNote.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
    });
    const names = await this.context.people(rows.map((row) => row.createdById));
    return rows.map((row) => ({
      id: row.id,
      text: row.text,
      createdAt: row.createdAt,
      createdBy: names(row.createdById),
    }));
  }

  async addNote(customerId: string, text: string, actor: AuthenticatedUser) {
    await this.customer(customerId);
    const { id } = await this.prisma.customerNote.create({
      data: { customerId, text, createdById: actor.id },
    });
    return { id };
  }

  async documents(customerId: string) {
    await this.customer(customerId);
    return this.prisma.customerDocument.findMany({
      where: { customerId, archivedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        mimeType: true,
        size: true,
        createdAt: true,
      },
    });
  }

  async addDocument(
    customerId: string,
    file: { originalname: string; buffer: Buffer; size: number } | undefined,
    actor: AuthenticatedUser,
  ) {
    await this.customer(customerId);
    if (!file?.size) throw new BadRequestException('Dosya seçin');
    // The content decides, not the name or the type the browser sent.
    const type = MAGIC.find(([, bytes]) =>
      bytes.every((byte, i) => file.buffer[i] === byte),
    )?.[0];
    if (!type) {
      throw new BadRequestException('Yalnız PDF, JPG ve PNG yüklenebilir');
    }
    const { id } = await this.prisma.customerDocument.create({
      data: {
        customerId,
        // Multer reads the name as latin1.
        name: Buffer.from(file.originalname, 'latin1')
          .toString('utf8')
          .slice(0, 200),
        mimeType: type,
        size: file.size,
        data: new Uint8Array(file.buffer),
        createdById: actor.id,
      },
    });
    await this.log(actor, 'CUSTOMER_DOCUMENT_ADDED', 'CustomerDocument', id, {
      customerId,
    });
    return { id };
  }

  async document(customerId: string, id: string, actor: AuthenticatedUser) {
    const row = await this.prisma.customerDocument.findFirst({
      where: { id, customerId, archivedAt: null },
    });
    if (!row) throw new NotFoundException('Belge bulunamadı');
    await this.log(actor, 'CUSTOMER_DOCUMENT_OPENED', 'CustomerDocument', id, {
      customerId,
    });
    return row;
  }

  async archiveDocument(
    customerId: string,
    id: string,
    actor: AuthenticatedUser,
  ) {
    const { count } = await this.prisma.customerDocument.updateMany({
      where: { id, customerId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    if (!count) throw new NotFoundException('Belge bulunamadı');
    await this.log(
      actor,
      'CUSTOMER_DOCUMENT_ARCHIVED',
      'CustomerDocument',
      id,
      { customerId },
    );
    return { id };
  }

  private when(date: string, time?: string) {
    return {
      appointment: !!time,
      dueAt: atLocalTime(date, time || '00:00', this.zone),
    };
  }

  private async customer(id: string) {
    const customer = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Müşteri bulunamadı');
  }

  private async checkStaff(id?: string) {
    if (!id) return;
    const staff = await this.prisma.adminUser.findUnique({
      where: { userId: id },
    });
    if (!staff) throw new BadRequestException('Personel bulunamadı');
  }

  private log(
    actor: AuthenticatedUser,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown> = {},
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
