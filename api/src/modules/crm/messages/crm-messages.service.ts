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
import {
  CustomerConsent,
  MessageChannel,
  MessageLog,
  MessageStatus,
  Prisma,
} from '@prisma/client';
import { buildPaginatedResponse } from '../../../common/dto/pagination.dto';
import { EnvironmentVariables } from '../../../config/env.validation';
import { AuditService } from '../../audit/audit.service';
import { AuthenticatedUser } from '../../auth/types/authenticated-user.type';
import { PrismaService } from '../../prisma/prisma.service';
import { PurchasingContextService } from '../../purchasing/purchasing-context.service';
import { day, isUnique, oneAtATime } from '../../purchasing/supplier-ledger';
import { may } from '../crm-customers.service';
import {
  CustomerAccountsService,
  customerMatches,
} from '../customer-accounts.service';
import {
  ComposeMessageDto,
  ConsentDto,
  CrmSettingsDto,
  MessageQueryDto,
  SendMessageDto,
  TemplateDto,
} from '../dto/crm.dto';
import { MessageProviders, MessageRejected } from './message-provider';
import {
  fillMessage,
  MessageValues,
  smsNumber,
  unknownVariables,
} from './message-text';

const MAX_TRIES = 3;
/** Minutes to wait before try 2 and 3. */
const WAIT = [1, 10];
/** A message that is "being sent" for longer lost its answer. */
const STALE_MINUTES = 5;
const REPEAT_MINUTES = 10;

const CONSENT_PROBLEM = {
  blocked: 'Müşteri bu kanaldan mesaj istemiyor',
  commercial: 'Ticari ileti izni yok',
};

/** Why this message may not go to this customer now; null when it may. */
export function consentProblem(
  consent: Pick<CustomerConsent, 'commercial' | 'blocked'> | null | undefined,
  commercial: boolean,
): string | null {
  if (consent?.blocked) return CONSENT_PROBLEM.blocked;
  if (commercial && !consent?.commercial) return CONSENT_PROBLEM.commercial;
  return null;
}

const tr = (isoDay: string) => isoDay.split('-').reverse().join('.');

/**
 * Messages are written to a queue and sent by one worker. People start every
 * message; reminder tasks never do.
 */
@Injectable()
export class CrmMessagesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CrmMessagesService.name);
  private timer: NodeJS.Timeout | null = null;
  private working = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly accounts: CustomerAccountsService,
    private readonly context: PurchasingContextService,
    private readonly providers: MessageProviders,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  onModuleInit(): void {
    // Tests call the worker themselves.
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => {
      if (this.working) return;
      this.working = true;
      this.process()
        .catch((error: unknown) =>
          this.logger.error(`crm.messages.failed: ${String(error)}`),
        )
        .finally(() => (this.working = false));
    }, 15_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // Templates and settings

  templates() {
    return this.prisma.messageTemplate.findMany({ orderBy: { name: 'asc' } });
  }

  async saveTemplate(
    id: string | null,
    dto: TemplateDto,
    actor: AuthenticatedUser,
  ) {
    const unknown = unknownVariables(dto.body);
    if (unknown.length) {
      throw new BadRequestException(`Bilinmeyen değişken: {${unknown[0]}}`);
    }
    try {
      const template = id
        ? await this.prisma.messageTemplate.update({
            where: { id },
            data: { ...dto },
          })
        : await this.prisma.messageTemplate.create({ data: { ...dto } });
      await this.log(actor, 'MESSAGE_TEMPLATE_SAVED', template.id);
      return template;
    } catch (error) {
      if (isUnique(error)) {
        throw new ConflictException('Bu adda bir şablon var');
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Şablon bulunamadı');
      }
      throw error;
    }
  }

  async settings() {
    const settings = await this.prisma.crmSettings.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
    });
    return {
      businessName: settings.businessName,
      autoTasks: settings.autoTasks,
      /** Name only; keys stay in the environment of the API. */
      channels: Object.values(MessageChannel).map((channel) => ({
        channel,
        provider: this.providers.get(channel)?.name ?? null,
      })),
    };
  }

  async saveSettings(dto: CrmSettingsDto, actor: AuthenticatedUser) {
    await this.prisma.crmSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...dto },
      update: { ...dto },
    });
    await this.log(actor, 'CRM_SETTINGS_CHANGED', '1', {
      autoTasks: dto.autoTasks,
    });
    return this.settings();
  }

  // Consent: a new row each time, so the old answers stay as proof.

  async consents(customerId: string) {
    const rows = await this.prisma.customerConsent.findMany({
      where: { customerId },
      orderBy: { sequence: 'desc' },
    });
    const names = await this.context.people(rows.map((row) => row.createdById));
    return {
      current: Object.values(MessageChannel).map((channel) => {
        const last = rows.find((row) => row.channel === channel);
        return {
          channel,
          commercial: last?.commercial ?? false,
          blocked: last?.blocked ?? false,
        };
      }),
      history: rows.map((row) => ({
        id: row.id,
        channel: row.channel,
        commercial: row.commercial,
        blocked: row.blocked,
        source: row.source,
        createdAt: row.createdAt,
        createdBy: names(row.createdById),
      })),
    };
  }

  async setConsent(
    customerId: string,
    dto: ConsentDto,
    actor: AuthenticatedUser,
  ) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
    });
    if (!customer) throw new NotFoundException('Müşteri bulunamadı');
    await this.prisma.customerConsent.create({
      data: {
        customerId,
        channel: dto.channel,
        commercial: dto.commercial && !dto.blocked,
        blocked: dto.blocked,
        source: dto.source,
        createdById: actor.id,
      },
    });
    await this.log(actor, 'CUSTOMER_CONSENT_SET', customerId, {
      channel: dto.channel,
      commercial: dto.commercial,
      blocked: dto.blocked,
    });
    return this.consents(customerId);
  }

  // Writing and sending

  /** The text each customer would get, and why some would get none. */
  async preview(dto: ComposeMessageDto, actor: AuthenticatedUser) {
    const template = dto.templateId
      ? await this.prisma.messageTemplate.findUnique({
          where: { id: dto.templateId },
        })
      : null;
    if (dto.templateId && !template?.isActive) {
      throw new BadRequestException('Şablon bulunamadı veya pasif');
    }
    const body = dto.body || template?.body;
    if (!body) throw new BadRequestException('Şablon seçin veya mesaj yazın');
    // Advertising could hide in a changed text, so its writer must decide.
    const commercial =
      template && body === template.body
        ? template.commercial
        : (dto.commercial ?? true);
    if (
      /\{(amount|dueDate)\}/.test(body) &&
      !may(actor, 'customer.statement')
    ) {
      throw new BadRequestException(
        'Borç bilgisi içeren mesaj için cari hesap yetkisi gerekli',
      );
    }
    const [customers, consents, settings] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: dto.customerIds } },
        include: { profile: true },
      }),
      this.prisma.customerConsent.findMany({
        where: { customerId: { in: dto.customerIds }, channel: dto.channel },
        orderBy: { sequence: 'desc' },
        distinct: ['customerId'],
      }),
      this.settings(),
    ]);
    if (customers.length !== dto.customerIds.length) {
      throw new NotFoundException('Müşteri bulunamadı');
    }
    const messages = [];
    for (const customer of customers) {
      const name = `${customer.firstName} ${customer.lastName}`.trim();
      const { text, problem } = fillMessage(body, {
        customerName: name,
        businessName: settings.businessName,
        ...(await this.values(customer.id, body)),
      });
      const phone = smsNumber(customer.phone);
      messages.push({
        customerId: customer.id,
        name,
        phone,
        text,
        problem:
          (customer.profile?.archivedAt ? 'Müşteri arşivde' : null) ??
          (phone ? null : 'Cep telefonu yok veya geçersiz') ??
          consentProblem(
            consents.find((row) => row.customerId === customer.id),
            commercial,
          ) ??
          problem,
      });
    }
    return {
      commercial,
      provider: this.providers.get(dto.channel)?.name ?? null,
      messages,
    };
  }

  async send(dto: SendMessageDto, actor: AuthenticatedUser) {
    if (!this.providers.get(dto.channel)) {
      throw new ConflictException(
        'Bu kanal için mesaj sağlayıcısı tanımlı değil',
      );
    }
    const now = new Date();
    const sendAt = dto.sendAt ? new Date(dto.sendAt) : now;
    if (sendAt.getTime() > now.getTime() + 90 * 86_400_000) {
      throw new BadRequestException('En fazla 90 gün sonrası seçilebilir');
    }
    const { commercial, messages } = await this.preview(dto, actor);
    const result = await this.prisma.$transaction(async (tx) => {
      await oneAtATime(tx, dto.requestId);
      const done = await tx.messageLog.findMany({
        where: { requestKey: { startsWith: `${dto.requestId}:` } },
        select: { id: true },
      });
      if (done.length) return { ids: done.map((row) => row.id), skipped: [] };
      const ids: string[] = [];
      const skipped: { name: string; reason: string }[] = [];
      // In one order, so two senders never wait for each other in a circle.
      for (const message of [...messages].sort((a, b) =>
        a.customerId < b.customerId ? -1 : 1,
      )) {
        if (message.problem) {
          skipped.push({ name: message.name, reason: message.problem });
          continue;
        }
        await oneAtATime(tx, `message:${message.customerId}`);
        const repeated = await tx.messageLog.findFirst({
          where: {
            customerId: message.customerId,
            channel: dto.channel,
            body: message.text,
            status: { notIn: ['FAILED', 'CANCELLED'] },
            createdAt: {
              gte: new Date(now.getTime() - REPEAT_MINUTES * 60_000),
            },
          },
        });
        if (repeated) {
          skipped.push({
            name: message.name,
            reason: 'Aynı mesaj az önce gönderildi',
          });
          continue;
        }
        const row = await tx.messageLog.create({
          data: {
            customerId: message.customerId,
            channel: dto.channel,
            phone: message.phone!,
            body: message.text,
            commercial,
            templateId: dto.templateId,
            sendAt,
            requestKey: `${dto.requestId}:${message.customerId}`,
            createdById: actor.id,
          },
        });
        ids.push(row.id);
      }
      return { ids, skipped };
    });
    if (!result.ids.length) {
      throw new ConflictException(
        result.skipped[0]?.reason ?? 'Gönderilecek mesaj yok',
      );
    }
    await this.log(actor, 'MESSAGES_QUEUED', dto.requestId, {
      channel: dto.channel,
      count: result.ids.length,
      commercial,
    });
    return { queued: result.ids.length, skipped: result.skipped };
  }

  async list(query: MessageQueryDto) {
    const people = query.q
      ? await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT u.id FROM users u WHERE ${customerMatches(query.q)}`
      : null;
    const where: Prisma.MessageLogWhereInput = {
      customerId: query.customerId,
      status: query.status,
      channel: query.channel,
      createdAt: {
        gte: query.from ? day(query.from) : undefined,
        lt: query.to
          ? new Date(day(query.to).getTime() + 86_400_000)
          : undefined,
      },
      ...(people
        ? { AND: { customerId: { in: people.map((p) => p.id) } } }
        : {}),
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.messageLog.count({ where }),
      this.prisma.messageLog.findMany({
        where,
        include: {
          customer: { select: { firstName: true, lastName: true } },
          template: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);
    const names = await this.context.people(rows.map((row) => row.createdById));
    return buildPaginatedResponse(
      rows.map((row) => ({
        id: row.id,
        customerId: row.customerId,
        customer: `${row.customer.firstName} ${row.customer.lastName}`.trim(),
        channel: row.channel,
        phone: row.phone,
        body: row.body,
        commercial: row.commercial,
        template: row.template?.name ?? null,
        status: row.status,
        attempts: row.attempts,
        error: row.error,
        provider: row.provider,
        sendAt: row.sendAt,
        sentAt: row.sentAt,
        createdAt: row.createdAt,
        createdBy: names(row.createdById),
      })),
      total,
      query.page,
      query.limit,
    );
  }

  async cancel(id: string, actor: AuthenticatedUser) {
    const { count } = await this.prisma.messageLog.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'CANCELLED' },
    });
    if (!count)
      throw new ConflictException('Yalnız bekleyen mesaj iptal edilir');
    await this.log(actor, 'MESSAGE_CANCELLED', id);
    return { id };
  }

  async retry(id: string, actor: AuthenticatedUser) {
    const { count } = await this.prisma.messageLog.updateMany({
      where: { id, status: 'FAILED' },
      data: { status: 'PENDING', attempts: 0, sendAt: new Date(), error: null },
    });
    if (!count) {
      throw new ConflictException('Yalnız başarısız mesaj yeniden denenir');
    }
    await this.log(actor, 'MESSAGE_RETRIED', id);
    return { id };
  }

  /** Sends what is due. Two servers never take the same message. */
  async process(limit = 20): Promise<number> {
    await this.prisma.messageLog.updateMany({
      where: {
        status: 'SENDING',
        claimedAt: { lt: new Date(Date.now() - STALE_MINUTES * 60_000) },
      },
      data: {
        status: 'FAILED',
        // Sending again on its own could reach the customer twice.
        error: 'Sonuç bilinmiyor; yeniden göndermeden önce sağlayıcıya bakın',
      },
    });
    let count = 0;
    while (count < limit) {
      const [message] = await this.prisma.$queryRaw<MessageLog[]>`
        UPDATE message_logs SET status = 'SENDING', attempts = attempts + 1, "claimedAt" = ${new Date()}
        WHERE id = (
          SELECT id FROM message_logs WHERE status = 'PENDING' AND "sendAt" <= ${new Date()}
          ORDER BY "sendAt" LIMIT 1 FOR UPDATE SKIP LOCKED
        ) RETURNING *`;
      if (!message) break;
      await this.deliver(message);
      count++;
    }
    return count;
  }

  private async deliver(message: MessageLog) {
    const provider = this.providers.get(message.channel);
    // The customer may have said no since the message was written.
    const consent = await this.prisma.customerConsent.findFirst({
      where: { customerId: message.customerId, channel: message.channel },
      orderBy: { sequence: 'desc' },
    });
    const refused = consentProblem(consent, message.commercial);
    let data: Prisma.MessageLogUpdateManyMutationInput;
    try {
      if (refused) throw new MessageRejected(refused, false);
      if (!provider) {
        throw new MessageRejected('Mesaj sağlayıcısı tanımlı değil', false);
      }
      const { messageId } = await provider.send({
        id: message.id,
        channel: message.channel,
        phone: message.phone,
        body: message.body,
      });
      data = {
        status: MessageStatus.SENT,
        sentAt: new Date(),
        providerMessageId: messageId,
        error: null,
      };
    } catch (error) {
      const again =
        error instanceof MessageRejected &&
        error.retryable &&
        message.attempts < MAX_TRIES;
      data = {
        status: again ? MessageStatus.PENDING : MessageStatus.FAILED,
        ...(again
          ? {
              sendAt: new Date(
                Date.now() + WAIT[message.attempts - 1] * 60_000,
              ),
            }
          : {}),
        error:
          error instanceof MessageRejected
            ? error.message.slice(0, 300)
            : 'Sonuç bilinmiyor; yeniden göndermeden önce sağlayıcıya bakın',
      };
      this.logger.warn(`crm.message.not_sent id=${message.id} again=${again}`);
    }
    await this.prisma.messageLog.updateMany({
      where: { id: message.id, status: 'SENDING' },
      data: { ...data, provider: provider?.name ?? null },
    });
  }

  /** Only what the text asks for. */
  private async values(
    customerId: string,
    body: string,
  ): Promise<MessageValues> {
    const wants = (...names: string[]) =>
      names.some((name) => body.includes(`{${name}}`));
    const values: MessageValues = {};
    if (wants('appointmentDate')) {
      const next = await this.prisma.customerFollowUp.findFirst({
        where: {
          customerId,
          status: 'OPEN',
          appointment: true,
          dueAt: { gte: new Date() },
        },
        orderBy: { dueAt: 'asc' },
      });
      values.appointmentDate =
        next &&
        new Intl.DateTimeFormat('tr-TR', {
          timeZone: this.accounts.zone,
          dateStyle: 'short',
          timeStyle: 'short',
        }).format(next.dueAt);
    }
    if (wants('amount', 'dueDate')) {
      const open = (await this.accounts.parts(customerId)).filter(
        (part) => Number(part.open) > 0,
      );
      // The oldest dated debt; without one, all that is owed.
      const dated = open.find((part) => part.dueDate);
      const amount =
        dated?.open ??
        open
          .reduce((sum, part) => sum.add(part.open), new Prisma.Decimal(0))
          .toFixed(2);
      values.amount =
        Number(amount) > 0
          ? `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2 }).format(Number(amount))} TL`
          : null;
      values.dueDate = dated?.dueDate ? tr(dated.dueDate) : null;
    }
    if (wants('deviceModel', 'warrantyEndDate')) {
      const today = this.context.todayDate();
      const devices = await this.prisma.customerDevice.findMany({
        where: { customerId, status: { not: 'RETURNED' } },
        orderBy: { createdAt: 'desc' },
      });
      // The warranty that ends next, else the newest device.
      const device =
        devices
          .filter((row) => row.warrantyEnd && row.warrantyEnd >= today)
          .sort((a, b) => +a.warrantyEnd! - +b.warrantyEnd!)[0] ?? devices[0];
      values.deviceModel = device && `${device.brand} ${device.model}`;
      values.warrantyEndDate = device?.warrantyEnd
        ? tr(device.warrantyEnd.toISOString().slice(0, 10))
        : null;
    }
    return values;
  }

  /** Never with a phone number or the text of a message. */
  private log(
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata: Record<string, unknown> = {},
  ) {
    return this.audit.log({
      adminUserId: actor.id,
      action,
      entityType: 'CrmMessage',
      entityId,
      metadata,
    });
  }
}
