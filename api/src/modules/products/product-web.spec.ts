import {
  defaultSeo,
  fillSeoTemplate,
  missingForWeb,
  webStatus,
} from './product-web';

const complete = {
  active: true,
  name: 'Hepa Maske',
  slug: 'hepa-maske',
  description: 'Üç katlı maske',
  metaTitle: 'Hepa Maske',
  metaDescription: 'Üç katlı maske',
  category: { active: true },
  images: [{}],
  hasRetailPrice: true,
};

describe('product web readiness', () => {
  it('accepts a complete product and names every missing field', () => {
    expect(missingForWeb(complete)).toEqual([]);
    expect(
      missingForWeb({
        active: false,
        name: ' ',
        slug: 'Geçersiz Adres',
        description: '  ',
        metaTitle: null,
        metaDescription: '',
        category: { active: false },
        images: [],
        hasRetailPrice: false,
      }),
    ).toEqual([
      'Aktif durum',
      'Ürün adı',
      'Kategori (pasif)',
      'Perakende satış fiyatı',
      'Ürün açıklaması',
      'Ürün görseli',
      'SEO başlığı',
      'SEO açıklaması',
      'Ürün adresi (slug)',
    ]);
  });

  it('derives the four publishing states', () => {
    const state = (
      webEnabled: boolean,
      publishedAt: Date | null,
      webMissing: string[],
    ) => webStatus({ webEnabled, publishedAt, webMissing });
    expect(state(false, null, ['Ürün görseli'])).toBe('DRAFT');
    expect(state(false, null, [])).toBe('READY');
    expect(state(true, new Date(), [])).toBe('PUBLISHED');
    expect(state(false, new Date(), [])).toBe('UNPUBLISHED');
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
