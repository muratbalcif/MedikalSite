import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { PriceType, Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { toMoneyString } from '../../common/utils/money.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  ApplyBulkPriceDto,
  BulkPriceDto,
  BulkPriceItemDto,
  BulkPricePreviewDto,
} from './dto/bulk-price.dto';

const PREVIEW_ITEMS = 100;
const MAX_PRICE = new Prisma.Decimal('9999999999.99');

type Change = BulkPriceItemDto & { priceId: string };

export function adjustPrice(
  price: Prisma.Decimal,
  {
    direction,
    mode,
    value,
  }: Pick<BulkPriceDto, 'direction' | 'mode' | 'value'>,
): Prisma.Decimal {
  const delta = mode === 'PERCENT' ? price.mul(value).div(100) : value;
  return (
    direction === 'INCREASE' ? price.add(delta) : price.sub(delta)
  ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Raises or lowers the current retail price of many products at once.
 * Campaign, corporate, wholesale and customer prices are left alone.
 */
@Injectable()
export class BulkPriceService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(dto: BulkPriceDto): Promise<BulkPricePreviewDto> {
    const now = new Date();
    const where = this.scopeWhere(dto);
    const changes = await this.plan(this.prisma, dto, now);
    const [total, onCampaign] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.count({
        where: {
          AND: [
            where,
            { prices: { some: this.currentPrice(PriceType.RETAIL, now) } },
            {
              OR: [
                {
                  prices: { some: this.currentPrice(PriceType.CAMPAIGN, now) },
                },
                {
                  campaignProducts: {
                    some: {
                      campaign: {
                        active: true,
                        startsAt: { lte: now },
                        endsAt: { gte: now },
                      },
                    },
                  },
                },
              ],
            },
          ],
        },
      }),
    ]);
    return {
      count: changes.length,
      skipped: total - changes.length,
      onCampaign,
      fingerprint: this.fingerprint(dto, changes),
      items: changes
        .slice(0, PREVIEW_ITEMS)
        .map(({ productId, name, sku, oldPrice, newPrice }) => ({
          productId,
          name,
          sku,
          oldPrice,
          newPrice,
        })),
    };
  }

  /**
   * Applies exactly what was previewed. Once applied the prices differ, so a
   * repeated submit no longer matches the fingerprint and cannot raise twice.
   */
  async apply(
    dto: ApplyBulkPriceDto,
    adminUserId: string,
  ): Promise<{ updated: number }> {
    return this.prisma.$transaction(
      async (tx) => {
        const changes = await this.plan(tx, dto, new Date());
        if (this.fingerprint(dto, changes) !== dto.fingerprint) {
          throw this.stale();
        }
        if (changes.length === 0) {
          throw new BadRequestException('Fiyatı değişecek ürün bulunamadı');
        }

        const updated = await tx.$executeRaw`
          UPDATE "product_prices" AS p
          SET "price" = v.new_price, "updatedAt" = NOW()
          FROM unnest(
            ${changes.map((c) => c.priceId)}::uuid[],
            ${changes.map((c) => c.oldPrice)}::numeric[],
            ${changes.map((c) => c.newPrice)}::numeric[]
          ) AS v(id, old_price, new_price)
          WHERE p."id" = v.id AND p."price" = v.old_price AND p."active"`;
        if (updated !== changes.length) throw this.stale();

        // Same transaction: the old prices are the only way back.
        await tx.auditLog.create({
          data: {
            adminUserId,
            action: 'PRODUCT_PRICES_BULK_UPDATED',
            entityType: 'ProductPrice',
            metadata: {
              direction: dto.direction,
              mode: dto.mode,
              value: dto.value,
              scope: dto.scope,
              categoryId: dto.categoryId ?? null,
              brandId: dto.brandId ?? null,
              updated,
              changes: changes.map((c) => [c.priceId, c.oldPrice, c.newPrice]),
            },
          },
        });
        return { updated };
      },
      { timeout: 30_000 },
    );
  }

  /** The newest valid retail row per product: the one PriceService sells at. */
  private async plan(
    db: Prisma.TransactionClient,
    dto: BulkPriceDto,
    now: Date,
  ): Promise<Change[]> {
    const value = new Prisma.Decimal(dto.value);
    if (!value.greaterThan(0)) {
      throw new BadRequestException('Değer sıfırdan büyük olmalıdır');
    }
    if (dto.mode === 'PERCENT' && value.greaterThan(1000)) {
      throw new BadRequestException('Yüzde en fazla 1000 olabilir');
    }

    const rows = await db.productPrice.findMany({
      where: {
        ...this.currentPrice(PriceType.RETAIL, now),
        product: this.scopeWhere(dto),
      },
      distinct: ['productId'],
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        productId: true,
        price: true,
        product: { select: { name: true, sku: true } },
      },
    });

    const changes = rows
      .filter((row) => row.price.greaterThan(0))
      .map((row) => ({ row, next: adjustPrice(row.price, dto) }))
      .filter(({ row, next }) => !next.equals(row.price));
    const invalid = changes.filter(
      ({ next }) => !next.greaterThan(0) || next.greaterThan(MAX_PRICE),
    );
    if (invalid.length > 0) {
      throw new BadRequestException(
        `${invalid.length} ürünün yeni fiyatı geçersiz olur (örn. ${invalid[0].row.product.name}: ${toMoneyString(invalid[0].next)} TL). Değeri değiştirin.`,
      );
    }

    return changes
      .map(({ row, next }) => ({
        priceId: row.id,
        productId: row.productId,
        name: row.product.name,
        sku: row.product.sku,
        oldPrice: toMoneyString(row.price),
        newPrice: toMoneyString(next),
      }))
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'tr') || a.sku.localeCompare(b.sku),
      );
  }

  private currentPrice(type: PriceType, now: Date) {
    return {
      type,
      active: true,
      AND: [
        { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
        { OR: [{ validTo: null }, { validTo: { gte: now } }] },
      ],
    } satisfies Prisma.ProductPriceWhereInput;
  }

  private scopeWhere(dto: BulkPriceDto): Prisma.ProductWhereInput {
    // A missing id must never widen the scope to every product.
    switch (dto.scope) {
      case 'ALL':
        return {};
      case 'PRODUCTS':
        if (!dto.productIds) break;
        return { id: { in: dto.productIds } };
      case 'CATEGORY':
        if (!dto.categoryId) break;
        return {
          OR: [
            { categoryId: dto.categoryId },
            { category: { parentId: dto.categoryId } },
            { category: { parent: { parentId: dto.categoryId } } },
          ],
        };
      case 'BRAND':
        if (!dto.brandId) break;
        return { brandId: dto.brandId };
    }
    throw new BadRequestException('Ürün, kategori veya marka seçin');
  }

  private fingerprint(dto: BulkPriceDto, changes: Change[]): string {
    return createHash('sha256')
      .update(
        JSON.stringify([
          dto.direction,
          dto.mode,
          dto.value,
          changes.map((c) => `${c.priceId}:${c.oldPrice}:${c.newPrice}`).sort(),
        ]),
      )
      .digest('hex');
  }

  private stale(): ConflictException {
    return new ConflictException(
      'Fiyatlar önizlemeden sonra değişti. Yeniden önizleyin.',
    );
  }
}
