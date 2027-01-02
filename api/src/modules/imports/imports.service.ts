import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ImportJobStatus,
  ImportJobType,
  ImportRowResult,
  InventoryTransactionType,
  PriceType,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { EnvironmentVariables } from '../../config/env.validation';
import { csvEscape } from '../../common/utils/security.util';
import { slugifyTr } from '../../common/utils/slug.util';
import { AuditService } from '../audit/audit.service';
import {
  InventoryService,
  WEB_STOCK,
  defaultWarehouseId,
  inLockOrder,
} from '../inventory/inventory.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  attributeKey,
  canonicalValue,
  insertInOrder,
  TemplateField,
  valueError,
} from '../products/attribute-template';
import {
  AttributeTemplatesService,
  toAttributeResponse,
} from '../products/attribute-templates.service';
import { defaultSeo } from '../products/product-web';
import { importCode, normalizeImportRow } from './import-headers';
import {
  AUTO_SKU,
  MAX_STOCK,
  ProductImportOptions,
  readNumber,
  ValidatedProductRow,
  validateProductRows,
} from './product-import';
import { errorWorkbook, parseSpreadsheet } from './spreadsheet';

const PRICE_COLUMNS = [
  [PriceType.RETAIL, 'retailPrice'],
  [PriceType.CAMPAIGN, 'campaignPrice'],
  [PriceType.WHOLESALE, 'wholesalePrice'],
  [PriceType.CORPORATE, 'corporatePrice'],
] as const;

/** A job still PROCESSING after this long was cut off by a restart. */
const STALE_JOB_MS = 15 * 60 * 1000;

/** Rows that still have to be written. */
const OPEN_ROW = ['VALID', 'FAILED'];

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventoryService: InventoryService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    private readonly attributeTemplates: AttributeTemplatesService,
  ) {}

  private maxRows(): number {
    return this.config.get('MAX_IMPORT_ROWS', { infer: true }) ?? 5000;
  }

  private batchSize(): number {
    return this.config.get('IMPORT_BATCH_SIZE', { infer: true }) ?? 100;
  }

  parseSpreadsheet(buffer: Buffer, filename: string): Record<string, string>[] {
    return parseSpreadsheet(buffer, filename);
  }

  async createProductImportPreview(input: {
    adminUserId: string;
    filename: string;
    buffer: Buffer;
    options?: ProductImportOptions;
  }) {
    const rows = this.parseSpreadsheet(input.buffer, input.filename);
    if (rows.length > this.maxRows()) {
      throw new BadRequestException(
        `Dosyada en fazla ${this.maxRows()} satır olabilir`,
      );
    }

    const select = { id: true, name: true, slug: true };
    // shortcut: loads code, barcode and address of every product, look up only
    // the file's values if the catalog grows past ~100k products.
    const [brands, categories, products] = await Promise.all([
      this.prisma.brand.findMany({ select }),
      this.prisma.category.findMany({ select }),
      this.prisma.product.findMany({
        select: { ...select, sku: true, barcode: true },
      }),
    ]);
    const { rows: validated, unmatched } = validateProductRows(
      rows,
      { brands, categories, products },
      input.options,
    );
    const skipExisting = input.options?.existing === 'skip';
    const statusOf = (row: ValidatedProductRow) =>
      row.errors.length
        ? 'INVALID'
        : row.isUpdate && skipExisting
          ? 'SKIPPED'
          : 'VALID';
    const count = (status: string, isUpdate?: boolean) =>
      validated.filter(
        (row) =>
          statusOf(row) === status &&
          (isUpdate === undefined || row.isUpdate === isUpdate),
      ).length;
    const invalidRows = count('INVALID');

    const job = await this.prisma.importJob.create({
      data: {
        type: ImportJobType.PRODUCTS,
        filename: input.filename,
        status: ImportJobStatus.READY,
        totalRows: validated.length,
        validRows: validated.length - invalidRows,
        invalidRows,
        newRows: count('VALID', false),
        updateRows: count('VALID', true),
        createdBy: input.adminUserId,
        options: input.options,
        preview: {
          unmatched,
          rows: validated.map((r) => ({
            rowNumber: r.rowNumber,
            sku: r.sku,
            name: r.name,
            brand: r.brandName,
            category: r.categoryName,
            retailPrice: r.retailPrice,
            stock: r.stock,
            isUpdate: r.isUpdate,
            errors: r.errors,
            warnings: r.warnings,
            status: statusOf(r),
          })),
        },
        rows: {
          createMany: {
            data: validated.map((r) => ({
              rowNumber: r.rowNumber,
              sku: r.sku || null,
              status: statusOf(r),
              errors: r.errors,
              payload: r,
            })),
          },
        },
      },
    });

    await this.audit.log({
      adminUserId: input.adminUserId,
      action: 'BULK_IMPORT_STARTED',
      entityType: 'ImportJob',
      entityId: job.id,
      metadata: {
        type: 'PRODUCTS',
        filename: input.filename,
        totalRows: job.totalRows,
        validRows: job.validRows,
        invalidRows,
      },
    });

    return this.getJob(job.id);
  }

  /**
   * Writes the previewed rows. Finished rows are marked in the same transaction
   * as their product, so running the job again only repeats what is left.
   */
  async confirmProductImport(jobId: string, adminUserId: string) {
    const rows = await this.startJob(jobId, ImportJobType.PRODUCTS);
    const batch = this.batchSize();
    for (let i = 0; i < rows.length; i += batch) {
      const slice = rows.slice(i, i + batch);
      try {
        await this.writeProductRows(slice, adminUserId);
      } catch {
        // One bad row rolls the batch back: repeat it row by row.
        await this.runRows(slice, (row) =>
          this.writeProductRows([row], adminUserId),
        );
      }
    }
    return this.finishJob(jobId, adminUserId, 'BULK_IMPORT_COMPLETED');
  }

  /**
   * Takes the job for this request and returns the rows still to be written.
   * The update succeeds only from the state that was read, so of two requests
   * at the same time one gets the job and the other is refused.
   */
  private async startJob(
    jobId: string,
    type: ImportJobType,
  ): Promise<ImportRowResult[]> {
    const job = await this.prisma.importJob.findUnique({
      where: { id: jobId },
      include: { rows: { orderBy: { rowNumber: 'asc' } } },
    });
    if (!job || job.type !== type) {
      throw new NotFoundException('Aktarım bulunamadı');
    }
    if (job.status === ImportJobStatus.COMPLETED) {
      throw new ConflictException(
        'Bu aktarım tamamlandı, yeniden çalıştırılamaz',
      );
    }
    const resumed = job.status === ImportJobStatus.PROCESSING;
    if (
      resumed &&
      job.startedAt &&
      job.startedAt.getTime() > Date.now() - STALE_JOB_MS
    ) {
      throw new ConflictException('Bu aktarım şu anda çalışıyor');
    }
    // Older versions did not mark finished price and stock rows; running those
    // again would add the same stock twice.
    if (
      resumed &&
      (type === ImportJobType.PRICES || type === ImportJobType.STOCK) &&
      job.rows.every((row) => ['VALID', 'INVALID'].includes(row.status))
    ) {
      throw new ConflictException(
        'Hangi satırların işlendiği bilinmiyor. Stok ve fiyatları kontrol edip dosyayı yeniden yükleyin',
      );
    }
    const open = resumed
      ? OPEN_ROW
      : job.status === ImportJobStatus.READY
        ? ['VALID']
        : ['FAILED'];
    const rows = job.rows.filter((row) => open.includes(row.status));
    if (rows.length === 0 && !resumed) {
      throw new BadRequestException('Aktarılacak geçerli satır yok');
    }
    const claimed = await this.prisma.importJob.updateMany({
      where: { id: jobId, status: job.status, startedAt: job.startedAt },
      data: { status: ImportJobStatus.PROCESSING, startedAt: new Date() },
    });
    if (claimed.count === 0) {
      throw new ConflictException('Bu aktarım şu anda çalışıyor');
    }
    return rows;
  }

  /** Writes rows one by one; a failed row keeps its reason and can run again. */
  private async runRows(
    rows: ImportRowResult[],
    write: (row: ImportRowResult) => Promise<unknown>,
  ): Promise<void> {
    for (const row of rows) {
      try {
        await write(row);
      } catch (error) {
        await this.prisma.importRowResult.updateMany({
          where: { id: row.id, status: { in: OPEN_ROW } },
          data: { status: 'FAILED', errors: [this.rowError(error)] },
        });
      }
    }
  }

  /** Belongs in the row's own transaction: no row is written twice. */
  private async closeRows(
    tx: Prisma.TransactionClient,
    ids: string[],
    status: 'CREATED' | 'UPDATED',
  ): Promise<void> {
    const closed = await tx.importRowResult.updateMany({
      where: { id: { in: ids }, status: { in: OPEN_ROW } },
      data: { status, errors: [] },
    });
    if (closed.count !== ids.length) {
      throw new ConflictException('Bu satır başka bir istekte işlendi');
    }
  }

  private async finishJob(jobId: string, adminUserId: string, action: string) {
    const summary = await this.rowSummary(jobId);
    const written = summary.created + summary.updated;
    const open = summary.failed - summary.invalid;
    const status =
      open === 0
        ? ImportJobStatus.COMPLETED
        : written === 0
          ? ImportJobStatus.FAILED
          : ImportJobStatus.PARTIAL;
    const updated = await this.prisma.importJob.update({
      where: { id: jobId },
      data: {
        status,
        successRows: written,
        failedRows: summary.failed,
        completedAt: new Date(),
      },
    });
    await this.audit.log({
      adminUserId,
      action,
      entityType: 'ImportJob',
      entityId: jobId,
      metadata: { phase: 'confirm', ...summary, status },
    });
    return { ...updated, summary, errorRows: await this.errorRows(jobId) };
  }

  private async errorRows(jobId: string) {
    const rows = await this.prisma.importRowResult.findMany({
      where: { jobId, status: { in: ['FAILED', 'INVALID'] } },
      orderBy: { rowNumber: 'asc' },
      take: 100,
    });
    return rows.map(({ rowNumber, sku, status, errors, payload }) => {
      const { name, attribute, value } = (payload ?? {}) as {
        name?: string;
        attribute?: string;
        value?: string;
      };
      return {
        rowNumber,
        sku,
        name: name ?? '',
        attribute,
        value: typeof value === 'string' ? value : undefined,
        status,
        errors,
      };
    });
  }

  private rowError(error: unknown): string {
    if (error instanceof HttpException) return error.message;
    const code =
      error instanceof Prisma.PrismaClientKnownRequestError ? error.code : '';
    if (code === 'P2002') {
      const fields = JSON.stringify(
        (error as Prisma.PrismaClientKnownRequestError).meta?.target ?? '',
      );
      const label = fields.includes('barcode')
        ? 'Barkod'
        : fields.includes('sku')
          ? 'Ürün kodu'
          : 'URL adresi';
      return `${label} başka bir üründe kullanılıyor`;
    }
    if (code === 'P2003') {
      return 'Seçilen marka veya kategori silinmiş. Dosyayı yeniden yükleyin';
    }
    this.logger.error(
      `Import row failed ${code}`,
      error instanceof Error ? error.stack : undefined,
    );
    return ['P2024', 'P2028', 'P2034'].includes(code)
      ? 'Veritabanı meşguldü. Yeniden deneyin'
      : 'Beklenmeyen hata. Yeniden deneyin; sürerse yöneticiye bildirin';
  }

  private async rowSummary(jobId: string) {
    const groups = await this.prisma.importRowResult.groupBy({
      by: ['status'],
      where: { jobId },
      _count: true,
    });
    const count = (...statuses: string[]) =>
      groups
        .filter((group) => statuses.includes(group.status))
        .reduce((sum, group) => sum + group._count, 0);
    return {
      created: count('CREATED'),
      updated: count('UPDATED'),
      skipped: count('SKIPPED'),
      failed: count('FAILED', 'INVALID'),
      invalid: count('INVALID'),
      waiting: count('VALID'),
    };
  }

  /** Writes rows with their price, stock, audit entry and result, or none of it. */
  private async writeProductRows(
    results: ImportRowResult[],
    adminUserId: string,
  ): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        const entries = results.map((result) => ({
          id: result.id,
          row: result.payload as unknown as ValidatedProductRow,
        }));
        const existing = new Map(
          (
            await tx.product.findMany({
              where: { sku: { in: entries.map(({ row }) => row.sku) } },
              include: { brand: true, category: true, inventories: WEB_STOCK },
            })
          ).map((product) => [product.sku, product]),
        );
        const creates = entries.filter(({ row }) => !existing.has(row.sku));
        const updates = entries.filter(({ row }) => existing.has(row.sku));

        if (creates.some(({ row }) => row.isUpdate)) {
          throw new ConflictException(
            'Ürün önizlemeden sonra silinmiş veya kodu değişmiş. Dosyayı yeniden yükleyin',
          );
        }

        const ids = await this.createProducts(
          tx,
          creates.map(({ row }) => row),
          adminUserId,
        );
        const inOrder = inLockOrder(
          updates.map(({ row }) => ({
            row,
            productId: existing.get(row.sku)!.id,
          })),
        );
        for (const { row } of inOrder) {
          const product = existing.get(row.sku)!;
          if (!row.isUpdate) {
            throw new ConflictException(
              'Bu kodlu ürün önizlemeden sonra eklendi. Dosyayı yeniden yükleyin',
            );
          }
          ids.set(row.sku, product.id);
          await this.updateProduct(tx, product, row, adminUserId);
        }

        for (const [group, status] of [
          [creates, 'CREATED'],
          [updates, 'UPDATED'],
        ] as const) {
          await this.closeRows(
            tx,
            group.map(({ id }) => id),
            status,
          );
          await tx.auditLog.createMany({
            data: group.map(({ row }) => ({
              adminUserId,
              action: `PRODUCT_${status}`,
              entityType: 'Product',
              entityId: ids.get(row.sku),
              metadata: { source: 'BULK_IMPORT', sku: row.sku },
            })),
          });
        }
      },
      { timeout: 60_000 },
    );
  }

  /** New products are sellable at the POS at once and start as web drafts. */
  private async createProducts(
    tx: Prisma.TransactionClient,
    rows: ValidatedProductRow[],
    adminUserId: string,
  ): Promise<Map<string, string>> {
    const ids = new Map(rows.map((row) => [row.sku, randomUUID()]));
    if (rows.length === 0) return ids;
    await this.assertNotAddedTwice(tx, rows);
    const taken = new Set(
      (
        await tx.product.findMany({
          where: { slug: { in: rows.flatMap((row) => row.slug ?? []) } },
          select: { slug: true },
        })
      ).map((product) => product.slug),
    );
    for (const row of rows) {
      // Taken since the preview.
      if (row.slug && taken.has(row.slug)) {
        row.slug = `${row.slug.slice(0, 190)}-${slugifyTr(row.sku).slice(0, 29)}`;
      }
    }

    await tx.product.createMany({
      data: rows.map((row) => {
        if (!row.brandId || !row.categoryId) {
          throw new BadRequestException('Marka veya kategori eksik');
        }
        return {
          id: ids.get(row.sku)!,
          sku: row.sku,
          barcode: row.barcode,
          name: row.name,
          slug: row.slug ?? slugifyTr(row.sku),
          description: row.description,
          ...defaultSeo({
            name: row.name,
            description: row.description,
            brand: row.brandName,
            category: row.categoryName,
          }),
          brandId: row.brandId,
          categoryId: row.categoryId,
          vatRate: row.vatRate ?? 20,
          active: row.active ?? true,
        };
      }),
    });
    const warehouseId = await defaultWarehouseId(tx);
    const stocks = rows.map((row) => ({
      id: randomUUID(),
      warehouseId,
      productId: ids.get(row.sku)!,
      quantity: row.stock ?? 0,
      minimumQuantity: row.minimumStock ?? 0,
    }));
    await tx.inventory.createMany({ data: stocks });
    await tx.inventoryTransaction.createMany({
      data: stocks
        .filter((stock) => stock.quantity > 0)
        .map((stock) => ({
          productId: stock.productId,
          inventoryId: stock.id,
          type: InventoryTransactionType.STOCK_IN,
          quantity: stock.quantity,
          previousQuantity: 0,
          newQuantity: stock.quantity,
          note: 'Toplu ürün aktarımı',
          createdBy: adminUserId,
        })),
    });
    await tx.productPrice.createMany({
      data: rows.flatMap((row) =>
        PRICE_COLUMNS.flatMap(([type, column]) =>
          row[column] == null
            ? []
            : [{ productId: ids.get(row.sku)!, type, price: row[column] }],
        ),
      ),
    });
    return ids;
  }

  /**
   * The same file without codes can be previewed twice before either run is
   * confirmed. Nothing unique links such rows, so the name decides.
   */
  private async assertNotAddedTwice(
    tx: Prisma.TransactionClient,
    rows: ValidatedProductRow[],
  ): Promise<void> {
    const names = rows
      .filter((row) => !row.barcode && AUTO_SKU.test(row.sku))
      .map((row) => row.name);
    if (names.length === 0) return;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('product-import'))`;
    const existing = await tx.product.findFirst({
      where: { name: { in: names, mode: 'insensitive' } },
      select: { name: true },
    });
    if (existing) {
      throw new ConflictException(
        `Aynı adlı ürün önizlemeden sonra eklendi: ${existing.name}`,
      );
    }
  }

  /** Only filled-in cells change an existing product. */
  private async updateProduct(
    tx: Prisma.TransactionClient,
    product: Prisma.ProductGetPayload<{
      include: { brand: true; category: true; inventories: true };
    }>,
    row: ValidatedProductRow,
    adminUserId: string,
  ): Promise<void> {
    const seo = defaultSeo({
      name: row.name || product.name,
      description: row.description ?? product.description,
      brand: row.brandId ? row.brandName : product.brand.name,
      category: row.categoryId ? row.categoryName : product.category.name,
    });
    await tx.product.update({
      where: { id: product.id },
      data: {
        name: row.name || undefined,
        barcode: row.barcode ?? undefined,
        description: row.description ?? undefined,
        brandId: row.brandId ?? undefined,
        categoryId: row.categoryId ?? undefined,
        vatRate: row.vatRate ?? undefined,
        active: row.active ?? undefined,
        slug: row.slug ?? undefined,
        metaTitle: product.metaTitle ? undefined : seo.metaTitle,
        metaDescription: product.metaDescription
          ? undefined
          : seo.metaDescription,
      },
    });
    for (const [type, column] of PRICE_COLUMNS) {
      const price = row[column];
      if (price != null) await this.upsertPrice(tx, product.id, type, price);
    }

    if (row.stock == null && row.minimumStock == null) return;
    const warehouseId = await defaultWarehouseId(tx);
    if (!product.inventories.length) {
      await tx.inventory.create({
        data: { productId: product.id, warehouseId },
      });
    }
    await tx.$queryRaw`SELECT id FROM inventories WHERE "productId" = ${product.id}::uuid AND "warehouseId" = ${warehouseId}::uuid FOR UPDATE`;
    const inventory = await tx.inventory.findUniqueOrThrow({
      where: {
        productId_warehouseId: { productId: product.id, warehouseId },
      },
    });
    const quantity = row.stock ?? inventory.quantity;
    if (quantity < inventory.reservedQuantity) {
      throw new ConflictException(
        `Stok, siparişlere ayrılmış miktardan (${inventory.reservedQuantity}) az olamaz`,
      );
    }
    const minimumQuantity = row.minimumStock ?? inventory.minimumQuantity;
    if (
      quantity === inventory.quantity &&
      minimumQuantity === inventory.minimumQuantity
    ) {
      return;
    }
    await tx.inventory.update({
      where: { id: inventory.id },
      data: { quantity, minimumQuantity },
    });
    if (quantity !== inventory.quantity) {
      await tx.inventoryTransaction.create({
        data: {
          productId: product.id,
          inventoryId: inventory.id,
          type: InventoryTransactionType.ADJUSTMENT,
          quantity: Math.abs(quantity - inventory.quantity),
          previousQuantity: inventory.quantity,
          newQuantity: quantity,
          note: 'Toplu ürün aktarımı',
          createdBy: adminUserId,
        },
      });
    }
  }

  private async upsertPrice(
    tx: Prisma.TransactionClient,
    productId: string,
    type: PriceType,
    price: number,
  ): Promise<void> {
    const now = new Date();
    // The row PriceService sells at: newest one valid today.
    const existing = await tx.productPrice.findFirst({
      where: {
        productId,
        type,
        active: true,
        AND: [
          { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
          { OR: [{ validTo: null }, { validTo: { gte: now } }] },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    if (existing?.price.equals(price)) return;
    if (existing) {
      await tx.productPrice.update({
        where: { id: existing.id },
        data: { price: new Prisma.Decimal(price), active: true },
      });
    } else {
      await tx.productPrice.create({
        data: {
          productId,
          type,
          price: new Prisma.Decimal(price),
          active: true,
        },
      });
    }
  }

  async createPriceImportPreview(input: {
    adminUserId: string;
    filename: string;
    buffer: Buffer;
  }) {
    const rows = this.parseSpreadsheet(input.buffer, input.filename);
    if (rows.length > this.maxRows()) {
      throw new BadRequestException(
        `Dosyada en fazla ${this.maxRows()} satır olabilir`,
      );
    }
    const validated: Array<{
      rowNumber: number;
      sku: string;
      priceType: PriceType | null;
      price: number | null;
      validFrom: string | null;
      validTo: string | null;
      errors: string[];
      isUpdate: boolean;
    }> = [];

    for (let i = 0; i < rows.length; i += 1) {
      const raw = normalizeImportRow(rows[i]);
      const errors: string[] = [];
      const sku = (raw.sku ?? '').trim().toUpperCase();
      if (!sku) errors.push('Ürün kodu eksik');
      const product = sku
        ? await this.prisma.product.findUnique({ where: { sku } })
        : null;
      if (sku && !product) errors.push('Ürün bulunamadı');
      const typeRaw = importCode(raw.pricetype ?? 'RETAIL');
      const priceType = Object.values(PriceType).includes(typeRaw as PriceType)
        ? (typeRaw as PriceType)
        : null;
      if (!priceType)
        errors.push(
          'Fiyat tipi geçersiz (Perakende / Kampanya / Toptan / Kurumsal)',
        );
      const { value: price, error: priceError } = readNumber(
        (raw.price ?? '').trim(),
        'Fiyat',
      );
      if (price == null) errors.push(priceError ?? 'Fiyat eksik');
      const validFrom = (raw.validfrom ?? '').trim() || null;
      const validTo = (raw.validto ?? '').trim() || null;
      for (const [date, label] of [
        [validFrom, 'Başlangıç tarihi'],
        [validTo, 'Bitiş tarihi'],
      ]) {
        if (date && Number.isNaN(Date.parse(date))) {
          errors.push(`${label} geçersiz: "${date}"`);
        }
      }
      if (validFrom && validTo && new Date(validFrom) > new Date(validTo)) {
        errors.push('Başlangıç tarihi bitiş tarihinden sonra');
      }
      validated.push({
        rowNumber: i + 2,
        sku,
        priceType,
        price,
        validFrom,
        validTo,
        errors,
        isUpdate: Boolean(product),
      });
    }

    const valid = validated.filter((r) => r.errors.length === 0);
    const job = await this.prisma.importJob.create({
      data: {
        type: ImportJobType.PRICES,
        filename: input.filename,
        status: ImportJobStatus.READY,
        totalRows: validated.length,
        validRows: valid.length,
        invalidRows: validated.length - valid.length,
        createdBy: input.adminUserId,
        preview: { rows: validated },
        rows: {
          create: validated.map((r) => ({
            rowNumber: r.rowNumber,
            sku: r.sku || null,
            status: r.errors.length ? 'INVALID' : 'VALID',
            errors: r.errors,
            payload: { ...r, input: normalizeImportRow(rows[r.rowNumber - 2]) },
          })),
        },
      },
    });
    await this.audit.log({
      adminUserId: input.adminUserId,
      action: 'BULK_PRICE_UPDATE',
      entityType: 'ImportJob',
      entityId: job.id,
      metadata: { phase: 'preview', total: validated.length },
    });
    return this.getJob(job.id);
  }

  async confirmPriceImport(jobId: string, adminUserId: string) {
    const rows = await this.startJob(jobId, ImportJobType.PRICES);
    await this.runRows(rows, async (row) => {
      const payload = row.payload as {
        sku: string;
        priceType: PriceType;
        price: number;
        validFrom: string | null;
        validTo: string | null;
      };
      const product = await this.productBySku(payload.sku);
      await this.prisma.$transaction(async (tx) => {
        await this.upsertPrice(
          tx,
          product.id,
          payload.priceType,
          payload.price,
        );
        if (payload.validFrom || payload.validTo) {
          await tx.productPrice.updateMany({
            where: {
              productId: product.id,
              type: payload.priceType,
              active: true,
            },
            data: {
              validFrom: payload.validFrom ? new Date(payload.validFrom) : null,
              validTo: payload.validTo ? new Date(payload.validTo) : null,
            },
          });
        }
        await this.closeRows(tx, [row.id], 'UPDATED');
      });
    });
    return this.finishJob(jobId, adminUserId, 'BULK_PRICE_UPDATE');
  }

  private async productBySku(sku: string): Promise<{ id: string }> {
    const product = await this.prisma.product.findUnique({
      where: { sku },
      select: { id: true },
    });
    if (!product) throw new NotFoundException(`Ürün bulunamadı: ${sku}`);
    return product;
  }

  async createStockImportPreview(input: {
    adminUserId: string;
    filename: string;
    buffer: Buffer;
  }) {
    const rows = this.parseSpreadsheet(input.buffer, input.filename);
    if (rows.length > this.maxRows()) {
      throw new BadRequestException(
        `Dosyada en fazla ${this.maxRows()} satır olabilir`,
      );
    }
    const validated: Array<{
      rowNumber: number;
      sku: string;
      quantity: number | null;
      operation: 'SET' | 'INCREASE' | 'DECREASE' | null;
      reason: string;
      errors: string[];
    }> = [];

    for (let i = 0; i < rows.length; i += 1) {
      const raw = normalizeImportRow(rows[i]);
      const errors: string[] = [];
      const sku = (raw.sku ?? '').trim().toUpperCase();
      if (!sku) errors.push('Ürün kodu eksik');
      const product = sku
        ? await this.prisma.product.findUnique({
            where: { sku },
            include: { inventories: WEB_STOCK },
          })
        : null;
      if (sku && !product) errors.push('Ürün bulunamadı');
      const { value: quantity, error: quantityError } = readNumber(
        (raw.quantity ?? '').trim(),
        'Miktar',
        { max: MAX_STOCK, whole: true },
      );
      if (quantity == null) errors.push(quantityError ?? 'Miktar eksik');
      const op = importCode(raw.operation ?? 'SET');
      const operation =
        op === 'SET' || op === 'INCREASE' || op === 'DECREASE' ? op : null;
      if (!operation) errors.push('İşlem geçersiz (Eşitle / Artır / Azalt)');
      const inventory = product?.inventories[0];
      if (operation === 'DECREASE' && inventory && quantity != null) {
        const available = inventory.quantity - inventory.reservedQuantity;
        if (quantity > available) {
          errors.push('Azaltma mevcut stoktan fazla');
        }
      }
      validated.push({
        rowNumber: i + 2,
        sku,
        quantity,
        operation,
        reason: (raw.reason ?? '').trim() || 'Bulk stock update',
        errors,
      });
    }

    const valid = validated.filter((r) => r.errors.length === 0);
    const job = await this.prisma.importJob.create({
      data: {
        type: ImportJobType.STOCK,
        filename: input.filename,
        status: ImportJobStatus.READY,
        totalRows: validated.length,
        validRows: valid.length,
        invalidRows: validated.length - valid.length,
        createdBy: input.adminUserId,
        preview: { rows: validated },
        rows: {
          create: validated.map((r) => ({
            rowNumber: r.rowNumber,
            sku: r.sku || null,
            status: r.errors.length ? 'INVALID' : 'VALID',
            errors: r.errors,
            payload: { ...r, input: normalizeImportRow(rows[r.rowNumber - 2]) },
          })),
        },
      },
    });
    await this.audit.log({
      adminUserId: input.adminUserId,
      action: 'BULK_STOCK_UPDATE',
      entityType: 'ImportJob',
      entityId: job.id,
      metadata: { phase: 'preview' },
    });
    return this.getJob(job.id);
  }

  async confirmStockImport(jobId: string, adminUserId: string) {
    const rows = await this.startJob(jobId, ImportJobType.STOCK);
    await this.runRows(rows, async (row) => {
      const payload = row.payload as {
        sku: string;
        quantity: number;
        operation: 'SET' | 'INCREASE' | 'DECREASE';
        reason: string;
      };
      const product = await this.productBySku(payload.sku);
      const change = (
        {
          SET: 'adjustStock',
          INCREASE: 'increaseStock',
          DECREASE: 'decreaseStock',
        } as const
      )[payload.operation];
      let written = false;
      try {
        await this.inventoryService[change](product.id, payload.quantity, {
          note: payload.reason,
          createdBy: adminUserId,
          also: async (tx) => {
            await this.closeRows(tx, [row.id], 'UPDATED');
            written = true;
          },
        });
      } catch (error) {
        if (error instanceof ConflictException && !written) {
          throw new ConflictException(
            'Stok yetersiz veya siparişlere ayrılmış miktarın altına iniyor',
          );
        }
        throw error;
      }
    });
    return this.finishJob(jobId, adminUserId, 'BULK_STOCK_UPDATE');
  }

  /**
   * One row is one attribute: product code, name, value and unit. Rows only add
   * or change values, attributes missing from the file stay as they are.
   */
  async createAttributeImportPreview(input: {
    adminUserId: string;
    filename: string;
    buffer: Buffer;
  }) {
    const rows = this.parseSpreadsheet(input.buffer, input.filename).map(
      normalizeImportRow,
    );
    if (rows.length > this.maxRows()) {
      throw new BadRequestException(
        `Dosyada en fazla ${this.maxRows()} satır olabilir`,
      );
    }
    const skuOf = (raw: Record<string, string>) =>
      (raw.sku ?? '').trim().toUpperCase();
    const products = new Map(
      (
        await this.prisma.product.findMany({
          where: { sku: { in: [...new Set(rows.map(skuOf))] } },
          select: {
            sku: true,
            name: true,
            categoryId: true,
            attributes: true,
          },
        })
      ).map((product) => [product.sku, product]),
    );
    const fields = new Map<string, Map<string, TemplateField>>();
    for (const { categoryId } of products.values()) {
      if (fields.has(categoryId)) continue;
      const { template } =
        await this.attributeTemplates.forCategory(categoryId);
      fields.set(
        categoryId,
        new Map(template?.fields.map((field) => [field.key, field])),
      );
    }

    const firstRow = new Map<string, number>();
    const validated = rows.map((raw, index) => {
      const rowNumber = index + 2;
      const errors: string[] = [];
      const sku = skuOf(raw);
      const product = products.get(sku);
      if (!sku) errors.push('Ürün kodu eksik');
      else if (!product) errors.push('Ürün bulunamadı');
      const attribute = (raw.attribute ?? '').trim();
      const key = attributeKey(attribute);
      if (!key) errors.push('Özellik adı eksik');
      const field = product && fields.get(product.categoryId)?.get(key);
      const given = (raw.value ?? '').trim();
      const value = field ? canonicalValue(field, given) : given;
      if (!value) errors.push('Değer eksik');
      else if (field) {
        const error = valueError(field, value);
        if (error) errors.push(error);
      }
      const unit = (raw.unit ?? '').trim();
      for (const [text, label, max] of [
        [attribute, 'Özellik adı', 120],
        [value, 'Değer', 255],
        [unit, 'Birim', 30],
      ] as const) {
        if (text.length > max) {
          errors.push(`${label} en fazla ${max} karakter olabilir`);
        }
      }
      if (product && key) {
        const first = firstRow.get(`${sku}:${key}`);
        if (first) errors.push(`Aynı özellik ${first}. satırda da var`);
        else firstRow.set(`${sku}:${key}`, rowNumber);
      }
      return {
        rowNumber,
        sku,
        name: product?.name ?? '',
        key,
        attribute: field?.name ?? attribute,
        value,
        unit,
        isUpdate: Boolean(
          product?.attributes.some(
            (stored) => toAttributeResponse(stored).key === key,
          ),
        ),
        errors,
      };
    });

    const valid = validated.filter((row) => row.errors.length === 0);
    const updates = valid.filter((row) => row.isUpdate).length;
    const job = await this.prisma.importJob.create({
      data: {
        type: ImportJobType.ATTRIBUTES,
        filename: input.filename,
        status: ImportJobStatus.READY,
        totalRows: validated.length,
        validRows: valid.length,
        invalidRows: validated.length - valid.length,
        newRows: valid.length - updates,
        updateRows: updates,
        createdBy: input.adminUserId,
        preview: { rows: validated },
        rows: {
          createMany: {
            data: validated.map((row, index) => ({
              rowNumber: row.rowNumber,
              sku: row.sku || null,
              status: row.errors.length ? 'INVALID' : 'VALID',
              errors: row.errors,
              payload: { ...row, input: rows[index] },
            })),
          },
        },
      },
    });
    await this.audit.log({
      adminUserId: input.adminUserId,
      action: 'BULK_ATTRIBUTE_UPDATE',
      entityType: 'ImportJob',
      entityId: job.id,
      metadata: { phase: 'preview', total: validated.length },
    });
    return this.getJob(job.id);
  }

  async confirmAttributeImport(jobId: string, adminUserId: string) {
    const rows = await this.startJob(jobId, ImportJobType.ATTRIBUTES);
    await this.runRows(rows, (row) =>
      this.prisma.$transaction((tx) => this.writeAttributeRow(tx, row)),
    );
    return this.finishJob(jobId, adminUserId, 'BULK_ATTRIBUTE_UPDATE');
  }

  private async writeAttributeRow(
    tx: Prisma.TransactionClient,
    row: ImportRowResult,
  ): Promise<void> {
    const { sku, key, attribute, value, unit } = row.payload as {
      sku: string;
      key: string;
      attribute: string;
      value: string;
      unit: string;
    };
    // Locked, so two imports at once cannot add the same attribute twice.
    await tx.$queryRaw`SELECT id FROM products WHERE sku = ${sku} FOR UPDATE`;
    const product = await tx.product.findUnique({
      where: { sku },
      select: {
        id: true,
        categoryId: true,
        attributes: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!product) throw new NotFoundException(`Ürün bulunamadı: ${sku}`);
    const stored = product.attributes.find(
      (item) => toAttributeResponse(item).key === key,
    );
    if (stored) {
      await tx.productAttribute.update({
        where: { id: stored.id },
        data: { key, value, unit: unit || undefined },
      });
      return this.closeRows(tx, [row.id], 'UPDATED');
    }
    if (product.attributes.length >= 50) {
      throw new ConflictException('Bir üründe en fazla 50 özellik olabilir');
    }
    const { template } = await this.attributeTemplates.forCategory(
      product.categoryId,
    );
    const fields = template?.fields ?? [];
    const created = await tx.productAttribute.create({
      data: {
        productId: product.id,
        key,
        name: attribute,
        value,
        unit: unit || fields.find((field) => field.key === key)?.unit || null,
      },
    });
    const ordered = insertInOrder(
      product.attributes.map(toAttributeResponse),
      toAttributeResponse(created),
      fields,
    );
    for (const [sortOrder, { id, ...item }] of ordered.entries()) {
      if (item.sortOrder === sortOrder) continue;
      await tx.productAttribute.update({ where: { id }, data: { sortOrder } });
    }
    await this.closeRows(tx, [row.id], 'CREATED');
  }

  async getJob(id: string) {
    const job = await this.prisma.importJob.findUnique({
      where: { id },
      include: {
        rows: {
          orderBy: { rowNumber: 'asc' },
          take: 500,
        },
      },
    });
    if (!job) {
      throw new NotFoundException('Import job not found');
    }
    if (job.status === ImportJobStatus.READY) return job;
    const summary = await this.rowSummary(id);
    // Finished by a version that did not mark its rows: only its totals count.
    if (summary.waiting && job.status !== ImportJobStatus.PROCESSING) {
      return job;
    }
    return { ...job, summary, errorRows: await this.errorRows(id) };
  }

  async listJobs(query: {
    page?: number;
    limit?: number;
    type?: ImportJobType;
  }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = query.type ? { type: query.type } : {};
    const [total, items] = await this.prisma.$transaction([
      this.prisma.importJob.count({ where }),
      this.prisma.importJob.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { total, items, page, limit };
  }

  async exportErrorsCsv(jobId: string): Promise<string> {
    const rows = await this.prisma.importRowResult.findMany({
      where: { jobId, errors: { isEmpty: false } },
      orderBy: { rowNumber: 'asc' },
    });
    const lines = ['Satır,Ürün Kodu,Hata'];
    for (const row of rows) {
      for (const err of row.errors) {
        lines.push(
          [String(row.rowNumber), row.sku ?? '', err].map(csvEscape).join(','),
        );
      }
    }
    return lines.join('\n');
  }

  /** Failed rows as they were uploaded, ready to be corrected and sent again. */
  async exportErrorsXlsx(jobId: string): Promise<Buffer> {
    const rows = await this.prisma.importRowResult.findMany({
      where: { jobId, errors: { isEmpty: false } },
      orderBy: { rowNumber: 'asc' },
    });
    const inputs = rows.map(
      (row) =>
        (row.payload as { input?: Record<string, string> } | null)?.input ?? {
          sku: row.sku ?? '',
        },
    );
    return errorWorkbook(
      rows.map((row, i) => ({
        rowNumber: row.rowNumber,
        errors: row.errors,
        input: inputs[i],
      })),
    );
  }
}
