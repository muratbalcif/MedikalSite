import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  PurchaseStatus,
  PurchaseType,
  SupplierPaymentMethod,
} from '@prisma/client';
import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

/** Money travels as text, so no float touches it. */
export const Money = () =>
  applyDecorators(
    ApiProperty({ example: '1250.50', type: String }),
    IsString(),
    Matches(/^\d{1,9}(\.\d{1,2})?$/, {
      message: 'Tutar geçersiz (örnek: 1250.50)',
    }),
    Matches(/[1-9]/, { message: 'Tutar sıfırdan büyük olmalı' }),
  );
export const Rate = () =>
  applyDecorators(
    ApiProperty({ example: '20', type: String }),
    IsString(),
    Matches(/^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/, {
      message: 'Oran 0 ile 100 arasında olmalı',
    }),
  );
export const Day = () =>
  applyDecorators(
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Tarih geçersiz' }),
    IsDateString({ strict: true }, { message: 'Tarih geçersiz' }),
  );
export const Text = (max: number) =>
  applyDecorators(
    ApiPropertyOptional(),
    IsOptional(),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() : value,
    ),
    IsString(),
    MaxLength(max),
  );

export class CreateSupplierDto {
  @ApiProperty({ example: 'Örnek Medikal Ltd. Şti.' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Firma adı gerekli' })
  @MaxLength(200)
  name!: string;

  @Text(120)
  contactName?: string;

  @Text(120)
  taxOffice?: string;

  @Text(11)
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @Matches(/^\d{10,11}$/, {
    message: 'Vergi numarası 10, TC kimlik numarası 11 rakam olmalı',
  })
  taxNumber?: string;

  @Text(40)
  phone?: string;

  @Text(200)
  @ValidateIf((_, value) => value !== undefined && value !== '')
  @IsEmail({}, { message: 'E-posta geçersiz' })
  email?: string;

  @Text(500)
  address?: string;

  @Text(2000)
  notes?: string;
}

export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

class DateRangeQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: '2027-01-01' })
  @IsOptional()
  @Day()
  from?: string;

  @ApiPropertyOptional({ example: '2027-01-31' })
  @IsOptional()
  @Day()
  to?: string;

  @Text(120)
  q?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';
}

export class SupplierListQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: ['active', 'passive', 'debt'] })
  @IsOptional()
  @IsIn(['active', 'passive', 'debt'])
  state?: 'active' | 'passive' | 'debt';

  @ApiPropertyOptional({ enum: ['name', 'number', 'purchased', 'balance'] })
  @IsOptional()
  @IsIn(['name', 'number', 'purchased', 'balance'])
  sort?: 'name' | 'number' | 'purchased' | 'balance';
}

export class PurchaseLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  quantity!: number;

  @ApiProperty({ example: '12.3456', description: 'KDV hariç' })
  @IsString()
  @Matches(/^\d{1,8}(\.\d{1,4})?$/, {
    message: 'Birim fiyat geçersiz (örnek: 12.50)',
  })
  unitPrice!: string;

  @Rate()
  discountRate!: string;

  @Rate()
  taxRate!: string;
}

export class CreatePurchaseDto {
  @ApiProperty({ format: 'uuid', description: 'Aynı istek bir kez işlenir' })
  @IsUUID()
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  warehouseId!: string;

  @ApiProperty({ example: 'ABC2027000000123' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Fatura numarası gerekli' })
  @MaxLength(40)
  invoiceNumber!: string;

  @ApiProperty({ example: '2027-01-02' })
  @Day()
  invoiceDate!: string;

  @ApiPropertyOptional({ example: '2027-02-02' })
  @IsOptional()
  @Day()
  dueDate?: string;

  @Text(1000)
  description?: string;

  @ApiProperty({ type: [PurchaseLineDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'En az bir ürün ekleyin' })
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PurchaseLineDto)
  items!: PurchaseLineDto[];
}

/** A draft is saved as a whole. */
export class UpdatePurchaseDto extends OmitType(CreatePurchaseDto, [
  'requestId',
]) {}

export class ReasonDto {
  @ApiProperty()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Neden yazın' })
  @MaxLength(500)
  reason!: string;
}

export class ReturnLineDto {
  @ApiProperty({ format: 'uuid', description: 'Alış faturasının satırı' })
  @IsUUID()
  itemId!: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  quantity!: number;
}

export class CreatePurchaseReturnDto extends ReasonDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  requestId!: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Ürünlerin çıkacağı depo; boşsa alışın deposu',
  })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @Text(40)
  invoiceNumber?: string;

  @ApiProperty({ example: '2027-01-02' })
  @Day()
  invoiceDate!: string;

  @Text(1000)
  description?: string;

  @ApiProperty({ type: [ReturnLineDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'En az bir ürün seçin' })
  @ArrayMaxSize(500)
  @ArrayUnique((line: ReturnLineDto) => line?.itemId)
  @ValidateNested({ each: true })
  @Type(() => ReturnLineDto)
  items!: ReturnLineDto[];
}

export class PurchaseListQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: PurchaseType })
  @IsOptional()
  @IsEnum(PurchaseType)
  type?: PurchaseType;

  @ApiPropertyOptional({ enum: PurchaseStatus })
  @IsOptional()
  @IsEnum(PurchaseStatus)
  status?: PurchaseStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: ['invoiceDate', 'number', 'grandTotal'] })
  @IsOptional()
  @IsIn(['invoiceDate', 'number', 'grandTotal'])
  sort?: 'invoiceDate' | 'number' | 'grandTotal';
}

export class CreateSupplierPaymentDto {
  @ApiProperty({ format: 'uuid', description: 'Aynı istek bir kez işlenir' })
  @IsUUID()
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId!: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Boşsa cari hesaba' })
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiProperty({ example: '2027-01-02' })
  @Day()
  paymentDate!: string;

  @Money()
  amount!: string;

  @ApiProperty({ enum: SupplierPaymentMethod })
  @IsEnum(SupplierPaymentMethod)
  method!: SupplierPaymentMethod;

  @Text(500)
  description?: string;
}

export class PaymentListQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: SupplierPaymentMethod })
  @IsOptional()
  @IsEnum(SupplierPaymentMethod)
  method?: SupplierPaymentMethod;

  @ApiPropertyOptional({ enum: ['paymentDate', 'number', 'amount'] })
  @IsOptional()
  @IsIn(['paymentDate', 'number', 'amount'])
  sort?: 'paymentDate' | 'number' | 'amount';
}

export class SupplierAdjustmentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  requestId!: string;

  @ApiProperty({
    enum: ['DEBIT', 'CREDIT'],
    description: 'CREDIT borcumuzu artırır, DEBIT azaltır',
  })
  @IsIn(['DEBIT', 'CREDIT'])
  side!: 'DEBIT' | 'CREDIT';

  @Money()
  amount!: string;

  @ApiProperty({ example: '2027-01-02' })
  @Day()
  date!: string;

  @ApiProperty()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1, { message: 'Açıklama yazın' })
  @MaxLength(500)
  description!: string;
}

export class PurchasingProductQueryDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  q!: string;
}

export const REPORTS = [
  'dates',
  'suppliers',
  'products',
  'warehouses',
  'vat',
  'debts',
  'payments',
  'returns',
  'costs',
  'invoices',
  'statement',
] as const;
export type ReportKind = (typeof REPORTS)[number];

export class ReportQueryDto extends OmitType(DateRangeQueryDto, [
  'page',
  'limit',
  'order',
]) {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;

  @ApiPropertyOptional({ enum: PurchaseStatus })
  @IsOptional()
  @IsEnum(PurchaseStatus)
  status?: PurchaseStatus;

  @ApiPropertyOptional({ enum: SupplierPaymentMethod })
  @IsOptional()
  @IsEnum(SupplierPaymentMethod)
  method?: SupplierPaymentMethod;

  @ApiPropertyOptional({ enum: ['active', 'passive', 'debt'] })
  @IsOptional()
  @IsIn(['active', 'passive', 'debt'])
  state?: 'active' | 'passive' | 'debt';

  @ApiPropertyOptional({ enum: ['day', 'month'] })
  @IsOptional()
  @IsIn(['day', 'month'])
  period?: 'day' | 'month';
}
