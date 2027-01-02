import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ExternalProductImport,
  ExternalProductImportStatus as Status,
  InventoryTransactionType,
  PriceType,
  Prisma,
} from '@prisma/client';
import { slugifyTr, uniqueSlug } from '../../common/utils/slug.util';
import { defaultWarehouseId } from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  categorySegments,
  createCatalogResolver,
  parseExternalRow,
} from './external-catalog';

/** Rows handled per import call, so a request stays well under proxy timeouts. */
export const IMPORT_BATCH = 200;

export type ExternalProductFilter = {
  source?: string;
  status?: Status;
  q?: string;
  brand?: string;
  category?: string;
};

type Candidate = Pick<
  ExternalProductImport,
  'name' | 'brand' | 'category' | 'sku' | 'barcode'
>;

const OPEN: Status[] = [Status.PENDING, Status.FAILED];

const listInclude = {
  importedProduct: {
    select: {
      id: true,
      name: true,
      sku: true,
      active: true,
      brand: { select: { name: true, active: true } },
      category: { select: { name: true, active: true } },
    },
  },
} satisfies Prisma.ExternalProductImportInclude;

@Injectable()
export class ExternalProductsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Adds file rows as candidates. Known rows are left as they are. */
  async stage(source: string, rows: Record<string, unknown>[]) {
    const sourceName = slugifyTr(source);
    const known = new Map(
      (
        await this.prisma.externalProductImport.findMany({
          where: { source: sourceName },
          select: { sourceKey: true, importStatus: true },
        })
      ).map((row) => [row.sourceKey, row.importStatus]),
    );
    const matcher = await this.createProductMatcher();
    const errors: { row: number; message: string }[] = [];
    const seen = new Set<string>();
    const fresh: Prisma.ExternalProductImportCreateManyInput[] = [];
    let alreadyKnown = 0;

    for (const [index, raw] of rows.entries()) {
      const { sourceKey, ...row } = parseExternalRow(raw);
      if (!sourceKey) {
        errors.push({
          row: index + 2,
          message: 'Kaynak URL, ürün no, ürün kodu veya barkod yok',
        });
        continue;
      }
      const status = known.get(sourceKey);
      if (seen.has(sourceKey) || (status && status !== Status.FAILED)) {
        alreadyKnown += 1;
        continue;
      }
      seen.add(sourceKey);
      const data = {
        ...row,
        rawData: raw as Prisma.InputJsonObject,
        ...evaluate(row, matcher.find(row)),
      };
      if (status) {
        // A failed row may be corrected by uploading the file again.
        await this.prisma.externalProductImport.updateMany({
          where: { source: sourceName, sourceKey, importStatus: Status.FAILED },
          data,
        });
      } else {
        fresh.push({ source: sourceName, sourceKey, ...data });
      }
    }

    let added = 0;
    for (let i = 0; i < fresh.length; i += 500) {
      const result = await this.prisma.externalProductImport.createMany({
        data: fresh.slice(i, i + 500),
        skipDuplicates: true,
      });
      added += result.count;
    }
    return {
      source: sourceName,
      total: rows.length,
      added,
      alreadyKnown,
      rejected: errors.length,
      errors: errors.slice(0, 100),
    };
  }

  async list(filter: ExternalProductFilter & { page: number; limit: number }) {
    const where = this.where(filter);
    const [total, items] = await this.prisma.$transaction([
      this.prisma.externalProductImport.count({ where }),
      this.prisma.externalProductImport.findMany({
        where,
        include: listInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (filter.page - 1) * filter.limit,
        take: filter.limit,
      }),
    ]);
    return { items, total, page: filter.page, limit: filter.limit };
  }

  async report(source?: string) {
    const rows = await this.prisma.externalProductImport.findMany({
      where: source ? { source } : {},
      select: { brand: true, category: true, importStatus: true },
    });
    const roots = new Set<string>();
    const children = new Set<string>();
    const brands = new Set<string>();
    const counts = { PENDING: 0, IMPORTED: 0, DUPLICATE: 0, FAILED: 0 };
    for (const row of rows) {
      counts[row.importStatus] += 1;
      if (row.brand) brands.add(slugifyTr(row.brand));
      const path = categorySegments(row.category).map(slugifyTr);
      path.forEach((_, depth) =>
        (depth ? children : roots).add(path.slice(0, depth + 1).join('>')),
      );
    }
    return {
      mainCategories: roots.size,
      subCategories: children.size,
      brands: brands.size,
      products: rows.length,
      pending: counts.PENDING,
      imported: counts.IMPORTED,
      duplicates: counts.DUPLICATE,
      failed: counts.FAILED,
    };
  }

  /** Corrects a candidate that has not become a product yet. */
  async update(id: string, patch: Partial<Candidate>) {
    const row = await this.get(id);
    if (row.importStatus === Status.IMPORTED) {
      throw new ConflictException('Ürün zaten içe aktarıldı');
    }
    const next = {
      name: (patch.name ?? row.name).trim(),
      brand: (patch.brand ?? row.brand)?.trim() || null,
      category: (patch.category ?? row.category)?.trim() || null,
      sku: (patch.sku ?? row.sku)?.trim().toUpperCase() || null,
      barcode: (patch.barcode ?? row.barcode)?.trim() || null,
    };
    const matcher = await this.createProductMatcher();
    const { count } = await this.prisma.externalProductImport.updateMany({
      where: { id, importStatus: { not: Status.IMPORTED } },
      data: { ...next, ...evaluate(next, matcher.find(next)) },
    });
    if (!count) throw new ConflictException('Ürün zaten içe aktarıldı');
    return this.get(id);
  }

  /**
   * Creates inactive products, without price and with zero stock, for the given
   * candidates or for the next batch of pending ones. Existing products are
   * never written to.
   */
  async import(input: { ids?: string[]; filter?: ExternalProductFilter }) {
    const where: Prisma.ExternalProductImportWhereInput = input.ids
      ? { id: { in: input.ids }, importStatus: { in: OPEN } }
      : { AND: [this.where(input.filter ?? {}), { importStatus: 'PENDING' }] };
    const rows = await this.prisma.externalProductImport.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: IMPORT_BATCH,
    });
    const matcher = await this.createProductMatcher();
    const catalog = await createCatalogResolver(this.prisma);
    const result = { imported: 0, duplicates: 0, failed: 0 };

    for (const row of rows) {
      const verdict = evaluate(row, matcher.find(row));
      if (verdict.importStatus !== Status.PENDING) {
        await this.close(row.id, verdict);
        result[
          verdict.importStatus === Status.FAILED ? 'failed' : 'duplicates'
        ] += 1;
        continue;
      }
      try {
        const product = await this.createDraft(row, {
          brandId: await catalog.brandId(row.brand!),
          categoryId: await catalog.categoryId(row.category!),
        });
        if (!product) continue; // Another admin imported it meanwhile.
        matcher.add(product.id, { ...row, sku: product.sku });
        result.imported += 1;
      } catch (error) {
        const duplicate =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002';
        await this.close(row.id, {
          importStatus: Status.FAILED,
          statusReason: duplicate
            ? 'Aynı kod veya adres başka bir kayıtta var, tekrar deneyin'
            : 'Ürün oluşturulamadı',
          importedProductId: null,
        });
        result.failed += 1;
      }
    }
    const remaining = input.ids
      ? 0
      : await this.prisma.externalProductImport.count({ where });
    return { ...result, remaining };
  }

  /** Sets the shop's own price and stock and puts the product on sale. */
  async approve(
    id: string,
    input: { price: string; stock: number; publishCatalog?: boolean },
    adminUserId: string,
  ) {
    const row = await this.get(id);
    const product = row.importedProduct;
    if (row.importStatus !== Status.IMPORTED || !product) {
      throw new BadRequestException('Önce ürünü içe aktarın');
    }
    const price = new Prisma.Decimal(input.price);
    if (price.lte(0)) {
      throw new BadRequestException('Satış fiyatı sıfırdan büyük olmalı');
    }
    if (
      !(product.category.active && product.brand.active) &&
      !input.publishCatalog
    ) {
      throw new BadRequestException(
        'Ürünün kategorisi veya markası pasif. Onları da yayına almayı seçin.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.externalProductImport.updateMany({
        where: { id, approvedAt: null },
        data: { approvedAt: new Date() },
      });
      // Conditional on purpose: a product already on sale keeps its price and stock.
      const activated = await tx.product.updateMany({
        where: { id: product.id, active: false },
        data: { active: true },
      });
      if (!claimed.count || !activated.count) {
        throw new ConflictException('Ürün zaten onaylanmış veya yayında');
      }
      const retail = await tx.productPrice.findFirst({
        where: { productId: product.id, type: PriceType.RETAIL, active: true },
      });
      if (retail) {
        await tx.productPrice.update({
          where: { id: retail.id },
          data: { price },
        });
      } else {
        await tx.productPrice.create({
          data: { productId: product.id, type: PriceType.RETAIL, price },
        });
      }
      const warehouseId = await defaultWarehouseId(tx);
      await tx.$queryRaw`SELECT id FROM inventories WHERE "productId" = ${product.id}::uuid AND "warehouseId" = ${warehouseId}::uuid FOR UPDATE`;
      const inventory = await tx.inventory.upsert({
        where: {
          productId_warehouseId: { productId: product.id, warehouseId },
        },
        update: {},
        create: { productId: product.id, warehouseId },
      });
      if (inventory.quantity !== input.stock) {
        if (input.stock < inventory.reservedQuantity) {
          throw new ConflictException('Stok, ayrılmış miktardan az olamaz');
        }
        await tx.inventory.update({
          where: { id: inventory.id },
          data: { quantity: input.stock },
        });
        await tx.inventoryTransaction.create({
          data: {
            productId: product.id,
            inventoryId: inventory.id,
            type: InventoryTransactionType.ADJUSTMENT,
            quantity: Math.abs(input.stock - inventory.quantity),
            previousQuantity: inventory.quantity,
            newQuantity: input.stock,
            note: 'Katalog içe aktarma onayı',
            createdBy: adminUserId,
          },
        });
      }
      if (input.publishCatalog) await this.publishCatalog(tx, product.id);
    });
    return this.get(id);
  }

  private async publishCatalog(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<void> {
    const product = await tx.product.findUniqueOrThrow({
      where: { id: productId },
      select: { brandId: true, categoryId: true },
    });
    await tx.brand.update({
      where: { id: product.brandId },
      data: { active: true },
    });
    let categoryId: string | null = product.categoryId;
    const visited = new Set<string>();
    while (categoryId && !visited.has(categoryId)) {
      visited.add(categoryId);
      const category: { parentId: string | null } = await tx.category.update({
        where: { id: categoryId },
        data: { active: true },
        select: { parentId: true },
      });
      categoryId = category.parentId;
    }
  }

  private async createDraft(
    row: ExternalProductImport,
    refs: { brandId: string; categoryId: string },
  ) {
    const slug = await uniqueSlug(row.name, async (candidate) =>
      Boolean(
        await this.prisma.product.findUnique({ where: { slug: candidate } }),
      ),
    );
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.externalProductImport.updateMany({
        where: { id: row.id, importStatus: { in: OPEN } },
        data: {
          importStatus: Status.IMPORTED,
          statusReason: null,
          importedAt: new Date(),
        },
      });
      if (!claimed.count) return null;
      const product = await tx.product.create({
        data: {
          sku: row.sku ?? `IMP-${row.id.slice(0, 8).toUpperCase()}`,
          barcode: row.barcode,
          name: row.name,
          slug,
          ...refs,
          vatRate: row.vatRate ?? 20,
          active: false,
          inventories: {
            create: { quantity: 0, warehouseId: await defaultWarehouseId(tx) },
          },
        },
        select: { id: true, sku: true },
      });
      await tx.externalProductImport.update({
        where: { id: row.id },
        data: { importedProductId: product.id },
      });
      return product;
    });
  }

  private close(id: string, data: ReturnType<typeof evaluate>) {
    return this.prisma.externalProductImport.updateMany({
      where: { id, importStatus: { in: OPEN } },
      data,
    });
  }

  private async get(id: string) {
    const row = await this.prisma.externalProductImport.findUnique({
      where: { id },
      include: listInclude,
    });
    if (!row) throw new NotFoundException('Kaynak ürün bulunamadı');
    return row;
  }

  private where(
    filter: ExternalProductFilter,
  ): Prisma.ExternalProductImportWhereInput {
    const like = (value?: string) =>
      value ? { contains: value, mode: 'insensitive' as const } : undefined;
    return {
      source: filter.source || undefined,
      importStatus: filter.status,
      name: like(filter.q),
      brand: like(filter.brand),
      category: like(filter.category),
    };
  }

  /** Finds the shop's own product for a candidate: SKU, barcode, then brand + name. */
  private async createProductMatcher() {
    const bySku = new Map<string, string>();
    const byBarcode = new Map<string, string>();
    const byName = new Map<string, string>();
    const nameKey = (brand: string, name: string) =>
      `${slugifyTr(brand)}|${slugifyTr(name)}`;
    const add = (
      id: string,
      p: {
        sku: string;
        barcode: string | null;
        name: string;
        brand: string | null;
      },
    ) => {
      bySku.set(p.sku.toUpperCase(), id);
      if (p.barcode) byBarcode.set(p.barcode, id);
      if (p.brand) byName.set(nameKey(p.brand, p.name), id);
    };
    const products = await this.prisma.product.findMany({
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        brand: { select: { name: true } },
      },
    });
    for (const p of products) add(p.id, { ...p, brand: p.brand.name });

    return {
      add,
      find(row: Candidate): { id: string; reason: string } | null {
        const checks: [string | undefined, string][] = [
          [row.sku ? bySku.get(row.sku) : undefined, 'Ürün kodu'],
          [row.barcode ? byBarcode.get(row.barcode) : undefined, 'Barkod'],
          [
            row.brand ? byName.get(nameKey(row.brand, row.name)) : undefined,
            'Marka ve ürün adı',
          ],
        ];
        const hit = checks.find(([id]) => id);
        return hit
          ? { id: hit[0]!, reason: `${hit[1]} mağazadaki bir ürünle aynı` }
          : null;
      },
    };
  }
}

/** Status a candidate should have, given the shop product it matches (if any). */
function evaluate(
  row: Candidate,
  match: { id: string; reason: string } | null,
): {
  importStatus: Status;
  statusReason: string | null;
  importedProductId: string | null;
} {
  const problems = [
    !row.name && 'ürün adı yok',
    row.name.length > 200 && 'ürün adı 200 karakterden uzun',
    !row.brand && 'marka yok',
    !categorySegments(row.category).length && 'kategori yok',
    (row.sku?.length ?? 0) > 64 && 'ürün kodu 64 karakterden uzun',
    (row.barcode?.length ?? 0) > 64 && 'barkod 64 karakterden uzun',
  ].filter(Boolean);
  if (problems.length) {
    return {
      importStatus: Status.FAILED,
      statusReason: `Eksik veya hatalı: ${problems.join(', ')}`,
      importedProductId: null,
    };
  }
  return {
    importStatus: match ? Status.DUPLICATE : Status.PENDING,
    statusReason: match?.reason ?? null,
    importedProductId: match?.id ?? null,
  };
}
