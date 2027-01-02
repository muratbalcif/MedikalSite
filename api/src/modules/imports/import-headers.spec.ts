import { readFileSync } from 'fs';
import { join } from 'path';
import { importCode, normalizeImportRow } from './import-headers';
import { parseSpreadsheet } from './spreadsheet';

const sample = (name: string) =>
  parseSpreadsheet(
    readFileSync(join(__dirname, '../../../../admin/public/samples', name)),
    name,
  ).map(normalizeImportRow);

describe('import headers', () => {
  it('reads Turkish and English headers the same way', () => {
    const expected = { sku: 'A-1', name: 'Eldiven', retailprice: '10' };
    for (const row of [
      { 'Ürün Kodu': 'A-1', 'ÜRÜN ADI ': 'Eldiven', 'Perakende Fiyatı': 10 },
      { sku: 'A-1', name: 'Eldiven', retailPrice: '10' },
      { SKU: 'A-1', Name: 'Eldiven', retail_price: '10' },
    ]) {
      expect(normalizeImportRow(row)).toEqual(expected);
    }
  });

  it('does not let an empty duplicate column hide a value', () => {
    expect(normalizeImportRow({ sku: 'A-1', 'Ürün Kodu': '' }).sku).toBe('A-1');
  });

  it('reads Turkish price types and stock operations', () => {
    expect(
      ['Perakende', 'KAMPANYA', 'toptan', 'Kurumsal', 'retail'].map(importCode),
    ).toEqual(['RETAIL', 'CAMPAIGN', 'WHOLESALE', 'CORPORATE', 'RETAIL']);
    expect(['Eşitle', 'ARTIR', 'Azalt', 'set', 'Sil'].map(importCode)).toEqual([
      'SET',
      'INCREASE',
      'DECREASE',
      'SET',
      'SIL',
    ]);
  });

  it('understands every column of the downloadable samples', () => {
    expect(Object.keys(sample('ornek-urun-aktarimi.xlsx')[0]).sort()).toEqual(
      [
        'sku',
        'name',
        'brand',
        'category',
        'vatrate',
        'retailprice',
        'campaignprice',
        'wholesaleprice',
        'corporateprice',
        'stock',
        'minimumstock',
        'active',
        'slug',
        'barcode',
        'description',
      ].sort(),
    );
    const prices = sample('ornek-fiyat-guncelleme.xlsx');
    expect(Object.keys(prices[0])).toEqual([
      'sku',
      'pricetype',
      'price',
      'validfrom',
      'validto',
    ]);
    expect(prices.map((row) => importCode(row.pricetype))).toEqual([
      'RETAIL',
      'CAMPAIGN',
      'WHOLESALE',
    ]);
    const stock = sample('ornek-stok-guncelleme.xlsx');
    expect(Object.keys(stock[0])).toEqual([
      'sku',
      'quantity',
      'operation',
      'reason',
    ]);
    expect(stock.map((row) => importCode(row.operation))).toEqual([
      'SET',
      'INCREASE',
      'DECREASE',
    ]);
    expect(Object.keys(sample('ornek-teknik-ozellik.xlsx')[0])).toEqual([
      'sku',
      'attribute',
      'value',
      'unit',
    ]);
  });
});
