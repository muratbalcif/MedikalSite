import { SectionType } from './section-registry';

type DefaultSection = {
  type: SectionType;
  name: string;
  title?: string;
  subtitle?: string;
  config?: Record<string, unknown>;
};

/** Root categories that get a promo card and a product shelf in the starter page. */
const STARTER_CATEGORIES = [
  'medikal-sarf-malzemeleri',
  'medikal-cihazlar',
  'ortopedi-hareket-destegi',
  'hasta-bakim-urunleri',
  'isitme-cihazlari-aksesuarlar',
  'ilk-yardim-acil-mudahale',
];

/**
 * Starter page: seeds the first draft and is served until the first publish,
 * so the storefront is never blank. Everything in it is editable afterwards.
 */
export function buildDefaultSections(
  categories: { id: string; name: string; slug: string }[],
): DefaultSection[] {
  const starters = STARTER_CATEGORIES.flatMap(
    (slug) => categories.find((category) => category.slug === slug) ?? [],
  );

  return [
    {
      type: 'HERO_BANNER',
      name: 'Ana banner',
      title: 'Sağlığınız için ihtiyaç duyduğunuz her şey',
      subtitle:
        'Medikal ürünler, tıbbi cihazlar, hasta bakım çözümleri ve işitme sağlığı ürünlerini kolayca keşfedin.',
      config: { buttonText: 'Alışverişe Başla', buttonUrl: '/products' },
    },
    ...(starters.length
      ? [
          {
            type: 'PROMO_BANNER' as const,
            name: 'Kampanya kartları',
            config: {
              items: starters.map((category) => ({
                linkType: 'CATEGORY',
                categoryId: category.id,
              })),
            },
          },
        ]
      : []),
    {
      type: 'NEW_ARRIVALS',
      name: 'Yeni gelen ürünler',
      title: 'Yeni Gelen Ürünler',
      subtitle: 'Kataloğumuza son eklenen ürünler',
      config: { viewAllUrl: '/products?sort=newest' },
    },
    {
      type: 'CAMPAIGN_PRODUCTS',
      name: 'Kampanyalı ürünler',
      title: 'Kampanyalı Ürünler',
      subtitle: 'Güncel kampanyalardaki ürünler',
      config: { background: 'TINT', viewAllUrl: '/campaigns' },
    },
    {
      type: 'FEATURED_PRODUCTS',
      name: 'Öne çıkan ürünler',
      title: 'Öne Çıkan Ürünler',
      subtitle: 'Sizin için seçtiklerimiz',
      config: { viewAllUrl: '/products' },
    },
    ...starters.map((category) => ({
      type: 'PRODUCT_CAROUSEL' as const,
      name: `${category.name} vitrini`,
      title: category.name,
      config: { source: 'CATEGORY', categoryId: category.id },
    })),
    {
      type: 'BEST_SELLERS',
      name: 'Çok satanlar',
      title: 'Çok Satan Ürünler',
      subtitle: 'En çok tercih edilen ürünler',
      config: { viewAllUrl: '/products?sort=best_selling' },
    },
    {
      type: 'CATEGORY_GRID',
      name: 'Kategori vitrini',
      title: 'Ürün Kategorileri',
      subtitle: 'Aradığınız ürün grubuna kolayca ulaşın',
    },
    {
      type: 'BRAND_CAROUSEL',
      name: 'Marka vitrini',
      title: 'Markalar',
    },
    {
      type: 'TRUST_FEATURES',
      name: 'Güven alanları',
      config: {
        items: [
          {
            icon: 'shield',
            title: 'Güvenli Alışveriş',
            description: 'Hesap ve sipariş bilgileriniz korunur.',
          },
          {
            icon: 'truck',
            title: 'Hızlı Kargo',
            description: 'Kargo durumunu hesabınızdan takip edin.',
          },
          {
            icon: 'return',
            title: 'Kolay İade',
            description: 'İade talepleri mevzuata uygun değerlendirilir.',
          },
          {
            icon: 'check',
            title: 'Güvenilir Medikal Ürünler',
            description: 'Ürün seçiminde bilgi ve destek alın.',
          },
        ],
      },
    },
    {
      type: 'EDITORIAL_CONTENT',
      name: 'SEO içerik alanı',
      title: 'Anamur Medikal Hakkında',
      config: {
        background: 'SOFT',
        html: [
          '<p>Anamur Acil Medikal ve Anamur İşitme Merkezi; bireysel kullanıcıların ve sağlık kuruluşlarının medikal ürün ihtiyaçlarını tek bir çatı altında toplar.</p>',
          '<h3>Medikal Cihazlar</h3><p>Tansiyon aleti, ateş ölçer, oksimetre ve nebülizatör gibi evde ve klinikte kullanılan ölçüm ve takip cihazlarını inceleyin.</p>',
          '<h3>Medikal Sarf Malzemeleri</h3><p>Eldiven, maske, enjektör ve pansuman ürünleri gibi günlük bakım ve muayene malzemelerini bir arada bulun.</p>',
          '<h3>Ortopedik Ürünler</h3><p>Tekerlekli sandalye, yürüteç, korse ve destekleyici ortez ürünleri hareket kabiliyetini desteklemek için tasarlanmıştır.</p>',
          '<h3>İşitme Cihazları</h3><p>İşitme cihazı, pil ve bakım ürünlerinde işitme merkezimizin uzman desteğinden yararlanabilirsiniz.</p>',
          '<h3>Hasta Bakım Ürünleri</h3><p>Hasta yatağı, havalı yatak ve banyo yardımcıları evde bakım sürecini kolaylaştırır.</p>',
        ].join(''),
      },
    },
  ];
}

export const DEFAULT_SEO = {
  title: 'Medikal Ürünler, Tıbbi Cihazlar ve İşitme Çözümleri',
  description:
    'Anamur Acil Medikal ve Anamur İşitme Merkezi. Medikal ürünler, tıbbi cihazlar, hasta bakım ve işitme çözümleri.',
};

export const DEFAULT_SETTINGS = {
  announcement: {
    isActive: true,
    items: [
      { text: 'Güncel kampanyaları keşfedin', url: '/campaigns', icon: 'tag' },
      { text: 'Sipariş takibi', url: '/account/orders', icon: 'package' },
    ],
  },
};
