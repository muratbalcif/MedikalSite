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

type Field = { id: string; key: string; name: string; type: string };
type Template = {
  id: string;
  name: string;
  active: boolean;
  categories: { id: string }[];
  fields: Field[];
};
type Result = {
  template: Template | null;
  inheritedFrom: string | null;
  attributes: {
    key: string;
    name: string;
    value: string;
    unit: string | null;
  }[];
};
type Job = {
  id: string;
  newRows: number;
  updateRows: number;
  preview: { rows: { errors: string[] }[] };
  summary: { created: number; updated: number; failed: number };
};

describe('Attribute templates (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  let customerToken: string;
  let brandId: string;
  const suffix = Date.now();
  const category: Record<string, string> = {};
  const product: Record<string, string> = {};
  const sku = (key: string) => `OZELLIK-${suffix}-${key}`.toUpperCase();

  const api = (
    method: 'get' | 'post' | 'put' | 'patch',
    path: string,
    body?: object,
    as = token,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Authorization', `Bearer ${as}`)
      .send(body);
  const attributes = async (key: string) =>
    (await api('get', `/admin/products/${product[key]}/attributes`).expect(200))
      .body as Result;
  const save = (key: string, rows: object[]) =>
    api('put', `/admin/products/${product[key]}/attributes`, {
      attributes: rows,
    });
  const shopAttributes = async (key: string) =>
    (
      (
        await request(app.getHttpServer())
          .get(`/api/v1/products/${sku(key).toLowerCase()}`)
          .expect(200)
      ).body as Result
    ).attributes.map(({ name, value, unit }) => [name, value, unit]);
  const importRows = async (rows: string[][]) =>
    (
      await request(app.getHttpServer())
        .post('/api/v1/admin/imports/attributes/preview')
        .set('Authorization', `Bearer ${token}`)
        .attach(
          'file',
          Buffer.from(
            [['Ürün Kodu', 'Özellik Adı', 'Değer', 'Birim'], ...rows]
              .map((row) => row.join(';'))
              .join('\n'),
          ),
          { filename: 'ozellik.csv', contentType: 'text/csv' },
        )
        .expect(201)
    ).body as Job;
  const confirm = async (job: Job) =>
    (
      await api('post', `/admin/imports/attributes/${job.id}/confirm`).expect(
        201,
      )
    ).body as Job;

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
        email: `ozellik-${name}-${suffix}@example.com`,
        password: 'Ozellik-Test-123!',
      };
      const user = await app.get(AuthService).register({
        ...credentials,
        firstName: 'Özellik',
        lastName: 'Test',
        userType: UserType.INDIVIDUAL,
      });
      return { id: user.user.id, credentials };
    };
    const login = async (credentials: object) =>
      (
        (await api('post', '/auth/login', credentials, '').expect(200))
          .body as { accessToken: string }
      ).accessToken;
    const admin = await signUp('admin');
    await adminService.assignRoleToUser(admin.id, AdminRoleCode.SUPER_ADMIN);
    token = await login(admin.credentials);
    customerToken = await login((await signUp('musteri')).credentials);

    brandId = (
      await prisma.brand.create({
        data: { name: `Özellik ${suffix}`, slug: `ozellik-marka-${suffix}` },
      })
    ).id;
    for (const slug of [
      'solunum-cihazi-aksesuarlari',
      'kulak-arkasi-isitme-cihazlari',
      'tansiyon-aletleri',
      'hasta-bezleri',
      'dizlik-dirseklik',
      'nebulizatorler',
      'oksijen-konsantratorleri',
      'medikal-sarf-malzemeleri',
    ]) {
      category[slug] = (
        await prisma.category.findUniqueOrThrow({ where: { slug } })
      ).id;
    }
    for (const [key, slug] of [
      ['kanul', 'solunum-cihazi-aksesuarlari'],
      ['isitme', 'kulak-arkasi-isitme-cihazlari'],
      ['tasinan', 'solunum-cihazi-aksesuarlari'],
    ]) {
      product[key] = (
        await prisma.product.create({
          data: {
            name: `${key} ${suffix}`,
            sku: sku(key),
            slug: sku(key).toLowerCase(),
            barcode: `${suffix}${key}`.slice(0, 20),
            brandId,
            categoryId: category[slug],
            vatRate: 10,
            ...webReady,
            prices: { create: { type: 'RETAIL', price: 100 } },
            inventories: { create: { quantity: 7 } },
          },
        })
      ).id;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it.each([
    ['solunum-cihazi-aksesuarlari', 'Oksijen ve Solunum Ürünleri'],
    ['kulak-arkasi-isitme-cihazlari', 'İşitme Cihazları'],
    ['tansiyon-aletleri', 'Medikal Ölçüm Cihazları'],
    ['hasta-bezleri', 'Hasta Bakım Ürünleri'],
    ['dizlik-dirseklik', 'Ortopedik Ürünler'],
    ['nebulizatorler', 'Oksijen ve Solunum Ürünleri'],
    ['oksijen-konsantratorleri', 'Oksijen Cihazları'],
    ['medikal-sarf-malzemeleri', 'Medikal Sarf Malzemeleri'],
  ])('%s uses "%s"', async (slug, name) => {
    const res = await api(
      'get',
      `/admin/attribute-templates/by-category/${category[slug]}`,
    ).expect(200);
    expect((res.body as Result).template?.name).toBe(name);
  });

  it('offers a nasal cannula and a hearing aid their own attributes, without values', async () => {
    const cannula = await attributes('kanul');
    expect(cannula.inheritedFrom).toBe('Solunum ve Oksijen Cihazları');
    expect(cannula.attributes).toEqual([]);
    const names = cannula.template?.fields.map((field) => field.name);
    expect(names).toContain('Hasta grubu');
    expect(names).not.toContain('Kanal sayısı');
    const hearing = await attributes('isitme');
    expect(hearing.inheritedFrom).toBeNull();
    expect(hearing.template?.fields.map((field) => field.name)).toContain(
      'Kanal sayısı',
    );
  });

  it('saves template and manual attributes and shows them in the shop', async () => {
    await save('kanul', [
      { key: 'urun_tipi', name: 'Ürün tipi', value: 'Nazal kanül' },
      { key: 'uzunluk', name: 'Uzunluk', value: '210', unit: 'cm' },
      { name: 'Renk kodu', value: '<b>Yeşil</b>' },
    ]).expect(200);
    const saved = await attributes('kanul');
    expect(saved.attributes.map((row) => row.key)).toEqual([
      'urun_tipi',
      'uzunluk',
      'renk_kodu',
    ]);
    expect(await shopAttributes('kanul')).toEqual([
      ['Ürün tipi', 'Nazal kanül', null],
      ['Uzunluk', '210', 'cm'],
      ['Renk kodu', '<b>Yeşil</b>', null],
    ]);
  });

  it('refuses wrong values and keeps what was stored', async () => {
    for (const rows of [
      [{ key: 'uzunluk', name: 'Uzunluk', value: 'uzun' }],
      [{ key: 'sterilite', name: 'Sterilite', value: 'Belki' }],
      [
        { name: 'Renk', value: 'Mavi' },
        { name: 'renk', value: 'Yeşil' },
      ],
      [{ name: 'Renk', value: '  ' }],
    ]) {
      await save('kanul', rows).expect(400);
    }
    expect((await attributes('kanul')).attributes).toHaveLength(3);
  });

  it('keeps attributes when the category changes and offers the new template', async () => {
    await save('tasinan', [
      { key: 'urun_tipi', name: 'Ürün tipi', value: 'Maske' },
      { key: 'hasta_grubu', name: 'Hasta grubu', value: 'Yetişkin, Çocuk' },
    ]).expect(200);
    await api('patch', `/admin/products/${product.tasinan}`, {
      categoryId: category['kulak-arkasi-isitme-cihazlari'],
    }).expect(200);
    const moved = await attributes('tasinan');
    expect(moved.template?.name).toBe('İşitme Cihazları');
    expect(moved.attributes.map((row) => row.value)).toEqual([
      'Maske',
      'Yetişkin, Çocuk',
    ]);
  });

  it('accepts older attributes without a key and clients that send only name and value', async () => {
    await prisma.productAttribute.deleteMany({
      where: { productId: product.isitme },
    });
    await prisma.productAttribute.create({
      data: {
        productId: product.isitme,
        name: 'Kanal sayısı',
        value: '16 kanal',
      },
    });
    expect((await attributes('isitme')).attributes[0].key).toBe('kanal_sayisi');
    await api('patch', `/admin/products/${product.isitme}`, {
      attributes: [
        { name: 'Kanal sayısı', value: '16 kanal', sortOrder: 0 },
        { name: 'Renk', value: 'Bej', sortOrder: 1 },
      ],
    }).expect(200);
    expect(await shopAttributes('isitme')).toHaveLength(2);
  });

  it('prefers the template of a subcategory, then the parent, then none', async () => {
    const [parent, child] = [
      await prisma.category.create({
        data: { name: `Üst ${suffix}`, slug: `ust-${suffix}` },
      }),
      await prisma.category.create({
        data: { name: `Alt ${suffix}`, slug: `alt-${suffix}` },
      }),
    ];
    await prisma.category.update({
      where: { id: child.id },
      data: { parentId: parent.id },
    });
    const of = async (id: string) =>
      (await api('get', `/admin/attribute-templates/by-category/${id}`))
        .body as Result;
    const body = (name: string, categoryIds: string[]) => ({
      name: `${name} ${suffix}`,
      active: true,
      categoryIds,
      fields: [
        { name: 'Boy', type: 'NUMBER', unit: 'cm' },
        { name: 'Sınıf', type: 'SELECT', options: ['A', 'B'], required: true },
      ],
    });
    expect((await of(child.id)).template).toBeNull();
    await api(
      'post',
      '/admin/attribute-templates',
      body('Üst', [parent.id]),
    ).expect(201);
    expect((await of(child.id)).template?.name).toBe(`Üst ${suffix}`);
    expect((await of(child.id)).inheritedFrom).toBe(`Üst ${suffix}`);

    const own = (
      await api(
        'post',
        '/admin/attribute-templates',
        body('Alt', [child.id]),
      ).expect(201)
    ).body as Template;
    expect((await of(child.id)).template?.name).toBe(`Alt ${suffix}`);

    // The same category cannot be given to a second template by accident.
    await api(
      'post',
      '/admin/attribute-templates',
      body('Çalan', [child.id]),
    ).expect(409);
    expect((await of(child.id)).template?.name).toBe(`Alt ${suffix}`);

    const [height, grade] = own.fields;
    const update = (change: object) =>
      api('put', `/admin/attribute-templates/${own.id}`, {
        name: own.name,
        active: true,
        categoryIds: [child.id],
        fields: [grade, { ...height, name: 'Uzunluk', active: false }].map(
          ({ id, name, type, ...field }: Field & { active?: boolean }) => ({
            id,
            name,
            type,
            active: field.active,
            options: type === 'SELECT' ? ['A', 'B'] : [],
          }),
        ),
        ...change,
      });
    const changed = (await update({}).expect(200)).body as Template;
    // Renaming keeps the key, so stored values still belong to the field.
    expect(changed.fields.map((field) => field.key)).toEqual(['sinif', 'boy']);
    expect((await of(child.id)).template?.fields).toHaveLength(1);
    await update({ active: false }).expect(200);
    expect((await of(child.id)).template?.name).toBe(`Üst ${suffix}`);
    await update({
      fields: [{ name: 'Sınıf', type: 'SELECT', options: [] }],
    }).expect(400);

    await prisma.product.update({
      where: { id: product.tasinan },
      data: { categoryId: child.id },
    });
    await save('tasinan', [{ name: 'Boy', value: '1,5' }]).expect(400);
    await save('tasinan', [
      { name: 'Boy', value: '1,5' },
      { name: 'Sınıf', value: 'A' },
    ]).expect(200);
    await prisma.product.update({
      where: { id: product.tasinan },
      data: { categoryId: category['hasta-bezleri'] },
    });
    await prisma.category.deleteMany({
      where: { id: { in: [child.id, parent.id] } },
    });
  });

  it('imports attributes from a spreadsheet once, and only what it names', async () => {
    const rows = [
      [sku('kanul'), 'UZUNLUK', '100', ''],
      [sku('kanul'), 'tek kullanımlık', 'evet', ''],
      [sku('kanul'), 'Sterilite', 'steril', ''],
      [sku('kanul'), 'Ağırlık', '20', 'g'],
      ['YOK-1', 'Uzunluk', '5', 'cm'],
      [sku('kanul'), 'Uzunluk', '7', 'cm'],
      [sku('kanul'), 'Malzeme', '', ''],
      [sku('kanul'), 'Hasta grubu', 'Kedi', ''],
    ];
    const first = await importRows(rows);
    expect([first.newRows, first.updateRows]).toEqual([3, 1]);
    expect(first.preview.rows.map((row) => row.errors.length)).toEqual([
      0, 0, 0, 0, 1, 1, 1, 1,
    ]);
    expect((await confirm(first)).summary).toMatchObject({
      created: 3,
      updated: 1,
      failed: 4,
    });
    const expected = [
      ['Ürün tipi', 'Nazal kanül', null],
      ['Uzunluk', '100', 'cm'],
      ['Sterilite', 'Steril', null],
      ['Tek kullanımlık', 'Evet', null],
      ['Renk kodu', '<b>Yeşil</b>', null],
      ['Ağırlık', '20', 'g'],
    ];
    expect(await shopAttributes('kanul')).toEqual(expected);

    const again = await importRows(rows);
    expect([again.newRows, again.updateRows]).toEqual([0, 4]);
    await confirm(again);
    expect(await shopAttributes('kanul')).toEqual(expected);
  });

  it('leaves barcode, price and stock alone', async () => {
    const stored = await prisma.product.findUniqueOrThrow({
      where: { id: product.kanul },
      include: { inventories: true, prices: true },
    });
    expect(stored.barcode).toBe(`${suffix}kanul`.slice(0, 20));
    expect(stored.inventories[0]?.quantity).toBe(7);
    expect(stored.prices.map((price) => Number(price.price))).toEqual([100]);
  });

  it('is closed to customers', async () => {
    const path = `/admin/products/${product.kanul}/attributes`;
    await api('get', path, undefined, customerToken).expect(403);
    await api('put', path, { attributes: [] }, customerToken).expect(403);
    await api(
      'get',
      '/admin/attribute-templates',
      undefined,
      customerToken,
    ).expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/admin/attribute-templates')
      .expect(401);
  });
});
