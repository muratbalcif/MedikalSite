import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { AdminRoleCode, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { defaultWarehouseId } from './inventory.service';

/**
 * Which warehouses a user may work in. SUPER_ADMIN and `warehouse.manage`
 * reach all. Others reach the warehouses they are assigned to, or only the
 * default one without an assignment.
 */
@Injectable()
export class StockAccessService {
  constructor(private readonly prisma: PrismaService) {}

  private seesAll(user: AuthenticatedUser): boolean {
    return (
      user.roles.includes(AdminRoleCode.SUPER_ADMIN) ||
      user.permissions.includes('warehouse.manage')
    );
  }

  private async assigned(userId: string): Promise<string[]> {
    const rows = await this.prisma.warehouseUser.findMany({
      where: { userId },
      select: { warehouseId: true },
    });
    return rows.map((row) => row.warehouseId);
  }

  /** Ids for the stock screens; null means every warehouse. */
  async scope(user: AuthenticatedUser): Promise<string[] | null> {
    if (this.seesAll(user)) return null;
    // The cashier role has stock.read for the sale screen only.
    if (user.roles.every((role) => role === AdminRoleCode.POS_CASHIER)) {
      throw new ForbiddenException('Kasiyer stok yönetimine erişemez');
    }
    const ids = await this.assigned(user.id);
    return ids.length ? ids : [await defaultWarehouseId(this.prisma)];
  }

  async assert(
    user: AuthenticatedUser,
    ...warehouseIds: string[]
  ): Promise<void> {
    const scope = await this.scope(user);
    if (scope && warehouseIds.some((id) => !scope.includes(id))) {
      throw new ForbiddenException('Bu depo için yetkiniz yok');
    }
  }

  /** The older inventory endpoints work on the default warehouse. */
  async assertDefault(user: AuthenticatedUser): Promise<void> {
    await this.assert(user, await defaultWarehouseId(this.prisma));
  }

  /** The warehouses to read: the asked one, or all the user may see. */
  async readScope(
    user: AuthenticatedUser,
    warehouseId?: string,
  ): Promise<string[] | null> {
    if (!warehouseId) return this.scope(user);
    await this.assert(user, warehouseId);
    return [warehouseId];
  }

  /** Warehouses a cashier may sell from; the register's own comes first. */
  async posWarehouses(
    user: AuthenticatedUser,
    register: { warehouseId: string | null },
  ): Promise<{ id: string; name: string }[]> {
    const own = register.warehouseId ?? (await defaultWarehouseId(this.prisma));
    let where: Prisma.WarehouseWhereInput = {};
    if (!this.seesAll(user)) {
      const ids = await this.assigned(user.id);
      where = { id: { in: ids.length ? ids : [own] } };
    }
    const rows = await this.prisma.warehouse.findMany({
      where: { ...where, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    return rows.sort((a, b) => Number(b.id === own) - Number(a.id === own));
  }

  /** Stock shown on the sale screen, which may be for any active register. */
  async assertPosRead(
    user: AuthenticatedUser,
    warehouseId?: string,
  ): Promise<void> {
    if (!warehouseId || this.seesAll(user)) return;
    const ids = await this.assigned(user.id);
    const allowed = ids.length
      ? ids.includes(warehouseId)
      : warehouseId === (await defaultWarehouseId(this.prisma)) ||
        (await this.prisma.posRegister.count({
          where: { warehouseId, isActive: true },
        })) > 0;
    if (!allowed) throw new ForbiddenException('Bu depo için yetkiniz yok');
  }

  /** The warehouse a POS sale takes its stock from. */
  async posWarehouse(
    user: AuthenticatedUser,
    register: { warehouseId: string | null },
    wanted?: string,
  ): Promise<string> {
    const allowed = await this.posWarehouses(user, register);
    const id =
      wanted ?? register.warehouseId ?? (await defaultWarehouseId(this.prisma));
    if (allowed.some((warehouse) => warehouse.id === id)) return id;
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id },
      select: { isActive: true },
    });
    if (warehouse && !warehouse.isActive) {
      throw new BadRequestException('Depo pasif, satış yapılamaz');
    }
    throw new ForbiddenException('Bu depodan satış yetkiniz yok');
  }
}
