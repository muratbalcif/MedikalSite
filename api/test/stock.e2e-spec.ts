import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

type Body = Record<string, unknown> & { id: string };

/** Two own warehouses, so the default one and its stock are not touched. */
describe('Warehouses and stock (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let productId: string;
  let registerId: string;
  let a: string;
  let b: string;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const suffix = Date.now();

  const call = (
    method: 'get' | 'post' | 'put' | 'delete' | 'patch',
    path: string,
    who = 'boss',
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const stockIn = (warehouseId: string, quantity: number, who = 'boss') =>
    call('post', '/admin/stock/in', who).send({
      requestId: randomUUID(),
      warehouseId,
      items: [{ productId, quantity, unitCost: 10 }],
    });
  const stock = async (warehouseId: string) =>
    (
      await prisma.inventory.findUnique({
        where: { productId_warehouseId: { productId, warehouseId } },
      })
    )?.quantity ?? 0;
  const set = (warehouseId: string, quantity: number) =>
    call('post', '/admin/stock/adjust')
      .send({ warehouseId, productId, quantity, description: 'test' })
      .expect(200);
  const sell = (quantity: number, key: string) =>
    call('post', '/pos/sales', 'cashier')
      .set('Idempotency-Key', key)
      .send({
        registerId,
        items: [{ productId, quantity }],
        payments: [{ method: 'CASH', amount: 100 * quantity }],
      });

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
      ['boss', AdminRoleCode.SUPER_ADMIN],
      ['keeper', AdminRoleCode.STOCK_MANAGER],
      ['cashier', AdminRoleCode.POS_CASHIER],
    ] as const) {
      const login = {
        email: `stock.${who}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const { user } = await auth.register({
        ...login,
        firstName: who,
        lastName: 'Test',
        userType: UserType.INDIVIDUAL,
      });
      ids[who] = user.id;
      await admin.assignRoleToUser(user.id, role);
      tokens[who] = (await auth.login(login)).accessToken;
    }
    const product = await prisma.product.create({
      data: {
        sku: `STOCK-${suffix}`,
        name: `Stock Product ${suffix}`,
        slug: `stock-product-${suffix}`,
        vatRate: 20,
        brand: { create: { name: `S ${suffix}`, slug: `s-${suffix}` } },
        category: { create: { name: `S ${suffix}`, slug: `s-${suffix}` } },
        prices: { create: { type: 'RETAIL', price: '100.00', active: true } },
      },
    });
    productId = product.id;
    const warehouse = async (code: string) =>
      (
        (
          await call('post', '/admin/warehouses')
            .send({ name: code, code: `${code}-${suffix}` })
            .expect(201)
        ).body as Body
      ).id;
    a = await warehouse('A');
    b = await warehouse('B');
    registerId = (
      await prisma.posRegister.create({
        data: { name: 'Stock', code: `ST-${suffix}`, warehouseId: a },
      })
    ).id;
  });

  afterAll(async () => {
    if (prisma && registerId) {
      const sale = { registerId };
      await prisma.posReturn.deleteMany({ where: { sale } });
      await prisma.posSale.deleteMany({ where: sale });
      await prisma.posRegister.delete({ where: { id: registerId } });
      await prisma.stockTransfer.deleteMany({
        where: { sourceWarehouseId: { in: [a, b] } },
      });
      await prisma.stockCount.deleteMany({
        where: { warehouseId: { in: [a, b] } },
      });
      await prisma.inventoryTransaction.deleteMany({ where: { productId } });
      await prisma.inventory.deleteMany({ where: { productId } });
      await prisma.warehouse.deleteMany({ where: { id: { in: [a, b] } } });
      await prisma.product.delete({ where: { id: productId } });
      await prisma.brand.deleteMany({ where: { slug: `s-${suffix}` } });
      await prisma.category.deleteMany({ where: { slug: `s-${suffix}` } });
    }
    await app?.close();
  });

  it('records entries once and never goes below zero', async () => {
    const entry = {
      requestId: randomUUID(),
      warehouseId: a,
      type: 'PURCHASE_IN',
      documentNumber: 'F-1',
      items: [{ productId, quantity: 10, unitCost: 12.5 }],
    };
    await call('post', '/admin/stock/in').send(entry).expect(200);
    await call('post', '/admin/stock/in').send(entry).expect(200);
    expect(await stock(a)).toBe(10);

    const out = (quantity: number) =>
      call('post', '/admin/stock/out').send({
        requestId: randomUUID(),
        warehouseId: a,
        reason: 'Kayıp',
        items: [{ productId, quantity }],
      });
    await out(11).expect(409);
    const answers = await Promise.all(Array.from({ length: 5 }, () => out(3)));
    expect(answers.filter((r) => r.status === 200)).toHaveLength(3);
    expect(await stock(a)).toBe(1);

    await expect(
      prisma.inventory.updateMany({
        where: { productId, warehouseId: a },
        data: { quantity: -1 },
      }),
    ).rejects.toThrow();
  });

  it('completes a transfer once, even when asked in parallel', async () => {
    await set(a, 10);
    await set(b, 0);
    const transfer = (
      await call('post', '/admin/stock/transfers')
        .send({
          sourceWarehouseId: a,
          targetWarehouseId: b,
          items: [{ productId, quantity: 4 }],
        })
        .expect(201)
    ).body as Body;
    const path = `/admin/stock/transfers/${transfer.id}`;
    await call('post', `${path}/complete`).expect(409);
    expect(await stock(a)).toBe(10);
    await call('post', `${path}/approve`).expect(200);
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => call('post', `${path}/complete`)),
    );
    expect(answers.filter((r) => r.status === 200)).toHaveLength(1);
    expect([await stock(a), await stock(b)]).toEqual([6, 4]);
    await call('post', `${path}/cancel`).expect(409);
    await call('patch', path).send({ description: 'x' }).expect(409);
  });

  it('a POS sale and its return use the warehouse of the register', async () => {
    await set(a, 5);
    await set(b, 5);
    const sale = (await sell(2, `w-${suffix}`).expect(201)).body as Body & {
      items: { id: string }[];
    };
    await sell(2, `w-${suffix}`).expect(201);
    expect([await stock(a), await stock(b)]).toEqual([3, 5]);
    await sell(4, `w2-${suffix}`).expect(409);
    await call('post', '/pos/sales', 'cashier')
      .send({
        registerId,
        warehouseId: b,
        items: [{ productId, quantity: 1 }],
        payments: [{ method: 'CASH', amount: 100 }],
      })
      .expect(403);
    expect(await stock(b)).toBe(5);

    // The register moves; the goods still go back to where they came from.
    await prisma.posRegister.update({
      where: { id: registerId },
      data: { warehouseId: b },
    });
    const giveBack = (restock: boolean) =>
      call('post', `/pos/sales/${sale.id}/returns`, 'cashier')
        .send({
          items: [{ saleItemId: sale.items[0].id, quantity: 1, restock }],
        })
        .expect(201);
    await giveBack(true);
    expect([await stock(a), await stock(b)]).toEqual([4, 5]);
    await giveBack(false); // damaged
    expect(await stock(a)).toBe(4);
    await prisma.posRegister.update({
      where: { id: registerId },
      data: { warehouseId: a },
    });
  });

  it('parallel sales cannot sell the last piece twice', async () => {
    await set(a, 3);
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) => sell(1, `last-${i}-${suffix}`)),
    );
    expect(answers.filter((r) => r.status === 201)).toHaveLength(3);
    expect(await stock(a)).toBe(0);
  });

  it('applies count differences to the current stock, once', async () => {
    await set(a, 10);
    const count = (
      await call('post', '/admin/stock/counts')
        .send({ warehouseId: a })
        .expect(201)
    ).body as Body;
    await call('post', '/admin/stock/counts')
      .send({ warehouseId: a })
      .expect(409);
    const path = `/admin/stock/counts/${count.id}`;
    await call('put', `${path}/items`)
      .send({ items: [{ productId, countedQuantity: 8 }] })
      .expect(200);
    await sell(3, `count-${suffix}`).expect(201);
    const answers = await Promise.all([
      call('post', `${path}/complete`),
      call('post', `${path}/complete`),
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stock(a)).toBe(5);
    await call('put', `${path}/items`)
      .send({ items: [{ productId, countedQuantity: 1 }] })
      .expect(409);
  });

  it('warns once when a product reaches its minimum', async () => {
    await set(a, 10);
    await call('patch', `/admin/stock/${productId}/limits`)
      .send({ warehouseId: a, minimumQuantity: 5 })
      .expect(200);
    await set(a, 5);
    await set(a, 10);
    await set(a, 4);
    expect(
      await prisma.notificationOutbox.count({
        where: {
          type: 'STOCK_CRITICAL',
          aggregateId: productId,
          eventKey: { contains: ids.boss },
        },
      }),
    ).toBe(1);
    const list = await call('get', `/admin/stock/critical?warehouseId=${a}`);
    expect(list.body).toMatchObject({
      items: [{ productId, availableQuantity: 4, minimumQuantity: 5 }],
    });
  });

  it('answers the overview, movement and value reports', async () => {
    for (const path of [
      '/admin/stock/overview',
      `/admin/stock/overview?warehouseId=${a}`,
      '/admin/stock?q=STOCK&state=out',
      '/admin/stock?state=below',
      `/admin/stock/products?warehouseId=${a}&q=STOCK-${suffix}`,
      `/admin/stock/${productId}`,
      '/admin/stock/movements?from=2027-01-01&to=2027-12-31&q=stock',
      '/admin/stock/reports/value',
      '/admin/stock/reports/movements?from=2027-01-01',
      `/admin/warehouses/${a}`,
      '/admin/warehouses/staff',
    ]) {
      const answer = await call('get', path);
      expect([path, answer.status]).toEqual([path, 200]);
    }
  });

  it('keeps users to their warehouses and cashiers out', async () => {
    for (const path of [
      '/admin/stock',
      '/admin/stock/overview',
      '/admin/warehouses',
      '/admin/inventory',
      `/admin/inventory/${productId}`,
    ]) {
      await call('get', path, 'cashier').expect(403);
    }
    await stockIn(a, 1, 'cashier').expect(403);
    await call('post', '/admin/warehouses', 'keeper')
      .send({ name: 'x', code: 'x' })
      .expect(403);

    await stockIn(a, 1, 'keeper').expect(403);
    await call('put', `/admin/warehouses/${a}/users`)
      .send({ userIds: [ids.keeper] })
      .expect(200);
    await stockIn(a, 1, 'keeper').expect(200);
    await stockIn(b, 1, 'keeper').expect(403);
    await call('get', `/admin/warehouses/${b}`, 'keeper').expect(403);
  });

  it('refuses to delete a stocked or default warehouse', async () => {
    await set(b, 1);
    await call('delete', `/admin/warehouses/${b}`).expect(409);
    const main = await prisma.warehouse.findFirstOrThrow({
      where: { isDefault: true },
    });
    await call('delete', `/admin/warehouses/${main.id}`).expect(409);
    await call('patch', `/admin/warehouses/${main.id}`)
      .send({ isActive: false })
      .expect(409);
  });
});
