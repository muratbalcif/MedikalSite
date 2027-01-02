import { BadRequestException } from '@nestjs/common';
import * as XLSX from 'xlsx';
import {
  ImportCatalog,
  parseImportOptions,
  readNumber,
  validateProductRows,
} from './product-import';
import { normalizeImportRow } from './import-headers';
import { errorWorkbook, parseSpreadsheet } from './spreadsheet';

const B1 = '11111111-1111-4111-8111-111111111111';
const C1 = '22222222-2222-4222-8222-222222222222';
const catalog: ImportCatalog = {
  brands: [{ id: B1, name: '3M', slug: '3m' }],
  categories: [{ id: C1, name: 'İlaç Kutuları', slug: 'ilac-kutulari' }],
  products: [
    { id: 'p1', sku: 'OLD-1', barcode: '869', slug: 'eski', name: 'Eski Ürün' },
  ],
};
const row = (extra: Record<string, string> = {}) => ({
  'Ürün Adı': 'Yeni Maske',
  Marka: '3m',
  Kategori: 'İLAÇ KUTULARI',
  'Perakende Fiyatı': '12,50',
  ...extra,
});
const check = (rows: Record<string, string>[], options = {}) =>
  validateProductRows(rows, catalog, {
    existing: 'update',
    brandMap: {},
    categoryMap: {},
    ...options,
  });

describe('product import validation', () => {
  it('creates a code, an address and matches names in any case', () => {
    const [first, second] = check([
      row({ Barkod: '1' }),
      row({ Barkod: '2' }),
    ]).rows;
    expect(first).toMatchObject({
      errors: [],
      warnings: [],
      brandId: B1,
      categoryId: C1,
      retailPrice: 12.5,
      isUpdate: false,
      slug: 'yeni-maske',
    });
    expect(first.sku).toMatch(/^URN-[0-9A-F]{8}$/);
    expect(second.sku).not.toBe(first.sku);
    expect(second.slug).toBe('yeni-maske-2');
  });

  it('reports repeated codes and barcodes of other products', () => {
    const { rows } = check([
      row({ 'Ürün Kodu': 'a' }),
      row({ 'Ürün Kodu': 'A', Barkod: '869' }),
    ]);
    expect(rows[0].errors).toEqual([]);
    expect(rows[1].errors).toEqual([
      'Ürün kodu dosyada tekrar ediyor',
      'Barkod başka üründe kayıtlı: Eski Ürün (OLD-1)',
    ]);
  });

  it('leaves empty cells of an existing product alone', () => {
    const [result] = check([
      { 'Ürün Kodu': 'old-1', 'Perakende Fiyatı': '5' },
    ]).rows;
    expect(result).toMatchObject({
      isUpdate: true,
      errors: [],
      name: '',
      brandId: null,
      categoryId: null,
      barcode: null,
      vatRate: null,
      active: null,
      slug: null,
      stock: null,
      retailPrice: 5,
    });
  });

  it('finds a product by barcode when the file has no code', () => {
    const [result] = check([row({ Barkod: '869' })]).rows;
    expect(result).toMatchObject({ sku: 'OLD-1', isUpdate: true, errors: [] });
  });

  it('does not add a product without code and barcode twice', () => {
    const { rows } = check([row(), row(), row({ 'Ürün Adı': 'eski ürün' })]);
    expect(rows.map((r) => r.errors.length)).toEqual([0, 1, 1]);
  });

  it('asks for unknown names and applies the choice', () => {
    const rows = [
      row({ Marka: 'Bilinmeyen' }),
      row({ 'Ürün Adı': 'B', Marka: 'BİLİNMEYEN', Kategori: '' }),
    ];
    const first = check(rows);
    expect(first.unmatched).toEqual({
      brands: [{ key: 'bilinmeyen', name: 'Bilinmeyen', rows: 2 }],
      categories: [{ key: '', name: '', rows: 1 }],
    });
    expect(first.rows[1].errors).toEqual([
      'Marka bulunamadı: BİLİNMEYEN',
      'Kategori eksik',
    ]);
    const second = check(rows, {
      brandMap: { bilinmeyen: B1 },
      categoryMap: { '': C1 },
    });
    expect(second.rows.flatMap((r) => r.errors)).toEqual([]);
    expect(second.unmatched).toEqual({ brands: [], categories: [] });
  });

  it('warns about a missing price and rejects bad numbers', () => {
    const { rows } = check([
      row({ 'Perakende Fiyatı': '' }),
      row({ 'Ürün Adı': 'B', 'Perakende Fiyatı': '-1', Stok: 'çok' }),
    ]);
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].warnings).toHaveLength(1);
    expect(rows[1].errors).toEqual([
      'Perakende fiyatı eksi olamaz: "-1"',
      'Stok sayı değil: "çok"',
    ]);
  });

  it('reads the options field and refuses anything malformed', () => {
    expect(parseImportOptions(undefined).existing).toBe('update');
    expect(
      parseImportOptions(
        JSON.stringify({ existing: 'skip', brandMap: { a: B1 } }),
      ),
    ).toEqual({ existing: 'skip', brandMap: { a: B1 }, categoryMap: {} });
    for (const bad of ['{', '{"existing":"x"}', '{"brandMap":{"a":"1"}}']) {
      expect(() => parseImportOptions(bad)).toThrow(BadRequestException);
    }
  });

  it('keeps all digits of a barcode typed as a number in Excel', () => {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      book,
      XLSX.utils.json_to_sheet([{ Barkod: 8690000000012 }]),
    );
    const buffer = XLSX.write(book, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;
    expect(parseSpreadsheet(buffer, 'a.xlsx')[0].Barkod).toBe('8690000000012');
  });

  it('never guesses a number', () => {
    expect(readNumber('12,50', 'Fiyat').value).toBe(12.5);
    expect(readNumber('1250.00', 'Fiyat').value).toBe(1250);
    expect(readNumber('1.250', 'Fiyat').error).toContain('belirsiz');
    expect(readNumber('1.250,50', 'Fiyat').error).toContain('sayı değil');
    const units = { whole: true, max: 100 };
    expect(readNumber('3,7', 'Stok', units).error).toContain('tam sayı');
    expect(readNumber('5abc', 'Stok', units).error).toContain('sayı değil');
    expect(readNumber('101', 'Stok', units).error).toContain('en fazla 100');
  });

  it('reads formatted Excel numbers by value and keeps code zeros', () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Fiyat', 'Tutar', 'Kod', 'Tarih'],
      [1250, 1250.5, 123, 46024],
    ]);
    ['#,##0', '"₺"#,##0.00', '00000', 'yyyy-mm-dd'].forEach((format, i) => {
      (sheet[XLSX.utils.encode_cell({ r: 1, c: i })] as XLSX.CellObject).z =
        format;
    });
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet);
    const buffer = XLSX.write(book, {
      type: 'buffer',
      bookType: 'xlsx',
    }) as Buffer;
    expect(parseSpreadsheet(buffer, 'a.xlsx')[0]).toEqual({
      Fiyat: '1250',
      Tutar: '1250.5',
      Kod: '00123',
      Tarih: '2026-01-02',
    });
  });

  it('reads the semicolon CSV of Turkish Excel', () => {
    expect(
      parseSpreadsheet(
        Buffer.from('\ufeffÜrün Kodu;Fiyat\nA1;12,50\n'),
        'a.csv',
      ),
    ).toEqual([{ 'Ürün Kodu': 'A1', Fiyat: '12,50' }]);
  });

  it('writes failed rows so that they can be uploaded again', () => {
    const input = normalizeImportRow({
      'Ürün Kodu': 'A1',
      'Ürün Adı': '=1+1',
      Barkod: '8690000000012',
      Stok: 'çok',
    });
    const [again] = parseSpreadsheet(
      errorWorkbook([{ rowNumber: 7, errors: ['a', 'b'], input }]),
      'a.xlsx',
    );
    expect(again).toMatchObject({ Satır: '7', Hata: 'a; b' });
    expect(normalizeImportRow(again)).toMatchObject(input);
  });
});
