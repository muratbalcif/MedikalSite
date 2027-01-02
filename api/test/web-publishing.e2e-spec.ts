import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, UserType } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { webReady } from './web-ready';

type Item = { id: string; webStatus: string; webMissing: string[] };
type WebResult = {
  updated: number;
  skipped: { id: string; missing: string[] }[];
};

describe('Web publishing (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let customerToken: string;
  let brandId: string;
  let categoryId: string;
  const suffix = Date.now();
  const ids: Record<string, string> = {};
  const slug = (key: string) => `yayin-${suffix}-${key}`;
  const sku = (key: string) => `YAYIN-${suffix}-${key}`.toUpperCase();

  const http = () => request(app.getHttpServer());
  const api = (
    method: 'get' | 'post' | 'patch',
    path: string,
    body?: object,
    as = token,
  ) =>
    http()
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${as}`)
      .send(body);
  const bulkWeb = async (
    keys: string[],
    webEnabled: boolean,
    dryRun?: boolean,
  ) =>
    (
      await api('post', '/admin/products/bulk-web', {
        productIds: keys.map((key) => ids[key]),
        webEnabled,
        dryRun,
      }).expect(201)
    ).body as WebResult;
  const adminItem = async (key: string) =>
    (await api('get', `/admin/products/${ids[key]}`).expect(200)).body as Item;
  const adminList = async (filter: string) =>
    (
      (
        await api(
          'get',
          `/admin/products?limit=100&search=YAYIN-${suffix}&${filter}`,
        ).expect(200)
      ).body as { items: Item[] }
    ).items
      .map((item) => Object.keys(ids).find((key) => ids[key] === item.id))
      .sort();

  /** Every public list and page that can show the product. */
  const publicPlaces = async (
    key: string,
  ): Promise<Record<string, boolean>> => {
    const has = async (path: string) => {
      const res = await http().get(`/api/v1${path}`).expect(200);
      return res.text.includes(ids[key]);
    };
    const favorites = await api(
      'get',
      '/favorites',
      undefined,
      customerToken,
    ).expect(200);
    return {
      list: await has('/products?limit=100'),
      category: await has(`/categories/yayin-kategori-${suffix}/products`),
      brand: await has(`/products?brand=yayin-marka-${suffix}`),
      search: await has(`/products/search?q=${sku(key)}`),
      related: await has(`/products/${slug('anchor')}/related`),
      featured: await has('/products/featured?limit=50'),
      campaigns: await has('/products/campaigns?limit=50'),
      campaign: await has(`/campaigns/yayin-kampanya-${suffix}/products`),
      page: (await http().get(`/api/v1/products/${slug(key)}`)).status === 200,
      favorites: JSON.stringify(favorites.body).includes(ids[key]),
    };
  };
  const everywhere = (value: boolean) =>
    Object.fromEntries(
      [
        'list',
        'category',
        'brand',
        'search',
        'related',
        'featured',
        'campaigns',
        'campaign',
        'page',
        'favorites',
      ].map((place) => [place, value]),
    );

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
    const signUp = async (name: string) => {
      const credentials = {
        email: `${name}.${suffix}@example.com`,
        password: 'Password123!',
      };
      const { user } = await app.get(AuthService).register({
        ...credentials,
        firstName: 'Yayın',
        lastName: name,
        userType: UserType.INDIVIDUAL,
      });
      return { credentials, id: user.id };
    };
    const signIn = async (credentials: object) =>
      (
        (await http().post('/api/v1/auth/login').send(credentials)).body as {
          accessToken: string;
        }
      ).accessToken;
    const admin = await signUp('yonetici');
    await adminService.assignRoleToUser(admin.id, AdminRoleCode.SUPER_ADMIN);
    token = await signIn(admin.credentials);
    const customer = await signUp('musteri');
    customerToken = await signIn(customer.credentials);

    brandId = (
      await prisma.brand.create({
        data: { name: `Yayın Marka ${suffix}`, slug: `yayin-marka-${suffix}` },
      })
    ).id;
    categoryId = (
      await prisma.category.create({
        data: {
          name: `Yayın Kategori ${suffix}`,
          slug: `yayin-kategori-${suffix}`,
        },
      })
    ).id;
    const add = async (key: string, data: object = {}) => {
      const product = await prisma.product.create({
        data: {
          sku: sku(key),
          name: `Yayın Ürünü ${key}`,
          slug: slug(key),
          brandId,
          categoryId,
          vatRate: 10,
          ...webReady,
          webEnabled: false,
          isFeatured: true,
          inventories: { create: { quantity: 5 } },
          prices: { create: { type: 'RETAIL', price: 100 } },
          ...data,
        },
      });
      ids[key] = product.id;
    };
    await add('full');
    await add('full2');
    await add('anchor');
    await add('noimage', { images: undefined });
    await add('noprice', { prices: undefined });
    await add('expired', {
      prices: {
        create: { type: 'RETAIL', price: 100, validTo: new Date(2020, 1, 1) },
      },
    });
    await add('notext', { description: null, metaTitle: '' });
    await prisma.campaign.create({
      data: {
        name: 'Yayın Kampanyası',
        slug: `yayin-kampanya-${suffix}`,
        type: 'PERCENTAGE',
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 86_400_000),
        products: {
          create: Object.values(ids).map((productId) => ({
            productId,
            discountPercentage: 10,
          })),
        },
      },
    });
    await prisma.favorite.create({
      data: { userId: customer.id, productId: ids.full },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('keeps publishing endpoints closed to customers', async () => {
    const calls: ['get' | 'post' | 'patch', string, object?][] = [
      [
        'post',
        '/admin/products/bulk-web',
        { productIds: [], webEnabled: true },
      ],
      ['post', '/admin/products/images/match', { files: [] }],
      ['get', '/admin/products/slug?text=a'],
      ['patch', `/admin/products/${ids.full}/images/${ids.full}`, { alt: '' }],
    ];
    for (const [method, path, body] of calls) {
      await api(method, path, body, customerToken).expect(403);
    }
  });

  it('shows states and filters ready and incomplete products', async () => {
    expect(await adminItem('full')).toMatchObject({
      webStatus: 'READY',
      webMissing: [],
    });
    expect(await adminItem('notext')).toMatchObject({
      webStatus: 'DRAFT',
      webMissing: ['Ürün açıklaması', 'SEO başlığı'],
    });
    const incomplete = ['expired', 'noimage', 'noprice', 'notext'];
    const ready = ['anchor', 'full', 'full2'];
    expect(await adminList('webReady=false')).toEqual(incomplete);
    expect(await adminList('webReady=true')).toEqual(ready);
    expect(await adminList('webStatus=DRAFT')).toEqual(incomplete);
    expect(await adminList('webStatus=READY')).toEqual(ready);
    await api('get', '/admin/products?webStatus=YOK').expect(400);
  });

  it('checks first, then publishes only complete products', async () => {
    const keys = Object.keys(ids);
    const check = await bulkWeb(keys, true, true);
    expect(check.updated).toBe(3);
    expect((await adminItem('full')).webStatus).toBe('READY');
    await http()
      .get(`/api/v1/products/${slug('full')}`)
      .expect(404);

    const result = await bulkWeb(keys, true);
    expect(result).toEqual(check);
    const missing: unknown = Object.fromEntries(
      result.skipped.map((item) => [
        keys.find((key) => ids[key] === item.id),
        item.missing,
      ]),
    );
    expect(missing).toEqual({
      noimage: ['Ürün görseli'],
      noprice: ['Perakende satış fiyatı'],
      expired: ['Perakende satış fiyatı'],
      notext: ['Ürün açıklaması', 'SEO başlığı'],
    });
    expect((await adminItem('full')).webStatus).toBe('PUBLISHED');
    expect(await publicPlaces('full')).toEqual(everywhere(true));
    expect(await publicPlaces('noimage')).toEqual(everywhere(false));
  });

  it('hides a published product that loses required information', async () => {
    const image = await prisma.productImage.findFirstOrThrow({
      where: { productId: ids.full },
    });
    await prisma.productImage.delete({ where: { id: image.id } });
    expect(await publicPlaces('full')).toEqual(everywhere(false));
    expect(await adminItem('full')).toMatchObject({
      webStatus: 'PUBLISHED',
      webMissing: ['Ürün görseli'],
    });
    await prisma.productImage.create({ data: image });
    expect(await publicPlaces('full')).toEqual(everywhere(true));

    await api('patch', `/admin/products/${ids.full}`, {
      metaTitle: '   ',
    }).expect(200);
    expect((await publicPlaces('full')).page).toBe(false);
    await api('patch', `/admin/products/${ids.full}`, {
      metaTitle: 'Başlık',
    }).expect(200);
  });

  it('keeps the POS, web and global states apart', async () => {
    const inPos = async () =>
      (
        (await api('get', `/pos/products/lookup?q=${sku('full')}`).expect(200))
          .body as { sku: string }[]
      ).some((product) => product.sku === sku('full'));
    const setPos = (posEnabled: boolean) =>
      api('post', '/admin/products/bulk-edit', {
        productIds: [ids.full],
        posEnabled,
      }).expect(201);
    await setPos(false);
    expect([await inPos(), (await publicPlaces('full')).page]).toEqual([
      false,
      true,
    ]);
    await setPos(true);

    const removed = await bulkWeb(['full', 'full2'], false);
    expect(removed).toEqual({ updated: 2, skipped: [] });
    expect(await publicPlaces('full')).toEqual(everywhere(false));
    expect(await inPos()).toBe(true);
    expect((await adminItem('full')).webStatus).toBe('UNPUBLISHED');
    expect(await adminList('webStatus=UNPUBLISHED')).toEqual(['full', 'full2']);

    await bulkWeb(['full'], true);
    const setActive = (active: boolean) =>
      api('patch', `/admin/products/${ids.full}`, { active }).expect(200);
    await setActive(false);
    expect([await inPos(), (await publicPlaces('full')).page]).toEqual([
      false,
      false,
    ]);
    expect((await adminItem('full')).webStatus).toBe('PUBLISHED');
    await setActive(true);
    expect([await inPos(), (await publicPlaces('full')).page]).toEqual([
      true,
      true,
    ]);

    const logs = await prisma.auditLog.findMany({
      where: {
        action: { in: ['PRODUCT_PUBLISHED', 'PRODUCT_UNPUBLISHED'] },
        metadata: { path: ['productIds'], array_contains: [ids.full] },
      },
    });
    expect(logs).toHaveLength(3);
  });

  it('refuses a taken web address and suggests a free one', async () => {
    await api('patch', `/admin/products/${ids.full2}`, {
      slug: slug('full'),
    }).expect(409);
    await api('patch', `/admin/products/${ids.full2}`, {
      slug: 'Geçersiz Adres',
    }).expect(400);
    const check = async (text: string, exclude: string) =>
      (
        await api(
          'get',
          `/admin/products/slug?text=${encodeURIComponent(text)}&excludeId=${ids[exclude]}`,
        ).expect(200)
      ).body as { slug: string; available: boolean };
    expect(await check(slug('full'), 'full')).toEqual({
      slug: slug('full'),
      available: true,
    });
    expect(await check(slug('full'), 'full2')).toEqual({
      slug: `${slug('full')}-2`,
      available: false,
    });
    expect((await check(`Şeker Ölçüm ${suffix}`, 'full')).slug).toBe(
      `seker-olcum-${suffix}`,
    );
  });

  it('matches image files and never adds the same image twice', async () => {
    const hash = (n: number) => String(n).repeat(64);
    const match = async () =>
      (
        await api('post', '/admin/products/images/match', {
          files: [
            {
              filename: `${sku('noimage').toLowerCase()}.jpg`,
              contentHash: hash(1),
            },
            { filename: `${sku('noimage')}-2.png`, contentHash: hash(2) },
            { filename: 'bilinmeyen.jpg', contentHash: hash(3) },
          ],
        }).expect(201)
      ).body as { status: string; alt: string; products: { id: string }[] }[];
    const found = await match();
    expect(found.map((item) => item.status)).toEqual([
      'MATCHED',
      'MATCHED',
      'NOT_FOUND',
    ]);
    expect(found[1].alt).toBe('Yayın Ürünü noimage - 2');
    expect(found[0].products[0].id).toBe(ids.noimage);

    const register = (n: number, isPrimary: boolean) =>
      api('post', `/admin/products/${ids.noimage}/images`, {
        url: `https://cdn.example.com/${n}.jpg`,
        contentHash: hash(n),
        alt: found[n - 1].alt,
        isPrimary,
      });
    const first = (await register(1, false).expect(201)).body as {
      id: string;
      isPrimary: boolean;
    };
    expect(first.isPrimary).toBe(true);
    await register(1, true).expect(409);
    await register(2, true).expect(201);
    expect((await match()).map((item) => item.status)).toEqual([
      'DUPLICATE',
      'DUPLICATE',
      'NOT_FOUND',
    ]);

    const path = `/admin/products/${ids.noimage}/images/${first.id}`;
    const edited = await api('patch', path, { alt: ' Önden görünüm ' });
    expect(edited.body).toMatchObject({ alt: 'Önden görünüm' });
    await api('post', `${path}/primary`).expect(201);
    const images = await prisma.productImage.findMany({
      where: { productId: ids.noimage },
      orderBy: { sortOrder: 'asc' },
    });
    expect(images.map((image) => image.isPrimary)).toEqual([true, false]);
    expect(
      await prisma.auditLog.count({
        where: {
          entityId: first.id,
          action: {
            in: ['IMAGE_UPLOADED', 'IMAGE_UPDATED', 'IMAGE_PRIMARY_SET'],
          },
        },
      }),
    ).toBe(3);
    expect(await bulkWeb(['noimage'], true)).toEqual({
      updated: 1,
      skipped: [],
    });
  });
});
