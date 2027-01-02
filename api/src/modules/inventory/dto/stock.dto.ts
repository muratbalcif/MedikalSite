import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  InventoryTransactionType,
  StockCountStatus,
  StockTransferStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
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
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

const MAX_QUANTITY = 1_000_000;

export class CreateWarehouseDto {
  @ApiProperty({ example: 'Şube Depo' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'SUBE' })
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9_-]+$/, {
    message: 'Depo kodu yalnızca harf, rakam, tire ve alt çizgi içerebilir',
  })
  code!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;
}

export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class WarehouseUsersDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  userIds!: string[];
}

export class WarehouseFilterDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export const STOCK_STATES = ['critical', 'out', 'below'] as const;

export class StockListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ description: 'Product name, SKU or barcode' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({
    enum: STOCK_STATES,
    description:
      'critical: left, but at or below the minimum; out: nothing left; below: under the minimum',
  })
  @IsOptional()
  @IsIn(STOCK_STATES)
  state?: (typeof STOCK_STATES)[number];
}

export class StockProductQueryDto {
  @ApiProperty({ description: 'Product name, SKU or barcode' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  q!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;
}

export class StockMovementQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  productId?: string;

  @ApiPropertyOptional({ description: 'Product name, SKU or barcode' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ enum: InventoryTransactionType })
  @IsOptional()
  @IsEnum(InventoryTransactionType)
  type?: InventoryTransactionType;

  @ApiPropertyOptional({ example: '2027-01-01' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ example: '2027-01-31', description: 'Inclusive' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class StockLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiProperty({ example: 5 })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity!: number;
}

export class StockInLineDto extends StockLineDto {
  @ApiPropertyOptional({ description: 'Cost of one piece (TRY)' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(9_999_999_999)
  unitCost?: number;
}

class StockEntryDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Made by the client once per entry; a repeat changes nothing',
  })
  @IsUUID()
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  documentNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;
}

export class StockInDto extends StockEntryDto {
  @ApiPropertyOptional({
    enum: ['PURCHASE_IN', 'STOCK_IN'],
    default: 'STOCK_IN',
  })
  @IsOptional()
  @IsIn(['PURCHASE_IN', 'STOCK_IN'])
  type?: 'PURCHASE_IN' | 'STOCK_IN';

  @ApiProperty({ type: [StockInLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique((line: StockInLineDto) => line?.productId)
  @ValidateNested({ each: true })
  @Type(() => StockInLineDto)
  items!: StockInLineDto[];
}

export class StockOutDto extends StockEntryDto {
  @ApiProperty({ example: 'Hasarlı ürün' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  reason!: string;

  @ApiProperty({ type: [StockLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique((line: StockLineDto) => line?.productId)
  @ValidateNested({ each: true })
  @Type(() => StockLineDto)
  items!: StockLineDto[];
}

export class StockAdjustDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiProperty({ description: 'The quantity the stock should be' })
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  quantity!: number;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(400)
  description!: string;
}

export class StockLimitsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  minimumQuantity!: number;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  maximumQuantity?: number | null;
}

export class CreateTransferDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sourceWarehouseId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  targetWarehouseId!: string;

  @ApiPropertyOptional({ enum: ['DRAFT', 'PENDING'], default: 'DRAFT' })
  @IsOptional()
  @IsIn(['DRAFT', 'PENDING'])
  status?: 'DRAFT' | 'PENDING';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;

  @ApiProperty({ type: [StockLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique((line: StockLineDto) => line?.productId)
  @ValidateNested({ each: true })
  @Type(() => StockLineDto)
  items!: StockLineDto[];
}

export class UpdateTransferDto extends PartialType(CreateTransferDto) {}

export class TransferListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Source or target' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: StockTransferStatus })
  @IsOptional()
  @IsEnum(StockTransferStatus)
  status?: StockTransferStatus;
}

export class CreateCountDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(400)
  description?: string;
}

export class CountListQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: StockCountStatus })
  @IsOptional()
  @IsEnum(StockCountStatus)
  status?: StockCountStatus;
}

export const COUNT_ITEM_STATES = ['waiting', 'counted', 'different'] as const;

export class CountItemsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Product name, SKU or barcode' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional({ enum: COUNT_ITEM_STATES })
  @IsOptional()
  @IsIn(COUNT_ITEM_STATES)
  state?: (typeof COUNT_ITEM_STATES)[number];
}

export class CountedItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  countedQuantity!: number;
}

export class CountItemsDto {
  @ApiProperty({ type: [CountedItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ArrayUnique((line: CountedItemDto) => line?.productId)
  @ValidateNested({ each: true })
  @Type(() => CountedItemDto)
  items!: CountedItemDto[];
}
