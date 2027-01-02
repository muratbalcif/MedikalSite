import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class StockQuantityDto {
  @ApiProperty({ example: 10, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AdjustStockDto {
  @ApiProperty({
    example: 25,
    description: 'Absolute stock quantity to set',
    minimum: 0,
  })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  quantity!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class InventoryResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  reservedQuantity!: number;

  @ApiProperty()
  availableQuantity!: number;

  @ApiProperty()
  minimumQuantity!: number;

  @ApiPropertyOptional()
  product?: { sku: string; name: string };
}

export class CriticalInventoryItemDto {
  @ApiProperty()
  productId!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  reservedQuantity!: number;

  @ApiProperty()
  availableQuantity!: number;

  @ApiProperty()
  minimumQuantity!: number;
}

export class InventoryTransactionResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  productId!: string;

  @ApiProperty()
  type!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty()
  previousQuantity!: number;

  @ApiProperty()
  newQuantity!: number;

  @ApiPropertyOptional({ nullable: true })
  note!: string | null;

  @ApiProperty()
  createdAt!: Date;
}

export class PublicStockDto {
  @ApiProperty()
  available!: boolean;

  @ApiProperty()
  quantity!: number;
}

export class BulkStockDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  productIds!: string[];

  @ApiProperty({ enum: ['SET', 'INCREASE', 'DECREASE'] })
  @IsIn(['SET', 'INCREASE', 'DECREASE'])
  operation!: 'SET' | 'INCREASE' | 'DECREASE';

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  quantity!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class BulkStockResultDto {
  @ApiProperty()
  updated!: number;

  @ApiProperty({ description: 'Products whose stock could not be changed' })
  failed!: { productId: string; message: string }[];
}
