import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
} from 'class-validator';

export class BulkPriceDto {
  @ApiProperty({ enum: ['INCREASE', 'DECREASE'] })
  @IsIn(['INCREASE', 'DECREASE'])
  direction!: 'INCREASE' | 'DECREASE';

  @ApiProperty({ enum: ['PERCENT', 'AMOUNT'] })
  @IsIn(['PERCENT', 'AMOUNT'])
  mode!: 'PERCENT' | 'AMOUNT';

  @ApiProperty({ example: '10', description: 'Percent or TRY amount' })
  @IsString()
  @Matches(/^\d{1,7}(\.\d{1,2})?$/, {
    message: 'Değer en fazla 2 ondalıklı pozitif bir sayı olmalıdır',
  })
  value!: string;

  @ApiProperty({ enum: ['ALL', 'PRODUCTS', 'CATEGORY', 'BRAND'] })
  @IsIn(['ALL', 'PRODUCTS', 'CATEGORY', 'BRAND'])
  scope!: 'ALL' | 'PRODUCTS' | 'CATEGORY' | 'BRAND';

  @ApiPropertyOptional({ type: [String], description: 'scope=PRODUCTS' })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  productIds?: string[];

  @ApiPropertyOptional({ description: 'scope=CATEGORY (with subcategories)' })
  @IsOptional()
  @IsUUID('4')
  categoryId?: string;

  @ApiPropertyOptional({ description: 'scope=BRAND' })
  @IsOptional()
  @IsUUID('4')
  brandId?: string;
}

export class ApplyBulkPriceDto extends BulkPriceDto {
  @ApiProperty({ description: 'Fingerprint returned by the preview' })
  @IsString()
  @Length(64, 64)
  fingerprint!: string;
}

export class BulkPriceItemDto {
  @ApiProperty()
  productId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty({ example: '100.00' })
  oldPrice!: string;

  @ApiProperty({ example: '110.00' })
  newPrice!: string;
}

export class BulkPricePreviewDto {
  @ApiProperty({ description: 'Products whose retail price will change' })
  count!: number;

  @ApiProperty({ description: 'Products in scope without a usable price' })
  skipped!: number;

  @ApiProperty({
    description: 'Changed products that currently sell at a campaign price',
  })
  onCampaign!: number;

  @ApiProperty()
  fingerprint!: string;

  @ApiProperty({
    type: [BulkPriceItemDto],
    description: 'First 100 changes, by product name',
  })
  items!: BulkPriceItemDto[];
}
