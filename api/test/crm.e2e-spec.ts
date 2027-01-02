import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, Prisma, UserType } from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import * as XLSX from 'xlsx';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { CrmCareService } from '../src/modules/crm/crm-care.service';
import { CRM_REPORTS } from '../src/modules/crm/dto/crm.dto';
import { CrmMessagesService } from '../src/modules/crm/messages/crm-messages.service';
import {
  MessageProviders,
  MessageRejected,
} from '../src/modules/crm/messages/message-provider';
import { FIRST_WAREHOUSE_ID } from '../src/modules/inventory/inventory.service';
import { AccountingService } from '../src/modules/payments/accounting.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { flushTestRedis } from './flush-redis';
import { webReady } from './web-ready';

type Body = Record<string, unknown> & { id: string; message: string };
type Debt = {
  debtId: string;
  installmentId: string | null;
  position: number | null;
  label: string;
  source: string;
  dueDate: string | null;
  amount: string;
  open: string;
  status: string;
};
type Account = {
  balance: string;
  overdue: string;
  totalSales: string;
  totalCollected: string;
  creditLeft: string | null;
  debts: Debt[];
};
type Statement = {
  opening: string;
  closing: string;
  rows: {
    id: string;
    kind: string;
    number: string | null;
    debit: string;
    credit: string;
    balance: string;
    isReversed: boolean;
  }[];
};
type Page<T = Body> = { items: T[]; meta: { total: number } };
type Sale = Body & { saleNumber: string; items: { id: string }[] };
type Payment = { method: string; amount: number };

const daysFrom = (days: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(
    Date.now() + days * 86_400_000,
  );

/** Customers, accounts, follow-ups and messages on a real database. */
describe('CRM (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let registerId: string;
  let productId: string;
  const tokens: Record<string, string> = {};
  const staff: Record<string, string> = {};
  const suffix = Date.now();
  let counter = 0;
  const sent: { phone: string; body: string }[] = [];
  let answer: () => Promise<{ messageId: string | null }>;

  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    who = 'boss',
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${tokens[who]}`);
  const crm = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    who?: string,
  ) => call(method, `/admin/crm${path}`, who);
  const newPhone = () =>
    `05${String(suffix).slice(-5)}${String(++counter).padStart(4, '0')}`;
  const person = async (extra: object = {}) =>
    (
      (
        await crm('post', '/customers')
          .send({
            type: 'INDIVIDUAL',
            firstName: 'Ayşe',
            lastName: `Yılmaz${suffix}`,
            phone: newPhone(),
            ...extra,
          })
          .expect(201)
      ).body as Body & { code: string }
    ).id;
  const debtor = async (
    creditLimit: string | null = null,
    paymentTermDays = 0,
  ) => {
    const id = await person();
    await crm('put', `/customers/${id}/credit`)
      .send({ allowCredit: true, creditLimit, paymentTermDays })
      .expect(200);
    return id;
  };
  const sell = (
    customerId: string | undefined,
    payments: Payment[],
    extra: object = {},
    who = 'boss',
  ) =>
    call('post', '/pos/sales', who)
      .set('Idempotency-Key', randomUUID())
      .send({
        registerId,
        customerId,
        items: [
          {
            productId,
            quantity: payments.reduce((sum, p) => sum + p.amount, 0) / 100,
          },
        ],
        payments,
        ...extra,
      });
  const onCredit = async (
    customerId: string,
    amount: number,
    dueDate?: string,
  ) =>
    (
      await sell(customerId, [{ method: 'ON_ACCOUNT', amount }], {
        dueDate,
      }).expect(201)
    ).body as Sale;
  const collect = (
    customerId: string,
    amount: string,
    extra: object = {},
    who = 'boss',
  ) =>
    crm('post', '/payments', who).send({
      requestId: randomUUID(),
      customerId,
      amount,
      method: 'CASH',
      paymentDate: daysFrom(0),
      ...extra,
    });
  /** The account; its open debts must always add up to the balance. */
  const account = async (id: string) => {
    const body = (await crm('get', `/customers/${id}/account`).expect(200))
      .body as Account;
    const open = body.debts.reduce(
      (sum, debt) => sum.add(debt.open),
      new Prisma.Decimal(0),
    );
    expect(open.toFixed(2)).toBe(
      Prisma.Decimal.max(body.balance, 0).toFixed(2),
    );
    return body;
  };
  const statement = async (id: string, query = '') =>
    (await crm('get', `/customers/${id}/statement${query}`).expect(200))
      .body as Statement;
  /** Moves a due date into the past, which the API refuses. */
  const late = (debtId: string, days = -5) =>
    prisma.accountTransaction.update({
      where: { id: debtId },
      data: { dueDate: new Date(daysFrom(days)) },
    });

  beforeAll(async () => {
    await flushTestRedis();
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(MessageProviders)
      .useValue({
        get: (channel: string) =>
          channel === 'SMS'
            ? {
                name: 'test',
                send: (message: { phone: string; body: string }) => {
                  sent.push(message);
                  return answer();
                },
              }
            : undefined,
      })
      .compile();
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
      accountant: AdminRoleCode.ACCOUNTING,
      service: AdminRoleCode.CUSTOMER_MANAGER,
      seller: AdminRoleCode.SALES,
      cashier: AdminRoleCode.POS_CASHIER,
      keeper: AdminRoleCode.STOCK_MANAGER,
      buyer: null,
    };
    for (const [who, role] of Object.entries(roles)) {
      const login = {
        email: `crm.${who}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const { user } = await auth.register({
        ...login,
        firstName: who,
        lastName: 'Test',
        userType: UserType.INDIVIDUAL,
      });
      staff[who] = user.id;
      if (role) await admin.assignRoleToUser(user.id, role);
      tokens[who] = (await auth.login(login)).accessToken;
    }
    const named = { name: `C ${suffix}`, slug: `c-${suffix}` };
    productId = randomUUID();
    await prisma.product.create({
      data: {
        id: productId,
        sku: `CRM-${suffix}`,
        name: `İşitme cihazı ${suffix}`,
        slug: `crm-${suffix}`,
        barcode: `C${suffix}`,
        vatRate: 10,
        brand: { create: named },
        category: { create: named },
        ...webReady,
        prices: { create: { type: 'RETAIL', price: '100.00', active: true } },
      },
    });
    await prisma.inventory.create({
      data: { productId, warehouseId: FIRST_WAREHOUSE_ID, quantity: 100_000 },
    });
    await prisma.productCost.create({
      data: { productId, averageCost: 40, lastCost: 40 },
    });
    registerId = (
      await prisma.posRegister.create({
        data: { name: 'Crm', code: `CRM-${suffix}` },
      })
    ).id;
  }, 30_000);

  beforeEach(() => {
    sent.length = 0;
    answer = () => Promise.resolve({ messageId: 'p-1' });
  });

  // The rows stay: this suite belongs on a throwaway database.
  afterAll(async () => {
    await prisma?.posRegister.updateMany({
      where: { id: registerId },
      data: { isActive: false },
    });
    await prisma?.product.updateMany({
      where: { id: productId },
      data: { active: false, webEnabled: false, posEnabled: false },
    });
    await app?.close();
  });

  describe('customers', () => {
    it('creates, finds, edits and archives a customer', async () => {
      const phone = newPhone();
      const made = (
        await crm('post', '/customers')
          .send({
            type: 'INDIVIDUAL',
            firstName: 'Işık',
            lastName: `Çınar${suffix}`,
            phone,
            city: 'Mersin',
            district: 'Anamur',
            address: 'Atatürk Cad. 1',
            birthDate: '1950-05-20',
            source: 'Tavsiye',
            ownerId: staff.seller,
            tags: ['vip', ' vip ', 'kulak'],
          })
          .expect(201)
      ).body as Body & { code: string };
      expect(made).toMatchObject({
        email: null,
        stage: 'NEW',
        city: 'Mersin',
        birthDate: '1950-05-20',
        owner: 'seller Test',
        tags: ['vip', 'kulak'],
      });
      expect(made.code).toMatch(/^MUS-\d{5,}$/);
      const dashed = `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`;
      for (const q of [made.code, dashed, `çınar${suffix} ışık`]) {
        const found = (
          await crm('get', `/customers?q=${encodeURIComponent(q)}`).expect(200)
        ).body as Page;
        expect(found.items.map((row) => row.id)).toEqual([made.id]);
      }
      const edited = await crm('patch', `/customers/${made.id}`)
        .send({ stage: 'FOLLOW_UP', birthDate: '', district: 'Bozyazı' })
        .expect(200);
      expect(edited.body).toMatchObject({
        stage: 'FOLLOW_UP',
        birthDate: null,
        district: 'Bozyazı',
        address: 'Atatürk Cad. 1',
        source: 'Tavsiye',
      });
      await crm('patch', `/customers/${made.id}`)
        .send({ city: '' })
        .expect(400);

      await crm('post', `/customers/${made.id}/archive`).expect(200);
      const search = `?q=${made.code}`;
      expect(
        ((await crm('get', `/customers${search}`)).body as Page).meta.total,
      ).toBe(0);
      expect(
        ((await crm('get', `/customers${search}&archived=true`)).body as Page)
          .meta.total,
      ).toBe(1);
      const till = await call(
        'get',
        `/admin/customers?search=${encodeURIComponent(phone)}`,
      ).expect(200);
      expect((till.body as Page).items).toHaveLength(0);
      await sell(made.id, [{ method: 'CASH', amount: 100 }]).expect(400);
      await crm('post', `/customers/${made.id}/unarchive`).expect(200);
      await sell(made.id, [{ method: 'CASH', amount: 100 }]).expect(201);
    });

    it('warns about a phone that is known, also for two forms at once', async () => {
      const phone = newPhone();
      const form = {
        type: 'INDIVIDUAL',
        firstName: 'Can',
        phone: `+90 ${phone.slice(1)}`,
      };
      const answers = await Promise.all(
        [1, 2, 3].map(() => crm('post', '/customers').send(form)),
      );
      expect(answers.map((row) => row.status).sort()).toEqual([201, 409, 409]);
      const found = await crm('get', `/customers/duplicates?phone=${phone}`);
      expect(found.body).toHaveLength(1);
      const refused = await crm('post', '/customers').send({ ...form, phone });
      expect((refused.body as Body).message).toContain('Bu telefon kayıtlı');
      await crm('post', '/customers')
        .send({ ...form, phone, allowDuplicatePhone: true })
        .expect(201);
    });

    it('asks tax data for companies and keeps their credit terms there', async () => {
      const form = {
        type: 'CORPORATE',
        firstName: 'Yetkili',
        companyName: `Firma ${suffix}`,
      };
      await crm('post', '/customers').send(form).expect(400);
      const made = (
        await crm('post', '/customers')
          .send({ ...form, taxNumber: '1234567890', taxOffice: 'Anamur' })
          .expect(201)
      ).body as Body;
      expect(made.name).toBe(form.companyName);
      await crm('put', `/customers/${made.id}/credit`)
        .send({ allowCredit: true, creditLimit: '500.00', paymentTermDays: 30 })
        .expect(200);
      expect(
        await prisma.corporateCustomer.findUnique({
          where: { userId: made.id },
        }),
      ).toMatchObject({ allowCredit: true, paymentTermDays: 30 });
      await onCredit(made.id, 300);
      const { debts, creditLeft } = await account(made.id);
      expect(debts[0].dueDate).toBe(daysFrom(30));
      expect(creditLeft).toBe('200.00');
    });

    it('does not archive a customer with an open balance', async () => {
      const id = await debtor();
      await onCredit(id, 100);
      await crm('post', `/customers/${id}/archive`).expect(409);
      await collect(id, '100').expect(201);
      await crm('post', `/customers/${id}/archive`).expect(200);
    });

    it('keeps notes and documents, checked by their content', async () => {
      const id = await person();
      await crm('post', `/customers/${id}/notes`, 'service')
        .send({ text: 'Aradı' })
        .expect(201);
      const upload = (content: Buffer, name: string) =>
        crm('post', `/customers/${id}/documents`).attach('file', content, name);
      await upload(Buffer.from('<script>'), 'sahte.pdf').expect(400);
      await upload(Buffer.alloc(6 * 1024 * 1024), 'büyük.pdf').expect(413);
      const pdf = Buffer.from('%PDF-1.4 deneme');
      const made = (await upload(pdf, 'sözleşme.pdf').expect(201)).body as Body;
      const list = (await crm('get', `/customers/${id}/documents`))
        .body as Body[];
      expect(list).toMatchObject([
        { name: 'sözleşme.pdf', mimeType: 'application/pdf' },
      ]);
      const path = `/customers/${id}/documents/${made.id}`;
      const file = await crm('get', path).expect(200);
      expect(Buffer.from(file.body as Buffer).toString()).toBe(pdf.toString());
      expect(file.headers['content-disposition']).toContain('attachment');
      await crm(
        'get',
        `/customers/${await person()}/documents/${made.id}`,
      ).expect(404);
      await crm('delete', path).expect(200);
      await crm('get', path).expect(404);
      expect(
        await prisma.customerDocument.count({ where: { id: made.id } }),
      ).toBe(1);
    });
  });

  describe('account', () => {
    it('sells in cash, by card and mixed; the rest becomes a debt', async () => {
      const id = await debtor();
      await sell(id, [{ method: 'CASH', amount: 200 }]).expect(201);
      const mixed = (
        await sell(
          id,
          [
            { method: 'CASH', amount: 4000 },
            { method: 'CARD', amount: 2000 },
            { method: 'ON_ACCOUNT', amount: 4000 },
          ],
          { dueDate: daysFrom(10) },
        ).expect(201)
      ).body as Sale;
      const now = await account(id);
      expect(now).toMatchObject({
        balance: '4000.00',
        totalSales: '10200.00',
        totalCollected: '6200.00',
        overdue: '0.00',
      });
      expect(now.debts).toMatchObject([
        {
          label: mixed.saleNumber,
          amount: '10000.00',
          open: '4000.00',
          dueDate: daysFrom(10),
          status: 'PARTIAL',
        },
      ]);
      const { rows, closing } = await statement(id);
      expect(rows.map((row) => row.kind)).toEqual([
        'CASH_SALE',
        'PAYMENT',
        'MIXED_SALE',
        'PAYMENT',
        'PAYMENT',
      ]);
      expect(rows.every((row) => row.number)).toBe(true);
      expect(closing).toBe('4000.00');
      const sales = (await crm('get', `/customers/${id}/sales`)).body as Page;
      expect(sales.meta.total).toBe(2);
    });

    it('keeps the till working as before without a customer', async () => {
      await sell(undefined, [{ method: 'CASH', amount: 100 }]).expect(201);
      await sell(undefined, [{ method: 'ON_ACCOUNT', amount: 100 }]).expect(
        400,
      );
      await sell(await person(), [
        { method: 'ON_ACCOUNT', amount: 100 },
      ]).expect(400);
      const id = await debtor();
      await sell(id, [{ method: 'ON_ACCOUNT', amount: 100 }], {
        dueDate: daysFrom(-1),
      }).expect(400);
      expect((await account(id)).balance).toBe('0.00');
    });

    it('never passes the credit limit, also with sales at once', async () => {
      const id = await debtor('500.00');
      const answers = await Promise.all(
        [1, 2, 3, 4].map(() =>
          sell(id, [{ method: 'ON_ACCOUNT', amount: 200 }]),
        ),
      );
      expect(answers.map((row) => row.status).sort()).toEqual([
        201, 201, 400, 400,
      ]);
      expect((await account(id)).balance).toBe('400.00');
    });

    it('collects in parts from the oldest debt, or as chosen', async () => {
      const id = await debtor();
      await onCredit(id, 300, daysFrom(5));
      await onCredit(id, 200, daysFrom(2));
      const first = (await collect(id, '250').expect(201)).body as Body;
      expect(first).toMatchObject({ balance: '250.00', onAccount: '0.00' });
      let now = await account(id);
      expect(now.debts).toMatchObject([{ amount: '300.00', open: '250.00' }]);
      const { debtId } = now.debts[0];
      await collect(id, '50', {
        allocations: [{ debtId, amount: '60' }],
      }).expect(400);
      await collect(id, '300', {
        allocations: [{ debtId, amount: '300' }],
      }).expect(409);
      await collect(id, '100', {
        method: 'EFT',
        allocations: [{ debtId, amount: '100' }],
      }).expect(201);
      const last = (await collect(id, '200').expect(201)).body as Body;
      expect(last).toMatchObject({ balance: '-50.00', onAccount: '50.00' });
      // The advance covers the next sale.
      await onCredit(id, 100);
      now = await account(id);
      expect(now.balance).toBe('50.00');
      expect(now.debts).toMatchObject([{ open: '50.00' }]);
      for (const bad of ['0', '-5', '1.234', 'abc']) {
        await collect(id, bad).expect(400);
      }
      await collect(id, '10', { paymentDate: daysFrom(1) }).expect(400);
      const list = (await crm('get', `/payments?customerId=${id}`).expect(200))
        .body as Page & { amountTotal: string };
      expect(list.meta.total).toBe(3);
      expect(list.amountTotal).toBe('550.00');
    });

    it('handles one request once and collections at once in turn', async () => {
      const id = await debtor();
      await onCredit(id, 300);
      const requestId = randomUUID();
      const same = await Promise.all(
        [1, 2, 3].map(() => collect(id, '100', { requestId })),
      );
      expect(same.map((row) => row.status)).toEqual([201, 201, 201]);
      expect(new Set(same.map((row) => (row.body as Body).id)).size).toBe(1);
      await collect(id, '120', { requestId }).expect(409);
      expect((await account(id)).balance).toBe('200.00');

      const { debtId } = (await account(id)).debts[0];
      const race = await Promise.all(
        [1, 2].map(() =>
          collect(id, '150', { allocations: [{ debtId, amount: '150' }] }),
        ),
      );
      expect(race.map((row) => row.status).sort()).toEqual([201, 409]);
      expect((await account(id)).balance).toBe('50.00');
    });

    it('takes a collection back with a counter entry, once', async () => {
      const id = await debtor();
      await onCredit(id, 300);
      const { id: paymentId } = (await collect(id, '300').expect(201))
        .body as Body;
      const undo = () =>
        crm('post', `/payments/${paymentId}/reverse`).send({
          reason: 'Yanlış',
        });
      const answers = await Promise.all([undo(), undo()]);
      expect(answers.map((row) => row.status).sort()).toEqual([200, 409]);
      const now = await account(id);
      expect(now.balance).toBe('300.00');
      expect(now.debts).toMatchObject([{ open: '300.00', status: 'PENDING' }]);
      const { rows } = await statement(id);
      expect(rows.map((row) => [row.kind, row.isReversed])).toEqual([
        ['CREDIT_SALE', false],
        ['COLLECTION', true],
        ['REVERSAL', false],
      ]);
      // The general reversal must not pass by the collection.
      const { id: other } = (await collect(id, '100').expect(201)).body as Body;
      await call('post', '/admin/accounting/reversal')
        .send({
          customerId: id,
          originalReference: `PAYMENT:CUSTOMER:${other}`,
          note: 'Deneme',
        })
        .expect(400);
    });

    it('writes nothing when a part of a collection fails', async () => {
      const id = await debtor();
      await onCredit(id, 100);
      const spy = jest
        .spyOn(app.get(AccountingService), 'recordIfAbsent')
        .mockRejectedValueOnce(new Error('boom'));
      await collect(id, '100').expect(500);
      spy.mockRestore();
      expect(
        await prisma.customerPayment.count({ where: { customerId: id } }),
      ).toBe(0);
      expect((await account(id)).balance).toBe('100.00');
    });

    it('takes returns off the debt and pays cash back otherwise', async () => {
      const id = await debtor();
      const sale = await onCredit(id, 300);
      await call('post', `/pos/sales/${sale.id}/returns`)
        .set('Idempotency-Key', randomUUID())
        .send({
          reason: 'Beğenmedi',
          items: [{ saleItemId: sale.items[0].id, quantity: 1 }],
        })
        .expect(201);
      const now = await account(id);
      expect(now.balance).toBe('200.00');
      expect(now.totalSales).toBe('200.00');
      expect(now.debts).toMatchObject([{ open: '200.00' }]);
      expect((await statement(id)).rows.at(-1)).toMatchObject({
        kind: 'SALE_RETURN',
        number: sale.saleNumber,
        credit: '100.00',
      });
    });

    it('corrects with debit and credit entries, sent twice or not', async () => {
      const id = await person();
      const correct = (direction: string, amount: number, requestId?: string) =>
        call('post', '/admin/accounting/adjustment', 'accountant').send({
          customerId: id,
          direction,
          amount: String(amount),
          note: 'Düzeltme',
          requestId,
        });
      const requestId = randomUUID();
      await correct('DEBIT', 120.5, requestId).expect(201);
      await correct('DEBIT', 120.5, requestId);
      await correct('CREDIT', 20.25).expect(201);
      const now = await account(id);
      expect(now.balance).toBe('100.25');
      expect(now.debts).toMatchObject([{ source: 'MANUAL', open: '100.25' }]);
      expect((await statement(id)).rows.map((row) => row.kind)).toEqual([
        'DEBIT_ADJUSTMENT',
        'CREDIT_ADJUSTMENT',
      ]);
    });

    it('shows the statement of a range with its opening balance', async () => {
      const id = await debtor();
      await onCredit(id, 300);
      await collect(id, '100', { paymentDate: daysFrom(-3) }).expect(201);
      const all = await statement(id);
      expect(all.rows.map((row) => row.balance)).toEqual(['-100.00', '200.00']);
      const today = await statement(id, `?from=${daysFrom(0)}`);
      expect(today).toMatchObject({ opening: '-100.00', closing: '200.00' });
      expect(today.rows).toHaveLength(1);
      const before = await statement(id, `?to=${daysFrom(-10)}`);
      expect(before).toMatchObject({
        opening: '0.00',
        closing: '0.00',
        rows: [],
      });
      const later = await statement(id, `?from=${daysFrom(5)}`);
      expect(later).toMatchObject({ opening: '200.00', rows: [] });
    });

    it('plans installments, pays them in order and shows late ones', async () => {
      const id = await debtor();
      await onCredit(id, 1000);
      const { debtId } = (await account(id)).debts[0];
      const plan = (body: object = {}) =>
        crm('post', `/customers/${id}/installments`).send({
          debtId,
          count: 3,
          firstDueDate: daysFrom(0),
          ...body,
        });
      await plan({ count: 0 }).expect(400);
      await plan({ firstDueDate: daysFrom(-1) }).expect(400);
      const answers = await Promise.all([plan(), plan()]);
      expect(answers.map((row) => row.status).sort()).toEqual([201, 409]);
      let now = await account(id);
      expect(now.debts.map((debt) => debt.open)).toEqual([
        '333.33',
        '333.33',
        '333.34',
      ]);

      await collect(id, '400').expect(201);
      now = await account(id);
      expect(now.debts.map((debt) => [debt.open, debt.status])).toEqual([
        ['266.66', 'PARTIAL'],
        ['333.34', 'PENDING'],
      ]);
      // One chosen installment, not the oldest.
      const last = now.debts[1];
      await collect(id, '333.34', {
        allocations: [
          { debtId, installmentId: last.installmentId, amount: '333.34' },
        ],
      }).expect(201);

      await prisma.customerInstallment.update({
        where: { id: now.debts[0].installmentId! },
        data: { dueDate: new Date(daysFrom(-1)) },
      });
      now = await account(id);
      expect(now).toMatchObject({ balance: '266.66', overdue: '266.66' });
      const overdue = (
        await crm('get', `/debts?state=overdue&customerId=${id}`).expect(200)
      ).body as Page<Debt> & { openTotal: string };
      expect(overdue.openTotal).toBe('266.66');
      expect(overdue.items).toMatchObject([{ position: 2, status: 'OVERDUE' }]);

      await crm(
        'post',
        `/customers/${id}/installments/${debtId}/cancel`,
      ).expect(200);
      now = await account(id);
      expect(now.debts).toMatchObject([
        { installmentId: null, open: '266.66' },
      ]);
      await plan({ count: 2 }).expect(201);
      const states = (
        (await crm('get', `/customers/${id}/installments`).expect(200))
          .body as Debt[]
      ).map((row) => row.status);
      expect(states).toEqual([
        'PENDING',
        'PENDING',
        'CANCELLED',
        'CANCELLED',
        'CANCELLED',
      ]);
    });

    it('takes a return off the oldest installments', async () => {
      const id = await debtor();
      const sale = await onCredit(id, 300);
      const { debtId } = (await account(id)).debts[0];
      await crm('post', `/customers/${id}/installments`)
        .send({ debtId, count: 3, firstDueDate: daysFrom(1) })
        .expect(201);
      await call('post', `/pos/sales/${sale.id}/returns`)
        .set('Idempotency-Key', randomUUID())
        .send({ items: [{ saleItemId: sale.items[0].id, quantity: 1 }] })
        .expect(201);
      const { debts } = await account(id);
      expect(debts.map((debt) => [debt.position, debt.open])).toEqual([
        [2, '100.00'],
        [3, '100.00'],
      ]);
    });

    it('open debts equal the balance after any mix of entries', async () => {
      const id = await debtor();
      // A fixed order of "random" steps, so a failure can be repeated.
      let seed = 7;
      const next = (max: number) =>
        (seed = (seed * 1103515245 + 12345) % 2147483648) % max;
      const paid: string[] = [];
      for (let step = 0; step < 40; step++) {
        const action = next(6);
        if (action <= 1) {
          await onCredit(
            id,
            100 * (1 + next(5)),
            next(2) ? daysFrom(next(40)) : undefined,
          );
        } else if (action === 2) {
          const made = await collect(id, `${1 + next(400)}.${10 + next(89)}`);
          expect(made.status).toBe(201);
          paid.push((made.body as Body).id);
        } else if (action === 3 && paid.length) {
          await crm('post', `/payments/${paid.pop()}/reverse`)
            .send({ reason: 'Deneme' })
            .expect(200);
        } else if (action === 4) {
          await call('post', '/admin/accounting/adjustment')
            .send({
              customerId: id,
              direction: next(2) ? 'DEBIT' : 'CREDIT',
              amount: String(1 + next(150)),
              note: 'Deneme',
            })
            .expect(201);
        } else {
          const debt = (await account(id)).debts.find(
            (row) => !row.installmentId && Number(row.open) > 1,
          );
          if (debt) {
            await crm('post', `/customers/${id}/installments`)
              .send({
                debtId: debt.debtId,
                count: 1 + next(4),
                firstDueDate: daysFrom(next(20)),
              })
              .expect(201);
          }
        }
        const { balance } = await account(id);
        expect((await statement(id)).closing).toBe(balance);
      }
    }, 60_000);
  });

  describe('care', () => {
    it('follows a device with its sale, serial number and warranty', async () => {
      const id = await person();
      const sale = (
        await sell(id, [{ method: 'CASH', amount: 100 }]).expect(201)
      ).body as Sale;
      const serialNumber = `sn-${suffix}`;
      const form = {
        brand: 'Phonak',
        model: 'Audeo',
        serialNumber,
        ear: 'BOTH',
        status: 'TRIAL',
        warrantyStart: daysFrom(-700),
        warrantyEnd: daysFrom(20),
        price: '100.00',
        posSaleId: sale.id,
      };
      const add = (customerId: string, body: object) =>
        crm('post', `/customers/${customerId}/devices`, 'service').send(body);
      const { id: deviceId } = (await add(id, form).expect(201)).body as Body;
      const other = await person();
      await add(other, { ...form, posSaleId: undefined }).expect(409);
      await add(other, { ...form, serialNumber: 'x' }).expect(400);
      await add(id, {
        ...form,
        serialNumber: 'y',
        warrantyEnd: daysFrom(-800),
      }).expect(400);
      const list = (
        await crm('get', `/devices?warrantyDays=30&q=${serialNumber}`)
      ).body as Page;
      expect(list.items).toMatchObject([
        { id: deviceId, saleNumber: sale.saleNumber, price: '100.00' },
      ]);
      for (const status of ['DELIVERED', 'RETURNED']) {
        await crm('patch', `/devices/${deviceId}`).send({ status }).expect(200);
      }
      // A returned device may go to somebody else.
      await add(other, { ...form, posSaleId: undefined }).expect(201);
      const events = (
        (await crm('get', `/customers/${id}/timeline`).expect(200)).body as {
          kind: string;
          detail: string | null;
        }[]
      ).map((row) => [
        row.kind,
        row.kind === 'DEVICE_STATUS' ? row.detail : '',
      ]);
      expect(events).toEqual([
        ['DEVICE_STATUS', 'RETURNED'],
        ['DEVICE_STATUS', 'DELIVERED'],
        ['DEVICE', ''],
        ['POS_SALE', ''],
        ['CREATED', ''],
      ]);
    });

    it('plans, moves, completes and repeats follow-ups', async () => {
      const id = await person();
      const plan = async (body: object) =>
        (
          (
            await crm('post', '/follow-ups', 'service')
              .send({ customerId: id, kind: 'CHECKUP', ...body })
              .expect(201)
          ).body as Body
        ).id;
      const overdue = await plan({
        date: daysFrom(-2),
        assigneeId: staff.seller,
      });
      const visit = await plan({ date: daysFrom(1), time: '14:30' });
      const list = async (query: string, path = 'follow-ups') =>
        (
          (await crm('get', `/${path}?customerId=${id}&${query}`).expect(200))
            .body as Page
        ).items;
      expect(await list('state=overdue')).toMatchObject([
        { id: overdue, overdue: true, assignee: 'seller Test', time: null },
      ]);
      expect(await list('', 'appointments')).toMatchObject([
        { id: visit, date: daysFrom(1), time: '14:30' },
      ]);
      await crm('patch', `/follow-ups/${overdue}`)
        .send({ date: daysFrom(3) })
        .expect(200);
      expect(await list('state=overdue')).toHaveLength(0);
      const done = await crm('post', `/follow-ups/${visit}/complete`).send({
        result: 'Ayar yapıldı',
        nextDate: daysFrom(90),
      });
      expect(done.status).toBe(200);
      const { nextId } = done.body as { nextId: string };
      expect(await list('state=upcoming')).toMatchObject([
        { id: overdue },
        { id: nextId, kind: 'CHECKUP', appointment: false },
      ]);
      await crm('post', `/follow-ups/${visit}/complete`).send({}).expect(409);
      await crm('post', `/follow-ups/${nextId}/cancel`)
        .send({ reason: 'Vazgeçti' })
        .expect(200);
      const planned = (await crm('get', `/follow-ups/${nextId}/history`))
        .body as { action: string }[];
      expect(planned.map((row) => row.action)).toEqual([
        'FOLLOW_UP_CREATED',
        'FOLLOW_UP_CANCELLED',
      ]);
      const history = (await crm('get', `/follow-ups/${overdue}/history`))
        .body as { action: string }[];
      expect(history.map((row) => row.action)).toEqual([
        'FOLLOW_UP_CREATED',
        'FOLLOW_UP_MOVED',
      ]);
    });

    it('makes each reminder once, closes paid ones and sends nothing', async () => {
      const id = await debtor();
      await onCredit(id, 100, daysFrom(2));
      await onCredit(id, 100, daysFrom(20));
      await crm('post', `/customers/${id}/devices`)
        .send({
          brand: 'Oticon',
          model: 'Own',
          ear: 'LEFT',
          status: 'SOLD',
          warrantyEnd: daysFrom(29),
        })
        .expect(201);
      const absent = await person();
      await sell(absent, [{ method: 'CASH', amount: 100 }]).expect(201);
      await prisma.posSale.updateMany({
        where: { customerId: absent },
        data: { createdAt: new Date(daysFrom(-200)) },
      });
      const care = app.get(CrmCareService);
      const before = await prisma.messageLog.count();
      await Promise.all([care.autoTasks(), care.autoTasks()]);
      await care.autoTasks();
      const tasks = () =>
        prisma.customerFollowUp.findMany({
          where: { customerId: { in: [id, absent] } },
          orderBy: { kind: 'asc' },
          select: { kind: true, status: true },
        });
      expect(await tasks()).toEqual([
        { kind: 'WARRANTY', status: 'OPEN' },
        { kind: 'PAYMENT', status: 'OPEN' },
        { kind: 'VISIT', status: 'OPEN' },
      ]);
      await collect(id, '100').expect(201);
      await care.autoTasks();
      expect((await tasks())[1]).toEqual({ kind: 'PAYMENT', status: 'DONE' });
      expect(await prisma.messageLog.count()).toBe(before);
      await crm('put', '/settings')
        .send({ businessName: 'Anamur Medikal', autoTasks: false })
        .expect(200);
      expect(await care.autoTasks()).toEqual({ created: 0, closed: 0 });
      await crm('put', '/settings')
        .send({ businessName: 'Anamur Medikal', autoTasks: true })
        .expect(200);
    });
  });

  describe('messages', () => {
    const send = (customerIds: string[], extra: object = {}, who = 'service') =>
      crm('post', '/messages', who).send({
        requestId: randomUUID(),
        customerIds,
        channel: 'SMS',
        body: 'Merhaba {customerName}',
        commercial: false,
        ...extra,
      });
    const consent = (id: string, commercial: boolean, blocked = false) =>
      crm('post', `/customers/${id}/consents`)
        .send({ channel: 'SMS', commercial, blocked, source: 'Form' })
        .expect(201);
    const worker = () => app.get(CrmMessagesService).process(1000);
    const logs = (customerId: string) =>
      prisma.messageLog.findMany({
        where: { customerId },
        orderBy: { createdAt: 'asc' },
      });

    it('has the ready templates and refuses unknown variables', async () => {
      const list = (await crm('get', '/message-templates').expect(200))
        .body as Body[];
      expect(list.length).toBeGreaterThanOrEqual(8);
      const form = { name: `Ş ${suffix}`, body: '{isim}', commercial: false };
      await crm('post', '/message-templates').send(form).expect(400);
      const made = (
        await crm('post', '/message-templates')
          .send({ ...form, body: 'Borcunuz {amount}, vade {dueDate}' })
          .expect(201)
      ).body as Body;
      await crm('put', `/message-templates/${made.id}`, 'service')
        .send({ ...form, body: 'x' })
        .expect(403);

      const id = await debtor();
      const preview = async (who?: string) =>
        crm('post', '/messages/preview', who).send({
          customerIds: [id],
          channel: 'SMS',
          templateId: made.id,
        });
      const empty = (await preview()).body as {
        messages: { problem: string }[];
      };
      expect(empty.messages[0].problem).toContain('açık borç tutarı');
      await onCredit(id, 1500, daysFrom(4));
      const [y, m, d] = daysFrom(4).split('-');
      expect((await preview()).body).toMatchObject({
        commercial: false,
        messages: [
          { text: `Borcunuz 1.500,00 TL, vade ${d}.${m}.${y}`, problem: null },
        ],
      });
      // Debts are only for those who may see the account.
      expect((await preview('service')).status).toBe(400);
    });

    it('sends one message per request and one per text', async () => {
      const id = await person();
      const requestId = randomUUID();
      const same = await Promise.all(
        [1, 2, 3].map(() => send([id], { requestId })),
      );
      expect(same.map((row) => row.status)).toEqual([201, 201, 201]);
      await send([id]).expect(409);
      await Promise.all([worker(), worker()]);
      expect(sent.filter((m) => m.body.includes('Ayşe'))).toHaveLength(1);
      const [row] = await logs(id);
      // Sent, never "delivered": nobody told us so.
      expect(row).toMatchObject({
        status: 'SENT',
        provider: 'test',
        providerMessageId: 'p-1',
        deliveredAt: null,
      });
      expect(row.phone).toMatch(/^905\d{9}$/);
    });

    it('needs consent for advertising and respects a refusal', async () => {
      const yes = await person();
      const no = await person();
      const blocked = await person();
      await consent(yes, true);
      await consent(blocked, true);
      await consent(blocked, false, true);
      const answer = await send([yes, no, blocked], { commercial: true });
      expect(answer.body).toMatchObject({ queued: 1 });
      expect(
        (answer.body as { skipped: { reason: string }[] }).skipped
          .map((row) => row.reason)
          .sort(),
      ).toEqual([
        'Müşteri bu kanaldan mesaj istemiyor',
        'Ticari ileti izni yok',
      ]);
      await send([blocked]).expect(409);
      // Without a word on it, a free text counts as advertising.
      await send([no], { commercial: undefined }).expect(409);
      // Consent taken back before the message leaves.
      await consent(yes, false);
      await worker();
      expect(sent).toHaveLength(0);
      expect((await logs(yes))[0].status).toBe('FAILED');
      const proof = (await crm('get', `/customers/${blocked}/consents`))
        .body as { history: unknown[] };
      expect(proof.history).toHaveLength(2);
    });

    it('tries again when it is safe, and only then', async () => {
      const id = await person();
      const due = () =>
        prisma.messageLog.updateMany({
          where: { customerId: id, status: 'PENDING' },
          data: { sendAt: new Date() },
        });
      await send([id]).expect(201);
      answer = () => Promise.reject(new MessageRejected('Meşgul', true));
      for (const status of ['PENDING', 'PENDING', 'FAILED']) {
        await due();
        await worker();
        expect((await logs(id))[0].status).toBe(status);
      }
      const [{ id: messageId }] = await logs(id);
      await crm('post', `/messages/${messageId}/retry`).expect(200);
      // No answer: it may have left, so nobody repeats it.
      answer = () => Promise.reject(new Error('socket hang up'));
      await worker();
      expect((await logs(id))[0]).toMatchObject({
        status: 'FAILED',
        attempts: 1,
      });
      await crm('post', `/messages/${messageId}/retry`).expect(200);
      await crm('post', `/messages/${messageId}/cancel`).expect(200);
      await crm('post', `/messages/${messageId}/cancel`).expect(409);
      await worker();
      expect(sent).toHaveLength(4);
    });

    it('waits for its time and needs a provider and a mobile number', async () => {
      const id = await person();
      await send([id], {
        sendAt: new Date(Date.now() + 3_600_000).toISOString(),
      }).expect(201);
      await worker();
      expect(sent).toHaveLength(0);
      await send([id], { channel: 'WHATSAPP' }).expect(409);
      await send([await person({ phone: '0324 814 11 22' })]).expect(409);
    });

    it('writes no phone number or message text to the audit log', async () => {
      const id = await person();
      const secret = `gizli-${suffix}`;
      await send([id], { body: secret }).expect(201);
      const { phone } = await prisma.user.findUniqueOrThrow({ where: { id } });
      const all = JSON.stringify(
        await prisma.auditLog.findMany({
          where: { createdAt: { gte: new Date(suffix) } },
        }),
      );
      expect(all).not.toContain(secret);
      expect(all).not.toContain(phone);
    });
  });

  describe('reports and rights', () => {
    it('builds every report as a table and as Excel', async () => {
      const id = await debtor();
      const sale = await onCredit(id, 200);
      const { debts } = await account(id);
      await late(debts[0].debtId);
      type Report = { columns: { label: string }[]; rows: string[][] };
      for (const kind of CRM_REPORTS) {
        const query = `?customerId=${id}`;
        const report = (
          await crm('get', `/reports/${kind}${query}`).expect(200)
        ).body as Report;
        for (const row of report.rows) {
          expect([kind, row.length]).toEqual([kind, report.columns.length]);
        }
        const file = await crm('get', `/reports/${kind}/excel${query}`)
          .buffer()
          .parse((res, done) => {
            const parts: Buffer[] = [];
            res.on('data', (part: Buffer) => parts.push(part));
            res.on('end', () => done(null, Buffer.concat(parts)));
          })
          .expect(200);
        const sheet = XLSX.read(file.body as Buffer).Sheets.Rapor;
        expect(XLSX.utils.sheet_to_json(sheet)).toHaveLength(
          report.rows.length,
        );
      }
      const rows = async (kind: string, query = '') =>
        (
          (
            await crm(
              'get',
              `/reports/${kind}?customerId=${id}${query}`,
            ).expect(200)
          ).body as Report
        ).rows;
      // 200 with 10 % VAT is 181.82; two pieces cost 40 each.
      expect((await rows('profit'))[0].slice(3)).toEqual([
        '181.82',
        '80.00',
        '101.82',
        '56.0',
        '0.00',
      ]);
      expect((await rows('overdue'))[0].slice(3)).toEqual([
        sale.saleNumber,
        null,
        daysFrom(-5),
        '5',
        '200.00',
        '200.00',
      ]);
      expect((await rows('credit-sales'))[0].at(-1)).toBe('200.00');
      expect(await rows('sales', `&from=${daysFrom(1)}`)).toHaveLength(0);
      await crm('get', '/reports/statement').expect(400);
      await crm('get', '/reports/olmayan').expect(400);
    }, 30_000);

    it('shows each role only its own part', async () => {
      const id = await debtor();
      await onCredit(id, 100);
      await crm('get', '/customers', 'buyer').expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/admin/crm/customers')
        .expect(401);
      const expected: [string, string, Record<string, number>][] = [
        [
          'get',
          '/customers',
          {
            accountant: 200,
            service: 200,
            seller: 200,
            cashier: 200,
            keeper: 403,
          },
        ],
        [
          'get',
          `/customers/${id}/account`,
          { accountant: 200, service: 403, seller: 200, cashier: 403 },
        ],
        [
          'get',
          '/debts',
          { accountant: 200, service: 403, seller: 200, cashier: 403 },
        ],
        [
          'get',
          '/reports/profit',
          { accountant: 200, service: 403, seller: 403, cashier: 403 },
        ],
        [
          'get',
          '/follow-ups',
          { accountant: 403, service: 200, seller: 200, cashier: 403 },
        ],
        [
          'get',
          '/devices',
          { accountant: 403, service: 200, seller: 200, cashier: 403 },
        ],
        [
          'get',
          '/messages',
          { accountant: 200, service: 200, seller: 200, cashier: 403 },
        ],
        [
          'post',
          '/payments',
          { accountant: 400, service: 403, seller: 400, cashier: 403 },
        ],
        [
          'post',
          '/customers',
          { accountant: 403, service: 400, seller: 400, cashier: 403 },
        ],
        [
          'put',
          `/customers/${id}/credit`,
          { accountant: 400, service: 403, seller: 403, cashier: 403 },
        ],
        [
          'post',
          '/messages',
          { accountant: 403, service: 400, seller: 400, cashier: 403 },
        ],
        [
          'put',
          '/settings',
          { accountant: 403, service: 403, seller: 403, cashier: 403 },
        ],
      ];
      for (const [method, path, answers] of expected) {
        for (const [who, status] of Object.entries(answers)) {
          const answer = await crm(method as 'get', path, who).send(
            method === 'get' ? undefined : {},
          );
          expect([path, who, answer.status]).toEqual([path, who, status]);
        }
      }
      type Row = { balance: string | null };
      const search = `/customers?q=${encodeURIComponent(`Yılmaz${suffix}`)}`;
      const seen = async (who: string) =>
        ((await crm('get', search, who)).body as Page<Row>).items[0].balance;
      expect(await seen('service')).toBeNull();
      expect(await seen('accountant')).toBe('100.00');
      const overview = async (who: string) =>
        (await crm('get', '/overview', who).expect(200)).body as Record<
          string,
          unknown
        >;
      expect(await overview('service')).toMatchObject({ finance: null });
      expect(await overview('accountant')).toMatchObject({
        followUps: null,
        warranty: null,
      });
      expect((await overview('boss')).finance).toMatchObject({
        collectedToday: expect.stringMatching(/^\d+\.\d\d$/) as string,
      });
    });

    it('lets the till see the account and collect with the right', async () => {
      const id = await debtor('1000.00');
      await onCredit(id, 300);
      const seen = await call(
        'get',
        `/pos/customers/${id}/account`,
        'cashier',
      ).expect(200);
      expect(seen.body).toMatchObject({
        balance: '300.00',
        allowCredit: true,
        creditLeft: '700.00',
        debts: [{ open: '300.00' }],
      });
      const pay = (who: string) =>
        call('post', `/pos/customers/${id}/payments`, who).send({
          requestId: randomUUID(),
          registerId,
          amount: '100',
          method: 'CASH',
        });
      await pay('cashier').expect(403);
      expect((await pay('seller').expect(201)).body).toMatchObject({
        balance: '200.00',
      });
      const list = (await crm('get', `/payments?customerId=${id}`))
        .body as Page;
      expect(list.items).toMatchObject([
        { register: 'Crm', createdBy: 'seller Test' },
      ]);
      await sell(
        id,
        [{ method: 'ON_ACCOUNT', amount: 100 }],
        {},
        'seller',
      ).expect(201);
    });
  });
});
