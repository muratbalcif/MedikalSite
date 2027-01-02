import { imageNameKeys, matchImageFiles } from './image-match';

const product = (id: string, sku: string, barcode: string | null = null) => ({
  id,
  sku,
  barcode,
  name: `Ürün ${id}`,
  images: [] as { contentHash: string | null }[],
});

describe('image file matching', () => {
  it('reads the SKU or barcode and the image number from the name', () => {
    expect(imageNameKeys('tns-001.JPG')).toEqual([
      { key: 'TNS-001', order: 1 },
    ]);
    expect(imageNameKeys('TNS-001_2.jpg')[1]).toEqual({
      key: 'TNS-001',
      order: 2,
    });
    expect(imageNameKeys('8690001112223 (3).webp')[1]).toEqual({
      key: '8690001112223',
      order: 3,
    });
  });

  it('matches by SKU and barcode and reports the rest', () => {
    const products = [
      product('a', 'TNS-001', '8690001112223'),
      product('b', 'MSK'),
      product('c', 'MSK-2'),
      { ...product('d', 'OLD'), images: [{ contentHash: 'h9' }] },
    ];
    const result = matchImageFiles(
      [
        { filename: 'tns-001.jpg', contentHash: 'h1' },
        { filename: '8690001112223-2.jpg', contentHash: 'h2' },
        { filename: 'TNS-001-3.jpg', contentHash: 'h1' },
        { filename: 'MSK-2.jpg', contentHash: 'h3' },
        { filename: 'yok.jpg', contentHash: 'h4' },
        { filename: 'old.jpg', contentHash: 'h9' },
      ],
      products,
    );
    expect(result.map((item) => item.status)).toEqual([
      'MATCHED',
      'MATCHED',
      'DUPLICATE',
      'AMBIGUOUS',
      'NOT_FOUND',
      'DUPLICATE',
    ]);
    expect(result[1]).toMatchObject({ order: 2, alt: 'Ürün a - 2' });
    expect(result[3].products.map((item) => item.sku)).toEqual([
      'MSK-2',
      'MSK',
    ]);
  });
});
