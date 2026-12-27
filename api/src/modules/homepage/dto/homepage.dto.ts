import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { SECTION_TYPES } from '../section-registry';

export class CreateSectionDto {
  @ApiProperty({ enum: SECTION_TYPES })
  @IsIn(SECTION_TYPES)
  type!: string;

  @ApiPropertyOptional({ description: 'Internal label shown in the builder' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  subtitle?: string | null;

  @ApiPropertyOptional({ description: 'Validated per section type' })
  @IsOptional()
  @IsObject()
  config?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  showOnDesktop?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  showOnMobile?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString()
  startsAt?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString()
  endsAt?: string | null;
}

/** A section never changes type: its config would no longer match. */
export class UpdateSectionDto extends OmitType(CreateSectionDto, [
  'type',
] as const) {}

export class ReorderSectionsDto {
  @ApiProperty({ type: [String], description: 'All section ids, in order' })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  ids!: string[];
}

export class UpdateHomepageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  seo?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}

export class RestoreRevisionDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Also publish it as a new version, not only load it as draft',
  })
  @IsOptional()
  @IsBoolean()
  publish?: boolean;
}
