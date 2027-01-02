import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import * as XLSX from 'xlsx';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { FIRST_WAREHOUSE_ID } from '../src/modules/inventory/inventory.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { flushTestRedis } from './flush-redis';
import { webReady } from './web-ready';

type Body = Record<string, unknown> & { id: string; message: string };
type Invoice = Body & {
  status: string;
  grandTotal: string;
  remaining: string;
  items: { id: string; returnedQuantity: number }[];
};
type Statement = {
  opening: string;
  closing: string;
  rows: {
    id: string;
    type: string;
    debit: string;
    credit: string;
    balance: string;
  }[];
};
type Report = { rows: string[][] };

/** Suppliers, purchases, costs, debts and returns on a real database. */
describe('Purchasing (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let branch: string;
  let registerId: string;
  let brandId: string;
  let categoryId: string;
  const main = FIRST_WAREHOUSE_ID;
  const tokens: Record<string, string> = {};
  const suffix = Date.now();
  let counter = 0;

  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    who = 'boss',
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const product = async () => {
    const id = randomUUID();
    await prisma.product.create({
      data: {
        id,
        sku: `PUR-${id}`,
        name: `Pur ${id}`,
        slug: `pur-${id}`,
        barcode: `B${id}`,
        vatRate: 20,
        brandId,
        categoryId,
        ...webReady,
        prices: { create: { type: 'RETAIL', price: '100.00', active: true } },
      },
    });
    return id;
  };
  const supplier = async () =>
    (
      (
        await call('post', '/admin/suppliers')
          .send({ name: `Tedarikçi ${suffix} ${++counter}` })
          .expect(201)
      ).body as Body
    ).id;
  const line = (productId: string, quantity: number, unitPrice: string) => ({
    productId,
    quantity,
    unitPrice,
    discountRate: '0',
    taxRate: '20',
  });
  const form = (
    supplierId: string,
    items: ReturnType<typeof line>[],
    warehouseId = main,
  ) => ({
    supplierId,
    warehouseId,
    invoiceNumber: `F-${suffix}-${++counter}`,
    invoiceDate: '2027-01-02',
    dueDate: '2027-01-20',
    items,
  });
  const draft = async (...args: Parameters<typeof form>) =>
    (
      await call('post', '/admin/purchasing/invoices')
        .send({ requestId: randomUUID(), ...form(...args) })
        .expect(201)
    ).body as Invoice;
  const act = (id: string, action: string, body: object = {}, who = 'boss') =>
    call('post', `/admin/purchasing/invoices/${id}/${action}`, who).send(body);
  const approved = async (...args: Parameters<typeof form>) => {
    const { id } = await draft(...args);
    return (await act(id, 'approve').expect(200)).body as Invoice;
  };
  const invoice = async (id: string) =>
    (await call('get', `/admin/purchasing/invoices/${id}`).expect(200))
      .body as Invoice;
  const giveBack = (
    row: Invoice,
    quantity: number,
    requestId: string = randomUUID(),
  ) =>
    act(row.id, 'returns', {
      requestId,
      reason: 'Hasarlı geldi',
      invoiceDate: '2027-01-02',
      items: [{ itemId: row.items[0].id, quantity }],
    });
  const pay = (body: object, who = 'boss') =>
    call('post', '/admin/suppliers/payments', who).send({
      requestId: randomUUID(),
      paymentDate: '2027-01-02',
      method: 'EFT',
      ...body,
    });
  const stock = async (productId: string, warehouseId = main) =>
    (
      await prisma.inventory.findUnique({
        where: { productId_warehouseId: { productId, warehouseId } },
      })
    )?.quantity ?? 0;
  const cost = async (productId: string) => {
    const row = await prisma.productCost.findUnique({ where: { productId } });
    return row && [row.averageCost.toString(), row.lastCost.toString()];
  };
  const balance = async (supplierId: string) =>
    (
      (await call('get', `/admin/suppliers/${supplierId}`).expect(200))
        .body as Body & { balance: string }
    ).balance;
  const moves = (productId: string) =>
    prisma.inventoryTransaction.findMany({
      where: { productId },
      orderBy: { createdAt: 'asc' },
    });
  const sell = (productId: string, quantity: number) =>
    call('post', '/pos/sales')
      .set('Idempotency-Key', randomUUID())
      .send({
        registerId,
        items: [{ productId, quantity }],
        payments: [{ method: 'CASH', amount: 100 * quantity }],
      });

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
    const roles: Record<string, AdminRoleCode | null> = {
      boss: AdminRoleCode.SUPER_ADMIN,
      cashier: AdminRoleCode.POS_CASHIER,
      keeper: AdminRoleCode.STOCK_MANAGER,
      accountant: AdminRoleCode.ACCOUNTING,
      buyer: null,
    };
    for (const [who, role] of Object.entries(roles)) {
      const login = {
        email: `pur.${who}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const { user } = await auth.register({
        ...login,
        firstName: who,
        lastName: 'Test',
        userType: UserType.INDIVIDUAL,
      });
      if (role) await admin.assignRoleToUser(user.id, role);
      tokens[who] = (await auth.login(login)).accessToken;
    }
    const named = { name: `P ${suffix}`, slug: `p-${suffix}` };
    brandId = (await prisma.brand.create({ data: named })).id;
    categoryId = (await prisma.category.create({ data: named })).id;
    branch = (
      (
        await call('post', '/admin/warehouses')
          .send({ name: 'Pur', code: `PUR-${suffix}` })
          .expect(201)
      ).body as Body
    ).id;
    registerId = (
      await prisma.posRegister.create({
        data: { name: 'Pur', code: `PUR-${suffix}` },
      })
    ).id;
  }, 30_000);

  // The rows stay: this suite belongs on a throwaway database.
  afterAll(async () => {
    await prisma?.posRegister.updateMany({
      where: { id: registerId },
      data: { isActive: false },
    });
    await prisma?.product.updateMany({
      where: { brandId },
      data: { active: false, webEnabled: false, posEnabled: false },
    });
    await app?.close();
  });

  it('creates, edits and deactivates suppliers with automatic codes', async () => {
    const taxNumber = String(suffix).slice(-10);
    const body = { name: `Firma ${suffix}`, taxNumber, email: '' };
    const made = (await call('post', '/admin/suppliers').send(body).expect(201))
      .body as Body & { code: string; number: number };
    expect(made).toMatchObject({ balance: '0.00', isActive: true });
    expect(made.code).toBe(`TED-${String(made.number).padStart(5, '0')}`);
    await call('post', '/admin/suppliers').send(body).expect(409);
    for (const bad of [{ name: ' ' }, { name: 'A', taxNumber: '12' }]) {
      await call('post', '/admin/suppliers').send(bad).expect(400);
    }
    const edited = await call('patch', `/admin/suppliers/${made.id}`)
      .send({ phone: '0324', taxNumber: '', isActive: false })
      .expect(200);
    expect(edited.body).toMatchObject({
      name: body.name,
      phone: '0324',
      taxNumber: null,
      isActive: false,
    });
    const found = await call(
      'get',
      `/admin/suppliers?q=${made.code}&state=passive`,
    ).expect(200);
    expect((found.body as { items: Body[] }).items[0].id).toBe(made.id);
    const refused = await call('post', '/admin/purchasing/invoices')
      .send({
        requestId: randomUUID(),
        ...form(made.id, [line(await product(), 1, '1')]),
      })
      .expect(409);
    expect((refused.body as Body).message).toContain('pasif');
    await call('delete', `/admin/suppliers/${made.id}`).expect(404);
  });

  it('keeps a draft free of effects, and books everything on approval', async () => {
    const [who, a, b] = [await supplier(), await product(), await product()];
    const body = { requestId: randomUUID(), ...form(who, [line(a, 2, '5')]) };
    const send = () => call('post', '/admin/purchasing/invoices').send(body);
    const [first, second] = await Promise.all([send(), send()]);
    expect([first.status, second.status]).toEqual([201, 201]);
    const { id } = first.body as Body;
    expect((second.body as Body).id).toBe(id);
    await call('post', '/admin/purchasing/invoices')
      .send({
        ...body,
        requestId: randomUUID(),
        invoiceNumber: body.invoiceNumber.toLowerCase(),
      })
      .expect(409);

    const changed = {
      ...form(
        who,
        [
          { ...line(a, 10, '12.50'), discountRate: '10' },
          { ...line(b, 3, '7.3333'), taxRate: '10' },
        ],
        branch,
      ),
      invoiceNumber: body.invoiceNumber,
    };
    const edited = await call('put', `/admin/purchasing/invoices/${id}`)
      .send(changed)
      .expect(200);
    // 125 - 12.50 + 22.50 and 22 + 2.20
    expect(edited.body).toMatchObject({
      status: 'DRAFT',
      subtotal: '147.00',
      discountTotal: '12.50',
      taxTotal: '24.70',
      grandTotal: '159.20',
      remaining: '0.00',
    });
    expect([await stock(a, branch), await balance(who)]).toEqual([0, '0.00']);

    const done = await act(id, 'approve').expect(200);
    expect(done.body).toMatchObject({
      status: 'APPROVED',
      remaining: '159.20',
      approvedBy: 'boss Test',
    });
    expect([await stock(a, branch), await stock(b, branch)]).toEqual([10, 3]);
    expect(await stock(a)).toBe(0);
    expect(await cost(a)).toEqual(['11.25', '11.25']);
    expect(await balance(who)).toBe('159.20');
    const [move] = await moves(a);
    expect(move).toMatchObject({
      type: 'PURCHASE_IN',
      referenceType: 'PURCHASE_ITEM',
      referenceId: (done.body as Invoice).items[0].id,
      documentNumber: body.invoiceNumber,
      previousQuantity: 0,
      newQuantity: 10,
    });
    expect(String(move.unitCost)).toBe('11.25');
    await act(id, 'approve').expect(409);
    await call('put', `/admin/purchasing/invoices/${id}`)
      .send(changed)
      .expect(409);
  });

  it('approves once when many people approve at the same time', async () => {
    const [who, item] = [await supplier(), await product()];
    const { id } = await draft(who, [line(item, 4, '10')]);
    const answers = await Promise.all(
      Array.from({ length: 8 }, () => act(id, 'approve')),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([
      200,
      ...Array<number>(7).fill(409),
    ]);
    expect([await stock(item), await balance(who)]).toEqual([4, '48.00']);
    expect(await moves(item)).toHaveLength(1);
  });

  it('approves invoices that share products while the till sells them', async () => {
    const [who, a, b] = [await supplier(), await product(), await product()];
    await approved(who, [line(a, 50, '10'), line(b, 50, '10')]);
    const drafts: Invoice[] = [];
    for (let i = 0; i < 6; i++) {
      const items = [line(a, 5, '10'), line(b, 5, '10')];
      drafts.push(await draft(who, i % 2 ? items : items.reverse()));
    }
    const answers = await Promise.all([
      ...drafts.map(({ id }) => act(id, 'approve')),
      ...[a, b, a, b, a, b].map((id) => sell(id, 2)),
    ]);
    expect(
      answers
        .filter((answer) => answer.status >= 300)
        .map((a) => a.body as Body),
    ).toEqual([]);
    expect([await stock(a), await stock(b)]).toEqual([74, 74]);
    expect(await cost(a)).toEqual(['10', '10']);
    // 100 pieces + 6 x 10 pieces, 12 TL each
    expect(await balance(who)).toBe('1920.00');
  });

  it('averages the cost and leaves the cost of past sales alone', async () => {
    const [who, item] = [await supplier(), await product()];
    await approved(who, [line(item, 10, '10')]);
    await sell(item, 2).expect(201);
    // (8 x 10 + 8 x 20) / 16, over both warehouses
    await approved(who, [line(item, 8, '20')], branch);
    expect(await cost(item)).toEqual(['15', '20']);
    await sell(item, 1).expect(201);
    const sales = (await moves(item)).filter((move) => move.type === 'SALE');
    expect(sales.map((move) => String(move.unitCost))).toEqual(['10', '15']);
    const search = await call(
      'get',
      `/admin/purchasing/products?q=B${item}`,
    ).expect(200);
    expect(search.body).toEqual([
      expect.objectContaining({ id: item, lastCost: '20', vatRate: '20' }),
    ]);
  });

  it('takes partial and full payments once, never more than is open', async () => {
    const [who, item] = [await supplier(), await product()];
    const { id } = await approved(who, [line(item, 10, '10')]); // 120.00
    const part = {
      requestId: randomUUID(),
      supplierId: who,
      invoiceId: id,
      amount: '50.00',
    };
    const twice = await Promise.all([pay(part), pay(part)]);
    expect(twice.map((answer) => answer.status)).toEqual([201, 201]);
    expect((twice[0].body as Body).id).toBe((twice[1].body as Body).id);
    await pay({ ...part, amount: '51.00' }).expect(409);
    expect((await invoice(id)).remaining).toBe('70.00');
    const over = await pay({
      supplierId: who,
      invoiceId: id,
      amount: '70.01',
    }).expect(409);
    expect((over.body as Body).message).toContain('70.00');
    // Two full payments at once: one of them is too much.
    const full = { supplierId: who, invoiceId: id, amount: '70' };
    const race = await Promise.all([pay(full), pay(full)]);
    expect(race.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect((await invoice(id)).remaining).toBe('0.00');
    expect(await balance(who)).toBe('0.00');
    for (const amount of ['0', '-5', '1.234', '1e3', 5]) {
      await pay({ supplierId: who, amount }).expect(400);
    }
    await pay({ ...full, supplierId: await supplier() }).expect(404);

    const paid = race.find((answer) => answer.status === 201)!.body as Body;
    const undo = () =>
      call('post', `/admin/suppliers/payments/${paid.id}/reverse`).send({
        reason: 'Yanlış tutar',
      });
    const undone = await Promise.all([undo(), undo()]);
    expect(undone.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect((await invoice(id)).remaining).toBe('70.00');
    expect(await balance(who)).toBe('70.00');
  });

  it('returns goods once, and never more than bought or in stock', async () => {
    const [who, item] = [await supplier(), await product()];
    const row = await approved(who, [line(item, 10, '10')]);
    const requestId = randomUUID();
    const twice = await Promise.all([
      giveBack(row, 4, requestId),
      giveBack(row, 4, requestId),
    ]);
    expect(twice.map((answer) => answer.status)).toEqual([201, 201]);
    expect((twice[0].body as Body).id).toBe((twice[1].body as Body).id);
    expect([await stock(item), await balance(who)]).toEqual([6, '72.00']);
    const after = await invoice(row.id);
    expect(after.remaining).toBe('72.00');
    expect(after.items[0].returnedQuantity).toBe(4);
    await giveBack(row, 7).expect(409);

    await sell(item, 5).expect(201);
    const short = await giveBack(row, 2).expect(409);
    expect((short.body as Body).message).toContain('Yetersiz stok');
    expect([await stock(item), await balance(who)]).toEqual([1, '72.00']);

    // The purchase cannot go while its return stands; the return can.
    const reason = { reason: 'Yanlış kayıt' };
    await act(row.id, 'cancel', reason).expect(409);
    await act((twice[0].body as Body).id, 'cancel', reason).expect(200);
    expect([await stock(item), await balance(who)]).toEqual([5, '120.00']);
    // Five pieces were sold, so the purchase cannot be taken back any more.
    await act(row.id, 'cancel', reason).expect(409);
    expect((await invoice(row.id)).status).toBe('APPROVED');
  });

  it('cancels an approved purchase with opposite records', async () => {
    const [who, item] = [await supplier(), await product()];
    await approved(who, [line(item, 10, '10')]);
    const body = form(who, [line(item, 10, '30')]);
    const made = await call('post', '/admin/purchasing/invoices')
      .send({ requestId: randomUUID(), ...body })
      .expect(201);
    const { id } = made.body as Body;
    await act(id, 'approve').expect(200);
    expect(await cost(item)).toEqual(['20', '30']);
    await act(id, 'cancel', { reason: '' }).expect(400);
    const reason = { reason: 'Mükerrer' };
    const race = await Promise.all([
      act(id, 'cancel', reason),
      act(id, 'cancel', reason),
    ]);
    expect(race.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(await stock(item)).toBe(10);
    expect(await cost(item)).toEqual(['10', '10']);
    const statement = (
      await call('get', `/admin/suppliers/${who}/statement`).expect(200)
    ).body as Statement;
    expect(
      statement.rows.map((row) => [row.debit, row.credit, row.balance]),
    ).toEqual([
      ['0.00', '120.00', '120.00'],
      ['0.00', '360.00', '480.00'],
      ['360.00', '0.00', '120.00'],
    ]);
    // The number is free again for the right invoice.
    await call('post', '/admin/purchasing/invoices')
      .send({ requestId: randomUUID(), ...body })
      .expect(201);
  });

  it('keeps the ledger append-only, with corrections as reversals', async () => {
    const who = await supplier();
    const body = {
      requestId: randomUUID(),
      side: 'CREDIT',
      amount: '500.00',
      date: '2026-12-31',
      description: 'Açılış bakiyesi',
    };
    for (let i = 0; i < 2; i++) {
      await call('post', `/admin/suppliers/${who}/adjustments`)
        .send(body)
        .expect(201);
    }
    expect(await balance(who)).toBe('500.00');
    const range = '?from=2027-01-01&to=2027-01-31';
    const later = await call(
      'get',
      `/admin/suppliers/${who}/statement${range}`,
    ).expect(200);
    expect(later.body).toMatchObject({
      opening: '500.00',
      closing: '500.00',
      rows: [],
    });
    const row = await prisma.supplierTransaction.findFirstOrThrow({
      where: { supplierId: who },
    });
    await expect(
      prisma.supplierTransaction.update({
        where: { id: row.id },
        data: { credit: 1 },
      }),
    ).rejects.toThrow('cannot be changed');
    await expect(
      prisma.supplierTransaction.delete({ where: { id: row.id } }),
    ).rejects.toThrow('cannot be changed');
    const undo = () =>
      call('post', `/admin/suppliers/transactions/${row.id}/reverse`).send({
        reason: 'Yanlış',
      });
    await undo().expect(200);
    await undo().expect(409);
    expect(await balance(who)).toBe('0.00');
  });

  it('rolls everything back when the last step of an approval fails', async () => {
    const [who, a, b] = [await supplier(), await product(), await product()];
    const { id } = await draft(who, [line(a, 5, '10'), line(b, 5, '10')]);
    // The debt row is the last write; an occupied key makes it fail.
    await prisma.supplierTransaction.create({
      data: {
        supplierId: who,
        type: 'CREDIT_ADJUSTMENT',
        date: new Date('2027-01-02'),
        description: 'engel',
        reference: `INVOICE:${id}`,
        createdById: randomUUID(),
      },
    });
    const answer = await act(id, 'approve');
    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect([await stock(a), await stock(b)]).toEqual([0, 0]);
    expect([await cost(a), await moves(a)]).toEqual([null, []]);
    expect((await invoice(id)).status).toBe('DRAFT');
    expect(await balance(who)).toBe('0.00');
  });

  it('refuses everyone without the permission, the cashier everywhere', async () => {
    const [who, item] = [await supplier(), await product()];
    const row = await approved(who, [line(item, 5, '10')]);
    const waiting = await draft(who, [line(item, 5, '10')]);
    const reason = { reason: 'x' };
    const paths: [
      'get' | 'post' | 'put' | 'patch',
      string,
      object | undefined,
    ][] = [
      ['get', '/admin/suppliers', undefined],
      ['post', '/admin/suppliers', { name: 'x' }],
      ['get', `/admin/suppliers/${who}`, undefined],
      ['patch', `/admin/suppliers/${who}`, { name: 'x' }],
      ['get', `/admin/suppliers/${who}/statement`, undefined],
      ['get', `/admin/suppliers/${who}/products`, undefined],
      ['get', `/admin/suppliers/${who}/open-invoices`, undefined],
      ['post', `/admin/suppliers/${who}/adjustments`, {}],
      ['get', '/admin/suppliers/payments', undefined],
      ['post', '/admin/suppliers/payments', {}],
      ['post', `/admin/suppliers/payments/${who}/reverse`, reason],
      ['post', `/admin/suppliers/transactions/${who}/reverse`, reason],
      ['get', '/admin/purchasing/overview', undefined],
      ['get', '/admin/purchasing/warehouses', undefined],
      ['get', '/admin/purchasing/products?q=x', undefined],
      ['get', '/admin/purchasing/reports/vat', undefined],
      ['get', '/admin/purchasing/reports/vat/excel', undefined],
      ['get', '/admin/purchasing/invoices', undefined],
      ['post', '/admin/purchasing/invoices', {}],
      ['get', `/admin/purchasing/invoices/${row.id}`, undefined],
      ['put', `/admin/purchasing/invoices/${row.id}`, {}],
      ['post', `/admin/purchasing/invoices/${waiting.id}/approve`, {}],
      ['post', `/admin/purchasing/invoices/${row.id}/cancel`, reason],
      ['post', `/admin/purchasing/invoices/${row.id}/returns`, {}],
    ];
    for (const [method, path, body] of paths) {
      for (const user of ['cashier', 'buyer']) {
        const answer = await call(method, path, user).send(body);
        expect([path, user, answer.status]).toEqual([path, user, 403]);
      }
    }
    await request(app.getHttpServer())
      .get('/api/v1/admin/suppliers')
      .expect(401);

    // The stock keeper writes drafts of the own warehouse; money is not theirs.
    const body = {
      requestId: randomUUID(),
      ...form(who, [line(item, 1, '1')]),
    };
    const made = await call('post', '/admin/purchasing/invoices', 'keeper')
      .send(body)
      .expect(201);
    await act((made.body as Body).id, 'approve', {}, 'keeper').expect(403);
    await pay({ supplierId: who, amount: '1' }, 'keeper').expect(403);
    await call('post', '/admin/purchasing/invoices', 'keeper')
      .send({
        ...body,
        requestId: randomUUID(),
        invoiceNumber: 'X',
        warehouseId: branch,
      })
      .expect(403);
    const hidden = await draft(who, [line(item, 1, '1')], branch);
    await call(
      'get',
      `/admin/purchasing/invoices/${hidden.id}`,
      'keeper',
    ).expect(403);
    await act((made.body as Body).id, 'approve', {}, 'accountant').expect(200);
    await pay({ supplierId: who, amount: '1' }, 'accountant').expect(201);
  });

  it('reports the same numbers everywhere, also in Excel', async () => {
    const [who, item] = [await supplier(), await product()];
    const row = await approved(who, [line(item, 10, '10')]); // 120
    await approved(who, [{ ...line(item, 1, '50'), taxRate: '10' }]); // 55
    await giveBack(row, 5).expect(201); // 60
    await pay({ supplierId: who, invoiceId: row.id, amount: '20' }).expect(201);
    const report = async (kind: string) =>
      (
        (
          await call(
            'get',
            `/admin/purchasing/reports/${kind}?supplierId=${who}&from=2027-01-01&to=2027-01-31`,
          ).expect(200)
        ).body as Report
      ).rows.map((cells) => cells.map((cell) => cell));
    const amounts = ['3', '175.00', '60.00', '100.00', '15.00', '115.00'];
    expect(await report('dates')).toEqual([['2027-01-02', ...amounts]]);
    expect((await report('suppliers'))[0].slice(1)).toEqual(amounts);
    expect((await report('warehouses'))[0].slice(1)).toEqual(amounts);
    expect((await report('products'))[0].slice(2)).toEqual([
      '11',
      '5',
      '100.00',
      '15.00',
      '115.00',
    ]);
    expect(await report('vat')).toEqual([
      ['10', '50.00', '5.00', '0', '0', '5.00'],
      ['20', '100.00', '20.00', '50.00', '10.00', '10.00'],
    ]);
    expect(await report('returns')).toHaveLength(1);
    expect(await report('invoices')).toHaveLength(2);
    expect((await report('payments'))[0].at(-1)).toBe('20.00');
    expect((await report('statement')).at(-1)).toEqual([
      null,
      'Toplam',
      '80.00',
      '175.00',
      '95.00',
    ]);
    for (const kind of ['debts', 'costs']) {
      expect((await report(kind)).length).toBeGreaterThan(0);
    }
    await call('get', '/admin/purchasing/reports/other').expect(400);

    const file = await call(
      'get',
      `/admin/purchasing/reports/vat/excel?supplierId=${who}`,
    )
      .buffer()
      .parse((response, done) => {
        const parts: Buffer[] = [];
        response.on('data', (part: Buffer) => parts.push(part));
        response.on('end', () => done(null, Buffer.concat(parts)));
      })
      .expect(200);
    const sheet = XLSX.read(file.body as Buffer).Sheets.Rapor as Record<
      string,
      XLSX.CellObject
    >;
    expect([sheet.A1.v, sheet.C3.v]).toEqual(['KDV oranı (%)', 20]);

    const overview = (
      await call('get', '/admin/purchasing/overview').expect(200)
    ).body as Record<string, unknown[]>;
    expect(overview.latestInvoices.length).toBeGreaterThan(0);
    expect(overview.topSuppliers.length).toBeGreaterThan(0);
    const open = await call(
      'get',
      `/admin/suppliers/${who}/open-invoices`,
    ).expect(200);
    expect(
      (open.body as { remaining: string }[]).map((entry) => entry.remaining),
    ).toEqual(['40.00', '55.00']);
    const bought = await call('get', `/admin/suppliers/${who}/products`).expect(
      200,
    );
    expect(bought.body).toEqual([
      expect.objectContaining({ quantity: 6, lastCost: '50.0000' }),
    ]);
  });
});
