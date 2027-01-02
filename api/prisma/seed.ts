import {
  AdminRoleCode,
  PriceType,
  Prisma,
  PrismaClient,
  UserType,
} from '@prisma/client';
import * as argon2 from 'argon2';
import {
  ACCOUNTING_PERMISSION_CODES,
  ADMIN_PERMISSION_CODES,
  CUSTOMER_MANAGER_PERMISSION_CODES,
  ORDER_MANAGER_PERMISSION_CODES,
  POS_CASHIER_PERMISSION_CODES,
  PRODUCT_MANAGER_PERMISSION_CODES,
  SALES_PERMISSION_CODES,
  STOCK_MANAGER_PERMISSION_CODES,
} from '../src/modules/admin/constants/permissions';
import { ensureBaseCategories } from '../src/modules/imports/external-catalog';

const prisma = new PrismaClient();

async function assignRolePermissions(
  roleCode: AdminRoleCode,
  codes: readonly string[],
  permissionByCode: Map<string, { id: string }>,
): Promise<void> {
  const role = await prisma.adminRole.findUniqueOrThrow({
    where: { code: roleCode },
  });
  for (const code of codes) {
    const permission = permissionByCode.get(code);
    if (!permission) continue;
    await prisma.adminRolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: role.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: { roleId: role.id, permissionId: permission.id },
    });
  }
}

async function ensureRbacCatalog(): Promise<void> {
  for (const code of ADMIN_PERMISSION_CODES) {
    await prisma.adminPermission.upsert({
      where: { code },
      update: {},
      create: { code, description: code },
    });
  }

  for (const code of Object.values(AdminRoleCode)) {
    await prisma.adminRole.upsert({
      where: { code },
      update: {},
      create: { code, description: code },
    });
  }

  const permissions = await prisma.adminPermission.findMany();
  const permissionByCode = new Map(permissions.map((p) => [p.code, p]));

  const superAdmin = await prisma.adminRole.findUniqueOrThrow({
    where: { code: AdminRoleCode.SUPER_ADMIN },
  });
  for (const permission of permissions) {
    await prisma.adminRolePermission.upsert({
      where: {
        roleId_permissionId: {
          roleId: superAdmin.id,
          permissionId: permission.id,
        },
      },
      update: {},
      create: { roleId: superAdmin.id, permissionId: permission.id },
    });
  }

  await assignRolePermissions(
    AdminRoleCode.PRODUCT_MANAGER,
    PRODUCT_MANAGER_PERMISSION_CODES,
    permissionByCode,
  );
  await assignRolePermissions(
    AdminRoleCode.ORDER_MANAGER,
    ORDER_MANAGER_PERMISSION_CODES,
    permissionByCode,
  );
  await assignRolePermissions(
    AdminRoleCode.ACCOUNTING,
    ACCOUNTING_PERMISSION_CODES,
    permissionByCode,
  );
  await assignRolePermissions(
    AdminRoleCode.CUSTOMER_MANAGER,
    CUSTOMER_MANAGER_PERMISSION_CODES,
    permissionByCode,
  );
  await assignRolePermissions(
    AdminRoleCode.STOCK_MANAGER,
    STOCK_MANAGER_PERMISSION_CODES,
    permissionByCode,
  );
  await assignRolePermissions(
    AdminRoleCode.POS_CASHIER,
    POS_CASHIER_PERMISSION_CODES,
    permissionByCode,
  );
  await assignRolePermissions(
    AdminRoleCode.SALES,
    SALES_PERMISSION_CODES,
    permissionByCode,
  );
}

async function seedAdminWithRole(
  emailEnv: string,
  passwordEnv: string,
  roleCode: AdminRoleCode,
  firstName: string,
): Promise<void> {
  const email = process.env[emailEnv]?.trim().toLowerCase();
  const password = process.env[passwordEnv];
  if (!email || !password) {
    console.log(
      `Skipping ${roleCode} user seed (set ${emailEnv} and ${passwordEnv} to enable).`,
    );
    return;
  }
  if (password.length < 8) {
    throw new Error(`${passwordEnv} must be at least 8 characters`);
  }

  const passwordHash = await argon2.hash(password);
  const user = await prisma.user.upsert({
    where: { email },
    update: { passwordHash, firstName, lastName: 'Admin' },
    create: {
      email,
      passwordHash,
      firstName,
      lastName: 'Admin',
      userType: UserType.INDIVIDUAL,
    },
  });

  const role = await prisma.adminRole.findUniqueOrThrow({
    where: { code: roleCode },
  });
  const adminUser = await prisma.adminUser.upsert({
    where: { userId: user.id },
    update: {},
    create: { userId: user.id },
  });
  await prisma.adminUserRole.upsert({
    where: {
      adminUserId_roleId: { adminUserId: adminUser.id, roleId: role.id },
    },
    update: {},
    create: { adminUserId: adminUser.id, roleId: role.id },
  });
  console.log(`${roleCode} ensured for ${email}`);
}

async function seedAdmins(): Promise<void> {
  await seedAdminWithRole(
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
    AdminRoleCode.SUPER_ADMIN,
    'Super',
  );
  await seedAdminWithRole(
    'E2E_PRODUCT_MANAGER_EMAIL',
    'E2E_PRODUCT_MANAGER_PASSWORD',
    AdminRoleCode.PRODUCT_MANAGER,
    'PM',
  );
  await seedAdminWithRole(
    'E2E_ACCOUNTING_EMAIL',
    'E2E_ACCOUNTING_PASSWORD',
    AdminRoleCode.ACCOUNTING,
    'Acc',
  );
}

/** Creates the category when missing; an existing one keeps the admin's edits. */
async function ensureCategory(data: {
  name: string;
  slug: string;
  parentId?: string;
  sortOrder: number;
}) {
  return prisma.category.upsert({
    where: { slug: data.slug },
    update: {},
    create: { ...data, active: true },
  });
}

async function seedChildCategories(
  parentId: string,
  children: readonly (readonly [name: string, slug: string])[],
): Promise<void> {
  for (const [index, [name, slug]] of children.entries()) {
    await ensureCategory({
      name,
      slug,
      parentId,
      sortOrder: index + 1,
    });
  }
}

async function seedCatalog(): Promise<void> {
  const categories = [
    {
      name: 'Medikal Cihazlar',
      slug: 'medikal-cihazlar',
      sortOrder: 1,
      children: [
        ['Tansiyon Aletleri', 'tansiyon-aletleri'],
        ['Şeker Ölçüm Cihazları', 'seker-olcum-cihazlari'],
        ['Ateş Ölçerler', 'ates-olcerler'],
        ['Nebülizatörler', 'nebulizatorler'],
        ['Oksijen Cihazları', 'oksijen-cihazlari'],
      ] as const,
    },
    {
      name: 'Medikal Sarf Malzemeleri',
      slug: 'medikal-sarf-malzemeleri',
      sortOrder: 2,
      children: [
        ['Muayene Eldivenleri', 'muayene-eldivenleri'],
        ['Maskeler', 'maskeler'],
        ['Enjektör ve İğneler', 'enjektor-ve-igneler'],
        ['Pansuman Ürünleri', 'pansuman-urunleri'],
      ] as const,
    },
    {
      name: 'Ortopedi ve Hareket Desteği',
      slug: 'ortopedi-hareket-destegi',
      sortOrder: 3,
      children: [
        ['Tekerlekli Sandalyeler', 'tekerlekli-sandalyeler'],
        ['Hasta Yatakları', 'hasta-yataklari'],
        ['Ortopedik Destekler', 'ortopedik-destekler'],
        ['Yürüme Yardımcıları', 'yurume-yardimcilari'],
      ] as const,
    },
    {
      name: 'İşitme Cihazları ve Aksesuarları',
      slug: 'isitme-cihazlari-aksesuarlar',
      sortOrder: 4,
      children: [
        ['İşitme Cihazları', 'isitme-cihazlari'],
        ['İşitme Cihazı Pilleri', 'isitme-cihazi-pilleri'],
        ['Bakım ve Temizlik', 'isitme-cihazi-bakim-temizlik'],
      ] as const,
    },
  ];

  for (const category of categories) {
    const parent = await ensureCategory({
      name: category.name,
      slug: category.slug,
      sortOrder: category.sortOrder,
    });
    await seedChildCategories(parent.id, category.children);
  }

  // Demo categories that mean the same as one of the starter template's.
  for (const [slug, like] of [
    ['isitme-cihazlari', 'kulak-arkasi-isitme-cihazlari'],
    ['oksijen-cihazlari', 'oksijen-konsantratorleri'],
  ]) {
    const source = await prisma.category.findUnique({ where: { slug: like } });
    await prisma.category.updateMany({
      where: { slug, attributeTemplateId: null },
      data: { attributeTemplateId: source?.attributeTemplateId },
    });
  }

  const brands = [
    ['Omron', 'omron'],
    ['Beurer', 'beurer'],
    ['Accu-Chek', 'accu-chek'],
    ['Braun', 'braun'],
    ['Medel', 'medel'],
    ['Philips', 'philips'],
    ['Drive Medical', 'drive-medical'],
    ['Comfort Plus', 'comfort-plus'],
    ['Orliman', 'orliman'],
    ['Oticon', 'oticon'],
    ['Phonak', 'phonak'],
    ['Signia', 'signia'],
    ['Genel Medikal', 'genel-medikal'],
  ] as const;

  for (const [name, slug] of brands) {
    await prisma.brand.upsert({
      where: { slug },
      update: {},
      create: { name, slug, active: true },
    });
  }

  console.log('Medical catalog categories and brands ensured');
}

type MedicalProductSeed = {
  sku: string;
  slug: string;
  name: string;
  description: string;
  brandSlug: string;
  categorySlug: string;
  vatRate: number;
  retailPrice: string;
  campaignPrice?: string;
  wholesalePrice: string;
  corporatePrice: string;
  stock: number;
  minimumStock: number;
  featured?: boolean;
  attributes: { name: string; value: string; sortOrder: number }[];
};

async function seedProduct(input: MedicalProductSeed): Promise<void> {
  const [brand, category] = await Promise.all([
    prisma.brand.findUniqueOrThrow({ where: { slug: input.brandSlug } }),
    prisma.category.findUniqueOrThrow({ where: { slug: input.categorySlug } }),
  ]);

  const existing = await prisma.product.findUnique({
    where: { sku: input.sku },
    select: { id: true },
  });
  if (existing) {
    // Preserve manually maintained prices, stock, images and product edits.
    return;
  }

  const prices: Prisma.ProductPriceCreateWithoutProductInput[] = [
    {
      type: PriceType.RETAIL,
      price: new Prisma.Decimal(input.retailPrice),
      currency: 'TRY',
      active: true,
    },
    {
      type: PriceType.WHOLESALE,
      price: new Prisma.Decimal(input.wholesalePrice),
      currency: 'TRY',
      active: true,
    },
    {
      type: PriceType.CORPORATE,
      price: new Prisma.Decimal(input.corporatePrice),
      currency: 'TRY',
      active: true,
    },
  ];
  if (input.campaignPrice) {
    prices.push({
      type: PriceType.CAMPAIGN,
      price: new Prisma.Decimal(input.campaignPrice),
      currency: 'TRY',
      active: true,
    });
  }

  await prisma.product.create({
    data: {
      sku: input.sku,
      name: input.name,
      slug: input.slug,
      description: `Örnek katalog kaydıdır. ${input.description}`,
      brandId: brand.id,
      categoryId: category.id,
      vatRate: new Prisma.Decimal(input.vatRate),
      active: true,
      webEnabled: true,
      publishedAt: new Date(),
      isFeatured: input.featured ?? false,
      metaTitle: input.name,
      metaDescription: input.description,
      // The web store shows its own placeholder for this host.
      images: {
        create: {
          url: `https://cdn.furkansogutma.local/dev/${input.slug}.jpg`,
          alt: input.name,
          isPrimary: true,
        },
      },
      attributes: { create: input.attributes },
      inventories: {
        create: {
          quantity: input.stock,
          reservedQuantity: 0,
          minimumQuantity: input.minimumStock,
        },
      },
      prices: { create: prices },
    },
  });
}

async function seedMedicalProducts(): Promise<void> {
  const products: MedicalProductSeed[] = [
    {
      sku: 'AM-TAN-OMR-M3',
      slug: 'omron-m3-koldan-olcer-tansiyon-aleti',
      name: 'Omron M3 Koldan Ölçer Tansiyon Aleti',
      description:
        'Evde tansiyon takibi için koldan ölçüm yapan dijital tansiyon aleti. Demo katalog kaydıdır; ürün paketi ve teknik detaylar tedarikçi kataloğuyla doğrulanmalıdır.',
      brandSlug: 'omron',
      categorySlug: 'medikal-cihazlar',
      vatRate: 10,
      retailPrice: '2450.00',
      campaignPrice: '2290.00',
      wholesalePrice: '2050.00',
      corporatePrice: '2150.00',
      stock: 12,
      minimumStock: 3,
      featured: true,
      attributes: [
        { name: 'Ölçüm tipi', value: 'Koldan', sortOrder: 1 },
        { name: 'Ekran', value: 'Dijital', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-TAN-BEU-BM27',
      slug: 'beurer-bm-27-tansiyon-aleti',
      name: 'Beurer BM 27 Tansiyon Aleti',
      description:
        'Üst koldan tansiyon ve nabız takibi için dijital cihaz. Demo katalog kaydıdır.',
      brandSlug: 'beurer',
      categorySlug: 'medikal-cihazlar',
      vatRate: 10,
      retailPrice: '1890.00',
      wholesalePrice: '1570.00',
      corporatePrice: '1650.00',
      stock: 9,
      minimumStock: 2,
      featured: true,
      attributes: [
        { name: 'Ölçüm tipi', value: 'Üst kol', sortOrder: 1 },
        { name: 'Ekran', value: 'Dijital', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-SEK-ACC-GUIDE',
      slug: 'accu-chek-guide-kan-sekeri-olcum-cihazi',
      name: 'Accu-Chek Guide Kan Şekeri Ölçüm Cihazı',
      description:
        'Kan şekeri ölçümü için glukometre cihazı. Strip uyumluluğu ve kutu içeriği tedarikçi bilgisiyle teyit edilmelidir.',
      brandSlug: 'accu-chek',
      categorySlug: 'medikal-cihazlar',
      vatRate: 10,
      retailPrice: '1150.00',
      wholesalePrice: '920.00',
      corporatePrice: '980.00',
      stock: 15,
      minimumStock: 4,
      featured: true,
      attributes: [
        { name: 'Ürün tipi', value: 'Glukometre', sortOrder: 1 },
        { name: 'Kullanım', value: 'Kan şekeri ölçümü', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-ATES-BRA-IRT3030',
      slug: 'braun-thermoscan-ates-olcer',
      name: 'Braun ThermoScan Kulaktan Ateş Ölçer',
      description:
        'Kulaktan sıcaklık ölçümü için kızılötesi ateş ölçer. Model ve aksesuar kapsamı sipariş öncesi doğrulanmalıdır.',
      brandSlug: 'braun',
      categorySlug: 'medikal-cihazlar',
      vatRate: 10,
      retailPrice: '2790.00',
      wholesalePrice: '2380.00',
      corporatePrice: '2490.00',
      stock: 7,
      minimumStock: 2,
      featured: false,
      attributes: [
        { name: 'Ölçüm yöntemi', value: 'Kulaktan kızılötesi', sortOrder: 1 },
      ],
    },
    {
      sku: 'AM-NEB-MED-NEB',
      slug: 'medel-kompresorlu-nebulizator',
      name: 'Medel Kompresörlü Nebülizatör',
      description:
        'Solunum tedavisinde kullanılan sıvı ilaçları aerosol formuna dönüştürmeye yönelik kompresörlü nebülizatör. Demo kayıt.',
      brandSlug: 'medel',
      categorySlug: 'medikal-cihazlar',
      vatRate: 10,
      retailPrice: '1690.00',
      wholesalePrice: '1380.00',
      corporatePrice: '1450.00',
      stock: 8,
      minimumStock: 2,
      attributes: [
        { name: 'Ürün tipi', value: 'Kompresörlü nebülizatör', sortOrder: 1 },
      ],
    },
    {
      sku: 'AM-OXY-PHI-EVER',
      slug: 'philips-ev-tipi-oksijen-konsantratoru',
      name: 'Philips Ev Tipi Oksijen Konsantratörü',
      description:
        'Ev tipi oksijen konsantratörü için örnek katalog kaydı. Kapasite, saflık ve teknik değerler gerçek ürün seçilince girilmelidir.',
      brandSlug: 'philips',
      categorySlug: 'medikal-cihazlar',
      vatRate: 10,
      retailPrice: '28900.00',
      wholesalePrice: '25200.00',
      corporatePrice: '26300.00',
      stock: 2,
      minimumStock: 1,
      featured: true,
      attributes: [
        { name: 'Ürün tipi', value: 'Oksijen konsantratörü', sortOrder: 1 },
        { name: 'Kullanım', value: 'Ev tipi', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-SAR-GLV-NIT-M',
      slug: 'genel-medikal-nitril-muayene-eldiveni-m',
      name: 'Nitril Muayene Eldiveni M (100 Adet)',
      description:
        'Tek kullanımlık nitril muayene eldiveni. Pudrasız ve beden bilgisi gerçek ürün ambalajından doğrulanmalıdır.',
      brandSlug: 'genel-medikal',
      categorySlug: 'medikal-sarf-malzemeleri',
      vatRate: 10,
      retailPrice: '185.00',
      wholesalePrice: '145.00',
      corporatePrice: '155.00',
      stock: 100,
      minimumStock: 20,
      featured: true,
      attributes: [
        { name: 'Malzeme', value: 'Nitril', sortOrder: 1 },
        { name: 'Beden', value: 'M', sortOrder: 2 },
        { name: 'Paket', value: '100 adet', sortOrder: 3 },
      ],
    },
    {
      sku: 'AM-SAR-GLV-LAT-L',
      slug: 'genel-medikal-lateks-muayene-eldiveni-l',
      name: 'Lateks Muayene Eldiveni L (100 Adet)',
      description:
        'Tek kullanımlık lateks muayene eldiveni. Alerjen uyarıları ve ambalaj bilgileri gerçek ürünle teyit edilmelidir.',
      brandSlug: 'genel-medikal',
      categorySlug: 'medikal-sarf-malzemeleri',
      vatRate: 10,
      retailPrice: '165.00',
      wholesalePrice: '128.00',
      corporatePrice: '138.00',
      stock: 80,
      minimumStock: 15,
      attributes: [
        { name: 'Malzeme', value: 'Lateks', sortOrder: 1 },
        { name: 'Beden', value: 'L', sortOrder: 2 },
        { name: 'Paket', value: '100 adet', sortOrder: 3 },
      ],
    },
    {
      sku: 'AM-SAR-MSK-3PLY',
      slug: 'genel-medikal-uc-katli-maske-50li',
      name: 'Üç Katlı Cerrahi Maske (50 Adet)',
      description:
        'Tek kullanımlık üç katlı maske için demo ürün kaydı. Standart ve sertifika bilgileri gerçek ürüne göre tamamlanmalıdır.',
      brandSlug: 'genel-medikal',
      categorySlug: 'medikal-sarf-malzemeleri',
      vatRate: 10,
      retailPrice: '79.00',
      wholesalePrice: '55.00',
      corporatePrice: '62.00',
      stock: 150,
      minimumStock: 30,
      attributes: [
        { name: 'Katman', value: '3 katlı', sortOrder: 1 },
        { name: 'Paket', value: '50 adet', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-SAR-SYR-5ML',
      slug: 'genel-medikal-5-ml-enjektor',
      name: '5 ml Tek Kullanımlık Enjektör',
      description:
        'Tek kullanımlık 5 ml enjektör için örnek ürün kaydı. İğne dahil olup olmadığı ürün varyantında belirtilmelidir.',
      brandSlug: 'genel-medikal',
      categorySlug: 'medikal-sarf-malzemeleri',
      vatRate: 10,
      retailPrice: '6.50',
      wholesalePrice: '4.20',
      corporatePrice: '4.80',
      stock: 500,
      minimumStock: 100,
      attributes: [
        { name: 'Hacim', value: '5 ml', sortOrder: 1 },
        { name: 'Kullanım', value: 'Tek kullanımlık', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-SAR-GAZ-10X10',
      slug: 'genel-medikal-steril-gaz-kompres-10x10',
      name: 'Steril Gaz Kompres 10 x 10 cm',
      description:
        'Pansuman ve yara bakımında kullanılan steril gaz kompres için örnek katalog kaydı.',
      brandSlug: 'genel-medikal',
      categorySlug: 'medikal-sarf-malzemeleri',
      vatRate: 10,
      retailPrice: '42.00',
      wholesalePrice: '29.00',
      corporatePrice: '33.00',
      stock: 120,
      minimumStock: 25,
      attributes: [
        { name: 'Ölçü', value: '10 x 10 cm', sortOrder: 1 },
        { name: 'Sterilite', value: 'Steril', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-ORT-DRV-WC',
      slug: 'drive-medical-manuel-tekerlekli-sandalye',
      name: 'Manuel Tekerlekli Sandalye',
      description:
        'Günlük hareket desteği için manuel tekerlekli sandalye. Ölçü, taşıma kapasitesi ve katlanma özellikleri modele göre doğrulanmalıdır.',
      brandSlug: 'drive-medical',
      categorySlug: 'ortopedi-hareket-destegi',
      vatRate: 10,
      retailPrice: '8900.00',
      wholesalePrice: '7650.00',
      corporatePrice: '7990.00',
      stock: 3,
      minimumStock: 1,
      featured: true,
      attributes: [
        {
          name: 'Ürün tipi',
          value: 'Manuel tekerlekli sandalye',
          sortOrder: 1,
        },
      ],
    },
    {
      sku: 'AM-ORT-BED-3M',
      slug: 'genel-medikal-3-motorlu-hasta-yatagi',
      name: '3 Motorlu Hasta Yatağı',
      description:
        'Hasta bakımında pozisyon ayarı için motorlu hasta yatağı. Korkuluk, şilte ve aksesuar dahil içeriği teklif aşamasında netleştirilmelidir.',
      brandSlug: 'genel-medikal',
      categorySlug: 'ortopedi-hareket-destegi',
      vatRate: 10,
      retailPrice: '24900.00',
      wholesalePrice: '21800.00',
      corporatePrice: '22900.00',
      stock: 2,
      minimumStock: 1,
      featured: true,
      attributes: [
        { name: 'Motor', value: '3 motorlu', sortOrder: 1 },
        { name: 'Kullanım', value: 'Hasta bakımı', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-ORT-ORL-KNEE',
      slug: 'orliman-ayarlanabilir-dizlik',
      name: 'Orliman Ayarlanabilir Dizlik',
      description:
        'Diz eklemini desteklemeye yönelik ortopedik dizlik. Beden ve model seçimi ürün varyantına göre yapılmalıdır.',
      brandSlug: 'orliman',
      categorySlug: 'ortopedi-hareket-destegi',
      vatRate: 10,
      retailPrice: '1250.00',
      wholesalePrice: '980.00',
      corporatePrice: '1050.00',
      stock: 10,
      minimumStock: 2,
      attributes: [
        { name: 'Ürün grubu', value: 'Ortopedik destek', sortOrder: 1 },
        { name: 'Beden', value: 'Ayarlanabilir', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-ORT-CRU-ADJ',
      slug: 'genel-medikal-ayarlanabilir-koltuk-degnegi',
      name: 'Ayarlanabilir Koltuk Değneği',
      description:
        'Yürüme desteği için ayarlanabilir koltuk değneği. Boy aralığı ve taşıma kapasitesi gerçek modelle teyit edilmelidir.',
      brandSlug: 'comfort-plus',
      categorySlug: 'ortopedi-hareket-destegi',
      vatRate: 10,
      retailPrice: '690.00',
      wholesalePrice: '520.00',
      corporatePrice: '570.00',
      stock: 14,
      minimumStock: 3,
      attributes: [
        { name: 'Ürün tipi', value: 'Koltuk değneği', sortOrder: 1 },
        { name: 'Yükseklik', value: 'Ayarlanabilir', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-ORT-WALKER',
      slug: 'comfort-plus-tekerlekli-yurutec',
      name: 'Tekerlekli Yürüteç',
      description:
        'Hareket desteği için tekerlekli yürüteç. Fren, oturma alanı ve taşıma kapasitesi model bazında teyit edilmelidir.',
      brandSlug: 'comfort-plus',
      categorySlug: 'ortopedi-hareket-destegi',
      vatRate: 10,
      retailPrice: '3250.00',
      wholesalePrice: '2780.00',
      corporatePrice: '2890.00',
      stock: 5,
      minimumStock: 1,
      attributes: [
        { name: 'Ürün tipi', value: 'Tekerlekli yürüteç', sortOrder: 1 },
      ],
    },
    {
      sku: 'AM-ISIT-OTO-BTE',
      slug: 'oticon-kulak-arkasi-isitme-cihazi',
      name: 'Kulak Arkası İşitme Cihazı',
      description:
        'İşitme merkezi ürün kataloğu için örnek kulak arkası işitme cihazı kaydı. Marka/model, teknoloji seviyesi ve fiyat kişiye özel değerlendirme sonrası girilmelidir.',
      brandSlug: 'oticon',
      categorySlug: 'isitme-cihazlari-aksesuarlar',
      vatRate: 10,
      retailPrice: '28500.00',
      wholesalePrice: '24500.00',
      corporatePrice: '26000.00',
      stock: 0,
      minimumStock: 0,
      featured: true,
      attributes: [
        { name: 'Tip', value: 'Kulak arkası', sortOrder: 1 },
        {
          name: 'Satış notu',
          value: 'Model ve fiyat danışmanlık sonrası netleştirilir',
          sortOrder: 2,
        },
      ],
    },
    {
      sku: 'AM-ISIT-PHO-RIC',
      slug: 'phonak-kulak-ici-isitme-cihazi',
      name: 'Kulak İçi İşitme Cihazı',
      description:
        'İşitme merkezi için örnek kulak içi cihaz kaydı. Uygun model ve fiyat işitme değerlendirmesi sonrasında belirlenmelidir.',
      brandSlug: 'phonak',
      categorySlug: 'isitme-cihazlari-aksesuarlar',
      vatRate: 10,
      retailPrice: '32000.00',
      wholesalePrice: '27800.00',
      corporatePrice: '29000.00',
      stock: 0,
      minimumStock: 0,
      attributes: [
        { name: 'Tip', value: 'Kulak içi', sortOrder: 1 },
        { name: 'Satış notu', value: 'Kişiye özel model seçimi', sortOrder: 2 },
      ],
    },
    {
      sku: 'AM-ISIT-SIG-BAT',
      slug: 'signia-isitme-cihazi-pili',
      name: 'İşitme Cihazı Pili',
      description:
        'İşitme cihazları için yedek pil. Pil numarası ve paket adedi gerçek stok kartında varyant olarak tanımlanmalıdır.',
      brandSlug: 'signia',
      categorySlug: 'isitme-cihazlari-aksesuarlar',
      vatRate: 10,
      retailPrice: '145.00',
      wholesalePrice: '105.00',
      corporatePrice: '118.00',
      stock: 30,
      minimumStock: 8,
      attributes: [
        { name: 'Ürün tipi', value: 'İşitme cihazı pili', sortOrder: 1 },
        {
          name: 'Varyant',
          value: 'Numara/renk daha sonra netleştirilecek',
          sortOrder: 2,
        },
      ],
    },
    {
      sku: 'AM-ISIT-CLEAN',
      slug: 'genel-medikal-isitme-cihazi-temizleme-seti',
      name: 'İşitme Cihazı Temizleme Seti',
      description:
        'İşitme cihazlarının bakım ve temizliği için örnek aksesuar kaydı. Set içeriği tedarikçi ürününe göre güncellenmelidir.',
      brandSlug: 'genel-medikal',
      categorySlug: 'isitme-cihazlari-aksesuarlar',
      vatRate: 10,
      retailPrice: '390.00',
      wholesalePrice: '285.00',
      corporatePrice: '315.00',
      stock: 12,
      minimumStock: 3,
      attributes: [
        { name: 'Ürün grubu', value: 'Bakım ve temizlik', sortOrder: 1 },
      ],
    },
  ];

  for (const product of products) {
    await seedProduct(product);
  }
  console.log(`Medical demo products ensured: ${products.length}`);
}

async function seedBankAccounts(): Promise<void> {
  const accounts = [
    {
      bankName: 'Ziraat Bankası',
      accountName: 'ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ',
      iban: 'TR330006100519786457841326',
      branch: 'Merkez',
      sortOrder: 1,
      description: 'Havale/EFT için ana hesap',
    },
    {
      bankName: 'İş Bankası',
      accountName: 'ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ',
      iban: 'TR120006400000111111111111',
      branch: 'Merkez',
      sortOrder: 2,
      description: null,
    },
    {
      bankName: 'Garanti BBVA',
      accountName: 'ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ',
      iban: 'TR650006200000222222222222',
      branch: 'Merkez',
      sortOrder: 3,
      description: null,
    },
  ];

  for (const account of accounts) {
    const existing = await prisma.companyBankAccount.findFirst({
      where: { iban: account.iban },
    });
    if (existing) {
      await prisma.companyBankAccount.update({
        where: { id: existing.id },
        data: {
          ...account,
          currency: 'TRY',
          active: true,
        },
      });
    } else {
      await prisma.companyBankAccount.create({
        data: {
          ...account,
          currency: 'TRY',
          active: true,
        },
      });
    }
  }
  console.log('Company bank accounts ensured');
}

async function seedLegalPages(): Promise<void> {
  const defaults: Array<{ slug: string; title: string; body: string }> = [
    {
      slug: 'kvkk',
      title: 'KVKK Aydınlatma Metni',
      body: 'ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ KVKK aydınlatma metni. Bu içerik yönetim panelinden düzenlenebilir.',
    },
    {
      slug: 'privacy',
      title: 'Gizlilik Politikası',
      body: 'ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ gizlilik politikası. Bu içerik yönetim panelinden düzenlenebilir.',
    },
    {
      slug: 'terms',
      title: 'Kullanım Koşulları',
      body: 'ANAMUR ACİL MEDİKAL & ANAMUR İŞİTME MERKEZİ kullanım koşulları. Bu içerik yönetim panelinden düzenlenebilir.',
    },
  ];
  for (const page of defaults) {
    await prisma.legalPage.upsert({
      where: { slug: page.slug },
      update: {},
      create: page,
    });
  }
  console.log('Legal pages ensured');
}

async function main(): Promise<void> {
  await ensureRbacCatalog();
  await seedAdmins();
  await seedCatalog();
  await ensureBaseCategories(prisma);
  await seedMedicalProducts();
  await seedBankAccounts();
  await seedLegalPages();
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
