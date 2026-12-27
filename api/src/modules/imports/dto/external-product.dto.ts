import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { ExternalProductImportStatus } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { IMPORT_BATCH } from '../external-products.service';

export class ExternalProductQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  source?: string;

  @ApiPropertyOptional({ enum: ExternalProductImportStatus })
  @IsOptional()
  @IsEnum(ExternalProductImportStatus)
  status?: ExternalProductImportStatus;

  @ApiPropertyOptional({ description: 'Product name contains' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  brand?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  category?: string;
}

export class ExternalProductFilterDto extends OmitType(
  ExternalProductQueryDto,
  ['page', 'limit', 'status'] as const,
) {}

export class StageExternalProductsDto {
  @ApiProperty({ example: 'tedarikci-adi' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  source!: string;
}

export class ImportExternalProductsDto {
  @ApiPropertyOptional({ type: [String], maxItems: IMPORT_BATCH })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(IMPORT_BATCH)
  @IsUUID(undefined, { each: true })
  ids?: string[];

  @ApiPropertyOptional({
    description:
      'Without ids: imports the next batch of pending rows that match',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => ExternalProductFilterDto)
  filter?: ExternalProductFilterDto;
}

export class UpdateExternalProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  brand?: string;

  @ApiPropertyOptional({ example: 'Sarf Malzemeler > Eldivenler' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sku?: string;
}

export class ApproveExternalProductDto {
  @ApiProperty({ example: '149.90' })
  @IsString()
  @Matches(/^\d{1,10}(\.\d{1,2})?$/)
  price!: string;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stock!: number;

  @ApiPropertyOptional({
    description: 'Also activates the product brand and category chain',
  })
  @IsOptional()
  @IsBoolean()
  publishCatalog?: boolean;
}
