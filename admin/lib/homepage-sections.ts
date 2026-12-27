import type { SectionConfig } from "@/services/homepage.service";

/** Must match STOREFRONT_ICONS in the API. */
export const ICON_OPTIONS = [
  ["", "İkon yok"],
  ["stethoscope", "Stetoskop"],
  ["wheelchair", "Tekerlekli sandalye"],
  ["bed", "Hasta yatağı"],
  ["bandage", "Yara bandı"],
  ["syringe", "Enjektör"],
  ["ear", "Kulak / işitme"],
  ["lungs", "Akciğer"],
  ["first-aid", "İlk yardım çantası"],
  ["droplet", "Damla / hijyen"],
  ["hospital", "Hastane"],
  ["heart", "Kalp"],
  ["shield", "Kalkan / güvenlik"],
  ["truck", "Kargo"],
  ["return", "İade"],
  ["check", "Onay"],
  ["phone", "Telefon"],
  ["tag", "Etiket / kampanya"],
  ["package", "Paket"],
] as const satisfies readonly (readonly [string, string])[];

type Options = readonly (readonly [value: string, label: string])[];
export type EntityKind =
  "product" | "category" | "brand" | "banner" | "campaign";

export type Field = {
  key: string;
  label: string;
  help?: string;
  /** Hidden unless the current values call for it. */
  when?: (values: SectionConfig) => boolean;
} & (
  | {
      kind: "text" | "textarea" | "link" | "image" | "icon" | "html" | "toggle";
    }
  | { kind: "number"; min: number; max: number }
  | { kind: "select"; options: Options }
  | { kind: "entity"; entity: EntityKind }
  | { kind: "entities"; entity: EntityKind }
  | {
      kind: "items";
      itemLabel: string;
      max: number;
      fields: Field[];
      empty: SectionConfig;
    }
);

export type SectionDefinition = {
  label: string;
  description: string;
  /** Decorative glyph for the palette. */
  glyph: string;
  defaultTitle?: string;
  content: Field[];
  design: Field[];
};

const background: Field = {
  key: "background",
  label: "Arka plan",
  kind: "select",
  options: [
    ["NONE", "Yok"],
    ["SOFT", "Açık gri"],
    ["TINT", "Marka rengi (açık)"],
  ],
};

const columns: Field[] = [
  {
    key: "columnsDesktop",
    label: "Masaüstü sütun",
    kind: "number",
    min: 1,
    max: 8,
  },
  {
    key: "columnsTablet",
    label: "Tablet sütun",
    kind: "number",
    min: 1,
    max: 6,
  },
  {
    key: "columnsMobile",
    label: "Mobil sütun",
    kind: "number",
    min: 1,
    max: 3,
  },
];

const SOURCES: Options = [
  ["NEWEST", "Yeni gelenler"],
  ["FEATURED", "Öne çıkanlar"],
  ["POPULAR", "Popüler (favorilere göre)"],
  ["BEST_SELLING", "Çok satanlar"],
  ["CAMPAIGN", "Kampanyalı ürünler"],
  ["DISCOUNTED", "İndirimli ürünler"],
  ["CATEGORY", "Bir kategoriden"],
  ["BRAND", "Bir markadan"],
  ["MANUAL", "Elle seçilen ürünler"],
];

const usesSource =
  (...sources: string[]) =>
  (values: SectionConfig) =>
    sources.includes(String(values.source));

function productSection(
  base: Pick<
    SectionDefinition,
    "label" | "description" | "glyph" | "defaultTitle"
  >,
  chooseSource = false,
): SectionDefinition {
  return {
    ...base,
    content: [
      ...(chooseSource
        ? [
            {
              key: "source",
              label: "Ürün kaynağı",
              kind: "select",
              options: SOURCES,
            } satisfies Field,
          ]
        : []),
      {
        key: "categoryId",
        label: "Kategori",
        kind: "entity",
        entity: "category",
        help: "Alt kategorilerdeki ürünler de gösterilir.",
        when: usesSource("CATEGORY"),
      },
      {
        key: "brandId",
        label: "Marka",
        kind: "entity",
        entity: "brand",
        when: usesSource("BRAND"),
      },
      {
        key: "campaignId",
        label: "Kampanya",
        kind: "entity",
        entity: "campaign",
        help: "Boş bırakılırsa bütün aktif kampanyalar kullanılır.",
        when: usesSource("CAMPAIGN"),
      },
      {
        key: "productIds",
        label: "Ürünler",
        kind: "entities",
        entity: "product",
        when: usesSource("MANUAL"),
      },
      { key: "limit", label: "Ürün sayısı", kind: "number", min: 1, max: 24 },
      {
        key: "sortBy",
        label: "Sıralama",
        kind: "select",
        options: [
          ["MANUAL", "Kaynağın kendi sırası"],
          ["NEWEST", "En yeni"],
          ["PRICE_ASC", "Fiyat: artan"],
          ["PRICE_DESC", "Fiyat: azalan"],
          ["NAME", "Ada göre"],
        ],
      },
      { key: "viewAllText", label: "“Tümünü Gör” yazısı", kind: "text" },
      {
        key: "viewAllUrl",
        label: "“Tümünü Gör” bağlantısı",
        kind: "link",
        help: "Boş bırakılırsa kaynağa uygun sayfa kullanılır.",
      },
    ],
    design: [
      background,
      ...columns,
      {
        key: "image",
        label: "Sol tanıtım görseli (masaüstü)",
        kind: "image",
        help: "Seçilirse bir sütun yerini alır.",
      },
      { key: "showPrice", label: "Fiyatı göster", kind: "toggle" },
      { key: "showAddToCart", label: "Sepete ekle düğmesi", kind: "toggle" },
      { key: "showFavorite", label: "Favori düğmesi", kind: "toggle" },
    ],
  };
}

const categoryContent: Field[] = [
  {
    key: "categoryIds",
    label: "Kategoriler",
    kind: "entities",
    entity: "category",
    help: "Boş bırakılırsa bütün aktif ana kategoriler gösterilir.",
  },
  { key: "showProductCount", label: "Ürün sayısını göster", kind: "toggle" },
];

const button: Field[] = [
  { key: "buttonText", label: "Buton yazısı", kind: "text" },
  { key: "buttonUrl", label: "Buton bağlantısı", kind: "link" },
];

const isCustomHero = usesSource("CUSTOM");

/** One entry per type: palette text and editor fields. Schemas live in the API registry. */
export const SECTION_DEFINITIONS: Record<string, SectionDefinition> = {
  HERO_BANNER: {
    label: "Hero Slider",
    description: "Sayfanın üstündeki büyük kampanya görselleri",
    glyph: "▭",
    content: [
      {
        key: "source",
        label: "Slayt kaynağı",
        kind: "select",
        options: [
          ["BANNERS", "Banner Yönetimi’ndeki bannerlar"],
          ["CUSTOM", "Yalnız bu bölümün içeriği"],
        ],
      },
      {
        key: "bannerIds",
        label: "Bannerlar",
        kind: "entities",
        entity: "banner",
        help: "Boş bırakılırsa bütün aktif bannerlar gösterilir. Aktif banner yoksa aşağıdaki içerik kullanılır.",
        when: usesSource("BANNERS"),
      },
      { key: "desktopImage", label: "Masaüstü görseli (16:6)", kind: "image" },
      { key: "mobileImage", label: "Mobil görseli (1:1)", kind: "image" },
      { key: "imageAlt", label: "Görsel açıklaması (alt)", kind: "text" },
      ...button,
    ],
    design: [
      {
        key: "showText",
        label: "Görselin üzerinde yazı göster",
        kind: "toggle",
      },
      {
        key: "autoplaySeconds",
        label: "Otomatik geçiş (saniye)",
        kind: "number",
        min: 0,
        max: 30,
        help: "0 yazarsanız otomatik geçiş kapanır.",
        when: (values) => !isCustomHero(values),
      },
    ],
  },
  PROMO_BANNER: {
    label: "Kampanya Kartları",
    description: "Kategori veya kampanyaya giden görselli kartlar",
    glyph: "▦",
    content: [
      {
        key: "items",
        label: "Kartlar",
        kind: "items",
        itemLabel: "Kart",
        max: 24,
        empty: { linkType: "CATEGORY" },
        fields: [
          {
            key: "linkType",
            label: "Bağlantı türü",
            kind: "select",
            options: [
              ["CATEGORY", "Kategori"],
              ["CAMPAIGN", "Kampanya"],
              ["URL", "Adres"],
            ],
          },
          {
            key: "categoryId",
            label: "Kategori",
            kind: "entity",
            entity: "category",
            when: (values) => values.linkType === "CATEGORY",
          },
          {
            key: "campaignId",
            label: "Kampanya",
            kind: "entity",
            entity: "campaign",
            when: (values) => values.linkType === "CAMPAIGN",
          },
          {
            key: "url",
            label: "Adres",
            kind: "link",
            when: (values) => values.linkType === "URL",
          },
          {
            key: "title",
            label: "Başlık",
            kind: "text",
            help: "Boş bırakılırsa seçilen kaydın adı kullanılır.",
          },
          { key: "description", label: "Açıklama", kind: "text" },
          { key: "image", label: "Görsel", kind: "image" },
          { key: "icon", label: "İkon (görsel yoksa)", kind: "icon" },
        ],
      },
    ],
    design: [background, ...columns],
  },
  PRODUCT_CAROUSEL: productSection(
    {
      label: "Ürün Carousel",
      description: "Kaynağını sizin seçtiğiniz, yana kayan ürün vitrini",
      glyph: "▤",
      defaultTitle: "Ürün Vitrini",
    },
    true,
  ),
  PRODUCT_GRID: productSection(
    {
      label: "Ürün Izgarası",
      description: "Kaynağını sizin seçtiğiniz, alt alta dizilen ürünler",
      glyph: "▩",
      defaultTitle: "Ürün Vitrini",
    },
    true,
  ),
  FEATURED_PRODUCTS: productSection({
    label: "Öne Çıkan Ürünler",
    description: "Ürün kartında öne çıkan olarak işaretlenenler",
    glyph: "★",
    defaultTitle: "Öne Çıkan Ürünler",
  }),
  NEW_ARRIVALS: productSection({
    label: "Yeni Gelen Ürünler",
    description: "Kataloğa son eklenen ürünler",
    glyph: "✦",
    defaultTitle: "Yeni Gelen Ürünler",
  }),
  BEST_SELLERS: productSection({
    label: "Çok Satanlar",
    description: "Gerçek sipariş verisine göre sıralanır",
    glyph: "↗",
    defaultTitle: "Çok Satan Ürünler",
  }),
  CAMPAIGN_PRODUCTS: productSection({
    label: "Kampanyalı Ürünler",
    description: "Aktif kampanyalardaki ürünler",
    glyph: "%",
    defaultTitle: "Kampanyalı Ürünler",
  }),
  CATEGORY_GRID: {
    label: "Kategori Izgarası",
    description: "Kategori kartları alt alta",
    glyph: "⊞",
    defaultTitle: "Ürün Kategorileri",
    content: categoryContent,
    design: [background, ...columns],
  },
  CATEGORY_CAROUSEL: {
    label: "Kategori Carousel",
    description: "Yana kayan kategori kartları",
    glyph: "⇄",
    defaultTitle: "Ürün Kategorileri",
    content: categoryContent,
    design: [background, ...columns],
  },
  BRAND_CAROUSEL: {
    label: "Marka Carousel",
    description: "Yana kayan marka logoları",
    glyph: "◎",
    defaultTitle: "Markalar",
    content: [
      {
        key: "brandIds",
        label: "Markalar",
        kind: "entities",
        entity: "brand",
        help: "Boş bırakılırsa bütün aktif markalar gösterilir.",
      },
      { key: "showName", label: "Logonun altında adı göster", kind: "toggle" },
    ],
    design: [background, ...columns],
  },
  TRUST_FEATURES: {
    label: "Güven Alanı",
    description: "Güvenli alışveriş, kargo, iade gibi kısa bilgiler",
    glyph: "✓",
    content: [
      {
        key: "items",
        label: "Maddeler",
        kind: "items",
        itemLabel: "Madde",
        max: 8,
        empty: { icon: "check", title: "" },
        fields: [
          { key: "icon", label: "İkon", kind: "icon" },
          { key: "title", label: "Başlık", kind: "text" },
          {
            key: "description",
            label: "Açıklama",
            kind: "text",
            help: "Yalnız gerçekten sunduğunuz koşulları yazın.",
          },
        ],
      },
    ],
    design: [background, ...columns],
  },
  EDITORIAL_CONTENT: {
    label: "Tanıtım İçeriği",
    description: "Yazı, görsel ve buton; SEO metni için uygun",
    glyph: "¶",
    content: [
      { key: "html", label: "Metin", kind: "html" },
      { key: "image", label: "Görsel", kind: "image" },
      { key: "imageAlt", label: "Görsel açıklaması (alt)", kind: "text" },
      ...button,
    ],
    design: [
      background,
      {
        key: "imagePosition",
        label: "Görsel konumu",
        kind: "select",
        options: [
          ["RIGHT", "Sağda"],
          ["LEFT", "Solda"],
        ],
      },
    ],
  },
  HTML_CONTENT: {
    label: "Özel İçerik",
    description: "Yalnız biçimli metin",
    glyph: "‹›",
    content: [{ key: "html", label: "İçerik", kind: "html" }],
    design: [background],
  },
};

export const PRODUCT_SECTION_TYPES = [
  "PRODUCT_CAROUSEL",
  "PRODUCT_GRID",
  "FEATURED_PRODUCTS",
  "NEW_ARRIVALS",
  "BEST_SELLERS",
  "CAMPAIGN_PRODUCTS",
];

export function sectionLabel(type: string): string {
  return SECTION_DEFINITIONS[type]?.label ?? type;
}

/** Short text under a section's name in the builder list. */
export function describeSection(type: string, config: SectionConfig): string {
  const parts = [sectionLabel(type)];
  if (PRODUCT_SECTION_TYPES.includes(type)) {
    const source = SOURCES.find(([value]) => value === config.source)?.[1];
    if (source && source !== parts[0]) parts.push(source);
    parts.push(`en çok ${String(config.limit)} ürün`);
  }
  if (Array.isArray(config.items)) parts.push(`${config.items.length} kart`);
  return parts.join(" · ");
}
