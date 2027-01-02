import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  CustomerStage,
  DeviceEar,
  DeviceStatus,
  FollowUpKind,
  MessageChannel,
  MessageStatus,
  UserType,
} from '@prisma/client';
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
} from 'class-validator';
import { Day, Money, Text } from '../../purchasing/dto/purchasing.dto';
import { CrmListDto } from './accounts.dto';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const flag = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;
/** Left empty in a form means "remove it". */
const filled = (_: unknown, value: unknown) =>
  value !== undefined && value !== null && value !== '';

export class CreateCustomerDto {
  @ApiProperty({ enum: UserType })
  @IsEnum(UserType)
  type!: UserType;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Ad gerekli' })
  @MaxLength(100)
  firstName!: string;

  @Text(100)
  lastName?: string;

  @Text(25)
  @ValidateIf(filled)
  @Matches(/^(?=(\D*\d){7,15}\D*$)[\d\s()+-]+$/, {
    message: 'Telefon numarası geçersiz',
  })
  phone?: string;

  @Text(25)
  @ValidateIf(filled)
  @Matches(/^(?=(\D*\d){7,15}\D*$)[\d\s()+-]+$/, {
    message: 'Alternatif telefon geçersiz',
  })
  secondPhone?: string;

  @Text(200)
  @ValidateIf(filled)
  @IsEmail({}, { message: 'E-posta geçersiz' })
  email?: string;

  @Text(80)
  city?: string;

  @Text(80)
  district?: string;

  @Text(500)
  address?: string;

  @ApiPropertyOptional({ example: '1950-05-20' })
  @ValidateIf(filled)
  @Day()
  birthDate?: string;

  @Text(2000)
  description?: string;

  @Text(60)
  source?: string;

  @ApiPropertyOptional({ enum: CustomerStage })
  @IsOptional()
  @IsEnum(CustomerStage)
  stage?: CustomerStage;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf(filled)
  @IsUUID()
  ownerId?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? [...new Set(value.map((tag) => String(tag).trim()).filter(Boolean))]
      : value,
  )
  @MaxLength(40, { each: true })
  tags?: string[];

  @Text(200)
  companyName?: string;

  @Text(11)
  @ValidateIf(filled)
  @Matches(/^\d{10,11}$/, { message: 'Vergi numarası 10 veya 11 rakam olmalı' })
  taxNumber?: string;

  @Text(120)
  taxOffice?: string;

  @ApiPropertyOptional({
    description: 'Bu telefonla kayıt varsa da oluştur',
  })
  @IsOptional()
  @IsBoolean()
  allowDuplicatePhone?: boolean;
}

export class UpdateCrmCustomerDto extends PartialType(
  OmitType(CreateCustomerDto, ['type']),
) {}

export class CreditTermsDto {
  @ApiProperty()
  @IsBoolean()
  allowCredit!: boolean;

  @ApiPropertyOptional({ description: 'Boş: limitsiz' })
  @ValidateIf(filled)
  @Money()
  creditLimit?: string | null;

  @ApiProperty({ minimum: 0, maximum: 365 })
  @IsInt()
  @Min(0)
  @Max(365)
  paymentTermDays!: number;
}

export class CustomerQueryDto extends CrmListDto {
  @IsOptional()
  @IsEnum(CustomerStage)
  stage?: CustomerStage;

  @IsOptional()
  @IsEnum(UserType)
  type?: UserType;

  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @Text(40)
  tag?: string;

  @ApiPropertyOptional({ description: 'Yalnız arşivdekiler' })
  @IsOptional()
  @Transform(flag)
  @IsBoolean()
  archived?: boolean;
}

export class PhoneQueryDto {
  @ApiProperty()
  @IsString()
  @MaxLength(25)
  phone!: string;

  @IsOptional()
  @IsUUID()
  exceptId?: string;
}

export class NoteDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Not boş olamaz' })
  @MaxLength(4000)
  text!: string;
}

export class CreateDeviceDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Marka gerekli' })
  @MaxLength(100)
  brand!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Model gerekli' })
  @MaxLength(100)
  model!: string;

  @Text(100)
  serialNumber?: string;

  @ApiProperty({ enum: DeviceEar })
  @IsEnum(DeviceEar)
  ear!: DeviceEar;

  @ApiProperty({ enum: DeviceStatus })
  @IsEnum(DeviceStatus)
  status!: DeviceStatus;

  @ValidateIf(filled)
  @Day()
  soldAt?: string;

  @ValidateIf(filled)
  @Day()
  warrantyStart?: string;

  @ValidateIf(filled)
  @Day()
  warrantyEnd?: string;

  @ValidateIf(filled)
  @Money()
  price?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'İlgili POS satışı' })
  @ValidateIf(filled)
  @IsUUID()
  posSaleId?: string;

  @Text(1000)
  note?: string;
}

export class UpdateDeviceDto extends PartialType(CreateDeviceDto) {}

export class DeviceQueryDto extends CrmListDto {
  @IsOptional()
  @IsEnum(DeviceStatus)
  status?: DeviceStatus;

  @ApiPropertyOptional({ description: 'Garantisi bu kadar gün içinde bitecek' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  warrantyDays?: number;
}

const Time = () =>
  Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Saat geçersiz' });

export class CreateFollowUpDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId!: string;

  @ApiProperty({ enum: FollowUpKind })
  @IsEnum(FollowUpKind)
  kind!: FollowUpKind;

  @ApiProperty({ example: '2027-01-05' })
  @Day()
  date!: string;

  @ApiPropertyOptional({ example: '14:30', description: 'Varsa randevudur' })
  @ValidateIf(filled)
  @Time()
  time?: string;

  @ValidateIf(filled)
  @IsUUID()
  assigneeId?: string;

  @Text(1000)
  description?: string;
}

export class UpdateFollowUpDto extends PartialType(
  OmitType(CreateFollowUpDto, ['customerId']),
) {}

export class CompleteFollowUpDto {
  @Text(1000)
  result?: string;

  @ApiPropertyOptional({ description: 'Bir sonraki takip' })
  @ValidateIf(filled)
  @Day()
  nextDate?: string;

  @ValidateIf(filled)
  @Time()
  nextTime?: string;
}

export const FOLLOW_UP_STATES = [
  'open',
  'overdue',
  'today',
  'upcoming',
  'done',
  'cancelled',
] as const;

export class FollowUpQueryDto extends CrmListDto {
  @IsOptional()
  @IsIn(FOLLOW_UP_STATES)
  state?: (typeof FOLLOW_UP_STATES)[number];

  @IsOptional()
  @IsEnum(FollowUpKind)
  kind?: FollowUpKind;

  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  @IsOptional()
  @Transform(flag)
  @IsBoolean()
  appointment?: boolean;
}

export class TemplateDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Şablon adı gerekli' })
  @MaxLength(100)
  name!: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Mesaj boş olamaz' })
  @MaxLength(1000)
  body!: string;

  @ApiProperty({ description: 'Ticari ileti; yalnız izinli müşteriye gider' })
  @IsBoolean()
  commercial!: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class ComposeMessageDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Müşteri seçin' })
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  customerIds!: string[];

  @ApiProperty({ enum: MessageChannel })
  @IsEnum(MessageChannel)
  channel!: MessageChannel;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  templateId?: string;

  @ApiPropertyOptional({ description: 'Şablonun yerine geçen metin' })
  @Text(1000)
  body?: string;

  @ApiPropertyOptional({
    description: 'Şablonsuz metin için; şablonda şablonun türü geçerlidir',
  })
  @IsOptional()
  @IsBoolean()
  commercial?: boolean;
}

export class SendMessageDto extends ComposeMessageDto {
  @ApiProperty({ format: 'uuid', description: 'Aynı istek bir kez gönderilir' })
  @IsUUID()
  requestId!: string;

  @ApiPropertyOptional({ description: 'Boş: hemen' })
  @IsOptional()
  @IsDateString()
  sendAt?: string;
}

export class MessageQueryDto extends CrmListDto {
  @IsOptional()
  @IsEnum(MessageStatus)
  status?: MessageStatus;

  @IsOptional()
  @IsEnum(MessageChannel)
  channel?: MessageChannel;
}

export class ConsentDto {
  @ApiProperty({ enum: MessageChannel })
  @IsEnum(MessageChannel)
  channel!: MessageChannel;

  @ApiProperty({ description: 'Ticari ileti izni' })
  @IsBoolean()
  commercial!: boolean;

  @ApiProperty({ description: 'Bu kanaldan hiç mesaj istemiyor' })
  @IsBoolean()
  blocked!: boolean;

  @ApiProperty({ example: 'Islak imzalı form' })
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'İznin nasıl alındığını yazın' })
  @MaxLength(200)
  source!: string;
}

export class CrmSettingsDto {
  @ApiProperty()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  businessName!: string;

  @ApiProperty()
  @IsBoolean()
  autoTasks!: boolean;
}

export const CRM_REPORTS = [
  'customers',
  'sales',
  'debts',
  'credits',
  'overdue',
  'collections',
  'credit-sales',
  'installments',
  'profit',
  'top-customers',
  'new-customers',
  'follow-ups',
  'warranty',
  'service',
  'statement',
] as const;
export type CrmReportKind = (typeof CRM_REPORTS)[number];

export class CrmReportQueryDto {
  @IsOptional()
  @Day()
  from?: string;

  @IsOptional()
  @Day()
  to?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @ApiPropertyOptional({ description: 'Personel' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({ description: 'Müşteri, cihaz, takip durumu…' })
  @Text(30)
  status?: string;
}
