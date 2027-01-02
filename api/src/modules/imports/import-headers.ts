import { slugifyTr } from '../../common/utils/slug.util';

/**
 * Turkish column headers of the product, price, stock and attribute files, compared after
 * slugifyTr. The original English headers keep working.
 */
const HEADERS: Record<string, string[]> = {
  sku: ['urun-kodu', 'stok-kodu'],
  name: ['urun-adi', 'ad'],
  brand: ['marka'],
  category: ['kategori'],
  vatrate: ['kdv-orani', 'kdv'],
  retailprice: ['perakende-fiyati', 'perakende-fiyat'],
  campaignprice: ['kampanya-fiyati', 'kampanya-fiyat'],
  wholesaleprice: ['toptan-fiyati', 'toptan-fiyat'],
  corporateprice: ['kurumsal-fiyati', 'kurumsal-fiyat'],
  stock: ['stok', 'stok-adedi'],
  minimumstock: ['minimum-stok', 'min-stok'],
  active: ['aktif'],
  slug: ['url-adresi'],
  barcode: ['barkod'],
  description: ['aciklama'],
  pricetype: ['fiyat-tipi', 'fiyat-turu'],
  price: ['fiyat'],
  validfrom: ['baslangic-tarihi'],
  validto: ['bitis-tarihi'],
  quantity: ['miktar', 'adet'],
  operation: ['islem'],
  reason: ['neden', 'sebep'],
  attribute: ['ozellik-adi', 'ozellik', 'teknik-ozellik'],
  value: ['deger'],
  unit: ['birim'],
};

const KEY_BY_HEADER = new Map(
  Object.entries(HEADERS).flatMap(([key, headers]) =>
    headers.map((header) => [header, key] as const),
  ),
);

const VALUES: Record<string, string> = {
  perakende: 'RETAIL',
  kampanya: 'CAMPAIGN',
  toptan: 'WHOLESALE',
  kurumsal: 'CORPORATE',
  esitle: 'SET',
  artir: 'INCREASE',
  azalt: 'DECREASE',
};

/** Row keyed by the lowercase English column name, e.g. `retailprice`. */
export function normalizeImportRow(
  row: Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [header, cell] of Object.entries(row)) {
    const key =
      KEY_BY_HEADER.get(slugifyTr(header)) ??
      header
        .trim()
        .toLowerCase()
        .replace(/[\s_]+/g, '');
    const value = (
      typeof cell === 'string' || typeof cell === 'number' ? String(cell) : ''
    ).trim();
    // With both an English and a Turkish column, an empty one must not win.
    if (value || !(key in out)) out[key] = value;
  }
  return out;
}

/** "Perakende" -> RETAIL, "Artır" -> INCREASE; anything else in upper case. */
export function importCode(value: string): string {
  return VALUES[slugifyTr(value)] ?? value.trim().toUpperCase();
}

/** Column titles of the sample files, in their order. */
export const COLUMN_TITLES: Record<string, string> = {
  sku: 'Ürün Kodu',
  name: 'Ürün Adı',
  brand: 'Marka',
  category: 'Kategori',
  vatrate: 'KDV Oranı',
  retailprice: 'Perakende Fiyatı',
  campaignprice: 'Kampanya Fiyatı',
  wholesaleprice: 'Toptan Fiyatı',
  corporateprice: 'Kurumsal Fiyatı',
  stock: 'Stok',
  minimumstock: 'Minimum Stok',
  active: 'Aktif',
  slug: 'URL Adresi',
  barcode: 'Barkod',
  description: 'Açıklama',
  pricetype: 'Fiyat Tipi',
  price: 'Fiyat',
  validfrom: 'Başlangıç Tarihi',
  validto: 'Bitiş Tarihi',
  quantity: 'Miktar',
  operation: 'İşlem',
  reason: 'Neden',
  attribute: 'Özellik Adı',
  value: 'Değer',
  unit: 'Birim',
};
