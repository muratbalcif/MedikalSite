import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BrandResponseDto } from '../../brands/dto/brand.dto';
import { PublicStockDto } from '../../inventory/dto/inventory.dto';
import { ResolvedPriceDto } from '../../pricing/dto/pricing.dto';
import { IMAGE_MATCH_STATUSES } from '../image-match';
import { WEB_STATUSES, type WebStatus } from '../product-web';

export class ProductImageResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  url!: string;

  @ApiPropertyOptional({ nullable: true })
  objectKey?: string | null;

  @ApiPropertyOptional({ nullable: true })
  alt!: string | null;

  @ApiProperty()
  sortOrder!: number;

  @ApiProperty()
  isPrimary!: boolean;
}

export class ProductAttributeResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ description: 'System key, shared with the template field' })
  key!: string;

  @ApiProperty({ nullable: true, type: String })
  unit!: string | null;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  value!: string;

  @ApiProperty()
  sortOrder!: number;
}

export class ProductCompatibilityResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  manufacturer!: string;

  @ApiProperty()
  model!: string;

  @ApiPropertyOptional({ nullable: true })
  modelYear!: number | null;

  @ApiPropertyOptional({ nullable: true })
  notes!: string | null;
}

export class ProductCategorySummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional()
  active?: boolean;
}

export class ProductListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  sku!: string;

  @ApiPropertyOptional({ nullable: true })
  barcode!: string | null;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiProperty()
  vatRate!: string;

  @ApiProperty()
  active!: boolean;

  @ApiPropertyOptional({ description: 'Sellable at the POS' })
  posEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Shown in the web store' })
  webEnabled?: boolean;

  @ApiPropertyOptional({ nullable: true })
  publishedAt?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Admin only: what is missing before web publishing',
  })
  webMissing?: string[];

  @ApiPropertyOptional({
    enum: WEB_STATUSES,
    description: 'Admin only: publishing state',
  })
  webStatus?: WebStatus;

  @ApiPropertyOptional()
  isFeatured?: boolean;

  @ApiPropertyOptional({ nullable: true })
  metaTitle?: string | null;

  @ApiPropertyOptional({ nullable: true })
  metaDescription?: string | null;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty()
  updatedAt!: string;

  @ApiProperty({ type: BrandResponseDto })
  brand!: BrandResponseDto;

  @ApiProperty({ type: ProductCategorySummaryDto })
  category!: ProductCategorySummaryDto;

  @ApiProperty({ type: [ProductImageResponseDto] })
  images!: ProductImageResponseDto[];

  @ApiPropertyOptional({ type: ResolvedPriceDto, nullable: true })
  price?: ResolvedPriceDto | null;

  @ApiPropertyOptional({
    type: ResolvedPriceDto,
    nullable: true,
    description: 'Retail reference when a campaign/customer price applies',
  })
  compareAtPrice?: ResolvedPriceDto | null;

  @ApiPropertyOptional({ type: PublicStockDto })
  stock?: PublicStockDto;

  @ApiPropertyOptional({
    description: 'True when resolved price type is CAMPAIGN',
  })
  onCampaign?: boolean;

  @ApiPropertyOptional({ description: 'True for the first 30 days' })
  isNew?: boolean;
}

export class ProductDetailDto extends ProductListItemDto {
  @ApiProperty({ type: [ProductAttributeResponseDto] })
  attributes!: ProductAttributeResponseDto[];

  @ApiProperty({ type: [ProductCompatibilityResponseDto] })
  compatibility!: ProductCompatibilityResponseDto[];

  @ApiPropertyOptional({
    nullable: true,
    description: 'Sanitized rich HTML for Teknik Özellikler',
  })
  technicalHtml?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Sanitized rich HTML for Uyumluluk',
  })
  compatibilityHtml?: string | null;
}

export class BulkProductWebSkippedDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty({ type: [String], example: ['Ürün görseli'] })
  missing!: string[];
}

export class BulkProductWebResultDto {
  @ApiProperty()
  updated!: number;

  @ApiProperty({ type: [BulkProductWebSkippedDto] })
  skipped!: BulkProductWebSkippedDto[];
}

class ImageMatchProductDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty({ description: 'Images the product already has' })
  imageCount!: number;
}

export class ImageMatchDto {
  @ApiProperty()
  filename!: string;

  @ApiProperty({ enum: IMAGE_MATCH_STATUSES })
  status!: (typeof IMAGE_MATCH_STATUSES)[number];

  @ApiProperty({ description: 'Number at the end of the file name, or 1' })
  order!: number;

  @ApiProperty({
    type: [ImageMatchProductDto],
    description: 'One product, or every candidate when AMBIGUOUS',
  })
  products!: ImageMatchProductDto[];

  @ApiProperty({ description: 'Suggested alternative text' })
  alt!: string;
}
