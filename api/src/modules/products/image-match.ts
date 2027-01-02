export const IMAGE_MATCH_STATUSES = [
  'MATCHED',
  'NOT_FOUND',
  'AMBIGUOUS',
  'DUPLICATE',
] as const;

type Candidate = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  images: { contentHash: string | null }[];
};

/**
 * SKUs or barcodes a file name can stand for. "tns-001-2.jpg" is the SKU
 * TNS-001-2, or the second image of TNS-001.
 */
export function imageNameKeys(
  filename: string,
): { key: string; order: number }[] {
  const stem = filename
    .normalize('NFC')
    .replace(/\.[^.]+$/, '')
    .trim()
    .toUpperCase();
  const numbered = /^(.+?)(?:[\s_-]+(\d{1,2})|\s*\((\d{1,2})\))$/.exec(stem);
  return [
    { key: stem, order: 1 },
    ...(numbered
      ? [{ key: numbered[1], order: Number(numbered[2] ?? numbered[3]) }]
      : []),
  ];
}

/** Never guesses: a name that fits two products is reported, not matched. */
export function matchImageFiles(
  files: { filename: string; contentHash: string }[],
  products: Candidate[],
) {
  const byKey = new Map<string, Candidate[]>();
  for (const product of products) {
    for (const key of new Set([product.sku, product.barcode])) {
      if (key) byKey.set(key, [...(byKey.get(key) ?? []), product]);
    }
  }
  const seen = new Set(
    products.flatMap((product) =>
      product.images.map((image) => `${product.id}:${image.contentHash}`),
    ),
  );
  return files.map(({ filename, contentHash }) => {
    const hits = new Map<string, { product: Candidate; order: number }>();
    for (const { key, order } of imageNameKeys(filename)) {
      for (const product of byKey.get(key) ?? []) {
        if (!hits.has(product.id)) hits.set(product.id, { product, order });
      }
    }
    const [first] = hits.values();
    let status: (typeof IMAGE_MATCH_STATUSES)[number] = 'NOT_FOUND';
    if (hits.size > 1) status = 'AMBIGUOUS';
    else if (first) {
      const id = `${first.product.id}:${contentHash}`;
      status = seen.has(id) ? 'DUPLICATE' : 'MATCHED';
      seen.add(id);
    }
    const order = first?.order ?? 1;
    return {
      filename,
      status,
      order,
      products: [...hits.values()].map(({ product }) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        imageCount: product.images.length,
      })),
      alt: !first
        ? ''
        : order > 1
          ? `${first.product.name.slice(0, 190)} - ${order}`
          : first.product.name,
    };
  });
}
