import { PrismaClient } from '@prisma/client';
import { slugifyTr, uniqueSlug } from '../../common/utils/slug.util';

type Db = Pick<PrismaClient, 'category' | 'brand'>;

/**
 * Main categories of the imported catalog. `slug` points at the category this
 * shop already has for the same thing, so no second one is created.
 */
export const BASE_CATEGORIES = [
  { name: 'Sarf Malzemeler', slug: 'medikal-sarf-malzemeleri' },
  { name: 'Tıbbi Cihazlar', slug: 'medikal-cihazlar' },
  { name: 'Cerrahi Malzemeler', slug: 'cerrahi-malzemeler' },
  { name: 'Tıbbi Ekipmanlar', slug: 'tibbi-ekipmanlar' },
  { name: 'Hastane Demirbaşları', slug: 'hastane-demirbaslari' },
  { name: 'Üniforma ve Terlikler', slug: 'uniforma-ve-terlikler' },
  { name: 'Diş Hekimliği Malzemeleri', slug: 'dis-hekimligi-malzemeleri' },
  { name: 'OSGB Malzemeleri', slug: 'osgb-malzemeleri' },
  { name: 'Anne ve Bebek Sağlığı', slug: 'anne-ve-bebek-sagligi' },
];

/** Adds the missing main categories, hidden from the shop until an admin opens them. */
export async function ensureBaseCategories(db: Db): Promise<void> {
  for (const [index, { name, slug }] of BASE_CATEGORIES.entries()) {
    await db.category.upsert({
      where: { slug },
      update: {},
      create: { name, slug, sortOrder: 30 + index, active: false },
    });
  }
}

export type ExternalRow = {
  sourceKey: string | null;
  sourceUrl: string | null;
  sourceProductId: string | null;
  name: string;
  brand: string | null;
  category: string | null;
  sku: string | null;
  barcode: string | null;
  vatRate: number | null;
  referencePrice: number | null;
};

/** Accepted column headers, compared after slugifyTr. */
const COLUMNS = {
  sourceUrl: ['source-url', 'sourceurl', 'url', 'urun-url', 'kaynak-url'],
  sourceProductId: [
    'source-product-id',
    'sourceproductid',
    'kaynak-urun-no',
    'urun-id',
  ],
  name: ['name', 'urun-adi', 'ad'],
  brand: ['brand', 'marka'],
  category: ['category', 'kategori', 'urun-kategorisi'],
  sku: ['sku', 'urun-kodu', 'stok-kodu'],
  barcode: ['barcode', 'barkod'],
  vatRate: ['vat-rate', 'vatrate', 'kdv', 'kdv-orani'],
  referencePrice: ['reference-price', 'price', 'kaynak-fiyati', 'fiyat'],
} as const;

export function parseExternalRow(raw: Record<string, unknown>): ExternalRow {
  const cells = new Map(
    Object.entries(raw).map(([key, value]) => [
      slugifyTr(key),
      (typeof value === 'string' || typeof value === 'number'
        ? String(value)
        : ''
      ).trim(),
    ]),
  );
  const cell = (column: keyof typeof COLUMNS): string | null => {
    for (const header of COLUMNS[column]) {
      const value = cells.get(header);
      if (value) return value;
    }
    return null;
  };
  const sourceUrl = normalizeSourceUrl(cell('sourceUrl'));
  const sourceProductId = cell('sourceProductId');
  const sku = cell('sku')?.toUpperCase() ?? null;
  const barcode = cell('barcode');
  const vatRate = parseAmount(cell('vatRate'));
  return {
    sourceKey:
      (sourceUrl && `url:${sourceUrl}`) ||
      (sourceProductId && `id:${sourceProductId}`) ||
      (sku && `sku:${sku}`) ||
      (barcode && `barcode:${barcode}`) ||
      null,
    sourceUrl,
    sourceProductId,
    name: cell('name') ?? '',
    brand: cell('brand'),
    category: cell('category'),
    sku,
    barcode,
    vatRate: vatRate !== null && vatRate <= 100 ? vatRate : null,
    referencePrice: parseAmount(cell('referencePrice')),
  };
}

/** One address per product: tracking parameters, hash and trailing slash dropped. */
export function normalizeSourceUrl(value: string | null): string | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|gclid$|fbclid$)/.test(key)) url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString();
}

/** Reads "1.234,56 TL", "1,234.56", "1.234" (thousand) and "12.5". */
export function parseAmount(value: string | null): number | null {
  let text = (value ?? '').replace(/[^\d.,-]/g, '');
  const comma = text.lastIndexOf(',');
  if (comma > text.lastIndexOf('.')) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (comma >= 0) {
    text = text.replace(/,/g, '');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, '');
  }
  const amount = Number(text);
  return text && Number.isFinite(amount) && amount >= 0 && amount < 1e10
    ? amount
    : null;
}

export function categorySegments(path: string | null): string[] {
  return (path ?? '')
    .split(/[>›»]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Turns source brand and category names into this shop's records. Known ones are
 * matched by name; missing ones are created hidden.
 */
export async function createCatalogResolver(db: Db) {
  const categories = await db.category.findMany({
    select: { id: true, parentId: true, name: true, slug: true },
  });
  const brands = new Map(
    (await db.brand.findMany({ select: { id: true, name: true } })).map((b) => [
      slugifyTr(b.name),
      b.id,
    ]),
  );
  const baseSlugs = new Map(
    BASE_CATEGORIES.map((c) => [slugifyTr(c.name), c.slug]),
  );

  return {
    async brandId(name: string): Promise<string> {
      const key = slugifyTr(name);
      const known = brands.get(key);
      if (known) return known;
      const slug = await uniqueSlug(name, async (candidate) =>
        Boolean(await db.brand.findUnique({ where: { slug: candidate } })),
      );
      const { id } = await db.brand.create({
        data: { name, slug, active: false },
      });
      brands.set(key, id);
      return id;
    },

    async categoryId(path: string): Promise<string> {
      const segments = categorySegments(path);
      const named = (name: string) =>
        categories.filter((c) => slugifyTr(c.name) === slugifyTr(name));
      // A bare name may be a category at any depth, as long as it is the only one.
      if (segments.length === 1 && !baseSlugs.has(slugifyTr(segments[0]))) {
        const matches = named(segments[0]);
        if (matches.length === 1) return matches[0].id;
      }
      let parentId: string | null = null;
      for (const name of segments) {
        const baseSlug: string | undefined = parentId
          ? undefined
          : baseSlugs.get(slugifyTr(name));
        let match: (typeof categories)[number] | undefined = baseSlug
          ? categories.find((c) => c.slug === baseSlug)
          : named(name).find((c) => c.parentId === parentId);
        if (!match) {
          const slug: string =
            baseSlug ??
            (await uniqueSlug(name, (candidate) =>
              Promise.resolve(categories.some((c) => c.slug === candidate)),
            ));
          match = await db.category.create({
            data: { name, slug, parentId, active: false },
            select: { id: true, parentId: true, name: true, slug: true },
          });
          categories.push(match);
        }
        parentId = match.id;
      }
      return parentId!;
    },
  };
}
