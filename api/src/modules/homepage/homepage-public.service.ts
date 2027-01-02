import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Banner, Brand, Campaign, Category } from '@prisma/client';
import Redis from 'ioredis';
import { EnvironmentVariables } from '../../config/env.validation';
import { BannersService } from '../banners/banners.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ProductsService,
  ProductViewerContext,
  ShowcaseQuery,
} from '../products/products.service';
import { REDIS_CLIENT } from '../redis/redis.constants';
import {
  defaultSnapshot,
  HOMEPAGE_SLUG,
  HomepageSnapshot,
  SnapshotSection,
} from './homepage-admin.service';
import { collectRefs, SectionConfig } from './section-registry';
import { webVisible } from '../products/product-web';

const CACHE_TTL_SECONDS = 60;
/** Legal pages beyond the built-in three are linked once an admin has written them. */
const OPTIONAL_LEGAL_SLUGS = ['distance-sales', 'returns'];

type PublicBanner = Pick<
  Banner,
  'id' | 'title' | 'subtitle' | 'imageUrl' | 'mobileImageUrl' | 'imageAlt'
> & { buttonText: string | null; href: string | null };

type Lookups = {
  categories: Map<string, Category>;
  brands: Map<string, Brand>;
  campaigns: Map<string, Campaign>;
  banners: PublicBanner[];
  productCounts: Map<string, number>;
};

@Injectable()
export class HomepagePublicService {
  private readonly logger = new Logger(HomepagePublicService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly banners: BannersService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async getPublished(viewer: ProductViewerContext) {
    const activeId = await this.activeRevisionId();
    const build = async () => ({
      ...(await this.render(await this.loadSnapshot(activeId), viewer)),
      revisionId: activeId,
    });
    // Signed-in viewers may have customer-specific prices: never share those.
    return viewer.customerId
      ? build()
      : this.cached(`homepage:page:${activeId}`, build);
  }

  /** Header/footer content needed on every storefront page. */
  async getSettings() {
    const activeId = await this.activeRevisionId();
    return this.cached(`homepage:settings:${activeId}`, async () => {
      const [{ settings }, legal] = await Promise.all([
        this.loadSnapshot(activeId),
        this.prisma.legalPage.findMany({
          where: { slug: { in: OPTIONAL_LEGAL_SLUGS }, version: { gt: 1 } },
          select: { slug: true, title: true },
        }),
      ]);
      const env = (
        key: 'SITE_SUPPORT_PHONE' | 'SITE_SUPPORT_EMAIL' | 'SITE_ADDRESS',
      ) => this.config.get(key, { infer: true }) ?? '';
      return {
        ...settings,
        phone: settings.phone || env('SITE_SUPPORT_PHONE'),
        email: settings.email || env('SITE_SUPPORT_EMAIL'),
        address: settings.address || env('SITE_ADDRESS'),
        legalPages: legal,
      };
    });
  }

  /** `ignoreSchedule` lets the admin preview sections that start later. */
  async render(
    snapshot: HomepageSnapshot,
    viewer: ProductViewerContext,
    ignoreSchedule = false,
  ) {
    const now = Date.now();
    const visible = snapshot.sections.filter(
      (section) =>
        section.isActive &&
        (section.showOnDesktop || section.showOnMobile) &&
        (ignoreSchedule ||
          ((!section.startsAt || Date.parse(section.startsAt) <= now) &&
            (!section.endsAt || Date.parse(section.endsAt) >= now))),
    );
    const lookups = await this.loadLookups(visible);
    const sections = await Promise.all(
      visible.map(async (section) => {
        try {
          return {
            id: section.id,
            type: section.type,
            title: section.title,
            subtitle: section.subtitle,
            config: section.config,
            showOnDesktop: section.showOnDesktop,
            showOnMobile: section.showOnMobile,
            data: await this.resolveData(section, lookups, viewer),
          };
        } catch (error) {
          // One broken section must not take the page down.
          this.logger.error(
            `Section ${section.id} (${section.type}) skipped: ${
              error instanceof Error ? error.message : 'unknown'
            }`,
          );
          return null;
        }
      }),
    );
    return {
      seo: snapshot.seo,
      sections: sections.filter((section) => section !== null),
    };
  }

  /** Fetches everything sections refer to once, instead of per section. */
  private async loadLookups(sections: SnapshotSection[]): Promise<Lookups> {
    const now = new Date();
    const campaignIds = sections.flatMap(
      (section) => collectRefs(section.config).campaign,
    );
    const [categories, brands, campaigns, banners, counts] = await Promise.all([
      this.prisma.category.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.brand.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      }),
      campaignIds.length
        ? this.prisma.campaign.findMany({
            where: {
              id: { in: campaignIds },
              active: true,
              startsAt: { lte: now },
              endsAt: { gte: now },
            },
          })
        : [],
      sections.some((section) => section.type === 'HERO_BANNER')
        ? this.banners.listPublic()
        : [],
      sections.some((section) => section.config.showProductCount)
        ? this.prisma.product.groupBy({
            by: ['categoryId'],
            where: webVisible(),
            _count: true,
          })
        : [],
    ]);

    const categoryMap = byId(categories);
    const productCounts = new Map<string, number>();
    for (const { categoryId, _count } of counts) {
      // Credit the category and every ancestor; `seen` guards against bad trees.
      const seen = new Set<string>();
      let id: string | null | undefined = categoryId;
      while (id && !seen.has(id)) {
        seen.add(id);
        productCounts.set(id, (productCounts.get(id) ?? 0) + _count);
        id = categoryMap.get(id)?.parentId;
      }
    }
    return {
      categories: categoryMap,
      brands: byId(brands),
      campaigns: byId(campaigns),
      banners: banners.map((banner) => ({
        id: banner.id,
        title: banner.title,
        subtitle: banner.subtitle,
        imageUrl: banner.imageUrl,
        mobileImageUrl: banner.mobileImageUrl,
        imageAlt: banner.imageAlt,
        buttonText: banner.buttonText,
        href: bannerHref(banner),
      })),
      productCounts,
    };
  }

  private async resolveData(
    section: SnapshotSection,
    lookups: Lookups,
    viewer: ProductViewerContext,
  ): Promise<Record<string, unknown>> {
    const { config } = section;
    switch (section.type) {
      case 'HERO_BANNER': {
        const ids = config.bannerIds as string[];
        return {
          banners:
            config.source === 'CUSTOM'
              ? []
              : ids.length
                ? pick(byId(lookups.banners), ids)
                : lookups.banners,
        };
      }
      case 'PROMO_BANNER':
        return {
          items: (config.items as SectionConfig[]).flatMap(
            (item) => this.resolvePromoItem(item, lookups) ?? [],
          ),
        };
      case 'CATEGORY_GRID':
      case 'CATEGORY_CAROUSEL': {
        const ids = config.categoryIds as string[];
        const categories = ids.length
          ? pick(lookups.categories, ids)
          : [...lookups.categories.values()].filter((c) => !c.parentId);
        return {
          categories: categories.map((category) => ({
            id: category.id,
            name: category.name,
            slug: category.slug,
            image: category.image,
            icon: category.icon,
            ...(config.showProductCount
              ? { productCount: lookups.productCounts.get(category.id) ?? 0 }
              : {}),
          })),
        };
      }
      case 'BRAND_CAROUSEL': {
        const ids = config.brandIds as string[];
        const brands = ids.length
          ? pick(lookups.brands, ids)
          : [...lookups.brands.values()];
        return {
          brands: brands.map(({ id, name, slug, logo }) => ({
            id,
            name,
            slug,
            logo,
          })),
        };
      }
      case 'PRODUCT_CAROUSEL':
      case 'PRODUCT_GRID':
      case 'FEATURED_PRODUCTS':
      case 'NEW_ARRIVALS':
      case 'BEST_SELLERS':
      case 'CAMPAIGN_PRODUCTS':
        return this.resolveProducts(config, lookups, viewer);
      default:
        return {};
    }
  }

  private async resolveProducts(
    config: SectionConfig,
    lookups: Lookups,
    viewer: ProductViewerContext,
  ) {
    const source = config.source as ShowcaseQuery['source'];
    const category =
      source === 'CATEGORY'
        ? lookups.categories.get(config.categoryId as string)
        : undefined;
    const brand =
      source === 'BRAND'
        ? lookups.brands.get(config.brandId as string)
        : undefined;
    // The chosen record was deactivated or deleted: show nothing, not everything.
    if (
      (source === 'CATEGORY' && !category) ||
      (source === 'BRAND' && !brand)
    ) {
      return { products: [], href: null, image: null };
    }
    const products = await this.products.findShowcase(
      {
        source,
        sortBy: config.sortBy as ShowcaseQuery['sortBy'],
        limit: config.limit as number,
        productIds: config.productIds as string[],
        categorySlug: category?.slug,
        brandSlug: brand?.slug,
        campaignId: (config.campaignId as string | null) ?? undefined,
      },
      viewer,
    );
    return {
      products,
      href:
        (config.viewAllUrl as string) ||
        (category && `/categories/${category.slug}`) ||
        (brand && `/products?brand=${brand.slug}`) ||
        null,
      image: (config.image as string) || category?.image || null,
    };
  }

  private resolvePromoItem(item: SectionConfig, lookups: Lookups) {
    const base = {
      title: item.title as string,
      description: item.description as string,
      image: (item.image as string) || null,
      icon: (item.icon as string) || null,
    };
    if (item.linkType === 'CATEGORY') {
      const category = lookups.categories.get(item.categoryId as string);
      return (
        category && {
          ...base,
          title: base.title || category.name,
          image: base.image ?? category.image,
          icon: base.icon ?? category.icon,
          href: `/categories/${category.slug}`,
        }
      );
    }
    if (item.linkType === 'CAMPAIGN') {
      const campaign = lookups.campaigns.get(item.campaignId as string);
      return (
        campaign && {
          ...base,
          title: base.title || campaign.title || campaign.name,
          description: base.description || campaign.description || '',
          image: base.image ?? campaign.imageUrl,
          href: campaign.linkUrl || `/campaigns/${campaign.slug}`,
        }
      );
    }
    return { ...base, href: (item.url as string) || null };
  }

  private async activeRevisionId(): Promise<string | null> {
    const homepage = await this.prisma.homepage.findUnique({
      where: { slug: HOMEPAGE_SLUG },
      select: { activeRevisionId: true },
    });
    return homepage?.activeRevisionId ?? null;
  }

  private async loadSnapshot(
    revisionId: string | null,
  ): Promise<HomepageSnapshot> {
    if (revisionId) {
      const revision = await this.prisma.homepageRevision.findUniqueOrThrow({
        where: { id: revisionId },
      });
      return revision.snapshot as unknown as HomepageSnapshot;
    }
    return defaultSnapshot(
      await this.prisma.category.findMany({ where: { active: true } }),
    );
  }

  /**
   * The key contains the active revision id, so publishing switches every
   * instance to fresh content at once. The TTL bounds price/stock staleness.
   */
  private async cached<T>(key: string, build: () => Promise<T>): Promise<T> {
    const hit = await this.redis.get(key).catch(() => null);
    if (hit) return JSON.parse(hit) as T;
    const value = await build();
    await this.redis
      .set(key, JSON.stringify(value), 'EX', CACHE_TTL_SECONDS)
      .catch(() => undefined);
    return value;
  }
}

function byId<T extends { id: string }>(rows: T[]): Map<string, T> {
  return new Map(rows.map((row) => [row.id, row]));
}

/** Rows in the admin's order, silently skipping ones that no longer exist. */
function pick<T>(rows: Map<string, T>, ids: string[]): T[] {
  return ids.flatMap((id) => rows.get(id) ?? []);
}

export function bannerHref(
  banner: Pick<Banner, 'linkType' | 'linkValue'>,
): string | null {
  if (!banner.linkValue) return null;
  switch (banner.linkType) {
    case 'PRODUCT':
      return `/products/${encodeURIComponent(banner.linkValue)}`;
    case 'CATEGORY':
      return `/categories/${encodeURIComponent(banner.linkValue)}`;
    case 'CAMPAIGN':
      return `/campaigns/${encodeURIComponent(banner.linkValue)}`;
    case 'URL':
      return banner.linkValue;
    default:
      return null;
  }
}
