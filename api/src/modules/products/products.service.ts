import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ResolvedPriceDto } from '../pricing/dto/pricing.dto';
import { Prisma, UserType } from '@prisma/client';
import {
  PaginatedResponseDto,
  buildPaginatedResponse,
} from '../../common/dto/pagination.dto';
import { AuditService } from '../audit/audit.service';
import { uniqueSlug } from '../../common/utils/slug.util';
import { categoryTreeWhere } from '../categories/category-tree.util';
import {
  InventoryService,
  WEB_STOCK,
  defaultWarehouseId,
} from '../inventory/inventory.service';
import { PriceService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { R2StorageService } from '../storage/r2-storage.service';
import {
  AdminProductQueryDto,
  ProductSearchQueryDto,
  ProductSort,
  PublicProductQueryDto,
} from './dto/product-query.dto';
import {
  BulkProductWebResultDto,
  ImageMatchDto,
  ProductDetailDto,
  ProductImageResponseDto,
  ProductListItemDto,
} from './dto/product-response.dto';
import {
  BulkEditProductsDto,
  BulkProductStatusDto,
  BulkProductWebDto,
  CreateProductDto,
  MatchImagesDto,
  RegisterProductImageDto,
  ReorderImagesDto,
  UpdateProductDto,
  UpdateProductImageDto,
} from './dto/product.dto';
import {
  AttributeTemplatesService,
  toAttributeResponse,
} from './attribute-templates.service';
import { imageNameKeys, matchImageFiles } from './image-match';
import { sanitizeProductHtml } from './product-html.sanitize';
import {
  defaultSeo,
  fillSeoTemplate,
  missingForWeb,
  validRetailPrice,
  webReady,
  webStatus,
  webVisible,
} from './product-web';

const productListInclude = {
  brand: true,
  category: true,
  images: {
    orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
  },
  inventories: WEB_STOCK,
} satisfies Prisma.ProductInclude;

const productDetailInclude = {
  ...productListInclude,
  attributes: { orderBy: { sortOrder: 'asc' as const } },
  compatibility: { orderBy: { manufacturer: 'asc' as const } },
} satisfies Prisma.ProductInclude;

/** The public rule (webVisible) as findMany filters. */
const PUBLIC_ONLY = { active: true, webEnabled: true, webReady: true } as const;

const NEW_PRODUCT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

type ProductListRecord = Prisma.ProductGetPayload<{
  include: typeof productListInclude;
}>;

type ProductDetailRecord = Prisma.ProductGetPayload<{
  include: typeof productDetailInclude;
}>;

export const SHOWCASE_SOURCES = [
  'NEWEST',
  'FEATURED',
  'POPULAR',
  'BEST_SELLING',
  'CAMPAIGN',
  'DISCOUNTED',
  'CATEGORY',
  'BRAND',
  'MANUAL',
] as const;

/** MANUAL keeps the source's own order (hand-picked order, best sellers first…). */
export const SHOWCASE_SORTS = [
  'MANUAL',
  'NEWEST',
  'PRICE_ASC',
  'PRICE_DESC',
  'NAME',
] as const;

export interface ShowcaseQuery {
  source: (typeof SHOWCASE_SOURCES)[number];
  sortBy: (typeof SHOWCASE_SORTS)[number];
  limit: number;
  productIds: string[];
  categorySlug?: string;
  brandSlug?: string;
  campaignId?: string;
}

const SHOWCASE_SORT: Partial<Record<ShowcaseQuery['sortBy'], ProductSort>> = {
  PRICE_ASC: ProductSort.PRICE_ASC,
  PRICE_DESC: ProductSort.PRICE_DESC,
  NAME: ProductSort.NAME,
};

export interface ProductViewerContext {
  customerId?: string;
  userType?: UserType;
}

/** The struck-through price next to `price`, or null when nothing is reduced. */
export function compareAt(
  price: ResolvedPriceDto | null,
  retail: ResolvedPriceDto | null,
): ResolvedPriceDto | null {
  if (!price) return null;
  // The public "retail" lookup returns the campaign price as well, so a campaign
  // is compared with the price it was calculated from.
  if (price.type === 'CAMPAIGN' && Number(price.discountAmount) > 0) {
    return {
      ...price,
      type: 'RETAIL',
      amount: price.basePrice,
      finalPrice: price.basePrice,
      discountAmount: '0.00',
      discountPercentage: '0.00',
      campaignId: null,
    };
  }
  return retail && price.type !== 'RETAIL' && retail.amount !== price.amount
    ? retail
    : null;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly priceService: PriceService,
    private readonly storage: R2StorageService,
    private readonly audit: AuditService,
    private readonly attributeTemplates: AttributeTemplatesService,
  ) {}

  toListItem(
    product: ProductListRecord,
    extras?: {
      price?: ProductListItemDto['price'];
      compareAtPrice?: ProductListItemDto['compareAtPrice'];
    },
  ): ProductListItemDto {
    const price = extras?.price ?? null;
    return {
      id: product.id,
      sku: product.sku,
      barcode: product.barcode,
      name: product.name,
      slug: product.slug,
      description: product.description,
      vatRate: product.vatRate.toFixed(2),
      active: product.active,
      posEnabled: product.posEnabled,
      webEnabled: product.webEnabled,
      publishedAt: product.publishedAt?.toISOString() ?? null,
      isFeatured: product.isFeatured,
      metaTitle: product.metaTitle,
      metaDescription: product.metaDescription,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
      brand: {
        id: product.brand.id,
        name: product.brand.name,
        slug: product.brand.slug,
        logo: product.brand.logo,
        active: product.brand.active,
      },
      category: {
        id: product.category.id,
        name: product.category.name,
        slug: product.category.slug,
        active: product.category.active,
      },
      images: product.images.map((image) => this.toImageResponse(image)),
      price,
      compareAtPrice: extras?.compareAtPrice ?? null,
      stock: this.inventoryService.toPublicStock(
        product.inventories[0] ?? null,
      ),
      onCampaign: price?.type === 'CAMPAIGN',
      isNew: Date.now() - product.createdAt.getTime() < NEW_PRODUCT_WINDOW_MS,
    };
  }

  toDetail(
    product: ProductDetailRecord,
    extras?: {
      price?: ProductListItemDto['price'];
      compareAtPrice?: ProductListItemDto['compareAtPrice'];
    },
  ): ProductDetailDto {
    return {
      ...this.toListItem(product, extras),
      attributes: product.attributes.map(toAttributeResponse),
      compatibility: product.compatibility.map((item) => ({
        id: item.id,
        manufacturer: item.manufacturer,
        model: item.model,
        modelYear: item.modelYear,
        notes: item.notes,
      })),
      technicalHtml: product.technicalHtml ?? null,
      compatibilityHtml: product.compatibilityHtml ?? null,
    };
  }

  private sanitizeHtmlFields(dto: {
    technicalHtml?: string | null;
    compatibilityHtml?: string | null;
  }): {
    technicalHtml?: string | null;
    compatibilityHtml?: string | null;
  } {
    try {
      const result: {
        technicalHtml?: string | null;
        compatibilityHtml?: string | null;
      } = {};
      if (dto.technicalHtml !== undefined) {
        result.technicalHtml = sanitizeProductHtml(dto.technicalHtml);
      }
      if (dto.compatibilityHtml !== undefined) {
        result.compatibilityHtml = sanitizeProductHtml(dto.compatibilityHtml);
      }
      return result;
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid HTML content',
      );
    }
  }

  private toImageResponse(image: {
    id: string;
    url: string;
    objectKey: string | null;
    alt: string | null;
    sortOrder: number;
    isPrimary: boolean;
  }): ProductImageResponseDto {
    return {
      id: image.id,
      url: image.url,
      objectKey: image.objectKey,
      alt: image.alt,
      sortOrder: image.sortOrder,
      isPrimary: image.isPrimary,
    };
  }

  async findPublic(
    query: PublicProductQueryDto,
    viewer: ProductViewerContext = {},
  ): Promise<PaginatedResponseDto<ProductListItemDto>> {
    return this.findMany(
      {
        ...query,
        ...PUBLIC_ONLY,
      },
      viewer,
    );
  }

  async findFeatured(
    limit = 8,
    viewer: ProductViewerContext = {},
  ): Promise<ProductListItemDto[]> {
    const products = await this.prisma.product.findMany({
      where: { ...webVisible(), isFeatured: true },
      include: productListInclude,
      orderBy: [{ featuredSortOrder: 'asc' }, { updatedAt: 'desc' }],
      take: limit,
    });
    return this.enrichList(products, viewer);
  }

  async setFeatured(
    productId: string,
    input: { isFeatured: boolean; featuredSortOrder?: number },
    adminUserId?: string,
  ): Promise<ProductDetailDto> {
    const existing = await this.prisma.product.findUnique({
      where: { id: productId },
    });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }
    const product = await this.prisma.product.update({
      where: { id: productId },
      data: {
        isFeatured: input.isFeatured,
        featuredSortOrder:
          input.featuredSortOrder ?? existing.featuredSortOrder,
      },
      include: productDetailInclude,
    });
    if (adminUserId) {
      await this.audit.log({
        adminUserId,
        action: 'FEATURED_PRODUCT_UPDATED',
        entityType: 'Product',
        entityId: productId,
        metadata: {
          isFeatured: input.isFeatured,
          featuredSortOrder: product.featuredSortOrder,
        },
      });
    }
    return this.toDetail(product);
  }

  async findBestSelling(
    limit = 8,
    viewer: ProductViewerContext = {},
  ): Promise<ProductListItemDto[]> {
    const result = await this.findMany(
      {
        page: 1,
        limit,
        ...PUBLIC_ONLY,
        sort: ProductSort.BEST_SELLING,
      },
      viewer,
    );
    return result.items;
  }

  async findCampaignProducts(
    limit = 8,
    viewer: ProductViewerContext = {},
  ): Promise<ProductListItemDto[]> {
    const result = await this.findMany(
      {
        page: 1,
        limit,
        ...PUBLIC_ONLY,
        onCampaign: true,
        sort: ProductSort.NEWEST,
      },
      viewer,
    );
    return result.items;
  }

  /** Product list behind a homepage showcase section. */
  async findShowcase(
    query: ShowcaseQuery,
    viewer: ProductViewerContext = {},
  ): Promise<ProductListItemDto[]> {
    const { source, limit, sortBy } = query;
    if (!['MANUAL', 'POPULAR', 'CAMPAIGN', 'DISCOUNTED'].includes(source)) {
      if (source === 'FEATURED') {
        return this.sortShowcase(
          await this.findFeatured(limit, viewer),
          sortBy,
        );
      }
      const result = await this.findMany(
        {
          page: 1,
          limit,
          ...PUBLIC_ONLY,
          category: query.categorySlug,
          brand: query.brandSlug,
          sort:
            source === 'BEST_SELLING'
              ? ProductSort.BEST_SELLING
              : (SHOWCASE_SORT[sortBy] ?? ProductSort.NEWEST),
        },
        viewer,
      );
      return result.items;
    }

    const now = new Date();
    const inActiveCampaign: Prisma.ProductWhereInput = {
      campaignProducts: {
        some: {
          campaignId: query.campaignId,
          campaign: {
            active: true,
            startsAt: { lte: now },
            endsAt: { gte: now },
          },
        },
      },
    };
    const where: Prisma.ProductWhereInput = { ...webVisible() };
    if (source === 'MANUAL') where.id = { in: query.productIds };
    if (source === 'CAMPAIGN') Object.assign(where, inActiveCampaign);
    if (source === 'DISCOUNTED') {
      where.OR = [
        inActiveCampaign,
        { prices: { some: { type: 'CAMPAIGN', active: true } } },
      ];
    }

    const products = await this.prisma.product.findMany({
      where,
      include: productListInclude,
      orderBy:
        source === 'POPULAR'
          ? [{ favorites: { _count: 'desc' } }, { createdAt: 'desc' }]
          : { createdAt: 'desc' },
      // shortcut: price sorting considers the newest 100 matches, page in SQL if a campaign outgrows that.
      take: source === 'POPULAR' ? limit : 100,
    });
    let items = await this.enrichList(products, viewer);
    if (source === 'DISCOUNTED') {
      items = items.filter((item) => Number(item.price?.discountAmount) > 0);
    }
    if (source === 'MANUAL') {
      const order = new Map(query.productIds.map((id, index) => [id, index]));
      items.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    }
    return this.sortShowcase(items, sortBy).slice(0, limit);
  }

  private sortShowcase(
    items: ProductListItemDto[],
    sortBy: ShowcaseQuery['sortBy'],
  ): ProductListItemDto[] {
    switch (sortBy) {
      case 'PRICE_ASC':
        return items.sort((a, b) => this.priceValue(a) - this.priceValue(b));
      case 'PRICE_DESC':
        // Unpriced products resolve to Infinity; keep them last here too.
        return items.sort(
          (a, b) =>
            Number(Boolean(b.price)) - Number(Boolean(a.price)) ||
            this.priceValue(b) - this.priceValue(a),
        );
      case 'NAME':
        return items.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      case 'NEWEST':
        return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      default:
        return items;
    }
  }

  async findPublicByCategorySlug(
    categorySlug: string,
    query: PublicProductQueryDto,
    viewer: ProductViewerContext = {},
  ): Promise<PaginatedResponseDto<ProductListItemDto>> {
    return this.findMany(
      {
        ...query,
        category: categorySlug,
        ...PUBLIC_ONLY,
      },
      viewer,
    );
  }

  async searchPublic(
    query: ProductSearchQueryDto,
    viewer: ProductViewerContext = {},
  ): Promise<PaginatedResponseDto<ProductListItemDto>> {
    return this.findMany(
      {
        page: query.page,
        limit: query.limit,
        search: query.q,
        ...PUBLIC_ONLY,
        sort: ProductSort.NEWEST,
      },
      viewer,
    );
  }

  async findPublicBySlug(
    slug: string,
    viewer: ProductViewerContext = {},
  ): Promise<ProductDetailDto> {
    const product = await this.prisma.product.findFirst({
      where: { slug, ...webVisible() },
      include: productDetailInclude,
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    const price = await this.priceService.resolvePrice(product.id, viewer);
    const retail = await this.priceService.resolvePrice(product.id, {});
    const compareAtPrice = compareAt(price, retail);
    return this.toDetail(product, { price, compareAtPrice });
  }

  async findRelated(
    slug: string,
    limit = 8,
    viewer: ProductViewerContext = {},
  ): Promise<ProductListItemDto[]> {
    const current = await this.prisma.product.findFirst({
      where: { slug, ...webVisible() },
      select: { id: true, categoryId: true, brandId: true },
    });
    if (!current) {
      throw new NotFoundException('Product not found');
    }

    const related = await this.prisma.product.findMany({
      where: {
        ...webVisible(),
        id: { not: current.id },
        OR: [{ categoryId: current.categoryId }, { brandId: current.brandId }],
      },
      include: productListInclude,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return this.enrichList(related, viewer);
  }

  async findAllAdmin(
    query: AdminProductQueryDto,
  ): Promise<PaginatedResponseDto<ProductListItemDto>> {
    const page = await this.findMany(query);
    await this.addWebState(page.items);
    return page;
  }

  /** Publishing state and what is missing, for admin answers only. */
  private async addWebState(items: ProductListItemDto[]): Promise<void> {
    const priced = await this.withRetailPrice(items.map((item) => item.id));
    for (const item of items) {
      const webMissing = missingForWeb({
        ...item,
        hasRetailPrice: priced.has(item.id),
      });
      item.webMissing = webMissing;
      item.webStatus = webStatus({
        webEnabled: Boolean(item.webEnabled),
        publishedAt: item.publishedAt ?? null,
        webMissing,
      });
    }
  }

  private async withRetailPrice(productIds: string[]): Promise<Set<string>> {
    const rows = await this.prisma.productPrice.findMany({
      where: { productId: { in: productIds }, ...validRetailPrice() },
      select: { productId: true },
    });
    return new Set(rows.map((row) => row.productId));
  }

  /** A free web address for a text. `available`: the text itself is usable. */
  async suggestSlug(
    text: string,
    excludeId?: string,
  ): Promise<{ slug: string; available: boolean }> {
    const slug = await uniqueSlug(text, async (candidate) =>
      Boolean(
        await this.prisma.product.findFirst({
          where: { slug: candidate, id: { not: excludeId } },
          select: { id: true },
        }),
      ),
    );
    return { slug, available: slug === text };
  }

  /** One above the highest ST code, closed products included; gaps are not reused. */
  async nextSku(): Promise<{ sku: string }> {
    const [{ last }] = await this.prisma.$queryRaw<[{ last: number | null }]>`
      SELECT MAX(SUBSTRING(sku FROM 3)::int) AS last
      FROM products WHERE sku ~ '^ST[0-9]{5,9}$'`;
    return { sku: `ST${String((last ?? 0) + 1).padStart(5, '0')}` };
  }

  async findAdminById(id: string): Promise<ProductDetailDto> {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: productDetailInclude,
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    const price = await this.priceService.resolvePrice(product.id);
    const detail = this.toDetail(product, { price });
    await this.addWebState([detail]);
    return detail;
  }

  async create(
    dto: CreateProductDto,
    adminUserId?: string,
  ): Promise<ProductDetailDto> {
    await this.ensureUniqueFields(dto.sku, dto.slug, dto.barcode);
    await this.ensureBrandAndCategory(dto.brandId, dto.categoryId);
    this.ensureSinglePrimaryImage(dto.images);
    const htmlFields = this.sanitizeHtmlFields(dto);
    const attributes =
      dto.attributes &&
      (await this.attributeTemplates.prepare(dto.categoryId, dto.attributes));

    const product = await this.prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          sku: dto.sku,
          barcode: dto.barcode,
          name: dto.name,
          slug: dto.slug,
          description: dto.description,
          metaTitle: dto.metaTitle,
          metaDescription: dto.metaDescription,
          technicalHtml: htmlFields.technicalHtml,
          compatibilityHtml: htmlFields.compatibilityHtml,
          brandId: dto.brandId,
          categoryId: dto.categoryId,
          vatRate: new Prisma.Decimal(dto.vatRate),
          active: dto.active ?? true,
          posEnabled: dto.posEnabled,
          images: dto.images
            ? {
                create: dto.images.map((image) => ({
                  url: image.url,
                  objectKey: image.objectKey,
                  alt: image.alt,
                  sortOrder: image.sortOrder ?? 0,
                  isPrimary: image.isPrimary ?? false,
                })),
              }
            : undefined,
          attributes: attributes ? { create: attributes } : undefined,
          compatibility: dto.compatibility
            ? {
                create: dto.compatibility.map((item) => ({
                  manufacturer: item.manufacturer,
                  model: item.model,
                  modelYear: item.modelYear,
                  notes: item.notes,
                })),
              }
            : undefined,
        },
        include: productDetailInclude,
      });
      await tx.inventory.create({
        data: {
          productId: created.id,
          warehouseId: await defaultWarehouseId(tx),
          quantity: 0,
          reservedQuantity: 0,
          minimumQuantity: 0,
        },
      });
      return tx.product.findUniqueOrThrow({
        where: { id: created.id },
        include: productDetailInclude,
      });
    });

    if (adminUserId) {
      await this.audit.log({
        adminUserId,
        action: 'PRODUCT_CREATED',
        entityType: 'Product',
        entityId: product.id,
        metadata: { sku: product.sku },
      });
    }

    return this.toDetail(product);
  }

  async update(
    id: string,
    dto: UpdateProductDto,
    adminUserId?: string,
  ): Promise<ProductDetailDto> {
    const existing = await this.prisma.product.findUnique({
      where: { id },
      include: { attributes: true },
    });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    if (dto.sku || dto.slug || dto.barcode !== undefined) {
      await this.ensureUniqueFields(
        dto.sku ?? existing.sku,
        dto.slug ?? existing.slug,
        dto.barcode === undefined ? existing.barcode : dto.barcode,
        id,
      );
    }

    if (dto.brandId || dto.categoryId) {
      await this.ensureBrandAndCategory(
        dto.brandId ?? existing.brandId,
        dto.categoryId ?? existing.categoryId,
      );
    }

    if (dto.images) {
      this.ensureSinglePrimaryImage(dto.images);
    }
    const htmlFields = this.sanitizeHtmlFields(dto);
    const attributes =
      dto.attributes &&
      (await this.attributeTemplates.prepare(
        dto.categoryId ?? existing.categoryId,
        dto.attributes,
        existing.attributes,
      ));

    const product = await this.prisma.$transaction(async (tx) => {
      if (dto.images) {
        await tx.productImage.deleteMany({ where: { productId: id } });
      }
      if (dto.attributes) {
        await tx.productAttribute.deleteMany({ where: { productId: id } });
      }
      if (dto.compatibility) {
        await tx.productCompatibility.deleteMany({ where: { productId: id } });
      }

      return tx.product.update({
        where: { id },
        data: {
          sku: dto.sku,
          barcode: dto.barcode,
          name: dto.name,
          slug: dto.slug,
          description: dto.description,
          metaTitle: dto.metaTitle,
          metaDescription: dto.metaDescription,
          ...(htmlFields.technicalHtml !== undefined
            ? { technicalHtml: htmlFields.technicalHtml }
            : {}),
          ...(htmlFields.compatibilityHtml !== undefined
            ? { compatibilityHtml: htmlFields.compatibilityHtml }
            : {}),
          brandId: dto.brandId,
          categoryId: dto.categoryId,
          vatRate:
            dto.vatRate === undefined
              ? undefined
              : new Prisma.Decimal(dto.vatRate),
          active: dto.active,
          posEnabled: dto.posEnabled,
          images: dto.images
            ? {
                create: dto.images.map((image) => ({
                  url: image.url,
                  objectKey: image.objectKey,
                  alt: image.alt,
                  sortOrder: image.sortOrder ?? 0,
                  isPrimary: image.isPrimary ?? false,
                })),
              }
            : undefined,
          attributes: attributes ? { create: attributes } : undefined,
          compatibility: dto.compatibility
            ? {
                create: dto.compatibility.map((item) => ({
                  manufacturer: item.manufacturer,
                  model: item.model,
                  modelYear: item.modelYear,
                  notes: item.notes,
                })),
              }
            : undefined,
        },
        include: productDetailInclude,
      });
    });

    if (adminUserId) {
      const action =
        dto.active === undefined
          ? 'PRODUCT_UPDATED'
          : dto.active
            ? 'PRODUCT_ACTIVATED'
            : 'PRODUCT_DEACTIVATED';
      await this.audit.log({
        adminUserId,
        action: dto.active === undefined ? 'PRODUCT_UPDATED' : action,
        entityType: 'Product',
        entityId: id,
        metadata: { sku: product.sku, fields: Object.keys(dto) },
      });
    }

    return this.toDetail(product);
  }

  async softDelete(
    id: string,
    adminUserId?: string,
  ): Promise<ProductDetailDto> {
    const existing = await this.prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    const orderItemCount = await this.prisma.orderItem.count({
      where: { productId: id },
    });

    // Never hard-delete; preserve order history snapshots via soft deactivate.
    const product = await this.prisma.product.update({
      where: { id },
      data: { active: false },
      include: productDetailInclude,
    });
    if (adminUserId) {
      await this.audit.log({
        adminUserId,
        action: 'PRODUCT_DEACTIVATED',
        entityType: 'Product',
        entityId: id,
        metadata: {
          sku: product.sku,
          reason: orderItemCount > 0 ? 'has_order_history' : 'admin_delete',
        },
      });
    }
    return this.toDetail(product);
  }

  async bulkSetActive(
    dto: BulkProductStatusDto,
    adminUserId: string,
  ): Promise<{ updated: number }> {
    if (dto.productIds.length === 0) {
      throw new BadRequestException('productIds required');
    }
    if (dto.productIds.length > 500) {
      throw new BadRequestException('Max 500 products per bulk status update');
    }
    const result = await this.prisma.product.updateMany({
      where: { id: { in: dto.productIds } },
      data: { active: dto.active },
    });
    await this.audit.log({
      adminUserId,
      action: dto.active ? 'PRODUCT_ACTIVATED' : 'PRODUCT_DEACTIVATED',
      entityType: 'Product',
      entityId: null,
      metadata: {
        productIds: dto.productIds,
        updated: result.count,
        active: dto.active,
      },
    });
    return { updated: result.count };
  }

  /**
   * Shows products in the web store or takes them out. Products with missing
   * information are left as they are and reported.
   */
  async bulkSetWeb(
    dto: BulkProductWebDto,
    adminUserId: string,
  ): Promise<BulkProductWebResultDto> {
    const products = await this.prisma.product.findMany({
      where: { id: { in: dto.productIds } },
      include: productListInclude,
      orderBy: { name: 'asc' },
    });
    const skipped: BulkProductWebResultDto['skipped'] = [];
    let ids = products.map((product) => product.id);
    if (dto.webEnabled) {
      const priced = await this.withRetailPrice(ids);
      for (const product of products) {
        const missing = missingForWeb({
          ...product,
          hasRetailPrice: priced.has(product.id),
        });
        if (missing.length) {
          const { id, name, sku } = product;
          skipped.push({ id, name, sku, missing });
        }
      }
      const blocked = new Set(skipped.map((item) => item.id));
      ids = ids.filter((id) => !blocked.has(id));
    }
    const where = { id: { in: ids }, webEnabled: !dto.webEnabled };
    if (dto.dryRun) {
      return { updated: await this.prisma.product.count({ where }), skipped };
    }
    const { count } = await this.prisma.product.updateMany({
      where,
      data: dto.webEnabled
        ? { webEnabled: true, publishedAt: new Date() }
        : { webEnabled: false },
    });
    if (count > 0) {
      await this.audit.log({
        adminUserId,
        action: dto.webEnabled ? 'PRODUCT_PUBLISHED' : 'PRODUCT_UNPUBLISHED',
        entityType: 'Product',
        metadata: { productIds: ids, updated: count },
      });
    }
    return { updated: count, skipped };
  }

  /** Same brand, category, POS state or SEO texts for many products at once. */
  async bulkEdit(
    dto: BulkEditProductsDto,
    adminUserId: string,
  ): Promise<{ updated: number }> {
    const { productIds, brandId, categoryId, posEnabled, seo } = dto;
    if (!brandId && !categoryId && posEnabled === undefined && !seo) {
      throw new BadRequestException('Değiştirilecek alan seçin');
    }
    if (
      (brandId &&
        !(await this.prisma.brand.findUnique({ where: { id: brandId } }))) ||
      (categoryId &&
        !(await this.prisma.category.findUnique({ where: { id: categoryId } })))
    ) {
      throw new BadRequestException('Marka veya kategori bulunamadı');
    }

    const updated = await this.prisma.$transaction(
      async (tx) => {
        const { count } = await tx.product.updateMany({
          where: { id: { in: productIds } },
          data: { brandId, categoryId, posEnabled },
        });
        if (seo) {
          const products = await tx.product.findMany({
            where: { id: { in: productIds } },
            include: { brand: true, category: true },
          });
          const rows = products.map((product) => {
            const source = {
              ...product,
              brand: product.brand.name,
              category: product.category.name,
            };
            const auto = defaultSeo(source);
            const title = seo.title
              ? fillSeoTemplate(seo.title, source, 200)
              : auto.metaTitle;
            const description = seo.description
              ? fillSeoTemplate(seo.description, source, 500)
              : auto.metaDescription;
            return {
              id: product.id,
              title: (!seo.overwrite && product.metaTitle) || title,
              description:
                (!seo.overwrite && product.metaDescription) || description,
            };
          });
          await tx.$executeRaw`
            UPDATE "products" AS p
            SET "metaTitle" = v.title, "metaDescription" = v.description
            FROM unnest(
              ${rows.map((row) => row.id)}::uuid[],
              ${rows.map((row) => row.title)}::text[],
              ${rows.map((row) => row.description)}::text[]
            ) AS v(id, title, description)
            WHERE p."id" = v.id`;
        }
        return count;
      },
      { timeout: 30_000 },
    );
    await this.audit.log({
      adminUserId,
      action: 'PRODUCTS_BULK_EDITED',
      entityType: 'Product',
      metadata: { ...dto, updated },
    });
    return { updated };
  }

  /** Finds the product of each image file by its name. Changes nothing. */
  async matchImages(dto: MatchImagesDto): Promise<ImageMatchDto[]> {
    const keys = [
      ...new Set(
        dto.files.flatMap((file) =>
          imageNameKeys(file.filename).map((match) => match.key),
        ),
      ),
    ];
    const products = await this.prisma.product.findMany({
      where: { OR: [{ sku: { in: keys } }, { barcode: { in: keys } }] },
      select: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
        images: { select: { contentHash: true } },
      },
    });
    return matchImageFiles(dto.files, products);
  }

  async registerImage(
    productId: string,
    dto: RegisterProductImageDto,
    adminUserId: string,
  ): Promise<ProductImageResponseDto> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }

    if (dto.objectKey) {
      this.storage.assertSafeObjectKey(dto.objectKey);
      if (this.storage.isConfigured()) {
        this.storage.assertRegisteredImageUrl(dto.url, dto.objectKey);
      }
    } else if (this.storage.isConfigured()) {
      throw new BadRequestException(
        'objectKey is required when storage is configured',
      );
    }

    const create = this.prisma.$transaction(async (tx) => {
      if (dto.isPrimary) {
        await tx.productImage.updateMany({
          where: { productId },
          data: { isPrimary: false },
        });
      }
      const count = await tx.productImage.count({ where: { productId } });
      return tx.productImage.create({
        data: {
          productId,
          url: dto.url,
          objectKey: dto.objectKey,
          alt: dto.alt,
          contentHash: dto.contentHash,
          sortOrder: count,
          isPrimary: dto.isPrimary || count === 0,
        },
      });
    });
    const image = await create.catch((error: unknown) => {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Bu görsel bu üründe zaten var');
      }
      throw error;
    });

    await this.audit.log({
      adminUserId,
      action: 'IMAGE_UPLOADED',
      entityType: 'ProductImage',
      entityId: image.id,
      metadata: { productId, objectKey: dto.objectKey },
    });

    return this.toImageResponse(image);
  }

  async updateImage(
    productId: string,
    imageId: string,
    dto: UpdateProductImageDto,
    adminUserId: string,
  ): Promise<ProductImageResponseDto> {
    const { count } = await this.prisma.productImage.updateMany({
      where: { id: imageId, productId },
      data: { alt: dto.alt || null },
    });
    if (count === 0) {
      throw new NotFoundException('Image not found');
    }
    await this.audit.log({
      adminUserId,
      action: 'IMAGE_UPDATED',
      entityType: 'ProductImage',
      entityId: imageId,
      metadata: { productId, alt: dto.alt },
    });
    return this.toImageResponse(
      await this.prisma.productImage.findUniqueOrThrow({
        where: { id: imageId },
      }),
    );
  }

  async deleteImage(
    productId: string,
    imageId: string,
    adminUserId: string,
  ): Promise<{ deleted: true }> {
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
    });
    if (!image) {
      throw new NotFoundException('Image not found');
    }

    await this.prisma.productImage.delete({ where: { id: imageId } });

    if (image.objectKey) {
      try {
        await this.storage.deleteObject(image.objectKey);
      } catch {
        // R2 failure after DB delete — orphan cleanup via objectKey index later
      }
    }

    if (image.isPrimary) {
      const next = await this.prisma.productImage.findFirst({
        where: { productId },
        orderBy: { sortOrder: 'asc' },
      });
      if (next) {
        await this.prisma.productImage.update({
          where: { id: next.id },
          data: { isPrimary: true },
        });
      }
    }

    await this.audit.log({
      adminUserId,
      action: 'IMAGE_DELETED',
      entityType: 'ProductImage',
      entityId: imageId,
      metadata: { productId, objectKey: image.objectKey },
    });

    return { deleted: true };
  }

  async reorderImages(
    productId: string,
    dto: ReorderImagesDto,
    adminUserId: string,
  ): Promise<ProductImageResponseDto[]> {
    const images = await this.prisma.productImage.findMany({
      where: { productId },
    });
    if (images.length !== dto.imageIds.length) {
      throw new BadRequestException('imageIds must include all product images');
    }
    const idSet = new Set(images.map((i) => i.id));
    for (const id of dto.imageIds) {
      if (!idSet.has(id)) {
        throw new BadRequestException(`Unknown image id: ${id}`);
      }
    }

    await this.prisma.$transaction(
      dto.imageIds.map((id, index) =>
        this.prisma.productImage.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );

    await this.audit.log({
      adminUserId,
      action: 'IMAGES_REORDERED',
      entityType: 'Product',
      entityId: productId,
      metadata: { imageIds: dto.imageIds },
    });

    const updated = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: { sortOrder: 'asc' },
    });
    return updated.map((img) => this.toImageResponse(img));
  }

  async setPrimaryImage(
    productId: string,
    imageId: string,
    adminUserId: string,
  ): Promise<ProductImageResponseDto> {
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
    });
    if (!image) {
      throw new NotFoundException('Image not found');
    }

    await this.prisma.$transaction([
      this.prisma.productImage.updateMany({
        where: { productId },
        data: { isPrimary: false },
      }),
      this.prisma.productImage.update({
        where: { id: imageId },
        data: { isPrimary: true },
      }),
    ]);

    await this.audit.log({
      adminUserId,
      action: 'IMAGE_PRIMARY_SET',
      entityType: 'ProductImage',
      entityId: imageId,
      metadata: { productId },
    });

    const updated = await this.prisma.productImage.findUniqueOrThrow({
      where: { id: imageId },
    });
    return this.toImageResponse(updated);
  }

  private async findMany(
    query: AdminProductQueryDto,
    viewer: ProductViewerContext = {},
  ): Promise<PaginatedResponseDto<ProductListItemDto>> {
    const where: Prisma.ProductWhereInput = {};
    const now = new Date();

    if (query.active !== undefined) {
      where.active = query.active;
    }
    if (query.webEnabled !== undefined) {
      where.webEnabled = query.webEnabled;
    }

    if (query.webReady !== undefined) {
      where.AND = query.webReady ? [webReady(now)] : [{ NOT: webReady(now) }];
    }
    if (query.webStatus) {
      where.webEnabled = query.webStatus === 'PUBLISHED';
      if (query.webStatus === 'UNPUBLISHED') where.publishedAt = { not: null };
      if (query.webStatus === 'DRAFT' || query.webStatus === 'READY') {
        const ready = webReady(now);
        where.publishedAt = null;
        where.NOT = query.webStatus === 'DRAFT' ? ready : { NOT: ready };
      }
    }

    if (query.category) {
      where.category = categoryTreeWhere(query.category);
    }

    if (query.brand) {
      where.brand = { slug: query.brand, active: true };
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { sku: { contains: query.search, mode: 'insensitive' } },
        { barcode: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
        { brand: { name: { contains: query.search, mode: 'insensitive' } } },
        { category: { name: { contains: query.search, mode: 'insensitive' } } },
      ];
    }

    if (query.onCampaign) {
      where.campaignProducts = {
        some: {
          campaign: {
            active: true,
            startsAt: { lte: now },
            endsAt: { gte: now },
          },
        },
      };
    }

    if (query.inStock) {
      where.inventories = {
        some: { ...WEB_STOCK.where, quantity: { gt: 0 } },
      };
    }

    const sort = query.sort ?? ProductSort.NEWEST;
    const needsPricePostProcess =
      Boolean(query.minPrice) ||
      Boolean(query.maxPrice) ||
      sort === ProductSort.PRICE_ASC ||
      sort === ProductSort.PRICE_DESC;

    const page = Number(query.page);
    const limit = Number(query.limit);

    if (sort === ProductSort.BEST_SELLING) {
      const grouped = await this.prisma.orderItem.groupBy({
        by: ['productId'],
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 200,
      });
      const productIds = grouped
        .map((row) => row.productId)
        .filter((id): id is string => Boolean(id));
      if (productIds.length === 0) {
        return buildPaginatedResponse([], 0, page, limit);
      }
      where.id = { in: productIds };
      const products = await this.prisma.product.findMany({
        where,
        include: productListInclude,
      });
      const orderMap = new Map(productIds.map((id, index) => [id, index]));
      products.sort(
        (a, b) => (orderMap.get(a.id) ?? 999) - (orderMap.get(b.id) ?? 999),
      );
      const enriched = await this.enrichList(products, viewer);
      const filtered = this.applyPriceFilters(enriched, query);
      const total = filtered.length;
      const items = filtered.slice((page - 1) * limit, page * limit);
      return buildPaginatedResponse(items, total, page, limit);
    }

    if (needsPricePostProcess) {
      const products = await this.prisma.product.findMany({
        where,
        include: productListInclude,
        orderBy: { createdAt: 'desc' },
        take: 500,
      });
      let enriched = await this.enrichList(products, viewer);
      enriched = this.applyPriceFilters(enriched, query);
      if (sort === ProductSort.PRICE_ASC) {
        enriched.sort((a, b) => this.priceValue(a) - this.priceValue(b));
      } else if (sort === ProductSort.PRICE_DESC) {
        enriched.sort((a, b) => this.priceValue(b) - this.priceValue(a));
      }
      const total = enriched.length;
      const items = enriched.slice((page - 1) * limit, page * limit);
      return buildPaginatedResponse(items, total, page, limit);
    }

    const orderBy = this.resolveOrderBy(sort);
    const [total, items] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        include: productListInclude,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    const enriched = await this.enrichList(items, viewer);
    return buildPaginatedResponse(enriched, total, page, limit);
  }

  private applyPriceFilters(
    items: ProductListItemDto[],
    query: PublicProductQueryDto,
  ): ProductListItemDto[] {
    let result = items;
    if (query.inStock) {
      result = result.filter((item) => (item.stock?.quantity ?? 0) > 0);
    }
    if (query.minPrice) {
      const min = Number(query.minPrice);
      result = result.filter((item) => this.priceValue(item) >= min);
    }
    if (query.maxPrice) {
      const max = Number(query.maxPrice);
      result = result.filter((item) => this.priceValue(item) <= max);
    }
    if (query.onCampaign) {
      result = result.filter((item) => item.onCampaign);
    }
    return result;
  }

  private priceValue(item: ProductListItemDto): number {
    return item.price ? Number(item.price.amount) : Number.POSITIVE_INFINITY;
  }

  private async enrichList(
    items: ProductListRecord[],
    viewer: ProductViewerContext,
  ): Promise<ProductListItemDto[]> {
    const ids = items.map((item) => item.id);
    const retailPrices = await this.priceService.resolvePricesForProducts(
      ids,
      {},
    );
    // Guests get the same answer twice, so only signed-in viewers need a second pass.
    const prices =
      viewer.customerId || viewer.userType
        ? await this.priceService.resolvePricesForProducts(ids, viewer)
        : retailPrices;

    return items.map((item) => {
      const price = prices.get(item.id) ?? null;
      const retail = retailPrices.get(item.id) ?? null;
      const compareAtPrice = compareAt(price, retail);
      return this.toListItem(item, { price, compareAtPrice });
    });
  }

  private resolveOrderBy(
    sort: ProductSort,
  ): Prisma.ProductOrderByWithRelationInput {
    switch (sort) {
      case ProductSort.NAME:
        return { name: 'asc' };
      case ProductSort.NAME_DESC:
        return { name: 'desc' };
      case ProductSort.RECOMMENDED:
      case ProductSort.NEWEST:
      default:
        return { createdAt: 'desc' };
    }
  }

  private ensureSinglePrimaryImage(images?: { isPrimary?: boolean }[]): void {
    if (!images || images.length === 0) {
      return;
    }
    const primaryCount = images.filter((image) => image.isPrimary).length;
    if (primaryCount > 1) {
      throw new BadRequestException('Only one primary image is allowed');
    }
  }

  private async ensureBrandAndCategory(
    brandId: string,
    categoryId: string,
  ): Promise<void> {
    const [brand, category] = await Promise.all([
      this.prisma.brand.findUnique({ where: { id: brandId } }),
      this.prisma.category.findUnique({ where: { id: categoryId } }),
    ]);

    if (!brand) {
      throw new BadRequestException('Invalid brand');
    }
    if (!category) {
      throw new BadRequestException('Invalid category');
    }
  }

  private async ensureUniqueFields(
    sku: string,
    slug: string,
    barcode: string | null | undefined,
    excludeId?: string,
  ): Promise<void> {
    const [skuConflict, slugConflict, barcodeConflict] = await Promise.all([
      this.prisma.product.findFirst({
        where: {
          sku,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      }),
      this.prisma.product.findFirst({
        where: {
          slug,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      }),
      barcode
        ? this.prisma.product.findFirst({
            where: {
              barcode,
              ...(excludeId ? { id: { not: excludeId } } : {}),
            },
          })
        : Promise.resolve(null),
    ]);

    if (skuConflict) {
      throw new ConflictException('Product SKU already exists');
    }
    if (slugConflict) {
      throw new ConflictException('Product slug already exists');
    }
    if (barcodeConflict) {
      throw new ConflictException('Product barcode already exists');
    }
  }
}
