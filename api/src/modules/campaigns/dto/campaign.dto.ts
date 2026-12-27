import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { CampaignType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  SAFE_IMAGE_PATTERN,
  SAFE_LINK_PATTERN,
} from '../../../common/utils/safe-link.util';

export class CreateCampaignDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(SAFE_IMAGE_PATTERN, { message: 'imageUrl geçerli bir adres değil' })
  @MaxLength(1000)
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(SAFE_LINK_PATTERN, {
    message: 'linkUrl / ile başlayan bir yol veya https adresi olmalı',
  })
  @MaxLength(1000)
  linkUrl?: string;

  @ApiProperty({ enum: CampaignType })
  @IsEnum(CampaignType)
  type!: CampaignType;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean = true;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number = 0;

  @ApiProperty()
  @IsDateString()
  startsAt!: string;

  @ApiProperty()
  @IsDateString()
  endsAt!: string;
}

export class UpdateCampaignDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(SAFE_IMAGE_PATTERN, { message: 'imageUrl geçerli bir adres değil' })
  @MaxLength(1000)
  imageUrl?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(SAFE_LINK_PATTERN, {
    message: 'linkUrl / ile başlayan bir yol veya https adresi olmalı',
  })
  @MaxLength(1000)
  linkUrl?: string | null;

  @ApiPropertyOptional({ enum: CampaignType })
  @IsOptional()
  @IsEnum(CampaignType)
  type?: CampaignType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  priority?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  endsAt?: string;
}

export class AddCampaignProductDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional({ example: '10.00' })
  @ValidateIf((o: AddCampaignProductDto) => o.discountPercentage !== undefined)
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  discountPercentage?: string;

  @ApiPropertyOptional({ example: '150.00' })
  @ValidateIf((o: AddCampaignProductDto) => o.discountAmount !== undefined)
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  discountAmount?: string;

  @ApiPropertyOptional({ example: '799.90' })
  @ValidateIf((o: AddCampaignProductDto) => o.specialPrice !== undefined)
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  specialPrice?: string;
}

export class UpdateCampaignProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  discountPercentage?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  discountAmount?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d+(\.\d{1,2})?$/)
  specialPrice?: string | null;
}

export class AddCampaignCategoryDto extends OmitType(AddCampaignProductDto, [
  'productId',
] as const) {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;
}

export class CampaignResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiPropertyOptional({ nullable: true })
  title!: string | null;

  @ApiPropertyOptional({ nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ nullable: true })
  imageUrl!: string | null;

  @ApiPropertyOptional({ nullable: true })
  linkUrl!: string | null;

  @ApiProperty({ enum: CampaignType })
  type!: CampaignType;

  @ApiProperty()
  active!: boolean;

  @ApiProperty()
  priority!: number;

  @ApiProperty()
  startsAt!: Date;

  @ApiProperty()
  endsAt!: Date;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class CampaignProductResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  campaignId!: string;

  @ApiProperty()
  productId!: string;

  @ApiPropertyOptional({ nullable: true })
  discountPercentage!: string | null;

  @ApiPropertyOptional({ nullable: true })
  discountAmount!: string | null;

  @ApiPropertyOptional({ nullable: true })
  specialPrice!: string | null;

  @ApiPropertyOptional()
  product?: {
    id: string;
    name: string;
    slug: string;
    sku: string;
  };
}
