import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AttributeType } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ProductAttributeInputDto, Trim } from './product.dto';
import { ProductAttributeResponseDto } from './product-response.dto';

export class TemplateFieldInputDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Existing field; without it a new one is added',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: 'Uzunluk' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Trim()
  name!: string;

  @ApiPropertyOptional({
    example: 'uzunluk',
    description: 'Built from the name when empty; fixed after creation',
  })
  @IsOptional()
  @Matches(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, {
    message: 'Sistem anahtarı küçük harf, rakam ve alt çizgiden oluşmalı',
  })
  @MaxLength(120)
  key?: string;

  @ApiProperty({ enum: AttributeType })
  @IsEnum(AttributeType)
  type!: AttributeType;

  @ApiPropertyOptional({ nullable: true, example: 'cm' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  @Trim()
  unit?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  // A comma separates the chosen options of MULTI_SELECT.
  @Matches(/^[^,]+$/, {
    each: true,
    message: 'Seçenekler boş olamaz ve virgül içeremez',
  })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value)
      ? value.map((option: unknown) =>
          typeof option === 'string' ? option.trim() : option,
        )
      : value,
  )
  options?: string[];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  required?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class SaveAttributeTemplateDto {
  @ApiProperty({ example: 'Oksijen ve Solunum Ürünleri' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Trim()
  name!: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Trim()
  description?: string | null;

  @ApiProperty()
  @IsBoolean()
  active!: boolean;

  @ApiProperty({
    type: [String],
    description: 'Categories or subcategories; each belongs to one template',
  })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  categoryIds!: string[];

  @ApiProperty({
    type: [TemplateFieldInputDto],
    description: 'The whole list in its order; fields left out are deleted',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => TemplateFieldInputDto)
  fields!: TemplateFieldInputDto[];
}

export class SaveProductAttributesDto {
  @ApiProperty({ type: [ProductAttributeInputDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProductAttributeInputDto)
  attributes!: ProductAttributeInputDto[];
}

export class TemplateFieldDto {
  @ApiProperty() id!: string;
  @ApiProperty() key!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: AttributeType }) type!: AttributeType;
  @ApiProperty({ nullable: true, type: String }) unit!: string | null;
  @ApiProperty({ type: [String] }) options!: string[];
  @ApiProperty() required!: boolean;
  @ApiProperty() active!: boolean;
  @ApiProperty() sortOrder!: number;
}

class TemplateCategoryDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) parentName!: string | null;
}

export class AttributeTemplateDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true, type: String }) description!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ type: [TemplateCategoryDto] })
  categories!: TemplateCategoryDto[];
  @ApiProperty({ type: [TemplateFieldDto] }) fields!: TemplateFieldDto[];
}

export class CategoryTemplateDto {
  @ApiProperty({ nullable: true, type: AttributeTemplateDto })
  template!: AttributeTemplateDto | null;

  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Parent category the template comes from, null when own',
  })
  inheritedFrom!: string | null;
}

export class ProductAttributesDto extends CategoryTemplateDto {
  @ApiProperty({ type: [ProductAttributeResponseDto] })
  attributes!: ProductAttributeResponseDto[];
}
