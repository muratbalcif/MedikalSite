import {
  normalizeSourceUrl,
  parseAmount,
  parseExternalRow,
} from './external-catalog';

describe('external catalog rows', () => {
  it.each([
    ['1.234,56 TL', 1234.56],
    ['1,234.56', 1234.56],
    ['1.234', 1234],
    ['12.5', 12.5],
    ['89,90', 89.9],
    ['', null],
    ['-5', null],
    ['yok', null],
  ])('reads the amount %s', (text, expected) => {
    expect(parseAmount(text)).toBe(expected);
  });

  it('gives one address to the same product page', () => {
    const url = 'https://shop.example/urun-1';
    expect(normalizeSourceUrl(`${url}/?utm_source=x#yorum`)).toBe(url);
    expect(normalizeSourceUrl(`${url}?id=5`)).toBe(`${url}?id=5`);
    expect(normalizeSourceUrl('javascript:alert(1)')).toBeNull();
  });

  it('accepts Turkish headers and falls back to the product code as identity', () => {
    const row = parseExternalRow({
      'Ürün Adı': ' Eldiven ',
      Marka: 'Marka A',
      Kategori: 'Sarf Malzemeler > Eldivenler',
      'Ürün Kodu': 'ab-1',
      'Kaynak Fiyatı': '10,50',
    });
    expect(row).toMatchObject({
      name: 'Eldiven',
      sku: 'AB-1',
      sourceKey: 'sku:AB-1',
      referencePrice: 10.5,
    });
    expect(parseExternalRow({ name: 'Kodsuz' }).sourceKey).toBeNull();
  });
});
