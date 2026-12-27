import { BadRequestException } from '@nestjs/common';
import * as Joi from 'joi';
import { STOREFRONT_ICONS } from '../../common/constants/storefront-icons';
import {
  SAFE_IMAGE_PATTERN,
  SAFE_LINK_PATTERN,
} from '../../common/utils/safe-link.util';
import { sanitizeProductHtml } from '../products/product-html.sanitize';
import { SHOWCASE_SORTS, SHOWCASE_SOURCES } from '../products/products.service';

const text = (max: number) => Joi.string().trim().allow('').max(max);
const link = () =>
  text(1000).pattern(SAFE_LINK_PATTERN).default('').messages({
    'string.pattern.base':
      '{{#label}}: / ile başlayan bir yol veya https:// adresi girin',
  });
const image = () =>
  text(1000).pattern(SAFE_IMAGE_PATTERN).default('').messages({
    'string.pattern.base': '{{#label}}: geçerli bir görsel adresi girin',
  });
const uuid = () => Joi.string().uuid();
const optionalId = () => uuid().empty('').allow(null).default(null);
const idList = () => Joi.array().items(uuid()).unique().max(50).default([]);
const icon = () =>
  Joi.string()
    .valid('', ...STOREFRONT_ICONS)
    .default('');
const html = () =>
  Joi.string()
    .allow('')
    .max(50_000)
    .default('')
    .custom((value: string) => sanitizeProductHtml(value) ?? '');

/** Design options shared by every section type. */
const design = {
  background: Joi.string().valid('NONE', 'SOFT', 'TINT').default('NONE'),
};
const columns = (desktop: number, tablet: number, mobile: number) => ({
  columnsDesktop: Joi.number().integer().min(1).max(8).default(desktop),
  columnsTablet: Joi.number().integer().min(1).max(6).default(tablet),
  columnsMobile: Joi.number().integer().min(1).max(3).default(mobile),
});

const productConfig = (source?: (typeof SHOWCASE_SOURCES)[number]) =>
  Joi.object({
    ...design,
    ...columns(5, 3, 2),
    // Types such as BEST_SELLERS pin the source; the generic ones let the admin choose.
    source: source
      ? Joi.any()
          .custom(() => source)
          .default(source)
      : Joi.string()
          .valid(...SHOWCASE_SOURCES)
          .default('NEWEST'),
    productIds: idList(),
    categoryId: optionalId(),
    brandId: optionalId(),
    campaignId: optionalId(),
    limit: Joi.number().integer().min(1).max(24).default(10),
    sortBy: Joi.string()
      .valid(...SHOWCASE_SORTS)
      .default('MANUAL'),
    showPrice: Joi.boolean().default(true),
    showAddToCart: Joi.boolean().default(true),
    showFavorite: Joi.boolean().default(true),
    image: image(),
    viewAllText: text(60).default('Tümünü Gör'),
    viewAllUrl: link(),
  }).custom((value: SectionConfig, helpers) => {
    const missing =
      (value.source === 'CATEGORY' && !value.categoryId && 'Kategori seçin') ||
      (value.source === 'BRAND' && !value.brandId && 'Marka seçin');
    return missing ? helpers.message({ custom: missing }) : value;
  });

const categoryConfig = (desktop: number) =>
  Joi.object({
    ...design,
    ...columns(desktop, 3, 2),
    categoryIds: idList(),
    showProductCount: Joi.boolean().default(false),
  });

/**
 * One entry per section type. To add a type: add its schema here, a renderer in
 * web/components/homepage/section-registry.tsx and an editor entry in
 * admin/lib/homepage-sections.ts. No migration is needed.
 */
export const SECTION_REGISTRY = {
  HERO_BANNER: Joi.object({
    ...design,
    source: Joi.string().valid('BANNERS', 'CUSTOM').default('BANNERS'),
    bannerIds: idList(),
    desktopImage: image(),
    mobileImage: image(),
    imageAlt: text(300).default(''),
    buttonText: text(60).default(''),
    buttonUrl: link(),
    showText: Joi.boolean().default(true),
    autoplaySeconds: Joi.number().integer().min(0).max(30).default(6),
  }),
  PROMO_BANNER: Joi.object({
    ...design,
    ...columns(6, 3, 2),
    items: Joi.array()
      .max(24)
      .default([])
      .items(
        Joi.object({
          title: text(120).default(''),
          description: text(300).default(''),
          image: image(),
          icon: icon(),
          linkType: Joi.string()
            .valid('URL', 'CATEGORY', 'CAMPAIGN')
            .default('URL'),
          url: link(),
          categoryId: optionalId(),
          campaignId: optionalId(),
        }),
      ),
  }),
  CATEGORY_GRID: categoryConfig(5),
  CATEGORY_CAROUSEL: categoryConfig(6),
  BRAND_CAROUSEL: Joi.object({
    ...design,
    ...columns(8, 5, 3),
    brandIds: idList(),
    showName: Joi.boolean().default(true),
  }),
  PRODUCT_CAROUSEL: productConfig(),
  PRODUCT_GRID: productConfig(),
  FEATURED_PRODUCTS: productConfig('FEATURED'),
  NEW_ARRIVALS: productConfig('NEWEST'),
  BEST_SELLERS: productConfig('BEST_SELLING'),
  CAMPAIGN_PRODUCTS: productConfig('CAMPAIGN'),
  EDITORIAL_CONTENT: Joi.object({
    ...design,
    html: html(),
    image: image(),
    imageAlt: text(300).default(''),
    imagePosition: Joi.string().valid('LEFT', 'RIGHT').default('RIGHT'),
    buttonText: text(60).default(''),
    buttonUrl: link(),
  }),
  TRUST_FEATURES: Joi.object({
    ...design,
    ...columns(4, 2, 2),
    items: Joi.array()
      .max(8)
      .default([])
      .items(
        Joi.object({
          icon: icon(),
          title: text(120).required(),
          description: text(300).default(''),
        }),
      ),
  }),
  HTML_CONTENT: Joi.object({ ...design, html: html() }),
} satisfies Record<string, Joi.ObjectSchema>;

export type SectionType = keyof typeof SECTION_REGISTRY;
export const SECTION_TYPES = Object.keys(SECTION_REGISTRY) as SectionType[];

/** Config after validation; the per-type schema above is the source of truth. */
export type SectionConfig = Record<string, unknown>;

export const seoSchema = Joi.object({
  title: text(120).default(''),
  description: text(320).default(''),
  canonicalUrl: link(),
  ogTitle: text(120).default(''),
  ogDescription: text(320).default(''),
  ogImage: image(),
});

export const settingsSchema = Joi.object({
  announcement: Joi.object({
    isActive: Joi.boolean().default(true),
    items: Joi.array()
      .max(8)
      .default([])
      .items(
        Joi.object({
          text: text(160).required(),
          url: link(),
          icon: icon(),
        }),
      ),
  }).default({ isActive: true, items: [] }),
  phone: text(40).default(''),
  whatsapp: text(20)
    .pattern(/^\+?[\d\s]+$/)
    .default('')
    .messages({
      'string.pattern.base':
        'WhatsApp numarasını ülke koduyla yazın (örn. 90532…)',
    }),
  email: Joi.string().email().allow('').default(''),
  address: text(300).default(''),
  footerText: text(400).default(''),
  instagram: link(),
  facebook: link(),
  youtube: link(),
  x: link(),
});

export type HomepageSeo = Record<
  | 'title'
  | 'description'
  | 'canonicalUrl'
  | 'ogTitle'
  | 'ogDescription'
  | 'ogImage',
  string
>;

export type HomepageSettings = Record<
  | 'phone'
  | 'whatsapp'
  | 'email'
  | 'address'
  | 'footerText'
  | 'instagram'
  | 'facebook'
  | 'youtube'
  | 'x',
  string
> & {
  announcement: {
    isActive: boolean;
    items: { text: string; url: string; icon: string }[];
  };
};

/** Validates, fills defaults and drops unknown keys; 400 with every problem listed. */
export function validateWith<T>(schema: Joi.Schema, value: unknown): T {
  const result = schema.validate(value ?? {}, {
    abortEarly: false,
    stripUnknown: true,
    errors: { wrap: { label: false } },
  });
  if (result.error) {
    throw new BadRequestException(result.error.details.map((d) => d.message));
  }
  return result.value as T;
}

export function validateSectionConfig(
  type: string,
  config: unknown,
): SectionConfig {
  if (!Object.hasOwn(SECTION_REGISTRY, type)) {
    throw new BadRequestException(`Bilinmeyen bölüm tipi: ${type}`);
  }
  return validateWith(SECTION_REGISTRY[type as SectionType], config);
}

export type SectionRefs = Record<
  'product' | 'category' | 'brand' | 'banner' | 'campaign',
  string[]
>;

/** Every catalog id a config points at, by the naming convention `<entity>Id(s)`. */
export function collectRefs(config: SectionConfig): SectionRefs {
  const refs: SectionRefs = {
    product: [],
    category: [],
    brand: [],
    banner: [],
    campaign: [],
  };
  const visit = (node: Record<string, unknown>) => {
    for (const entity of Object.keys(refs) as (keyof SectionRefs)[]) {
      const single = node[`${entity}Id`];
      const many = node[`${entity}Ids`];
      if (typeof single === 'string') refs[entity].push(single);
      if (Array.isArray(many)) refs[entity].push(...(many as string[]));
    }
  };
  visit(config);
  if (Array.isArray(config.items)) {
    (config.items as Record<string, unknown>[]).forEach(visit);
  }
  return refs;
}
