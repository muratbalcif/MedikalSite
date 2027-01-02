import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { day } from './supplier-ledger';

@Injectable()
export class PurchasingContextService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  /** The calendar day in the shop, as documents store it. */
  today(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone:
        this.config.get('BUSINESS_TIMEZONE', { infer: true }) ??
        'Europe/Istanbul',
    }).format(new Date());
  }

  todayDate(): Date {
    return day(this.today());
  }

  async people(ids: (string | null | undefined)[]) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids.filter((id): id is string => !!id) } },
      select: { id: true, firstName: true, lastName: true },
    });
    const names = new Map(
      users.map((user) => [
        user.id,
        `${user.firstName} ${user.lastName}`.trim(),
      ]),
    );
    return (id: string | null | undefined) =>
      id ? (names.get(id) ?? null) : null;
  }

  async supplier(id: string) {
    const supplier = await this.prisma.supplier.findUnique({ where: { id } });
    if (!supplier) throw new NotFoundException('Tedarikçi bulunamadı');
    return supplier;
  }
}
