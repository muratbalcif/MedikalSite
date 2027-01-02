import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import * as XLSX from 'xlsx';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { FIRST_WAREHOUSE_ID } from '../src/modules/inventory/inventory.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

type Job = {
  id: string;
  status: string;
  validRows: number;
  invalidRows: number;
  newRows: number;
  updateRows: number;
  preview: {
    unmatched: Record<
      'brands' | 'categories',
      { key: string; name: string; rows: number }[]
    >;
    rows: { errors: string[]; warnings: string[]; status: string }[];
  };
  summary: Record<'created' | 'updated' | 'skipped' | 'failed', number>;
  errorRows: { rowNumber: number; errors: string[] }[];
};
type PosProduct = {
  id: string;
  sku: string;
  unitPrice: string | null;
  availableStock: number;
  category: { id: string };
};
type Row = Record<string, string | number>;

describe('Central product management (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let brandId: string;
  let categoryId: string;
  let registerId: string;
  const suffix = Date.now();
  const brandName = `Merkez Marka ${suffix}`;
  const categoryName = `Merkez Kategori ${suffix}`;
  const sku = (key: string | number) => `CPM-${suffix}-${key}`.toUpperCase();
  const barcode = (n: number) => Number(`86${String(suffix).slice(-7)}${n}`);

  const http = () => request(app.getHttpServer());
  const api = (method: 'get' | 'post' | 'patch', path: string, body?: object) =>
    http()
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const row = (key: string | number, extra: Row = {}): Row => ({
    'Ürün Kodu': sku(key),
    'Ürün Adı': `Merkez Ürün ${suffix} ${key}`,
    Marka: brandName,
    Kategori: categoryName,
    'KDV Oranı': 10,
    'Perakende Fiyatı': 100,
    Stok: 7,
    ...extra,
  });
  const preview = async (rows: Row[], options?: object): Promise<Job> => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows));
    const file = XLSX.write(book, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;
    const upload = http()
      .post('/api/v1/admin/imports/products/preview')
      .set('Authorization', `Bearer ${token}`);
    if (options) upload.field('options', JSON.stringify(options));
    const res = await upload.attach('file', file, 'urunler.xlsx').expect(201);
    return res.body as Job;
  };
  const confirm = async (job: Job): Promise<Job> =>
    (await api('post', `/admin/imports/products/${job.id}/confirm`).expect(201))
      .body as Job;
  const product = (key: string | number) =>
    prisma.product.findUniqueOrThrow({
      where: { sku: sku(key) },
      include: {
        inventories: { include: { transactions: true } },
        prices: true,
        images: true,
      },
    });
  const lookup = async (query: string): Promise<PosProduct[]> =>
    (await api('get', `/pos/products/lookup?${query}`).expect(200))
      .body as PosProduct[];
  const posCatalog = async (limit = 1000): Promise<PosProduct[]> => {
    const items: PosProduct[] = [];
    let cursor: string | null = '';
    do {
      const res = await api(
        'get',
        `/pos/products/catalog?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`,
      ).expect(200);
      const page = res.body as {
        items: PosProduct[];
        nextCursor: string | null;
      };
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return items;
  };
  const sell = (productId: string) =>
    api('post', '/pos/sales', {
      registerId,
      items: [{ productId, quantity: 1 }],
      payments: [{ method: 'CASH', amount: 100 }],
    });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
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
    const adminService = app.get(AdminService);
    await adminService.ensureRbacCatalog();
    const credentials = {
      email: `cpm.${suffix}@example.com`,
      password: 'Password123!',
    };
    const user = await app.get(AuthService).register({
      ...credentials,
      firstName: 'Merkez',
      lastName: 'Yönetici',
      userType: UserType.INDIVIDUAL,
    });
    await adminService.assignRoleToUser(
      user.user.id,
      AdminRoleCode.SUPER_ADMIN,
    );
    const login = await http().post('/api/v1/auth/login').send(credentials);
    token = (login.body as { accessToken: string }).accessToken;
    brandId = (
      await prisma.brand.create({
        data: { name: brandName, slug: `merkez-marka-${suffix}` },
      })
    ).id;
    categoryId = (
      await prisma.category.create({
        data: { name: categoryName, slug: `merkez-kategori-${suffix}` },
      })
    ).id;
    registerId = (
      await prisma.posRegister.create({
        data: { name: 'Test', code: `T${suffix}` },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('1, 7, 8: imports 100 products that the POS finds at once', async () => {
    const job = await preview(
      Array.from({ length: 100 }, (_, i) =>
        row(i, i === 0 ? { Barkod: barcode(1000) } : {}),
      ),
    );
    expect(job).toMatchObject({ validRows: 100, invalidRows: 0, newRows: 100 });
    const done = await confirm(job);
    expect(done.status).toBe('COMPLETED');
    expect(done.summary).toMatchObject({
      created: 100,
      updated: 0,
      skipped: 0,
      failed: 0,
    });

    const first = await product(0);
    expect(first).toMatchObject({
      active: true,
      posEnabled: true,
      webEnabled: false,
      publishedAt: null,
      metaTitle: first.name,
    });
    expect(first.metaDescription).toContain(brandName);
    expect(first.inventories[0]).toMatchObject({ quantity: 7 });
    expect(first.inventories[0].transactions).toHaveLength(1);

    const [byBarcode] = await lookup(`q=${barcode(1000)}`);
    expect(byBarcode).toMatchObject({
      sku: sku(0),
      unitPrice: '100.00',
      availableStock: 7,
    });
    expect(await lookup(`q=${sku(42)}`)).toHaveLength(1);
    expect(await lookup(`categoryId=${categoryId}`)).toHaveLength(100);
    await api('get', '/pos/products/lookup').expect(400);

    // A finished import cannot run twice.
    await api('post', `/admin/imports/products/${job.id}/confirm`).expect(409);
  });

  it('2: updates or skips an existing code, without touching empty cells', async () => {
    const before = await product(1);
    const change = { 'Ürün Kodu': sku(1), 'Perakende Fiyatı': 120, Stok: 3 };
    const skipped = await preview([change], { existing: 'skip' });
    expect(skipped.updateRows).toBe(0);
    await api('post', `/admin/imports/products/${skipped.id}/confirm`).expect(
      400,
    );

    const mixed = await confirm(
      await preview([change, row('skip-new')], { existing: 'skip' }),
    );
    expect(mixed.summary).toMatchObject({ created: 1, skipped: 1, updated: 0 });
    expect((await product(1)).inventories[0].quantity).toBe(7);

    const done = await confirm(await preview([change]));
    expect(done.summary).toMatchObject({ created: 0, updated: 1 });
    const after = await product(1);
    expect(after).toMatchObject({
      name: before.name,
      slug: before.slug,
      brandId,
      categoryId,
      metaTitle: before.metaTitle,
    });
    expect(after.prices.map((p) => p.price.toFixed(2))).toEqual(['120.00']);
    expect(after.inventories[0].quantity).toBe(3);
    expect(after.inventories[0].transactions).toHaveLength(2);
  });

  it('3: reports a barcode that belongs to another product', async () => {
    const job = await preview([row('dup', { Barkod: barcode(1000) })]);
    expect(job.invalidRows).toBe(1);
    expect(job.preview.rows[0].errors[0]).toContain(sku(0));
  });

  it('4: lets the user choose the missing category', async () => {
    const rows = [
      row('cat-1', { Kategori: '' }),
      row('cat-2', { Kategori: 'Böyle Kategori Yok' }),
      row('cat-3'),
    ];
    const job = await preview(rows);
    expect(job).toMatchObject({ validRows: 1, invalidRows: 2 });
    const categoryMap = Object.fromEntries(
      job.preview.unmatched.categories.map(({ key }) => [key, categoryId]),
    );
    const done = await confirm(await preview(rows, { categoryMap }));
    expect(done.summary).toMatchObject({ created: 3, failed: 0 });
  });

  it('5: does not sell a product without a price or closed for the POS', async () => {
    const job = await preview([row('free', { 'Perakende Fiyatı': '' })]);
    expect(job.preview.rows[0].warnings).toHaveLength(1);
    await confirm(job);
    const { id } = await product('free');
    expect((await lookup(`q=${sku('free')}`))[0].unitPrice).toBeNull();
    await sell(id).expect(400);

    const sellable = await product(2);
    await api('post', '/admin/products/bulk-edit', {
      productIds: [sellable.id],
      posEnabled: false,
    }).expect(201);
    expect((await lookup(`q=${sku(2)}`)).map((p) => p.sku)).not.toContain(
      sku(2),
    );
    const refused = await sell(sellable.id).expect(400);
    expect((refused.body as { message: string }).message).toContain(
      sellable.name,
    );
    await api('post', '/admin/products/bulk-edit', {
      productIds: [sellable.id],
      posEnabled: true,
    }).expect(201);
    await sell(sellable.id).expect(201);
    expect((await product(2)).inventories[0].quantity).toBe(6);
  });

  it('6, 9, 10: publishes only complete products and takes them down', async () => {
    const { id, slug } = await product(3);
    const publish = async (webEnabled: boolean) =>
      (
        await api('post', '/admin/products/bulk-web', {
          productIds: [id],
          webEnabled,
        }).expect(201)
      ).body as { updated: number; skipped: { missing: string[] }[] };
    const page = () => http().get(`/api/v1/products/${slug}`);
    const inList = async () =>
      (
        (
          await http().get(
            `/api/v1/products?category=merkez-kategori-${suffix}`,
          )
        ).body as { meta: { total: number } }
      ).meta.total;

    await page().expect(404);
    expect(await inList()).toBe(0);
    const refused = await publish(true);
    expect(refused.updated).toBe(0);
    expect(refused.skipped[0].missing).toEqual([
      'Ürün açıklaması',
      'Ürün görseli',
    ]);

    await api('patch', `/admin/products/${id}`, {
      description: 'Test açıklaması',
    }).expect(200);
    await api('post', `/admin/products/${id}/images`, {
      url: 'https://cdn.example.com/a.jpg',
      isPrimary: true,
    }).expect(201);
    expect(await publish(true)).toEqual({ updated: 1, skipped: [] });
    await page().expect(200);
    expect(await inList()).toBe(1);
    expect((await product(3)).publishedAt).not.toBeNull();

    // Web state does not depend on the POS and can only change through publishing.
    await api('patch', `/admin/products/${id}`, { webEnabled: false }).expect(
      400,
    );
    await publish(false);
    await page().expect(404);
    expect((await lookup(`q=${sku(3)}`))[0].sku).toBe(sku(3));
    await publish(true);
  });

  it('11, 12: shows price and stock changes in both clients', async () => {
    const { id, slug } = await product(3);
    await confirm(
      await preview([{ 'Ürün Kodu': sku(3), 'Perakende Fiyatı': 149.9 }]),
    );
    await api('post', '/admin/inventory/bulk', {
      productIds: [id, (await product(4)).id],
      operation: 'SET',
      quantity: 2,
    })
      .expect(201)
      .expect({ updated: 2, failed: [] });
    const web = (await http().get(`/api/v1/products/${slug}`)).body as {
      price: { amount: string };
      stock: { quantity: number };
    };
    const [pos] = await lookup(`q=${sku(3)}`);
    expect([web.price.amount, web.stock.quantity]).toEqual(['149.90', 2]);
    expect([pos.unitPrice, pos.availableStock]).toEqual(['149.90', 2]);

    const tooMuch = await api('post', '/admin/inventory/bulk', {
      productIds: [id],
      operation: 'DECREASE',
      quantity: 5,
    }).expect(201);
    expect(tooMuch.body).toMatchObject({
      updated: 0,
      failed: [{ productId: id }],
    });
  });

  it('13: gives the offline list without closed products', async () => {
    const closed = await product(5);
    expect((await posCatalog()).some((p) => p.id === closed.id)).toBe(true);
    await api('post', '/admin/products/bulk-status', {
      productIds: [closed.id],
      active: false,
    }).expect(201);
    const first = await api('get', '/pos/products/catalog?limit=1').expect(200);
    expect(first.body).toMatchObject({
      items: [{}],
      nextCursor: (first.body as { items: PosProduct[] }).items[0].id,
    });
    const items = await posCatalog();
    expect(items.some((p) => p.id === closed.id)).toBe(false);
    expect(new Set(items.map((p) => p.id)).size).toBe(items.length);
    expect(items.find((p) => p.sku === sku(3))).toMatchObject({
      unitPrice: '149.90',
      availableStock: 2,
      category: { id: categoryId },
    });
  });

  it('edits brand, category and SEO of many products', async () => {
    const ids = [(await product(6)).id, (await product(7)).id];
    await prisma.product.update({
      where: { id: ids[0] },
      data: { metaTitle: 'Elle yazıldı' },
    });
    const other = await prisma.brand.create({
      data: { name: `Diğer ${suffix}`, slug: `diger-${suffix}` },
    });
    await api('post', '/admin/products/bulk-edit', {
      productIds: ids,
      brandId: other.id,
      seo: { title: '{kod} | {marka}' },
    }).expect(201);
    expect((await product(6)).metaTitle).toBe('Elle yazıldı');
    await api('post', '/admin/products/bulk-edit', {
      productIds: ids,
      seo: { title: '{kod} | {marka}', overwrite: true },
    }).expect(201);
    expect((await product(6)).metaTitle).toBe(`${sku(6)} | Diğer ${suffix}`);
    await api('post', '/admin/products/bulk-edit', { productIds: ids }).expect(
      400,
    );
  });

  it('keeps good rows when one fails and retries only the failed row', async () => {
    const job = await preview([
      row('ok'),
      row('clash', { Barkod: barcode(2000) }),
    ]);
    const blocker = await product(8);
    await prisma.product.update({
      where: { id: blocker.id },
      data: { barcode: String(barcode(2000)) },
    });
    const partial = await confirm(job);
    expect(partial).toMatchObject({
      status: 'PARTIAL',
      summary: { created: 1, failed: 1 },
      errorRows: [
        { rowNumber: 3, errors: ['Barkod başka bir üründe kullanılıyor'] },
      ],
    });
    await prisma.product.update({
      where: { id: blocker.id },
      data: { barcode: null },
    });
    const retried = await confirm(job);
    expect(retried).toMatchObject({
      status: 'COMPLETED',
      summary: { created: 2, failed: 0 },
      errorRows: [],
    });
  });

  it('keeps stock reserved by orders', async () => {
    const { id } = await product(9);
    await prisma.inventory.update({
      where: {
        productId_warehouseId: {
          productId: id,
          warehouseId: FIRST_WAREHOUSE_ID,
        },
      },
      data: { reservedQuantity: 4 },
    });
    const done = await confirm(
      await preview([{ 'Ürün Kodu': sku(9), Stok: 1 }]),
    );
    expect(done).toMatchObject({ status: 'FAILED', summary: { failed: 1 } });
    expect((await product(9)).inventories[0].quantity).toBe(7);
  });

  it('does not add the same file twice when both previews came first', async () => {
    const rows = [
      {
        ...row('x'),
        'Ürün Kodu': '',
        'Ürün Adı': `Kodsuz Ürün ${suffix}`,
      },
    ];
    const first = await preview(rows);
    const second = await preview(rows);
    expect((await confirm(first)).summary.created).toBe(1);
    const repeated = await confirm(second);
    expect(repeated).toMatchObject({ status: 'FAILED' });
    expect(repeated.errorRows[0].errors[0]).toContain('Aynı adlı ürün');
    expect(
      await prisma.product.count({ where: { name: `Kodsuz Ürün ${suffix}` } }),
    ).toBe(1);
  });

  it('finds an exact code among many names and Turkish capitals', async () => {
    const code = `ZZKOD${suffix}`;
    await confirm(
      await preview([
        ...Array.from({ length: 30 }, (_, i) =>
          row(`name-${i}`, { 'Ürün Adı': `Aday ${i} ${code}` }),
        ),
        row('exact', { 'Ürün Kodu': code, 'Ürün Adı': `ZZZ Son ${suffix}` }),
        row('isik', { 'Ürün Adı': `IŞIK KAYNAĞI ${suffix}` }),
        row('isitici', { 'Ürün Adı': `Isıtıcı ${suffix}` }),
      ]),
    );
    const found = await lookup(`q=${code.toLowerCase()}`);
    expect(found[0].sku).toBe(code);
    expect(new Set(found.map((p) => p.id)).size).toBe(found.length);
    const byName = async (name: string) =>
      (await lookup(`q=${encodeURIComponent(`${name} ${suffix}`)}`)).map(
        (p) => p.sku,
      );
    expect(await byName('ışık kaynağı')).toEqual([sku('isik')]);
    expect(await byName('ısıtıcı')).toEqual([sku('isitici')]);
  });

  it('keeps price types apart and still sells and returns', async () => {
    await confirm(
      await preview([
        row('types', {
          'Perakende Fiyatı': 100,
          'Toptan Fiyatı': 80,
          'Kurumsal Fiyatı': 70,
        }),
      ]),
    );
    const { id } = await product('types');
    const customer = async (userType: UserType) =>
      (
        await prisma.user.create({
          data: {
            email: `${userType.toLowerCase()}.${suffix}@example.com`,
            passwordHash: 'x',
            firstName: 'Test',
            lastName: 'Müşteri',
            userType,
          },
        })
      ).id;
    const price = async (customerId?: string) =>
      (
        await lookup(
          `q=${sku('types')}${customerId ? `&customerId=${customerId}` : ''}`,
        )
      )[0].unitPrice;
    expect(await price()).toBe('100.00');
    expect(await price(await customer(UserType.INDIVIDUAL))).toBe('100.00');
    expect(await price(await customer(UserType.CORPORATE))).toBe('70.00');
    expect((await posCatalog()).find((p) => p.id === id)?.unitPrice).toBe(
      '100.00',
    );

    const sale = (await sell(id).expect(201)).body as {
      id: string;
      items: { id: string }[];
    };
    expect((await lookup(`q=${sku('types')}`))[0].availableStock).toBe(6);
    // Closed later: no new sale, but the earlier one can be returned.
    await confirm(
      await preview([{ 'Ürün Kodu': sku('types'), Aktif: 'Hayır' }]),
    );
    expect(await lookup(`q=${sku('types')}`)).toEqual([]);
    await sell(id).expect(400);
    await api('post', `/pos/sales/${sale.id}/returns`, {
      items: [{ saleItemId: sale.items[0].id, quantity: 1 }],
    }).expect(201);
    expect((await product('types')).inventories[0].quantity).toBe(7);
  });

  const upload = async (kind: 'prices' | 'stock', rows: Row[]) => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows));
    const res = await http()
      .post(`/api/v1/admin/imports/${kind}/preview`)
      .set('Authorization', `Bearer ${token}`)
      .attach(
        'file',
        XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
        'a.xlsx',
      )
      .expect(201);
    return res.body as Job;
  };
  const statuses = async (jobId: string) =>
    (
      await prisma.importRowResult.findMany({
        where: { jobId },
        orderBy: { rowNumber: 'asc' },
      })
    ).map((r) => r.status);

  it('creates all missing brands in one request and keeps existing ones', async () => {
    const brands = [
      { name: 'Toplu Bir', slug: `toplu-bir-${Date.now()}` },
      { name: 'Toplu İki', slug: `toplu-iki-${Date.now()}` },
    ];
    const create = (list: object[]) =>
      api('post', '/admin/brands/bulk').send({ brands: list });
    const first = await create(brands).expect(201);
    expect(first.body).toHaveLength(2);
    const again = await create([{ ...brands[0], name: 'Başka ad' }]);
    expect(again.body).toMatchObject([{ name: 'Toplu Bir' }]);
    await create([{ name: 'x', slug: 'Geçersiz Slug' }]).expect(400);
    await http().post('/api/v1/admin/brands/bulk').send({ brands }).expect(401);
  });

  it('P0: the same file twice updates, and adds no stock movement', async () => {
    const rows = [row('twice-1', { Barkod: barcode(3001) }), row('twice-2')];
    expect((await confirm(await preview(rows))).summary.created).toBe(2);
    const before = await product('twice-1');
    const again = await confirm(await preview(rows));
    expect(again.summary).toMatchObject({ created: 0, updated: 2, failed: 0 });
    const after = await product('twice-1');
    expect(after.id).toBe(before.id);
    expect(after.prices).toHaveLength(1);
    expect(after.inventories[0].transactions).toHaveLength(1);
  });

  it('P0: of parallel requests for one job a single one runs', async () => {
    const job = await preview(
      Array.from({ length: 300 }, (_, i) => row(`par-${i}`)),
    );
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        api('post', `/admin/imports/products/${job.id}/confirm`),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([
      201, 409, 409, 409, 409,
    ]);
    const made = await prisma.product.findMany({
      where: { sku: { startsWith: sku('par-') } },
      include: {
        inventories: { include: { transactions: true } },
        prices: true,
      },
    });
    expect(made).toHaveLength(300);
    expect(
      made.every(
        (p) =>
          p.prices.length === 1 && p.inventories[0]?.transactions.length === 1,
      ),
    ).toBe(true);
  });

  it('P0: two files with one barcode at the same time keep it unique', async () => {
    const jobs = [
      await preview([row('race-a', { Barkod: barcode(3100) })]),
      await preview([row('race-b', { Barkod: barcode(3100) })]),
    ];
    const done = await Promise.all(jobs.map(confirm));
    expect(done.map((d) => d.summary.created).sort()).toEqual([0, 1]);
    expect(done.flatMap((d) => d.errorRows)[0].errors).toEqual([
      'Barkod başka bir üründe kullanılıyor',
    ]);
  });

  it('P0: resumes an import cut off half way, only after it is stale', async () => {
    const job = await preview([row('cut-1'), row('cut-2'), row('cut-3')]);
    // What a crash leaves: the first row written, the job still running.
    await confirm(await preview([row('cut-1')]));
    const [first] = await prisma.importRowResult.findMany({
      where: { jobId: job.id },
      orderBy: { rowNumber: 'asc' },
    });
    await prisma.importRowResult.update({
      where: { id: first.id },
      data: { status: 'CREATED' },
    });
    const startedAt = (minutes: number) =>
      prisma.importJob.update({
        where: { id: job.id },
        data: {
          status: 'PROCESSING',
          startedAt: new Date(Date.now() - minutes * 60_000),
        },
      });
    await startedAt(1);
    await api('post', `/admin/imports/products/${job.id}/confirm`).expect(409);
    await startedAt(20);
    const done = await confirm(job);
    expect(done).toMatchObject({
      status: 'COMPLETED',
      summary: { created: 3, failed: 0 },
    });
    expect((await product('cut-1')).inventories[0].transactions).toHaveLength(
      1,
    );
  });

  it('P0: writes nothing of a row that fails', async () => {
    const job = await preview([
      { 'Ürün Kodu': sku(10), 'Perakende Fiyatı': 55, Stok: 2 },
    ]);
    const { id } = await product(10);
    await prisma.inventory.update({
      where: {
        productId_warehouseId: {
          productId: id,
          warehouseId: FIRST_WAREHOUSE_ID,
        },
      },
      data: { reservedQuantity: 5 },
    });
    const failed = await confirm(job);
    expect(failed.errorRows[0].errors[0]).toContain('ayrılmış miktardan (5)');
    const after = await product(10);
    expect(after.prices[0].price.toFixed(2)).toBe('100.00');
    expect(after.inventories[0].quantity).toBe(7);
    expect(after.inventories[0].transactions).toHaveLength(1);
  });

  it('P0: does not bring back a product deleted since the preview', async () => {
    await confirm(await preview([row('gone')]));
    const job = await preview([row('gone')]);
    await prisma.product.update({
      where: { sku: sku('gone') },
      data: { sku: sku('renamed') },
    });
    expect((await confirm(job)).errorRows[0].errors[0]).toContain(
      'önizlemeden sonra',
    );
  });

  it('P0: explains bad numbers and returns the rows as Excel', async () => {
    const job = await preview([
      row('bad-1', { 'Perakende Fiyatı': 'abc' }),
      row('bad-2', { Stok: '3,7' }),
      row('bad-3', { 'Perakende Fiyatı': '1.250' }),
      row('good'),
    ]);
    expect(job.preview.rows.map((r) => r.errors[0])).toEqual([
      'Perakende fiyatı sayı değil: "abc"',
      'Stok tam sayı olmalı: "3,7"',
      'Perakende fiyatı belirsiz, binlik ayırıcı kullanmayın: "1.250"',
      undefined,
    ]);
    const done = await confirm(job);
    expect(done).toMatchObject({
      status: 'COMPLETED',
      summary: { created: 1, failed: 3, invalid: 3 },
    });
    const file = await http()
      .get(`/api/v1/admin/imports/${job.id}/errors.xlsx`)
      .set('Authorization', `Bearer ${token}`)
      .buffer()
      .parse((res, callback) => {
        const parts: Buffer[] = [];
        res.on('data', (part: Buffer) => parts.push(part));
        res.on('end', () => callback(null, Buffer.concat(parts)));
      })
      .expect(200);
    const book = XLSX.read(file.body as Buffer);
    const sheet = XLSX.utils.sheet_to_json<Row>(
      book.Sheets[book.SheetNames[0]],
    );
    expect(sheet).toHaveLength(3);
    expect(sheet[0]).toMatchObject({
      'Ürün Kodu': sku('bad-1'),
      'Perakende Fiyatı': 'abc',
    });
    const fixed = sheet.map((r) => ({
      ...r,
      'Perakende Fiyatı': 10,
      Stok: 1,
    }));
    expect((await confirm(await preview(fixed))).summary.created).toBe(3);
    await http().get(`/api/v1/admin/imports/${job.id}/errors.xlsx`).expect(401);
  });

  it('P0: applies stock and price files once, row by row', async () => {
    const { id } = await product(11);
    const stock = await upload('stock', [
      { 'Ürün Kodu': sku(11), Miktar: 5, İşlem: 'Artır' },
      { 'Ürün Kodu': sku(12), Miktar: 6, İşlem: 'Azalt' },
    ]);
    await prisma.inventory.update({
      where: {
        productId_warehouseId: {
          productId: (await product(12)).id,
          warehouseId: FIRST_WAREHOUSE_ID,
        },
      },
      data: { reservedQuantity: 3 },
    });
    const run = () => api('post', `/admin/imports/stock/${stock.id}/confirm`);
    const both = await Promise.all([run(), run()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await statuses(stock.id)).toEqual(['UPDATED', 'FAILED']);
    const quantity = async (key: number) =>
      (await product(key)).inventories[0].quantity;
    expect(await quantity(11)).toBe(12);

    await prisma.inventory.update({
      where: {
        productId_warehouseId: {
          productId: (await product(12)).id,
          warehouseId: FIRST_WAREHOUSE_ID,
        },
      },
      data: { reservedQuantity: 0 },
    });
    expect((await run().expect(201)).body).toMatchObject({
      status: 'COMPLETED',
      summary: { updated: 2, failed: 0 },
    });
    expect([await quantity(11), await quantity(12)]).toEqual([12, 1]);
    await run().expect(409);
    expect(
      await prisma.inventoryTransaction.count({ where: { productId: id } }),
    ).toBe(2);

    const prices = await upload('prices', [
      { 'Ürün Kodu': sku(11), 'Fiyat Tipi': 'Perakende', Fiyat: 130 },
    ]);
    await api('post', `/admin/imports/prices/${prices.id}/confirm`).expect(201);
    await api('post', `/admin/imports/prices/${prices.id}/confirm`).expect(409);
    expect((await lookup(`q=${sku(11)}`))[0]).toMatchObject({
      unitPrice: '130.00',
      availableStock: 12,
    });
  });

  it('14: imports 5000 rows within a normal request time', async () => {
    const rows = Array.from({ length: 5000 }, (_, i) =>
      row(`big-${i}`, { Barkod: barcode(10000 + i) }),
    );
    let start = Date.now();
    const job = await preview(rows);
    const previewMs = Date.now() - start;
    start = Date.now();
    const created = await confirm(job);
    const createMs = Date.now() - start;
    const again = await preview(
      rows.map((r) => ({ ...r, 'Perakende Fiyatı': 110, Stok: 8 })),
    );
    start = Date.now();
    const updated = await confirm(again);
    const updateMs = Date.now() - start;
    start = Date.now();
    const offline = await posCatalog();
    const catalogMs = Date.now() - start;
    console.log({ previewMs, createMs, updateMs, catalogMs });
    expect(created.summary.created).toBe(5000);
    expect(updated.summary.updated).toBe(5000);
    expect(offline.length).toBeGreaterThan(5000);
    expect(previewMs + createMs).toBeLessThan(30_000);
  }, 180_000);
});
