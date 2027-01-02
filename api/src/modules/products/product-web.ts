import { Prisma } from '@prisma/client';

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const WEB_STATUSES = [
  'DRAFT',
  'READY',
  'PUBLISHED',
  'UNPUBLISHED',
] as const;
export type WebStatus = (typeof WEB_STATUSES)[number];

/** Derived from existing columns, so it can never disagree with them. */
export function webStatus(product: {
  webEnabled: boolean;
  publishedAt: Date | string | null;
  webMissing: string[];
}): WebStatus {
  if (product.webEnabled) return 'PUBLISHED';
  if (product.publishedAt) return 'UNPUBLISHED';
  return product.webMissing.length ? 'DRAFT' : 'READY';
}

/** A retail price that applies right now. */
export function validRetailPrice(now = new Date()) {
  return {
    type: 'RETAIL',
    active: true,
    price: { gt: 0 },
    AND: [
      { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
      { OR: [{ validTo: null }, { validTo: { gte: now } }] },
    ],
  } satisfies Prisma.ProductPriceWhereInput;
}

/** The checks of missingForWeb as a query. Slugs are validated when written. */
export function webReady(now = new Date()): Prisma.ProductWhereInput {
  // The null checks keep `NOT webReady()` true for products with empty columns.
  return {
    AND: [
      { active: true },
      { name: { not: '' } },
      { category: { active: true } },
      { description: { not: null } },
      { description: { not: '' } },
      { metaTitle: { not: null } },
      { metaTitle: { not: '' } },
      { metaDescription: { not: null } },
      { metaDescription: { not: '' } },
      { images: { some: {} } },
      { prices: { some: validRetailPrice(now) } },
    ],
  };
}

/** What the web store and the customer app may show. */
export function webVisible(): Prisma.ProductWhereInput {
  return { active: true, webEnabled: true, AND: [webReady()] };
}

/**
 * What a customer may keep in the cart and buy. Looser than webVisible on
 * purpose: removing an image must not break a checkout that already started.
 */
export function isWebVisible(product: {
  active: boolean;
  webEnabled: boolean;
}): boolean {
  return product.active && product.webEnabled;
}

/** Turkish labels of what still has to be filled in before web publishing. */
export function missingForWeb(product: {
  active: boolean;
  name: string;
  slug: string;
  description: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  category: { active?: boolean };
  images: unknown[];
  hasRetailPrice: boolean;
}): string[] {
  const checks: [boolean, string][] = [
    [product.active, 'Aktif durum'],
    [Boolean(product.name.trim()), 'Ürün adı'],
    [product.category.active !== false, 'Kategori (pasif)'],
    [product.hasRetailPrice, 'Perakende satış fiyatı'],
    [Boolean(product.description?.trim()), 'Ürün açıklaması'],
    [product.images.length > 0, 'Ürün görseli'],
    [Boolean(product.metaTitle?.trim()), 'SEO başlığı'],
    [Boolean(product.metaDescription?.trim()), 'SEO açıklaması'],
    [SLUG_PATTERN.test(product.slug), 'Ürün adresi (slug)'],
  ];
  return checks.filter(([ok]) => !ok).map(([, label]) => label);
}

type SeoSource = {
  name: string;
  description?: string | null;
  brand: string;
  category: string;
};

/** SEO texts built only from the product's own data. */
export function defaultSeo(product: SeoSource): {
  metaTitle: string;
  metaDescription: string;
} {
  const text = product.description?.replace(/\s+/g, ' ').trim();
  return {
    metaTitle: product.name,
    metaDescription: shorten(
      text ||
        `${product.name}. Marka: ${product.brand}. Kategori: ${product.category}.`,
      160,
    ),
  };
}

/** "{ad} | {marka}" -> "Hepa Maske | 3M" */
export function fillSeoTemplate(
  template: string,
  product: SeoSource & { sku: string },
  max: number,
): string {
  const values: Record<string, string> = {
    ad: product.name,
    marka: product.brand,
    kategori: product.category,
    kod: product.sku,
  };
  return shorten(
    template.replace(
      /\{(ad|marka|kategori|kod)\}/g,
      (_, key: string) => values[key],
    ),
    max,
  );
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max / 2 ? space : max - 1).trimEnd()}…`;
}
