import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { attributeKey, AttributeRow, valueError } from './attribute-template';
import {
  AttributeTemplateDto,
  CategoryTemplateDto,
  ProductAttributesDto,
  SaveAttributeTemplateDto,
} from './dto/attribute-template.dto';
import { ProductAttributeInputDto } from './dto/product.dto';

const templateInclude = {
  fields: { orderBy: { sortOrder: 'asc' as const } },
  categories: {
    select: { id: true, name: true, parent: { select: { name: true } } },
    orderBy: [{ sortOrder: 'asc' as const }, { name: 'asc' as const }],
  },
} satisfies Prisma.AttributeTemplateInclude;

type TemplateRecord = Prisma.AttributeTemplateGetPayload<{
  include: typeof templateInclude;
}>;

type StoredAttribute = {
  id: string;
  key: string | null;
  name: string;
  value: string;
  unit: string | null;
  sortOrder: number;
};

/** Rows older than templates have no key yet; their name stands in for it. */
export function toAttributeResponse(attribute: StoredAttribute) {
  return {
    id: attribute.id,
    key: attribute.key ?? attributeKey(attribute.name),
    name: attribute.name,
    value: attribute.value,
    unit: attribute.unit,
    sortOrder: attribute.sortOrder,
  };
}

@Injectable()
export class AttributeTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<AttributeTemplateDto[]> {
    const templates = await this.prisma.attributeTemplate.findMany({
      include: templateInclude,
      orderBy: { name: 'asc' },
    });
    return templates.map((template) => this.toResponse(template));
  }

  /**
   * The active template of the category, or of the nearest parent that has one.
   * Only active fields are returned.
   */
  async forCategory(categoryId: string): Promise<CategoryTemplateDto> {
    const seen = new Set<string>();
    let id: string | null = categoryId;
    while (id && !seen.has(id)) {
      seen.add(id);
      const category: {
        name: string;
        parentId: string | null;
        attributeTemplate: TemplateRecord | null;
      } | null = await this.prisma.category.findUnique({
        where: { id },
        select: {
          name: true,
          parentId: true,
          attributeTemplate: { include: templateInclude },
        },
      });
      if (!category) {
        if (id === categoryId)
          throw new NotFoundException('Kategori bulunamadı');
        break;
      }
      if (category.attributeTemplate?.active) {
        const template = this.toResponse(category.attributeTemplate);
        template.fields = template.fields.filter((field) => field.active);
        return {
          template,
          inheritedFrom: id === categoryId ? null : category.name,
        };
      }
      id = category.parentId;
    }
    return { template: null, inheritedFrom: null };
  }

  create(
    dto: SaveAttributeTemplateDto,
    adminUserId: string,
  ): Promise<AttributeTemplateDto> {
    return this.save(null, dto, adminUserId);
  }

  update(
    id: string,
    dto: SaveAttributeTemplateDto,
    adminUserId: string,
  ): Promise<AttributeTemplateDto> {
    return this.save(id, dto, adminUserId);
  }

  /** Values of products are never touched, also when their field is deleted. */
  private async save(
    id: string | null,
    dto: SaveAttributeTemplateDto,
    adminUserId: string,
  ): Promise<AttributeTemplateDto> {
    const existing = id
      ? await this.prisma.attributeTemplate.findUnique({
          where: { id },
          include: templateInclude,
        })
      : null;
    if (id && !existing) throw new NotFoundException('Şablon bulunamadı');

    const known = new Map(existing?.fields.map((field) => [field.id, field]));
    const fields = dto.fields.map((field, sortOrder) => {
      const current = field.id ? known.get(field.id) : undefined;
      if (field.id && !current) {
        throw new BadRequestException(
          `${field.name}: özellik bu şablonda yok. Sayfayı yenileyin`,
        );
      }
      const hasOptions =
        field.type === 'SELECT' || field.type === 'MULTI_SELECT';
      if (hasOptions && !field.options?.length) {
        throw new BadRequestException(
          `${field.name}: en az bir seçenek ekleyin`,
        );
      }
      return {
        id: current?.id,
        key: current?.key ?? field.key ?? attributeKey(field.name),
        name: field.name,
        type: field.type,
        unit: field.unit || null,
        options: hasOptions ? field.options : [],
        required: field.required ?? false,
        active: field.active ?? true,
        sortOrder,
      };
    });
    this.assertUnique(fields);

    const template = await this.prisma
      .$transaction(async (tx) => {
        const data = {
          name: dto.name,
          description: dto.description || null,
          active: dto.active,
        };
        const saved = id
          ? await tx.attributeTemplate.update({ where: { id }, data })
          : await tx.attributeTemplate.create({ data });
        await tx.attributeTemplateField.deleteMany({
          where: {
            templateId: saved.id,
            id: { notIn: fields.flatMap((field) => field.id ?? []) },
          },
        });
        for (const { id: fieldId, ...field } of fields) {
          if (fieldId) {
            await tx.attributeTemplateField.update({
              where: { id: fieldId },
              data: field,
            });
          } else {
            await tx.attributeTemplateField.create({
              data: { ...field, templateId: saved.id },
            });
          }
        }
        await this.assignCategories(tx, saved.id, dto.categoryIds);
        return tx.attributeTemplate.findUniqueOrThrow({
          where: { id: saved.id },
          include: templateInclude,
        });
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException('Bu adda bir şablon zaten var');
        }
        throw error;
      });

    await this.audit.log({
      adminUserId,
      action: id ? 'ATTRIBUTE_TEMPLATE_UPDATED' : 'ATTRIBUTE_TEMPLATE_CREATED',
      entityType: 'AttributeTemplate',
      entityId: template.id,
      metadata: {
        name: template.name,
        active: template.active,
        categoryIds: dto.categoryIds,
        fields: template.fields.map((field) => field.key),
      },
    });
    return this.toResponse(template);
  }

  /** A category belongs to one template; it is never taken from another one. */
  private async assignCategories(
    tx: Prisma.TransactionClient,
    templateId: string,
    categoryIds: string[],
  ): Promise<void> {
    await tx.category.updateMany({
      where: { attributeTemplateId: templateId, id: { notIn: categoryIds } },
      data: { attributeTemplateId: null },
    });
    const { count } = await tx.category.updateMany({
      where: {
        id: { in: categoryIds },
        OR: [
          { attributeTemplateId: null },
          { attributeTemplateId: templateId },
        ],
      },
      data: { attributeTemplateId: templateId },
    });
    if (count === categoryIds.length) return;
    const taken = await tx.category.findMany({
      where: {
        id: { in: categoryIds },
        attributeTemplateId: { not: templateId },
      },
      select: { name: true, attributeTemplate: { select: { name: true } } },
    });
    throw new ConflictException(
      taken.length
        ? `Başka şablona bağlı: ${taken
            .map((c) => `${c.name} (${c.attributeTemplate?.name})`)
            .join(', ')}`
        : 'Seçilen kategorilerden bazıları artık yok',
    );
  }

  /** What a product has next to what its category asks for. */
  async productAttributes(productId: string): Promise<ProductAttributesDto> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: {
        categoryId: true,
        attributes: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    return {
      ...(await this.forCategory(product.categoryId)),
      attributes: product.attributes.map(toAttributeResponse),
    };
  }

  async saveProductAttributes(
    productId: string,
    attributes: ProductAttributeInputDto[],
    adminUserId: string,
  ): Promise<ProductAttributesDto> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { categoryId: true, sku: true, attributes: true },
    });
    if (!product) throw new NotFoundException('Product not found');
    const rows = await this.prepare(
      product.categoryId,
      attributes,
      product.attributes,
    );
    await this.prisma.$transaction([
      this.prisma.productAttribute.deleteMany({ where: { productId } }),
      this.prisma.productAttribute.createMany({
        data: rows.map((row) => ({ ...row, productId })),
      }),
    ]);
    await this.audit.log({
      adminUserId,
      action: 'PRODUCT_ATTRIBUTES_UPDATED',
      entityType: 'Product',
      entityId: productId,
      metadata: { sku: product.sku, keys: rows.map((row) => row.key) },
    });
    return this.productAttributes(productId);
  }

  /**
   * Checks attributes against the template of the category and returns them
   * ready to store. A value the product already has stays allowed, so a changed
   * template or category never blocks saving.
   */
  async prepare(
    categoryId: string,
    attributes: ProductAttributeInputDto[],
    stored: StoredAttribute[] = [],
  ): Promise<(AttributeRow & { sortOrder: number })[]> {
    const { template } = await this.forCategory(categoryId);
    const fields = new Map(template?.fields.map((field) => [field.key, field]));
    const old = new Set(
      stored
        .map(toAttributeResponse)
        .map((attribute) => `${attribute.key}:${attribute.value}`),
    );
    const rows = attributes.map((attribute, index) => ({
      key: attribute.key ?? attributeKey(attribute.name),
      name: attribute.name,
      value: attribute.value,
      unit: attribute.unit || null,
      sortOrder: attribute.sortOrder ?? index,
    }));
    this.assertUnique(rows);
    const errors = rows.flatMap((row) => {
      const field = fields.get(row.key);
      if (!field || old.has(`${row.key}:${row.value}`)) return [];
      return valueError(field, row.value) ?? [];
    });
    const given = new Set(rows.map((row) => row.key));
    for (const field of fields.values()) {
      if (field.required && !given.has(field.key)) {
        errors.push(`${field.name}: zorunlu teknik özellik`);
      }
    }
    if (errors.length) throw new BadRequestException(errors);
    return rows;
  }

  private assertUnique(rows: { key: string; name: string }[]): void {
    const seen = new Set<string>();
    for (const { key, name } of rows) {
      if (seen.has(key)) {
        throw new BadRequestException(`${name}: aynı özellik iki kez eklenmiş`);
      }
      seen.add(key);
    }
  }

  private toResponse(template: TemplateRecord): AttributeTemplateDto {
    return {
      id: template.id,
      name: template.name,
      description: template.description,
      active: template.active,
      categories: template.categories.map(({ id, name, parent }) => ({
        id,
        name,
        parentName: parent?.name ?? null,
      })),
      fields: template.fields.map((field) => ({
        id: field.id,
        key: field.key,
        name: field.name,
        type: field.type,
        unit: field.unit,
        options: field.options,
        required: field.required,
        active: field.active,
        sortOrder: field.sortOrder,
      })),
    };
  }
}
