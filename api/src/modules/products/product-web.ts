/** What the web store and the customer app may show or sell. */
export const WEB_VISIBLE = { active: true, webEnabled: true } as const;

export function isWebVisible(product: {
  active: boolean;
  webEnabled: boolean;
}): boolean {
  return product.active && product.webEnabled;
}

/** Turkish labels of what still has to be filled in before web publishing. */
export function missingForWeb(product: {
  active: boolean;
  name: string;
  description: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  category: { active?: boolean };
  images: unknown[];
  price?: { amount: string } | null;
}): string[] {
  const checks: [boolean, string][] = [
    [product.active, 'Aktif durum'],
    [Boolean(product.name.trim()), 'Ürün adı'],
    [product.category.active !== false, 'Kategori (pasif)'],
    [Number(product.price?.amount ?? 0) > 0, 'Satış fiyatı'],
    [Boolean(product.description?.trim()), 'Ürün açıklaması'],
    [product.images.length > 0, 'Ürün görseli'],
    [Boolean(product.metaTitle?.trim()), 'SEO başlığı'],
    [Boolean(product.metaDescription?.trim()), 'SEO açıklaması'],
  ];
  return checks.filter(([ok]) => !ok).map(([, label]) => label);
}

type SeoSource = {
  name: string;
  description?: string | null;
  brand: string;
  category: string;
};

/** SEO texts built only from the product's own data. */
export function defaultSeo(product: SeoSource): {
  metaTitle: string;
  metaDescription: string;
} {
  const text = product.description?.replace(/\s+/g, ' ').trim();
  return {
    metaTitle: product.name,
    metaDescription: shorten(
      text ||
        `${product.name}. Marka: ${product.brand}. Kategori: ${product.category}.`,
      160,
    ),
  };
}

/** "{ad} | {marka}" -> "Hepa Maske | 3M" */
export function fillSeoTemplate(
  template: string,
  product: SeoSource & { sku: string },
  max: number,
): string {
  const values: Record<string, string> = {
    ad: product.name,
    marka: product.brand,
    kategori: product.category,
    kod: product.sku,
  };
  return shorten(
    template.replace(
      /\{(ad|marka|kategori|kod)\}/g,
      (_, key: string) => values[key],
    ),
    max,
  );
}

function shorten(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max / 2 ? space : max - 1).trimEnd()}…`;
}
