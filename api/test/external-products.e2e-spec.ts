import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { ensureBaseCategories } from '../src/modules/imports/external-catalog';
import { ExternalProductsService } from '../src/modules/imports/external-products.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { webReady } from './web-ready';

type Row = {
  id: string;
  name: string;
  importStatus: string;
  importedProductId: string | null;
};

describe('External product import (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let adminToken: string;
  let userToken: string;
  let ownProductId: string;
  const suffix = Date.now();
  const source = `tedarikci-${suffix}`;
  const url = (n: number) => `https://supplier.example/${suffix}/urun-${n}`;
  const csv = [
    'Ürün Adı,Marka,Kategori,Kaynak URL,Ürün Kodu,Kaynak Fiyatı,Görsel URL',
    `Nitril Eldiven ${suffix},Yeni Marka ${suffix},Sarf Malzemeler > Test Eldiven ${suffix},${url(1)},EXT-${suffix}-1,"1.250,90",https://supplier.example/a.jpg`,
    `Aynı Ürün ${suffix},Başka Marka,Sarf Malzemeler,${url(2)},OWN-${suffix},50,`,
    `Markasız ${suffix},,Sarf Malzemeler,${url(3)},EXT-${suffix}-3,10,`,
    `Tekrar ${suffix},Yeni Marka ${suffix},Sarf Malzemeler,${url(1)}/?utm_source=x,,10,`,
    `Kimliksiz ${suffix},Yeni Marka ${suffix},Sarf Malzemeler,,,10,`,
  ].join('\n');

  const http = () => request(app.getHttpServer());
  const call = (
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
    token = adminToken,
  ) =>
    http()
      [method](`/api/v1/admin/external-products${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  const upload = () =>
    http()
      .post('/api/v1/admin/external-products/upload')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('source', source)
      .attach('file', Buffer.from(csv), 'urunler.csv');
  const rows = async () => {
    const res = await call('get', `?source=${source}&limit=100`).expect(200);
    return (res.body as { items: Row[] }).items;
  };
  const row = async (name: string) =>
    (await rows()).find((item) => item.name.startsWith(name))!;
  const ownProduct = () =>
    prisma.product.findUniqueOrThrow({
      where: { id: ownProductId },
      include: { prices: true, inventories: true },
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
    const auth = app.get(AuthService);
    const adminService = app.get(AdminService);
    await adminService.ensureRbacCatalog();
    await ensureBaseCategories(prisma);

    const account = async (name: string) => {
      const credentials = {
        email: `ext.${name}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const user = await auth.register({
        ...credentials,
        firstName: 'Ext',
        lastName: name,
        userType: UserType.INDIVIDUAL,
      });
      return { ...credentials, id: user.user.id };
    };
    const login = async (credentials: { email: string; password: string }) =>
      (
        (
          await http()
            .post('/api/v1/auth/login')
            .send({ email: credentials.email, password: credentials.password })
        ).body as { accessToken: string }
      ).accessToken;
    const manager = await account('manager');
    await adminService.assignRoleToUser(
      manager.id,
      AdminRoleCode.PRODUCT_MANAGER,
    );
    adminToken = await login(manager);
    userToken = await login(await account('user'));

    const brand = await prisma.brand.create({
      data: { name: `Mağaza ${suffix}`, slug: `magaza-${suffix}` },
    });
    const category = await prisma.category.findUniqueOrThrow({
      where: { slug: 'medikal-sarf-malzemeleri' },
    });
    const own = await prisma.product.create({
      data: {
        sku: `OWN-${suffix}`,
        name: 'Mağazanın ürünü',
        slug: `own-${suffix}`,
        brandId: brand.id,
        categoryId: category.id,
        vatRate: 10,
        ...webReady,
        prices: { create: { type: 'RETAIL', price: 99 } },
        inventories: { create: { quantity: 7 } },
      },
    });
    ownProductId = own.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('is closed to guests and customers', async () => {
    await http().get('/api/v1/admin/external-products').expect(401);
    await call('get', '', undefined, userToken).expect(403);
    await call('post', '/import', {}, userToken).expect(403);
  });

  it('stages a file once and sorts rows into statuses', async () => {
    const first = await upload().expect(201);
    expect(first.body).toMatchObject({
      total: 5,
      added: 3,
      alreadyKnown: 1,
      rejected: 1,
    });
    expect((await upload().expect(201)).body).toMatchObject({ added: 0 });
    expect((await row('Nitril')).importStatus).toBe('PENDING');
    expect(await row('Aynı')).toMatchObject({
      importStatus: 'DUPLICATE',
      importedProductId: ownProductId,
    });
    expect((await row('Markasız')).importStatus).toBe('FAILED');
  });

  it('imports drafts only and never writes to an existing product', async () => {
    const before = await ownProduct();
    const res = await call('post', '/import', { filter: { source } });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      imported: 1,
      duplicates: 0,
      failed: 0,
      remaining: 0,
    });
    const item = await row('Nitril');
    const product = await prisma.product.findUniqueOrThrow({
      where: { id: item.importedProductId! },
      include: {
        prices: true,
        inventories: true,
        images: true,
        brand: true,
        category: { include: { parent: true } },
      },
    });
    expect(product).toMatchObject({
      active: false,
      prices: [],
      images: [],
      description: null,
      inventories: [{ quantity: 0 }],
      brand: { active: false },
      category: {
        active: false,
        parent: { slug: 'medikal-sarf-malzemeleri' },
      },
    });
    await http().get(`/api/v1/products/${product.slug}`).expect(404);
    expect(await ownProduct()).toEqual(before);
  });

  it('creates one product when two admins import at the same time', async () => {
    const failed = await row('Markasız');
    await call('patch', `/${failed.id}`, {
      brand: `Yeni Marka ${suffix}`,
    }).expect(200);
    const count = await prisma.product.count();
    const body = { ids: [failed.id] };
    await Promise.all([
      call('post', '/import', body),
      call('post', '/import', body),
    ]);
    expect(await prisma.product.count()).toBe(count + 1);
    expect((await row('Markasız')).importStatus).toBe('IMPORTED');
    await call('patch', `/${failed.id}`, { name: 'Yeni ad' }).expect(409);
  });

  it('puts a product on sale only with a price set by an admin', async () => {
    const { id, importedProductId } = await row('Nitril');
    const approve = (body: object) => call('post', `/${id}/approve`, body);
    await approve({ price: '0', stock: 5, publishCatalog: true }).expect(400);
    await approve({ price: '149.90', stock: 5 }).expect(400);
    await approve({ price: '149.90', stock: 5, publishCatalog: true }).expect(
      201,
    );
    const product = await prisma.product.findUniqueOrThrow({
      where: { id: importedProductId! },
      include: { prices: true, inventories: true },
    });
    expect(product.active).toBe(true);
    expect(product.prices.map((p) => p.price.toFixed(2))).toEqual(['149.90']);
    expect(product.inventories[0]?.quantity).toBe(5);
    // Approval opens it for the POS; the web store needs its own publishing.
    expect(product).toMatchObject({ posEnabled: true, webEnabled: false });
    await http().get(`/api/v1/products/${product.slug}`).expect(404);
    await approve({ price: '1.00', stock: 0, publishCatalog: true }).expect(
      409,
    );
  });

  it('keeps names, order and visibility when categories are ensured again', async () => {
    const slug = 'cerrahi-malzemeler';
    await prisma.category.update({
      where: { slug },
      data: { name: 'Elle değişti', active: true, sortOrder: 3 },
    });
    const count = await prisma.category.count();
    await ensureBaseCategories(prisma);
    expect(await prisma.category.count()).toBe(count);
    expect(
      await prisma.category.findUniqueOrThrow({ where: { slug } }),
    ).toMatchObject({ name: 'Elle değişti', active: true, sortOrder: 3 });
  });

  it('reports the counts', async () => {
    const res = await call('get', `/report?source=${source}`).expect(200);
    expect(res.body).toEqual({
      mainCategories: 1,
      subCategories: 1,
      brands: 2,
      products: 3,
      pending: 0,
      imported: 2,
      duplicates: 1,
      failed: 0,
    });
  });

  it('handles more candidates than one batch', async () => {
    const service = app.get(ExternalProductsService);
    const big = `toplu-${suffix}`;
    await service.stage(
      big,
      Array.from({ length: 205 }, (_, i) => ({
        name: `Toplu ${suffix} ${i}`,
        brand: `Yeni Marka ${suffix}`,
        category: 'Sarf Malzemeler',
        sku: `BULK-${suffix}-${i}`,
      })),
    );
    const filter = { source: big };
    expect(await service.import({ filter })).toMatchObject({
      imported: 200,
      remaining: 5,
    });
    expect(await service.import({ filter })).toMatchObject({
      imported: 5,
      remaining: 0,
    });
  });
});
