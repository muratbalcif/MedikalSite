import { BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { randomBytes } from 'crypto';
import { slugifyTr } from '../../common/utils/slug.util';
import { normalizeImportRow } from './import-headers';

export type ProductImportOptions = {
  /** What to do with rows whose product is already in the catalog. */
  existing: 'update' | 'skip';
  /** Chosen brand / category id per unmatched name (see `lookupKey`). */
  brandMap: Record<string, string>;
  categoryMap: Record<string, string>;
};

/** Null means "cell empty": a new product gets the default, an old one keeps its value. */
export type ValidatedProductRow = {
  rowNumber: number;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  brandId: string | null;
  brandName: string;
  categoryId: string | null;
  categoryName: string;
  vatRate: number | null;
  retailPrice: number | null;
  campaignPrice: number | null;
  wholesalePrice: number | null;
  corporatePrice: number | null;
  stock: number | null;
  minimumStock: number | null;
  active: boolean | null;
  slug: string | null;
  isUpdate: boolean;
  errors: string[];
  warnings: string[];
  /** The cells as uploaded, for the file of failed rows. */
  input: Record<string, string>;
};

export type ImportCatalog = {
  brands: { id: string; name: string; slug: string }[];
  categories: { id: string; name: string; slug: string }[];
  products: {
    id: string;
    sku: string;
    barcode: string | null;
    slug: string;
    name: string;
  }[];
};

export type UnmatchedName = { key: string; name: string; rows: number };

const DEFAULT_OPTIONS: ProductImportOptions = {
  existing: 'update',
  brandMap: {},
  categoryMap: {},
};

/** The `options` form field is a JSON string because the upload is multipart. */
export function parseImportOptions(raw: unknown): ProductImportOptions {
  if (raw === undefined || raw === '') return DEFAULT_OPTIONS;
  if (typeof raw !== 'string') {
    throw new BadRequestException('Aktarım seçenekleri okunamadı');
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new BadRequestException('Aktarım seçenekleri okunamadı');
  }
  const input = (value ?? {}) as Partial<Record<string, unknown>>;
  const existing = input.existing ?? 'update';
  if (existing !== 'update' && existing !== 'skip') {
    throw new BadRequestException('Mevcut ürün seçeneği geçersiz');
  }
  return {
    existing,
    brandMap: idMap(input.brandMap),
    categoryMap: idMap(input.categoryMap),
  };
}

function idMap(value: unknown): Record<string, string> {
  const entries = Object.entries((value ?? {}) as Record<string, unknown>);
  if (!entries.every(([, id]) => isUUID(id))) {
    throw new BadRequestException('Marka veya kategori eşleştirmesi geçersiz');
  }
  return Object.fromEntries(entries) as Record<string, string>;
}

/** Codes made up for rows that have none. */
export const AUTO_SKU = /^URN-[0-9A-F]{8}$/;

/** "İLAÇ & Serum" and "ilaç serum" are the same name; an empty cell is ''. */
export function lookupKey(name: string): string {
  return name.trim() ? slugifyTr(name) : '';
}

function createFinder(
  records: { id: string; name: string; slug: string }[],
  chosen: Record<string, string>,
) {
  const byId = new Map(records.map((record) => [record.id, record]));
  const byKey = new Map(records.map((record) => [record.slug, record]));
  for (const record of records) {
    const key = lookupKey(record.name);
    if (!byKey.has(key)) byKey.set(key, record);
  }
  const unmatched = new Map<string, UnmatchedName>();
  return {
    unmatched,
    find(cell: string) {
      const key = lookupKey(cell);
      const found =
        (key && byKey.get(key)) ||
        (Object.hasOwn(chosen, key) ? byId.get(chosen[key]) : undefined);
      if (found) return found;
      const entry = unmatched.get(key) ?? { key, name: cell.trim(), rows: 0 };
      entry.rows += 1;
      unmatched.set(key, entry);
      return null;
    },
  };
}

/**
 * A cell as a number, or the reason it is not one. "1.250" is 1250 to a Turkish
 * reader and 1.25 to a program, so it is refused instead of guessed.
 */
export function readNumber(
  text: string,
  label: string,
  { max = MAX_AMOUNT, whole = false } = {},
): { value: number | null; error?: string } {
  if (!text) return { value: null };
  const fail = (reason: string) => ({
    value: null,
    error: `${label} ${reason}: "${text.slice(0, 40)}"`,
  });
  if (/^\d{1,3}([.,]\d{3})+$/.test(text)) {
    return fail('belirsiz, binlik ayırıcı kullanmayın');
  }
  const value = Number(text.replace(',', '.'));
  if (!Number.isFinite(value)) return fail('sayı değil');
  if (value < 0) return fail('eksi olamaz');
  if (value > max) return fail(`en fazla ${max} olabilir`);
  if (whole && !Number.isInteger(value)) return fail('tam sayı olmalı');
  return { value };
}

const MAX_LENGTH = { sku: 64, barcode: 64, name: 200, description: 5000 };
const MAX_AMOUNT = 9_999_999_999.99;
export const MAX_STOCK = 2_147_483_647;

export function validateProductRows(
  rawRows: Record<string, unknown>[],
  catalog: ImportCatalog,
  options: ProductImportOptions = DEFAULT_OPTIONS,
): {
  rows: ValidatedProductRow[];
  unmatched: { brands: UnmatchedName[]; categories: UnmatchedName[] };
} {
  const brands = createFinder(catalog.brands, options.brandMap);
  const categories = createFinder(catalog.categories, options.categoryMap);
  const bySku = new Map(catalog.products.map((p) => [p.sku.toUpperCase(), p]));
  const byBarcode = new Map(
    catalog.products.flatMap((p) => (p.barcode ? [[p.barcode, p]] : [])),
  );
  const nameKeys = new Set(catalog.products.map((p) => lookupKey(p.name)));
  const slugs = new Map(catalog.products.map((p) => [p.slug, p.id]));
  const seenSkus = new Set<string>();
  const seenBarcodes = new Set<string>();
  const seenNames = new Set<string>();

  const rows = rawRows.map((rawRow, index): ValidatedProductRow => {
    const raw = normalizeImportRow(rawRow);
    const cell = (key: string) => (raw[key] ?? '').trim();
    const errors: string[] = [];
    const warnings: string[] = [];

    const name = cell('name');
    const description = cell('description') || null;
    const barcode = cell('barcode') || null;
    let sku = cell('sku').toUpperCase();
    // A file without product codes still finds its products by barcode.
    const product = sku
      ? bySku.get(sku)
      : barcode
        ? byBarcode.get(barcode)
        : undefined;

    if (product) sku = product.sku;
    if (sku) {
      if (seenSkus.has(sku)) errors.push('Ürün kodu dosyada tekrar ediyor');
    } else {
      // Without code and barcode a second upload would add everything again.
      const key = lookupKey(name);
      if (!barcode && key && (nameKeys.has(key) || seenNames.has(key))) {
        errors.push('Aynı adlı ürün zaten var. Ürün kodu veya barkod ekleyin');
      }
      seenNames.add(key);
      do {
        sku = `URN-${randomBytes(4).toString('hex').toUpperCase()}`;
      } while (bySku.has(sku) || seenSkus.has(sku));
    }
    seenSkus.add(sku);

    if (barcode) {
      const owner = byBarcode.get(barcode);
      if (owner && owner.id !== product?.id) {
        errors.push(
          `Barkod başka üründe kayıtlı: ${owner.name} (${owner.sku})`,
        );
      }
      if (seenBarcodes.has(barcode)) {
        errors.push('Barkod dosyada tekrar ediyor');
      }
      seenBarcodes.add(barcode);
    }

    if (!name && !product) errors.push('Ürün adı eksik');
    for (const [value, label, max] of [
      [sku, 'Ürün kodu', MAX_LENGTH.sku],
      [barcode, 'Barkod', MAX_LENGTH.barcode],
      [name, 'Ürün adı', MAX_LENGTH.name],
      [description, 'Açıklama', MAX_LENGTH.description],
    ] as const) {
      if (value && value.length > max) {
        errors.push(`${label} en fazla ${max} karakter olabilir`);
      }
    }

    const match = (
      finder: typeof brands,
      value: string,
      label: string,
    ): { id: string; name: string } | null => {
      if (product && !value) return null;
      const found = finder.find(value);
      if (!found)
        errors.push(value ? `${label} bulunamadı: ${value}` : `${label} eksik`);
      return found;
    };
    const brand = match(brands, cell('brand'), 'Marka');
    const category = match(categories, cell('category'), 'Kategori');

    const amount = (
      key: string,
      label: string,
      rule?: { max?: number; whole?: boolean },
    ) => {
      const { value, error } = readNumber(cell(key), label, rule);
      if (error) errors.push(error);
      return value;
    };
    const vatRate = amount('vatrate', 'KDV oranı', { max: 100 });
    const retailPrice = amount('retailprice', 'Perakende fiyatı');
    const campaignPrice = amount('campaignprice', 'Kampanya fiyatı');
    const wholesalePrice = amount('wholesaleprice', 'Toptan fiyatı');
    const corporatePrice = amount('corporateprice', 'Kurumsal fiyatı');
    const units = { max: MAX_STOCK, whole: true };
    const stock = amount('stock', 'Stok', units);
    const minimumStock = amount('minimumstock', 'Minimum stok', units);
    if (!product && !retailPrice) {
      warnings.push('Fiyat yok: fiyat girilene kadar satılamaz');
    }

    const active = parseBoolean(cell('active'));
    if (active === undefined) {
      errors.push('Aktif değeri geçersiz (Evet / Hayır)');
    }

    let slug: string | null = cell('slug').toLowerCase() || null;
    if (slug) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 220) {
        errors.push('URL adresi geçersiz');
      } else if (slugs.has(slug) && slugs.get(slug) !== product?.id) {
        errors.push('URL adresi başka bir üründe kullanılıyor');
      }
    } else if (!product && name) {
      slug = freeSlug(name, (candidate) => slugs.has(candidate));
    }
    if (slug && !slugs.has(slug)) slugs.set(slug, product?.id ?? '');

    return {
      rowNumber: index + 2, // header = 1
      sku,
      barcode,
      name,
      description,
      brandId: brand?.id ?? null,
      brandName: brand?.name ?? cell('brand'),
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? cell('category'),
      vatRate,
      retailPrice,
      campaignPrice,
      wholesalePrice,
      corporatePrice,
      stock,
      minimumStock,
      active: active ?? null,
      slug,
      isUpdate: Boolean(product),
      errors,
      warnings,
      input: raw,
    };
  });

  return {
    rows,
    unmatched: {
      brands: [...brands.unmatched.values()],
      categories: [...categories.unmatched.values()],
    },
  };
}

export function freeSlug(
  name: string,
  taken: (slug: string) => boolean,
): string {
  const base = slugifyTr(name);
  let slug = base;
  for (let i = 2; taken(slug); i += 1) slug = `${base.slice(0, 190)}-${i}`;
  return slug;
}

/** Null for an empty cell, undefined for an unknown word. */
function parseBoolean(value: string): boolean | null | undefined {
  const text = value.toLowerCase();
  if (!text) return null;
  if (['1', 'true', 'yes', 'evet', 'aktif'].includes(text)) return true;
  if (['0', 'false', 'no', 'hayir', 'hayır', 'pasif'].includes(text)) {
    return false;
  }
  return undefined;
}
