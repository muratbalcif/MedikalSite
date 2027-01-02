import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AccountingService } from '../src/modules/payments/accounting.service';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { FIRST_WAREHOUSE_ID } from '../src/modules/inventory/inventory.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { flushTestRedis } from './flush-redis';
import { webReady } from './web-ready';

type Body = Record<string, unknown> & { id: string };
type Sale = Body & { items: { id: string; productId: string }[] };

/** Everything that changes stock, at the same time, on a real database. */
describe('Stock under concurrency (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let low: string;
  let high: string;
  let registerId: string;
  let branch: string;
  let addressId: string;
  const main = FIRST_WAREHOUSE_ID;
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const suffix = Date.now();

  const call = (
    method: 'get' | 'post' | 'put' | 'patch',
    path: string,
    who = 'boss',
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const set = async (warehouseId: string, quantity: number) => {
    for (const productId of [low, high]) {
      await call('post', '/admin/stock/adjust')
        .send({ warehouseId, productId, quantity, description: 'test' })
        .expect(200);
    }
  };
  const stock = async (warehouseId: string) => {
    const rows = await prisma.inventory.findMany({
      where: { warehouseId, productId: { in: [low, high] } },
    });
    return [low, high].map((id) => {
      const row = rows.find((entry) => entry.productId === id);
      return [row?.quantity ?? 0, row?.reservedQuantity ?? 0];
    });
  };
  const sell = (quantity: number, customerId?: string) =>
    call('post', '/pos/sales')
      .set('Idempotency-Key', randomUUID())
      .send({
        registerId,
        customerId,
        items: [high, low].map((productId) => ({ productId, quantity })),
        payments: [{ method: 'CASH', amount: 200 * quantity }],
      });
  const order = async () => {
    for (const productId of [high, low]) {
      await call('post', '/cart/items', 'buyer')
        .send({ productId, quantity: 1 })
        .expect(201);
    }
    return (
      await call('post', '/orders', 'buyer')
        .send({ shippingAddressId: addressId, billingAddressId: addressId })
        .expect(201)
    ).body as Body;
  };
  const transfer = async (from: string, to: string, quantity: number) => {
    const { id } = (
      await call('post', '/admin/stock/transfers')
        .send({
          sourceWarehouseId: from,
          targetWarehouseId: to,
          items: [high, low].map((productId) => ({ productId, quantity })),
        })
        .expect(201)
    ).body as Body;
    await call('post', `/admin/stock/transfers/${id}/approve`).expect(200);
    return id;
  };

  /** Each movement starts where the one before ended, and the last is the stock. */
  const ledgerIsWhole = async () => {
    const rows = await prisma.inventory.findMany({
      where: { productId: { in: [low, high] } },
      include: { transactions: true },
    });
    for (const row of rows) {
      let quantity = 0;
      let reserved = 0;
      for (const move of row.transactions) {
        const change = move.newQuantity - move.previousQuantity;
        if (move.type === 'RESERVATION' || move.type === 'RELEASE') {
          reserved += change;
        } else {
          quantity += change;
          if (move.type === 'SALE' && move.referenceType === 'ORDER') {
            reserved -= move.quantity;
          }
        }
      }
      expect([row.quantity, row.reservedQuantity]).toEqual([
        quantity,
        reserved,
      ]);
      expect(row.quantity).toBeGreaterThanOrEqual(0);
    }
  };

  beforeAll(async () => {
    await flushTestRedis();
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
    await app.listen(0);
    prisma = app.get(PrismaService);
    const admin = app.get(AdminService);
    const auth = app.get(AuthService);
    await admin.ensureRbacCatalog();
    for (const who of ['boss', 'buyer']) {
      const login = {
        email: `conc.${who}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const { user } = await auth.register({
        ...login,
        firstName: who,
        lastName: 'Test',
        userType: UserType.INDIVIDUAL,
      });
      ids[who] = user.id;
      if (who === 'boss') {
        await admin.assignRoleToUser(user.id, AdminRoleCode.SUPER_ADMIN);
      }
      tokens[who] = (await auth.login(login)).accessToken;
    }
    const brand = await prisma.brand.create({
      data: { name: `C ${suffix}`, slug: `c-${suffix}` },
    });
    const category = await prisma.category.create({
      data: { name: `C ${suffix}`, slug: `c-${suffix}` },
    });
    [low, high] = [randomUUID(), randomUUID()].sort();
    for (const id of [low, high]) {
      await prisma.product.create({
        data: {
          id,
          sku: `CONC-${id}`,
          name: `Conc ${id}`,
          slug: `conc-${id}`,
          vatRate: 20,
          brandId: brand.id,
          categoryId: category.id,
          ...webReady,
          prices: { create: { type: 'RETAIL', price: '100.00', active: true } },
        },
      });
    }
    branch = (
      (
        await call('post', '/admin/warehouses')
          .send({ name: 'Conc', code: `CONC-${suffix}` })
          .expect(201)
      ).body as Body
    ).id;
    registerId = (
      await prisma.posRegister.create({
        data: { name: 'Conc', code: `CONC-${suffix}` },
      })
    ).id;
    addressId = (
      (
        await call('post', '/addresses', 'buyer')
          .send({
            title: 'Ev',
            firstName: 'A',
            lastName: 'B',
            phone: '+905551110001',
            city: 'Mersin',
            district: 'Anamur',
            addressLine: 'Test Cad. 1',
            country: 'TR',
          })
          .expect(201)
      ).body as Body
    ).id;
  }, 30_000);

  // The rows stay: this suite belongs on a throwaway database.
  afterAll(async () => {
    await prisma?.posRegister.updateMany({
      where: { id: registerId },
      data: { isActive: false },
    });
    await prisma?.product.updateMany({
      where: { id: { in: [low, high] } },
      data: { active: false, webEnabled: false, posEnabled: false },
    });
    await app?.close();
  });

  it('sales, returns, orders, transfers and a count do not block each other', async () => {
    for (let round = 0; round < 12; round++) {
      await flushTestRedis();
      await set(main, 30);
      await set(branch, 30);
      const sold: Sale[] = [];
      for (let i = 0; i < 3; i++) {
        sold.push((await sell(1).expect(201)).body as Sale);
      }
      const ordered = [await order(), await order()];
      const there = await transfer(main, branch, 2);
      const back = await transfer(branch, main, 3);
      const count = (
        await call('post', '/admin/stock/counts')
          .send({ warehouseId: main })
          .expect(201)
      ).body as Body;
      await call('put', `/admin/stock/counts/${count.id}/items`)
        .send({
          items: [high, low].map((productId) => ({
            productId,
            countedQuantity: 26, // one less than the 27 there are
          })),
        })
        .expect(200);

      const answers = await Promise.all([
        ...sold.map((sale) =>
          call('post', `/pos/sales/${sale.id}/returns`).send({
            items: [high, low].map((productId) => ({
              saleItemId: sale.items.find(
                (item) => item.productId === productId,
              )!.id,
              quantity: 1,
            })),
          }),
        ),
        ...Array.from({ length: 4 }, () => sell(1)),
        ...ordered.map((row) =>
          call('post', `/orders/${row.id}/cancel`, 'buyer'),
        ),
        call('post', '/admin/sales').send({
          items: [high, low].map((productId) => ({ productId, quantity: 1 })),
          paymentMethod: 'CASH',
        }),
        call('post', `/admin/stock/transfers/${there}/complete`),
        call('post', `/admin/stock/transfers/${back}/complete`),
        call('post', `/admin/stock/counts/${count.id}/complete`),
      ]);
      expect(
        answers
          .filter((answer) => answer.status >= 300)
          .map((answer) => [answer.status, answer.body as unknown]),
      ).toEqual([]);
      // 30 - 3 sold + 3 returned - 4 - 1 sold - 2 + 3 moved - 1 counted
      expect(await stock(main)).toEqual([
        [25, 0],
        [25, 0],
      ]);
      expect(await stock(branch)).toEqual([
        [29, 0],
        [29, 0],
      ]);
    }
    await ledgerIsWhole();
  }, 120_000);

  it('the web store and the POS cannot both take the last pieces', async () => {
    await flushTestRedis();
    await set(main, 1);
    for (const productId of [high, low]) {
      await call('post', '/cart/items', 'buyer')
        .send({ productId, quantity: 1 })
        .expect(201);
    }
    const answers = await Promise.all([
      sell(1),
      call('post', '/orders', 'buyer').send({
        shippingAddressId: addressId,
        billingAddressId: addressId,
      }),
      sell(1),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([
      201, 409, 409,
    ]);
    if (answers[1].status === 201) {
      const { id } = answers[1].body as Body;
      await call('post', `/orders/${id}/cancel`, 'buyer').expect(201);
    }
    await ledgerIsWhole();
    await request(app.getHttpServer())
      .delete('/api/v1/cart')
      .set('Authorization', `Bearer ${tokens.buyer}`);
  });

  it('undoes everything when one line or a later step fails', async () => {
    const isolated = async (
      run: () => Promise<{ status: number }>,
      status: number,
    ) => {
      const where = { productId: { in: [low, high] } };
      const before = [
        await stock(main),
        await stock(branch),
        await prisma.inventoryTransaction.count({ where }),
        await prisma.posSale.count({ where: { registerId } }),
      ];
      expect((await run()).status).toBe(status);
      expect([
        await stock(main),
        await stock(branch),
        await prisma.inventoryTransaction.count({ where }),
        await prisma.posSale.count({ where: { registerId } }),
      ]).toEqual(before);
    };
    const only = (warehouseId: string, productId: string, quantity: number) =>
      call('post', '/admin/stock/adjust')
        .send({ warehouseId, productId, quantity, description: 'test' })
        .expect(200);

    await set(main, 10);
    const open = await transfer(main, branch, 5);
    await only(main, high, 2); // the first line has enough, the second has not
    await isolated(() => sell(3), 409);
    await isolated(
      () =>
        call('post', '/admin/stock/out').send({
          requestId: randomUUID(),
          warehouseId: main,
          reason: 'Kayıp',
          items: [low, high].map((productId) => ({ productId, quantity: 3 })),
        }),
      409,
    );
    await isolated(
      () => call('post', `/admin/stock/transfers/${open}/complete`),
      409,
    );
    expect(
      await prisma.stockTransfer.findUnique({ where: { id: open } }),
    ).toMatchObject({ status: 'APPROVED', completedAt: null });
    await isolated(
      () => call('post', `/admin/stock/transfers/${open}/cancel`),
      200,
    );
    await isolated(
      () => call('post', `/admin/stock/transfers/${open}/complete`),
      409,
    );

    // The stock is already taken when the customer's account fails.
    await only(main, high, 10);
    const ledger = jest
      .spyOn(app.get(AccountingService), 'recordIfAbsent')
      .mockRejectedValueOnce(new Error('ledger down'));
    await isolated(() => sell(1, ids.buyer), 500);
    ledger.mockRestore();
    await sell(1, ids.buyer).expect(201);
  });

  it('the same entry sent twice at once is recorded once', async () => {
    await set(main, 10);
    const body = {
      requestId: randomUUID(),
      warehouseId: main,
      items: [high, low].map((productId) => ({ productId, quantity: 5 })),
    };
    const answers = await Promise.all(
      Array.from({ length: 4 }, () =>
        call('post', '/admin/stock/in').send(body),
      ),
    );
    expect(answers.map((answer) => answer.status)).toEqual([
      200, 200, 200, 200,
    ]);
    expect(await stock(main)).toEqual([
      [15, 0],
      [15, 0],
    ]);
  });

  it('an order keeps its warehouse when the default changes', async () => {
    await flushTestRedis();
    await set(main, 10);
    await set(branch, 10);
    const row = await order();
    try {
      await call('post', `/admin/warehouses/${branch}/default`).expect(200);
      await call('post', `/orders/${row.id}/cancel`, 'buyer').expect(201);
      expect([await stock(main), await stock(branch)]).toEqual([
        [
          [10, 0],
          [10, 0],
        ],
        [
          [10, 0],
          [10, 0],
        ],
      ]);
    } finally {
      await call('post', `/admin/warehouses/${main}/default`).expect(200);
    }
    await ledgerIsWhole();
  });
});
