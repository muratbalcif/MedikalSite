import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { FIRST_WAREHOUSE_ID } from '../src/modules/inventory/inventory.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

type Sale = {
  id: string;
  saleNumber: string;
  grandTotal: string;
  items: { id: string }[];
};

describe('POS sale (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let productId: string;
  let registerId: string;
  const tokens: Record<string, string> = {};
  const userIds: string[] = [];
  const suffix = Date.now();

  const call = (method: 'get' | 'post', path: string, who: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const sell = (who: string, key: string, quantity = 1, methods = ['CASH']) =>
    call('post', '/pos/sales', who)
      .set('Idempotency-Key', key)
      .send({
        registerId,
        items: [{ productId, quantity }],
        payments: methods.map((method) => ({
          method,
          amount: (100 * quantity) / methods.length,
        })),
      });
  const stock = async () =>
    (
      await prisma.inventory.findUniqueOrThrow({
        where: {
          productId_warehouseId: { productId, warehouseId: FIRST_WAREHOUSE_ID },
        },
      })
    ).quantity;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const admin = app.get(AdminService);
    const auth = app.get(AuthService);
    await admin.ensureRbacCatalog();

    for (const [who, role] of [
      ['manager', AdminRoleCode.SUPER_ADMIN],
      ['ali', AdminRoleCode.POS_CASHIER],
      ['veli', AdminRoleCode.POS_CASHIER],
    ] as const) {
      const login = {
        email: `pos.${who}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const { user } = await auth.register({
        ...login,
        firstName: who,
        lastName: 'Test',
        userType: UserType.INDIVIDUAL,
      });
      userIds.push(user.id);
      await admin.assignRoleToUser(user.id, role);
      tokens[who] = (await auth.login(login)).accessToken;
    }

    const product = await prisma.product.create({
      data: {
        sku: `POS-E2E-${suffix}`,
        name: `POS Product ${suffix}`,
        slug: `pos-product-${suffix}`,
        vatRate: 20,
        brand: {
          create: { name: `Brand POS ${suffix}`, slug: `brand-pos-${suffix}` },
        },
        category: {
          create: { name: `Cat POS ${suffix}`, slug: `cat-pos-${suffix}` },
        },
        inventories: { create: { quantity: 50, reservedQuantity: 0 } },
        prices: { create: { type: 'RETAIL', price: '100.00', active: true } },
      },
    });
    productId = product.id;
    registerId = (
      await prisma.posRegister.create({
        data: { name: 'E2E', code: `E2E-${suffix}` },
      })
    ).id;
  });

  afterAll(async () => {
    if (prisma && registerId) {
      const sale = { registerId };
      await prisma.posReturn.deleteMany({ where: { sale } });
      await prisma.posSale.deleteMany({ where: sale });
      await prisma.posRegister.delete({ where: { id: registerId } });
      await prisma.inventoryTransaction.deleteMany({ where: { productId } });
      await prisma.inventory.deleteMany({ where: { productId } });
      await prisma.product.delete({ where: { id: productId } });
      await prisma.brand.deleteMany({ where: { slug: `brand-pos-${suffix}` } });
      await prisma.category.deleteMany({
        where: { slug: `cat-pos-${suffix}` },
      });
    }
    await app?.close();
  });

  it('records one sale for parallel requests with the same key', async () => {
    const before = await stock();
    const key = `parallel-${suffix}`;
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => sell('ali', key, 2)),
    );
    expect(answers.map((a) => a.status)).toEqual(Array(6).fill(201));
    expect(new Set(answers.map((a) => (a.body as Sale).id)).size).toBe(1);
    expect(await prisma.posSale.count({ where: { registerId } })).toBe(1);
    expect(await stock()).toBe(before - 2);

    await sell('ali', key, 3).expect(409);
    await sell('veli', key, 2).expect(409);
    await call('get', `/pos/sales/by-key/${key}`, 'ali').expect(200);
    await call('get', `/pos/sales/by-key/${key}`, 'veli').expect(404);
    expect(await stock()).toBe(before - 2);
  });

  it('takes back two card payments in two steps', async () => {
    const before = await stock();
    const sale = (
      await sell('ali', `cards-${suffix}`, 2, ['CARD', 'CARD']).expect(201)
    ).body as Sale;
    const giveBack = (who: string) =>
      call('post', `/pos/sales/${sale.id}/returns`, who).send({
        items: [{ saleItemId: sale.items[0].id, quantity: 1 }],
      });
    const refunded = () =>
      prisma.posPayment.count({
        where: { saleId: sale.id, status: 'REFUNDED' },
      });
    await giveBack('veli').expect(404);
    await giveBack('ali').expect(201);
    expect(await refunded()).toBe(1);
    await giveBack('ali').expect(201);
    expect(await refunded()).toBe(2);
    await giveBack('ali').expect(400);
    expect(await stock()).toBe(before);
  });

  it('shows cashiers their own sales only and keeps reports for managers', async () => {
    const sale = (await sell('ali', `own-${suffix}`).expect(201)).body as Sale;
    const number = `/pos/sales/by-number/${sale.saleNumber}`;
    await call('get', number, 'ali').expect(200);
    await call('get', number, 'veli').expect(404);
    await call('get', number, 'manager').expect(200);
    await call('get', `/pos/sales/${sale.id}`, 'veli').expect(404);
    const list = await call('get', '/admin/pos/sales', 'veli').expect(200);
    expect((list.body as { items: unknown[] }).items).toEqual([]);

    await call('get', '/admin/pos/reports/x', 'ali').expect(403);
    await call('get', '/admin/pos/reports/x', 'manager').expect(200);
  });

  it('reads cart products and recently sold products', async () => {
    const byId = await call('get', `/pos/products?ids=${productId}`, 'ali');
    expect(byId.body).toMatchObject([{ id: productId, unitPrice: '100.00' }]);
    const recent = await call(
      'get',
      `/pos/products/recent?registerId=${registerId}`,
      'ali',
    );
    expect(recent.body).toMatchObject([{ id: productId }]);
  });
});
