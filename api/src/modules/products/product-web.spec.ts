import { defaultSeo, fillSeoTemplate, missingForWeb } from './product-web';

const complete = {
  active: true,
  name: 'Hepa Maske',
  description: 'Üç katlı maske',
  metaTitle: 'Hepa Maske',
  metaDescription: 'Üç katlı maske',
  category: { active: true },
  images: [{}],
  price: { amount: '10.00' },
};

describe('product web readiness', () => {
  it('accepts a complete product and names every missing field', () => {
    expect(missingForWeb(complete)).toEqual([]);
    expect(
      missingForWeb({
        active: false,
        name: ' ',
        description: '  ',
        metaTitle: null,
        metaDescription: '',
        category: { active: false },
        images: [],
        price: { amount: '0.00' },
      }),
    ).toEqual([
      'Aktif durum',
      'Ürün adı',
      'Kategori (pasif)',
      'Satış fiyatı',
      'Ürün açıklaması',
      'Ürün görseli',
      'SEO başlığı',
      'SEO açıklaması',
    ]);
  });

  it('builds SEO texts from the product data only', () => {
    const source = { name: 'Maske', brand: '3M', category: 'Maskeler' };
    expect(defaultSeo(source)).toEqual({
      metaTitle: 'Maske',
      metaDescription: 'Maske. Marka: 3M. Kategori: Maskeler.',
    });
    const long = defaultSeo({ ...source, description: 'kelime '.repeat(60) });
    expect(long.metaDescription.length).toBeLessThanOrEqual(160);
    expect(long.metaDescription).toMatch(/kelime…$/);
  });

  it('fills templates once, without reading placeholders inside values', () => {
    expect(
      fillSeoTemplate(
        '{ad} | {marka} {bilinmeyen}',
        { name: '{kod} $&', brand: '3M', category: 'K', sku: 'S1' },
        200,
      ),
    ).toBe('{kod} $& | 3M {bilinmeyen}');
  });
});
