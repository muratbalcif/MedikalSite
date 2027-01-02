import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AdminRoleCode, Prisma, UserType } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomBytes, randomUUID } from 'crypto';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import {
  hasRealEmail,
  noEmailAddress,
} from '../../common/utils/customer-email.util';
import { omit } from '../../common/utils/omit.util';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { AccountingService } from '../payments/accounting.service';
import { PrismaService } from '../prisma/prisma.service';
import { PurchasingContextService } from '../purchasing/purchasing-context.service';
import { day, isUnique, oneAtATime } from '../purchasing/supplier-ledger';
import {
  CUSTOMER_NAME,
  customerCode,
  customerMatches,
} from './customer-accounts.service';
import { CrmListDto } from './dto/accounts.dto';
import {
  CreateCustomerDto,
  CreditTermsDto,
  CustomerQueryDto,
  UpdateCrmCustomerDto,
} from './dto/crm.dto';

export const may = (actor: AuthenticatedUser, permission: string) =>
  actor.roles.includes(AdminRoleCode.SUPER_ADMIN) ||
  actor.permissions.includes(permission);

const phoneKey = (phone?: string | null) =>
  (phone ?? '').replace(/\D/g, '').slice(-10);

/** Staff are users too, but not customers. */
const IS_CUSTOMER = Prisma.sql`NOT EXISTS (SELECT 1 FROM admin_users s WHERE s."userId" = u.id)`;

@Injectable()
export class CrmCustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounting: AccountingService,
    private readonly context: PurchasingContextService,
  ) {}

  async list(query: CustomerQueryDto, actor: AuthenticatedUser) {
    const money = may(actor, 'customer.statement');
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        number: number;
        name: string;
        phone: string | null;
        type: UserType;
        stage: string;
        city: string | null;
        tags: string[] | null;
        ownerId: string | null;
        createdAt: Date;
        balance: string;
        total: number;
      }[]
    >`
      SELECT u.id, u."customerNumber" AS number, ${CUSTOMER_NAME} AS name, u.phone, u."userType"::text AS type,
        COALESCE(p.stage::text, 'NEW') AS stage, p.tags, p."ownerId", u."createdAt",
        (SELECT a.city FROM addresses a WHERE a."userId" = u.id
          ORDER BY a."isDefault" DESC, a."createdAt" LIMIT 1) AS city,
        COALESCE((SELECT sum(CASE WHEN t.type = 'PAYMENT' THEN -t.amount ELSE t.amount END)
          FROM account_transactions t WHERE t."userId" = u.id), 0)::numeric(14,2)::text AS balance,
        count(*) OVER ()::int AS total
      FROM users u LEFT JOIN customer_profiles p ON p."customerId" = u.id
      WHERE ${IS_CUSTOMER} AND ${customerMatches(query.q)}
        AND p."archivedAt" IS ${query.archived ? Prisma.sql`NOT NULL` : Prisma.sql`NULL`}
        ${query.stage ? Prisma.sql`AND COALESCE(p.stage::text, 'NEW') = ${query.stage}` : Prisma.empty}
        ${query.type ? Prisma.sql`AND u."userType"::text = ${query.type}` : Prisma.empty}
        ${query.ownerId ? Prisma.sql`AND p."ownerId" = ${query.ownerId}::uuid` : Prisma.empty}
        ${query.tag ? Prisma.sql`AND ${query.tag} = ANY(p.tags)` : Prisma.empty}
      ORDER BY u."customerNumber" DESC
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`;
    const names = await this.context.people(rows.map((row) => row.ownerId));
    return buildPaginatedResponse(
      rows.map(({ number, ownerId, balance, ...row }) => ({
        ...omit(row, 'total'),
        code: customerCode(number),
        tags: row.tags ?? [],
        owner: names(ownerId),
        balance: money ? balance : null,
      })),
      rows[0]?.total ?? 0,
      query.page,
      query.limit,
    );
  }

  async get(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        profile: true,
        corporateCustomer: true,
        addresses: {
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          take: 1,
        },
      },
    });
    if (!user) throw new NotFoundException('Müşteri bulunamadı');
    const { profile, corporateCustomer: company, addresses } = user;
    const names = await this.context.people([profile?.ownerId]);
    return {
      id: user.id,
      code: customerCode(user.customerNumber),
      name: company?.companyName ?? `${user.firstName} ${user.lastName}`.trim(),
      type: user.userType,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      secondPhone: profile?.secondPhone ?? null,
      email: hasRealEmail(user.email) ? user.email : null,
      city: addresses[0]?.city ?? null,
      district: addresses[0]?.district ?? null,
      address: addresses[0]?.addressLine ?? null,
      birthDate: profile?.birthDate?.toISOString().slice(0, 10) ?? null,
      description: profile?.description ?? null,
      source: profile?.source ?? null,
      stage: profile?.stage ?? 'NEW',
      ownerId: profile?.ownerId ?? null,
      owner: names(profile?.ownerId),
      tags: profile?.tags ?? [],
      companyName: company?.companyName ?? null,
      taxNumber: company?.taxNumber ?? null,
      taxOffice: company?.taxOffice ?? null,
      archivedAt: profile?.archivedAt ?? null,
      createdAt: user.createdAt,
      /** False: the login account is blocked, so the till refuses the customer. */
      isActive: user.status === 'ACTIVE',
    };
  }

  async duplicates(phone: string, exceptId?: string) {
    const key = phoneKey(phone);
    if (key.length < 7) return [];
    const rows = await this.prisma.$queryRaw<
      { id: string; number: number; name: string; phone: string | null }[]
    >`
      SELECT u.id, u."customerNumber" AS number, ${CUSTOMER_NAME} AS name, u.phone
      FROM users u LEFT JOIN customer_profiles p ON p."customerId" = u.id
      WHERE ${IS_CUSTOMER}
        AND (right(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 10) = ${key}
          OR right(regexp_replace(COALESCE(p."secondPhone", ''), '[^0-9]', '', 'g'), 10) = ${key})
        ${exceptId ? Prisma.sql`AND u.id <> ${exceptId}::uuid` : Prisma.empty}
      ORDER BY u."customerNumber" LIMIT 10`;
    return rows.map(({ number, ...row }) => ({
      ...row,
      code: customerCode(number),
    }));
  }

  async create(dto: CreateCustomerDto, actor: AuthenticatedUser) {
    this.checkCompany(dto.type, dto);
    this.checkAddress(dto);
    await this.checkOwner(dto.ownerId);
    // Nobody knows this password; a customer with an email can reset it.
    const passwordHash = await argon2.hash(randomBytes(32).toString('hex'));
    const id = randomUUID();
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.checkPhone(tx, dto.phone, dto.allowDuplicatePhone);
        await tx.user.create({
          data: {
            id,
            email: dto.email?.toLowerCase() || noEmailAddress(`crm-${id}`),
            passwordHash,
            firstName: dto.firstName,
            lastName: dto.lastName ?? '',
            phone: dto.phone || null,
            userType: dto.type,
            profile: {
              create: {
                ...this.profile(dto),
                stage: dto.stage ?? 'NEW',
              },
            },
            ...(dto.type === 'CORPORATE'
              ? {
                  corporateCustomer: {
                    create: {
                      companyName: dto.companyName!,
                      taxNumber: dto.taxNumber!,
                      taxOffice: dto.taxOffice!,
                    },
                  },
                }
              : {}),
            ...(dto.address
              ? { addresses: { create: this.address(dto) } }
              : {}),
          },
        });
      });
    } catch (error) {
      if (isUnique(error)) {
        throw new ConflictException('Bu e-posta ile kayıtlı müşteri var');
      }
      throw error;
    }
    await this.log(actor, 'CUSTOMER_CREATED', id);
    return this.get(id);
  }

  async update(
    id: string,
    dto: UpdateCrmCustomerDto,
    actor: AuthenticatedUser,
  ) {
    const old = await this.get(id);
    if (dto.ownerId !== old.ownerId) await this.checkOwner(dto.ownerId);
    const place = {
      city: dto.city ?? old.city ?? '',
      district: dto.district ?? old.district ?? '',
      address: dto.address ?? old.address ?? '',
      firstName: dto.firstName ?? old.firstName,
      lastName: dto.lastName ?? old.lastName,
      phone: dto.phone ?? old.phone ?? '',
    };
    const moved =
      place.city !== (old.city ?? '') ||
      place.district !== (old.district ?? '') ||
      place.address !== (old.address ?? '');
    if (moved) this.checkAddress(place, old.address !== null);
    const company = {
      companyName: dto.companyName ?? old.companyName ?? undefined,
      taxNumber: dto.taxNumber ?? old.taxNumber ?? undefined,
      taxOffice: dto.taxOffice ?? old.taxOffice ?? undefined,
    };
    this.checkCompany(old.type, company);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (dto.phone && phoneKey(dto.phone) !== phoneKey(old.phone)) {
          await this.checkPhone(tx, dto.phone, dto.allowDuplicatePhone, id);
        }
        await tx.user.update({
          where: { id },
          data: {
            firstName: dto.firstName,
            lastName: dto.lastName,
            phone: dto.phone === undefined ? undefined : dto.phone || null,
            email:
              dto.email === undefined || (!dto.email && !old.email)
                ? undefined
                : dto.email.toLowerCase() || noEmailAddress(`crm-${id}`),
          },
        });
        const profile = { ...this.profile(dto), stage: dto.stage };
        await tx.customerProfile.upsert({
          where: { customerId: id },
          create: { customerId: id, ...profile },
          update: profile,
        });
        if (old.type === 'CORPORATE') {
          await tx.corporateCustomer.update({
            where: { userId: id },
            data: company,
          });
        }
        if (moved) {
          const address = await tx.address.findFirst({
            where: { userId: id },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          });
          if (address) {
            await tx.address.update({
              where: { id: address.id },
              data: {
                city: place.city,
                district: place.district,
                addressLine: place.address,
              },
            });
          } else {
            await tx.address.create({
              data: { userId: id, ...this.address(place) },
            });
          }
        }
      });
    } catch (error) {
      if (isUnique(error)) {
        throw new ConflictException('Bu e-posta ile kayıtlı müşteri var');
      }
      throw error;
    }
    await this.log(actor, 'CUSTOMER_UPDATED', id, {
      fields: Object.keys(dto),
      stage: dto.stage,
    });
    return this.get(id);
  }

  async setCredit(id: string, dto: CreditTermsDto, actor: AuthenticatedUser) {
    const customer = await this.get(id);
    const data = {
      allowCredit: dto.allowCredit,
      creditLimit: dto.creditLimit ? new Prisma.Decimal(dto.creditLimit) : null,
      paymentTermDays: dto.paymentTermDays,
    };
    if (customer.type === 'CORPORATE') {
      await this.prisma.corporateCustomer.update({
        where: { userId: id },
        data,
      });
    } else {
      await this.prisma.customerProfile.upsert({
        where: { customerId: id },
        create: { customerId: id, ...data },
        update: data,
      });
    }
    await this.log(actor, 'CUSTOMER_CREDIT_CHANGED', id, { ...dto });
    return { id, ...dto };
  }

  async archive(id: string, archived: boolean, actor: AuthenticatedUser) {
    await this.get(id);
    await this.prisma.$transaction(async (tx) => {
      await this.accounting.lockCustomer(tx, id);
      if (archived) {
        const sums = await tx.accountTransaction.groupBy({
          by: ['type'],
          where: { userId: id },
          _sum: { amount: true },
        });
        const balance = sums.reduce(
          (total, row) =>
            row.type === 'PAYMENT'
              ? total.sub(row._sum.amount ?? 0)
              : total.add(row._sum.amount ?? 0),
          new Prisma.Decimal(0),
        );
        if (!balance.isZero()) {
          throw new ConflictException(
            'Cari bakiyesi kapanmamış müşteri arşivlenemez',
          );
        }
      }
      const data = archived
        ? { archivedAt: new Date(), archivedById: actor.id }
        : { archivedAt: null, archivedById: null };
      await tx.customerProfile.upsert({
        where: { customerId: id },
        create: { customerId: id, ...data },
        update: data,
      });
    });
    await this.log(
      actor,
      archived ? 'CUSTOMER_ARCHIVED' : 'CUSTOMER_UNARCHIVED',
      id,
    );
    return this.get(id);
  }

  /** People who can look after a customer. */
  async staff() {
    const rows = await this.prisma.adminUser.findMany({
      where: { user: { status: 'ACTIVE' } },
      select: {
        user: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return rows
      .map(({ user }) => ({
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  }

  /** Sales of the till, of the sales screen and web orders together. */
  async sales(id: string, query: CrmListDto, actor: AuthenticatedUser) {
    await this.get(id);
    const money = may(actor, 'customer.statement');
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        source: 'POS' | 'SALE' | 'ORDER';
        number: string;
        createdAt: Date;
        status: string;
        amount: string;
        returned: string;
        total: number;
      }[]
    >`
      SELECT s.*, s.amount::text AS amount, s.returned::text AS returned, count(*) OVER ()::int AS total FROM (
        SELECT id, 'POS' AS source, "saleNumber" AS number, "createdAt", status::text, "grandTotal" AS amount,
          COALESCE((SELECT sum(r."totalAmount") FROM pos_returns r WHERE r."saleId" = p.id), 0) AS returned
        FROM pos_sales p WHERE "customerId" = ${id}::uuid
        UNION ALL
        SELECT id, 'SALE', "saleNumber", "createdAt", status::text, "totalAmount", 0
        FROM sales WHERE "customerId" = ${id}::uuid
        UNION ALL
        SELECT id, 'ORDER', "orderNumber", "createdAt", status::text, "totalAmount", 0
        FROM orders WHERE "userId" = ${id}::uuid
      ) s ORDER BY "createdAt" DESC
      LIMIT ${query.limit} OFFSET ${(query.page - 1) * query.limit}`;
    return buildPaginatedResponse(
      rows.map(({ amount, returned, ...row }) => ({
        ...omit(row, 'total'),
        amount: money ? amount : null,
        returned: money ? returned : null,
      })),
      rows[0]?.total ?? 0,
      query.page,
      query.limit,
    );
  }

  /** Everything that happened, newest first, as far as the user may see it. */
  async timeline(id: string, actor: AuthenticatedUser) {
    await this.get(id);
    const can = (permission: string, source: Prisma.Sql) =>
      may(actor, permission) ? Prisma.sql`UNION ALL (${source})` : Prisma.empty;
    const money = may(actor, 'customer.statement');
    const amount = (column: string) =>
      money ? Prisma.sql`${Prisma.raw(column)}::text` : Prisma.sql`NULL::text`;
    const rows = await this.prisma.$queryRaw<
      {
        kind: string;
        at: Date;
        title: string | null;
        detail: string | null;
        amount: string | null;
        userId: string | null;
      }[]
    >`
      SELECT * FROM (
        SELECT 'CREATED' AS kind, "createdAt" AS at, NULL::text AS title, NULL::text AS detail,
          NULL::text AS amount, NULL::uuid AS "userId" FROM users WHERE id = ${id}::uuid
        UNION ALL SELECT 'POS_SALE', "createdAt", "saleNumber", NULL, ${amount('"grandTotal"')}, "userId"
          FROM pos_sales WHERE "customerId" = ${id}::uuid
        UNION ALL SELECT 'POS_RETURN', r."createdAt", s."saleNumber", r.reason, ${amount('r."totalAmount"')}, r."userId"
          FROM pos_returns r JOIN pos_sales s ON s.id = r."saleId" WHERE s."customerId" = ${id}::uuid
        UNION ALL SELECT 'SALE', "createdAt", "saleNumber", NULL, ${amount('"totalAmount"')}, "createdById"
          FROM sales WHERE "customerId" = ${id}::uuid
        UNION ALL SELECT 'ORDER', "createdAt", "orderNumber", NULL, ${amount('"totalAmount"')}, NULL
          FROM orders WHERE "userId" = ${id}::uuid
        ${can(
          'customer.statement',
          Prisma.sql`SELECT CASE WHEN "reversedAt" IS NULL THEN 'COLLECTION' ELSE 'COLLECTION_REVERSED' END,
            "createdAt", 'TAH-' || lpad(number::text, 6, '0'), description, amount::text, "createdById"
            FROM customer_payments WHERE "customerId" = ${id}::uuid`,
        )}
        ${can(
          'customer.device.read',
          Prisma.sql`SELECT 'DEVICE', "createdAt", brand || ' ' || model, "serialNumber", NULL, "createdById"
            FROM customer_devices WHERE "customerId" = ${id}::uuid
          UNION ALL SELECT 'DEVICE_STATUS', a."createdAt", d.brand || ' ' || d.model, a.metadata->>'status', NULL, a."adminUserId"
            FROM customer_devices d JOIN audit_logs a ON a."entityId" = d.id::text AND a.action = 'CUSTOMER_DEVICE_STATUS'
            WHERE d."customerId" = ${id}::uuid`,
        )}
        ${can(
          'customer.followup',
          Prisma.sql`SELECT CASE status WHEN 'OPEN' THEN 'FOLLOW_UP' WHEN 'DONE' THEN 'FOLLOW_UP_DONE' ELSE 'FOLLOW_UP_CANCELLED' END,
            COALESCE("closedAt", "createdAt"), kind::text, COALESCE(result, description), NULL, COALESCE("closedById", "createdById")
            FROM customer_follow_ups WHERE "customerId" = ${id}::uuid
          UNION ALL SELECT 'NOTE', "createdAt", NULL, text, NULL, "createdById"
            FROM customer_notes WHERE "customerId" = ${id}::uuid
          UNION ALL SELECT 'DOCUMENT', "createdAt", name, NULL, NULL, "createdById"
            FROM customer_documents WHERE "customerId" = ${id}::uuid AND "archivedAt" IS NULL`,
        )}
        ${can(
          'message.read',
          Prisma.sql`SELECT 'MESSAGE', "createdAt", channel::text, body, NULL, "createdById"
            FROM message_logs WHERE "customerId" = ${id}::uuid`,
        )}
      ) e ORDER BY at DESC LIMIT 500`;
    const names = await this.context.people(rows.map((row) => row.userId));
    return rows.map(({ userId, ...row }) => ({ ...row, by: names(userId) }));
  }

  /** Runs inside the transaction, so two equal forms cannot both pass. */
  private async checkPhone(
    tx: Prisma.TransactionClient,
    phone: string | undefined,
    allowed: boolean | undefined,
    exceptId?: string,
  ) {
    if (!phone || allowed) return;
    await oneAtATime(tx, `phone:${phoneKey(phone)}`);
    const found = await this.duplicates(phone, exceptId);
    if (found.length) {
      throw new ConflictException(
        `Bu telefon kayıtlı: ${found.map((row) => `${row.name} (${row.code})`).join(', ')}`,
      );
    }
  }

  private async checkOwner(id?: string | null) {
    if (!id) return;
    const staff = await this.prisma.adminUser.findUnique({
      where: { userId: id },
    });
    if (!staff) throw new BadRequestException('Personel bulunamadı');
  }

  private checkCompany(
    type: UserType,
    dto: { companyName?: string; taxNumber?: string; taxOffice?: string },
  ) {
    if (
      type === 'CORPORATE' &&
      !(dto.companyName && dto.taxNumber && dto.taxOffice)
    ) {
      throw new BadRequestException(
        'Kurumsal müşteri için firma adı, vergi no ve vergi dairesi gerekli',
      );
    }
  }

  /** The web shop ships to these addresses, so half an address is refused. */
  private checkAddress(
    dto: { city?: string; district?: string; address?: string },
    required = false,
  ) {
    const given = [dto.city, dto.district, dto.address].filter(Boolean).length;
    if (given !== 3 && (given || required)) {
      throw new BadRequestException('İl, ilçe ve adresi birlikte yazın');
    }
  }

  private address(dto: {
    firstName: string;
    lastName?: string;
    phone?: string;
    city?: string;
    district?: string;
    address?: string;
  }) {
    return {
      title: 'Adres',
      firstName: dto.firstName,
      lastName: dto.lastName ?? '',
      phone: dto.phone ?? '',
      city: dto.city!,
      district: dto.district!,
      addressLine: dto.address!,
      isDefault: true,
    };
  }

  private profile(dto: UpdateCrmCustomerDto) {
    const text = (value?: string) =>
      value === undefined ? undefined : value || null;
    return {
      secondPhone: text(dto.secondPhone),
      birthDate:
        dto.birthDate === undefined
          ? undefined
          : dto.birthDate
            ? day(dto.birthDate)
            : null,
      description: text(dto.description),
      source: text(dto.source),
      ownerId: text(dto.ownerId),
      tags: dto.tags,
    };
  }

  private log(
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata: Record<string, unknown> = {},
  ) {
    // No names, phones or notes in the log.
    return this.audit.log({
      adminUserId: actor.id,
      action,
      entityType: 'User',
      entityId,
      metadata,
    });
  }
}
