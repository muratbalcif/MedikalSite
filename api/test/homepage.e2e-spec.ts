import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AdminRoleCode, PriceType, UserType } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { AdminService } from '../src/modules/admin/admin.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { PriceService } from '../src/modules/pricing/pricing.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';
import { webReady } from './web-ready';

type Section = {
  id: string;
  type: string;
  title: string | null;
  config: Record<string, unknown>;
  showOnMobile: boolean;
  data: {
    products?: { id: string; price: { amount: string } | null }[];
    categories?: { id: string; productCount?: number }[];
    banners?: { id: string; href: string | null }[];
    items?: { title: string; href: string }[];
  };
};

describe('Homepage CMS (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let prices: PriceService;
  let adminToken: string;
  let userToken: string;
  let userId: string;
  let parentId: string;
  let childSlug: string;
  let productIds: string[];
  let campaignId: string;
  const suffix = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const http = () => request(app.getHttpServer());
  const admin = (
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
    body?: object,
  ) =>
    http()
      [method](`/api/v1/admin/homepage${path}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(body);
  const published = async (token?: string) => {
    const call = http().get('/api/v1/homepage');
    if (token) void call.set('Authorization', `Bearer ${token}`);
    const res = await call.expect(200);
    return res.body as { sections: Section[]; seo: Record<string, string> };
  };
  const addSection = async (body: object) =>
    (await admin('post', '/sections', body).expect(201)).body as Section;
  const publish = () => admin('post', '/publish').expect(201);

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
    prices = app.get(PriceService);
    const auth = app.get(AuthService);
    const adminService = app.get(AdminService);
    await adminService.ensureRbacCatalog();
    await prisma.homepage.deleteMany();

    const register = (name: string) =>
      auth.register({
        email: `home.${name}.${suffix}@example.com`,
        password: 'Password123!',
        firstName: 'Home',
        lastName: name,
        userType: UserType.INDIVIDUAL,
      });
    const user = await register('user');
    userToken = user.accessToken;
    userId = user.user.id;
    const adminUser = await register('admin');
    await adminService.assignRoleToUser(
      adminUser.user.id,
      AdminRoleCode.SUPER_ADMIN,
    );
    adminToken = (
      await auth.login({
        email: `home.admin.${suffix}@example.com`,
        password: 'Password123!',
      })
    ).accessToken;

    const brand = await prisma.brand.create({
      data: { name: 'Home Brand', slug: `home-brand-${suffix}` },
    });
    const parent = await prisma.category.create({
      data: { name: 'Home Parent', slug: `home-parent-${suffix}` },
    });
    parentId = parent.id;
    childSlug = `home-child-${suffix}`;
    const child = await prisma.category.create({
      data: { name: 'Home Child', slug: childSlug, parentId },
    });
    productIds = [];
    for (const [index, price] of ['100.00', '300.00', '200.00'].entries()) {
      const product = await prisma.product.create({
        data: {
          sku: `HOME-${suffix}-${index}`,
          name: `Home Product ${index}`,
          slug: `home-product-${suffix}-${index}`,
          brandId: brand.id,
          categoryId: child.id,
          vatRate: 20,
          ...webReady,
          prices: { create: { type: PriceType.RETAIL, price } },
        },
      });
      productIds.push(product.id);
    }
    const campaign = await prisma.campaign.create({
      data: {
        name: 'Home Campaign',
        slug: `home-campaign-${suffix}`,
        type: 'PERCENTAGE',
        startsAt: new Date(Date.now() - day),
        endsAt: new Date(Date.now() + day),
      },
    });
    campaignId = campaign.id;
  });

  afterAll(async () => {
    await prisma.homepage.deleteMany();
    await app.close();
  });

  it('serves a starter page before anything is published', async () => {
    const page = await published();
    expect(page.sections[0].type).toBe('HERO_BANNER');
    expect(page.seo.title).toBeTruthy();
    expect(await prisma.homepage.count()).toBe(0);
  });

  it('is closed to guests and customers', async () => {
    await http().get('/api/v1/admin/homepage').expect(401);
    await http()
      .post('/api/v1/admin/homepage/publish')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
    await http().get('/api/v1/homepage/preview').expect(404);
    await http()
      .get('/api/v1/homepage/preview')
      .set('x-preview-token', userToken)
      .expect(404);
  });

  it('keeps draft edits private until publish, previewing them by token', async () => {
    await publish();
    const section = await addSection({
      type: 'PRODUCT_CAROUSEL',
      title: 'Elle seçilenler',
      config: {
        source: 'MANUAL',
        productIds: [productIds[2], productIds[0], productIds[1]],
      },
    });
    expect((await published()).sections.map((s) => s.id)).not.toContain(
      section.id,
    );
    const state = await admin('get', '').expect(200);
    expect(state.body).toMatchObject({ hasUnpublishedChanges: true });

    const { body: preview } = await admin('post', '/preview-token').expect(201);
    const { token } = preview as { token: string };
    const draft = await http()
      .get('/api/v1/homepage/preview')
      .set('x-preview-token', token)
      .expect(200);
    expect(
      (draft.body as { sections: Section[] }).sections.map((s) => s.id),
    ).toContain(section.id);
    // A preview token is not a login.
    await http()
      .get('/api/v1/admin/homepage')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    await publish();
    const live = (await published()).sections.find((s) => s.id === section.id);
    expect(live?.data.products?.map((p) => p.id)).toEqual([
      productIds[2],
      productIds[0],
      productIds[1],
    ]);
    expect((await admin('get', '')).body).toMatchObject({
      hasUnpublishedChanges: false,
    });
  });

  it('rejects bad configs, unknown ids, bad dates and bad types', async () => {
    const post = (body: object) => admin('post', '/sections', body).expect(400);
    await post({ type: 'NOPE' });
    await post({ type: 'PRODUCT_GRID', config: { limit: 999 } });
    await post({
      type: 'HERO_BANNER',
      config: { buttonUrl: 'javascript:alert(1)' },
    });
    await post({
      type: 'PRODUCT_GRID',
      config: { source: 'MANUAL', productIds: [campaignId] },
    });
    await post({
      type: 'HTML_CONTENT',
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() - day).toISOString(),
    });
  });

  it('includes subcategory products, counts them and sorts by price', async () => {
    const shelf = await addSection({
      type: 'PRODUCT_GRID',
      config: {
        source: 'CATEGORY',
        categoryId: parentId,
        sortBy: 'PRICE_DESC',
      },
    });
    const grid = await addSection({
      type: 'CATEGORY_GRID',
      config: { categoryIds: [parentId], showProductCount: true },
    });
    await publish();
    const { sections } = await published();
    const find = (id: string) => sections.find((s) => s.id === id)!;
    expect(find(shelf.id).data.products?.map((p) => p.price?.amount)).toEqual([
      '300.00',
      '200.00',
      '100.00',
    ]);
    expect(find(grid.id).data.categories).toEqual([
      expect.objectContaining({ id: parentId, productCount: 3 }),
    ]);
  });

  it('applies visibility flags and date windows', async () => {
    const make = (extra: object) =>
      addSection({ type: 'HTML_CONTENT', config: { html: 'x' }, ...extra });
    const past = new Date(Date.now() - day).toISOString();
    const future = new Date(Date.now() + day).toISOString();
    const [off, scheduled, expired, desktopOnly, running] = [
      await make({ isActive: false }),
      await make({ startsAt: future }),
      await make({ endsAt: past }),
      await make({ showOnMobile: false }),
      await make({ startsAt: past, endsAt: future }),
    ];
    await publish();
    const { sections } = await published();
    const ids = sections.map((s) => s.id);
    for (const hidden of [off, scheduled, expired]) {
      expect(ids).not.toContain(hidden.id);
    }
    expect(ids).toContain(running.id);
    expect(sections.find((s) => s.id === desktopOnly.id)?.showOnMobile).toBe(
      false,
    );
  });

  it('duplicates, reorders and deletes sections', async () => {
    const list = async () =>
      ((await admin('get', '/sections').expect(200)).body as Section[]).map(
        (s) => s.id,
      );
    const before = await list();
    const copy = (
      await admin('post', `/sections/${before[0]}/duplicate`).expect(201)
    ).body as Section;
    expect((await list()).slice(0, 2)).toEqual([before[0], copy.id]);

    const reversed = (await list()).reverse();
    await admin('patch', '/sections/reorder', { ids: reversed }).expect(200);
    expect(await list()).toEqual(reversed);
    await admin('patch', '/sections/reorder', {
      ids: reversed.slice(1),
    }).expect(400);

    await admin('delete', `/sections/${copy.id}`).expect(200);
    expect(await list()).not.toContain(copy.id);
  });

  it('restores an older revision as draft, then live', async () => {
    const versions = async () =>
      (await admin('get', '/revisions').expect(200)).body as {
        id: string;
        version: number;
        status: string;
      }[];
    await publish();
    const target = (await versions())[0];
    const original = (await published()).sections.map((s) => s.id);

    const extra = await addSection({ type: 'HTML_CONTENT', title: 'Geçici' });
    await publish();
    expect((await published()).sections.map((s) => s.id)).toContain(extra.id);

    await admin('post', `/revisions/${target.id}/restore`, {}).expect(201);
    expect((await published()).sections.map((s) => s.id)).toContain(extra.id);

    await admin('post', `/revisions/${target.id}/restore`, {
      publish: true,
    }).expect(201);
    expect((await published()).sections.map((s) => s.id)).toEqual(original);

    const draft = await admin('post', '/draft').expect(201);
    expect(draft.body).toMatchObject({ status: 'DRAFT' });
    expect(
      (await versions()).filter((v) => v.status === 'PUBLISHED'),
    ).toHaveLength(1);
  });

  it('survives concurrent publishes with one live revision', async () => {
    const results = await Promise.all([1, 2, 3].map(() => publish()));
    const numbers = results.map((r) => (r.body as { version: number }).version);
    expect(new Set(numbers).size).toBe(3);
    expect(
      await prisma.homepageRevision.count({ where: { status: 'PUBLISHED' } }),
    ).toBe(1);
  });

  it('saves SEO and settings in the draft and publishes them', async () => {
    const settings = { phone: '0324 000 00 00', whatsapp: '905320000000' };
    await admin('patch', '', {
      seo: { title: 'Yeni başlık' },
      settings,
    }).expect(200);
    await admin('patch', '', { settings: { whatsapp: 'abc' } }).expect(400);
    expect((await published()).seo.title).not.toBe('Yeni başlık');
    await publish();
    expect((await published()).seo.title).toBe('Yeni başlık');
    const res = await http().get('/api/v1/homepage/settings').expect(200);
    expect(res.body).toMatchObject(settings);
  });

  it('adds a category to a campaign and links the campaign from a promo card', async () => {
    await http()
      .post(`/api/v1/admin/campaigns/${campaignId}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: parentId, discountPercentage: '10.00' })
      .expect(201, { added: 3 });
    const promo = await addSection({
      type: 'PROMO_BANNER',
      config: { items: [{ linkType: 'CAMPAIGN', campaignId }] },
    });
    const discounted = await addSection({
      type: 'PRODUCT_CAROUSEL',
      config: { source: 'DISCOUNTED', sortBy: 'PRICE_ASC' },
    });
    await publish();
    const { sections } = await published();
    expect(sections.find((s) => s.id === promo.id)?.data.items).toEqual([
      expect.objectContaining({
        title: 'Home Campaign',
        href: `/campaigns/home-campaign-${suffix}`,
      }),
    ]);
    expect(
      sections
        .find((s) => s.id === discounted.id)
        ?.data.products?.find((p) => p.id === productIds[0]),
    ).toMatchObject({
      price: { amount: '90.00', discountPercentage: '10.00' },
      compareAtPrice: { amount: '100.00' },
    });
  });

  it('shows customer prices to that customer only', async () => {
    await prisma.customerPrice.create({
      data: { customerId: userId, productId: productIds[0], price: '55.00' },
    });
    const amount = (page: { sections: Section[] }) =>
      page.sections
        .flatMap((s) => s.data.products ?? [])
        .find((p) => p.id === productIds[0])?.price?.amount;
    expect(amount(await published(userToken))).toBe('55.00');
    expect(amount(await published())).toBe('90.00');
  });

  it('batch price resolution equals one-by-one resolution', async () => {
    await prisma.productPrice.createMany({
      data: [
        { productId: productIds[1], type: PriceType.CAMPAIGN, price: '150.00' },
        {
          productId: productIds[2],
          type: PriceType.WHOLESALE,
          price: '120.00',
        },
        // Expired and inactive rows must be ignored by both paths.
        {
          productId: productIds[2],
          type: PriceType.CORPORATE,
          price: '1.00',
          validTo: new Date(Date.now() - day),
        },
        {
          productId: productIds[0],
          type: PriceType.CAMPAIGN,
          price: '1.00',
          active: false,
        },
      ],
    });
    for (const context of [
      {},
      { customerId: userId, userType: UserType.INDIVIDUAL },
      { customerId: userId, userType: UserType.CORPORATE },
    ]) {
      const batch = await prices.resolvePricesForProducts(productIds, context);
      for (const id of productIds) {
        expect(batch.get(id)).toEqual(await prices.resolvePrice(id, context));
      }
    }
  });

  it('skips a section type the API no longer knows', async () => {
    const homepage = await prisma.homepage.findFirstOrThrow();
    await prisma.homepageSection.create({
      data: { homepageId: homepage.id, name: 'x', type: 'REMOVED_TYPE' },
    });
    await publish();
    expect((await published()).sections.length).toBeGreaterThan(0);
  });

  it('validates banner links', async () => {
    await http()
      .post('/api/v1/admin/banners')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'x',
        imageUrl: 'https://cdn.example.com/a.jpg',
        linkType: 'URL',
        linkValue: 'javascript:alert(1)',
      })
      .expect(400);
  });
});
