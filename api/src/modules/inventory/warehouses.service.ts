import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { CreateWarehouseDto, UpdateWarehouseDto } from './dto/stock.dto';
import { StockAccessService } from './stock-access.service';

const person = {
  select: { id: true, firstName: true, lastName: true, email: true },
} as const;

@Injectable()
export class WarehousesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: StockAccessService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: AuthenticatedUser) {
    const scope = await this.access.scope(actor);
    const where = scope ? { id: { in: scope } } : {};
    const [rows, totals] = await Promise.all([
      this.prisma.warehouse.findMany({
        where,
        orderBy: [{ isDefault: 'desc' }, { isActive: 'desc' }, { name: 'asc' }],
      }),
      this.prisma.inventory.groupBy({
        by: ['warehouseId'],
        where: {
          quantity: { gt: 0 },
          ...(scope ? { warehouseId: { in: scope } } : {}),
        },
        _sum: { quantity: true },
        _count: true,
      }),
    ]);
    const byId = new Map(totals.map((total) => [total.warehouseId, total]));
    return rows.map((row) => ({
      ...row,
      productCount: byId.get(row.id)?._count ?? 0,
      totalQuantity: byId.get(row.id)?._sum.quantity ?? 0,
    }));
  }

  async get(id: string, actor: AuthenticatedUser) {
    await this.access.assert(actor, id);
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
      include: {
        users: { select: { user: person } },
        registers: { select: { id: true, name: true, code: true } },
      },
    });
    if (!warehouse) throw new NotFoundException('Depo bulunamadı');
    const total = await this.prisma.inventory.aggregate({
      where: { warehouseId: id, quantity: { gt: 0 } },
      _sum: { quantity: true },
      _count: true,
    });
    return {
      ...warehouse,
      users: warehouse.users.map((row) => row.user),
      productCount: total._count,
      totalQuantity: total._sum.quantity ?? 0,
    };
  }

  /** Staff that can be assigned to a warehouse. */
  staff() {
    return this.prisma.user.findMany({
      where: { adminUser: { roles: { some: {} } } },
      ...person,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
  }

  async create(dto: CreateWarehouseDto, actor: AuthenticatedUser) {
    const warehouse = await this.unique(() =>
      this.prisma.warehouse.create({ data: this.clean(dto) }),
    );
    await this.log(actor, 'WAREHOUSE_CREATED', warehouse.id, {
      code: warehouse.code,
    });
    return warehouse;
  }

  async update(id: string, dto: UpdateWarehouseDto, actor: AuthenticatedUser) {
    const existing = await this.find(id);
    if (dto.isActive === false && existing.isActive) {
      if (existing.isDefault) {
        throw new ConflictException('Varsayılan depo pasife alınamaz');
      }
      const register = await this.prisma.posRegister.findFirst({
        where: { warehouseId: id, isActive: true },
        select: { name: true },
      });
      if (register) {
        throw new ConflictException(
          `Depo ${register.name} kasasında kullanılıyor. Önce kasanın deposunu değiştirin`,
        );
      }
    }
    const warehouse = await this.unique(() =>
      this.prisma.warehouse.update({
        where: { id },
        data: { ...this.clean(dto), isActive: dto.isActive },
      }),
    );
    await this.log(actor, 'WAREHOUSE_UPDATED', id, {
      code: warehouse.code,
      isActive: warehouse.isActive,
    });
    return warehouse;
  }

  async setDefault(id: string, actor: AuthenticatedUser) {
    const warehouse = await this.prisma.$transaction(async (tx) => {
      // All rows, so two changes at once run one after the other.
      await tx.$queryRaw`SELECT id FROM warehouses ORDER BY id FOR UPDATE`;
      const target = await tx.warehouse.findUnique({ where: { id } });
      if (!target) throw new NotFoundException('Depo bulunamadı');
      if (!target.isActive) {
        throw new ConflictException('Pasif depo varsayılan yapılamaz');
      }
      await tx.warehouse.updateMany({
        where: { isDefault: true, id: { not: id } },
        data: { isDefault: false },
      });
      return tx.warehouse.update({ where: { id }, data: { isDefault: true } });
    });
    await this.log(actor, 'WAREHOUSE_DEFAULT_CHANGED', id, {
      code: warehouse.code,
    });
    return warehouse;
  }

  async setUsers(id: string, userIds: string[], actor: AuthenticatedUser) {
    await this.find(id);
    const staff = await this.prisma.adminUser.count({
      where: { userId: { in: userIds } },
    });
    if (staff !== userIds.length) {
      throw new BadRequestException(
        'Seçilen kullanıcılardan biri çalışan değil',
      );
    }
    await this.prisma.$transaction([
      this.prisma.warehouseUser.deleteMany({ where: { warehouseId: id } }),
      this.prisma.warehouseUser.createMany({
        data: userIds.map((userId) => ({ warehouseId: id, userId })),
      }),
    ]);
    await this.log(actor, 'WAREHOUSE_USERS_CHANGED', id, { userIds });
    return this.get(id, actor);
  }

  /** Only an unused warehouse; its movements must stay readable. */
  async remove(id: string, actor: AuthenticatedUser): Promise<void> {
    const warehouse = await this.find(id);
    if (warehouse.isDefault) {
      throw new ConflictException('Varsayılan depo silinemez');
    }
    const stocked = await this.prisma.inventory.count({
      where: { warehouseId: id, quantity: { gt: 0 } },
    });
    if (stocked) {
      throw new ConflictException(
        'Depoda stok var. Önce stoğu transfer edin veya depoyu pasife alın',
      );
    }
    try {
      await this.prisma.warehouse.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'Deponun geçmiş kayıtları var, silinemez. Depoyu pasife alın',
        );
      }
      throw error;
    }
    await this.log(actor, 'WAREHOUSE_DELETED', id, { code: warehouse.code });
  }

  private clean<T extends UpdateWarehouseDto>(dto: T) {
    return {
      name: dto.name?.trim() as T['name'],
      code: dto.code?.trim().toUpperCase() as T['code'],
      description: dto.description?.trim(),
      address: dto.address?.trim(),
    };
  }

  private async find(id: string) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id } });
    if (!warehouse) throw new NotFoundException('Depo bulunamadı');
    return warehouse;
  }

  private async unique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Bu depo kodu zaten kullanılıyor');
      }
      throw error;
    }
  }

  private log(
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.log({
      adminUserId: actor.id,
      action,
      entityType: 'Warehouse',
      entityId,
      metadata,
    });
  }
}
